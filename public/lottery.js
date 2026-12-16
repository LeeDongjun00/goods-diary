// The online server owns the board. Device samples exercise the same rules locally.
function requireValid(ok, message, status = 409) {
  if (!ok) throw Object.assign(new Error(message), { status });
}

export const gradeAt = (index) => "ABCDE"[index] || "";

export function createBoard(user, data, available) {
  const { title, price, items } = data;
  requireValid(
    typeof title === "string" && title.trim() && title.length <= 48,
    "뽑기 이름을 48자 이내로 입력해 주세요.",
    400,
  );
  requireValid(
    Number.isSafeInteger(price) && price >= 0 && price <= 99999999,
    "1회 가격을 확인해 주세요.",
    400,
  );
  requireValid(
    Array.isArray(items) &&
      items.length >= 2 &&
      items.length <= 60 &&
      new Set(items).size === items.length,
    "서로 다른 굿즈를 2~60개 골라 주세요.",
    400,
  );
  const labels = data.labels ?? [];
  requireValid(
    Array.isArray(labels) &&
      labels.length <= Math.min(5, items.length) &&
      labels.every((label) => typeof label === "string" && label.length <= 60),
    "등급별 경품 이름은 60자 안으로 적어 주세요.",
    400,
  );
  const prizes = items.map((id, index) => {
    const g = available.find((item) => item.id === id);
    requireValid(
      g && !g.boardId,
      "선택한 굿즈가 다른 거래나 뽑기에 사용 중이에요.",
    );
    return { id, name: g.name, label: labels[index]?.trim() || "", slot: null };
  });
  return {
    id: crypto.randomUUID(),
    owner: user.id,
    title: title.trim(),
    price,
    prizes,
    tickets: [],
    closed: false,
  };
}

export function availableCount(board) {
  return (
    board.prizes.filter((p) => !p.slot).length -
    board.tickets.filter((t) => t.status === "accepted").length
  );
}

export function updateBoard(board, user, data, pick) {
  const { action, ticket, slot } = data;
  const owner = board.owner === user.id;
  requireValid(!board.closed, "이미 마감된 뽑기예요.");
  if (action === "close") {
    requireValid(owner, "방장만 마감할 수 있어요.", 403);
    requireValid(
      !board.tickets.some((t) => t.status === "accepted"),
      "승인된 뽑기가 남아 있어요.",
    );
    board.closed = true;
  } else if (action === "apply") {
    requireValid(!owner, "자신이 만든 판에는 참여할 수 없어요.", 403);
    requireValid(availableCount(board) > 0, "남은 칸이 모두 예약됐어요.");
    requireValid(
      !board.tickets.some(
        (t) =>
          t.sender === user.id && ["pending", "accepted"].includes(t.status),
      ),
      "이미 신청했거나 뽑을 수 있는 표가 있어요.",
    );
    board.tickets.push({
      id: crypto.randomUUID(),
      sender: user.id,
      senderName: user.name,
      created: new Date().toISOString(),
      status: "pending",
    });
  } else {
    const t = board.tickets.find((t) => t.id === ticket);
    requireValid(t, "신청을 찾을 수 없어요.", 404);
    if (action === "draw") {
      requireValid(
        t.sender === user.id && t.status === "accepted",
        "승인된 내 표가 필요해요.",
        403,
      );
      requireValid(
        Number.isInteger(slot) && slot >= 1 && slot <= board.prizes.length,
        "칸 번호를 확인해 주세요.",
        400,
      );
      requireValid(
        !board.prizes.some((p) => p.slot === slot),
        "먼저 뽑힌 칸이에요. 다른 칸을 골라 주세요.",
      );
      const pool = board.prizes.filter((p) => !p.slot);
      const prize = pool[pick(pool.length)];
      prize.slot = slot;
      t.status = "drawn";
      t.slot = slot;
      if (pool.length === 1) board.closed = true;
    } else if (action === "cancelled") {
      requireValid(
        t.sender === user.id && ["pending", "accepted"].includes(t.status),
        "취소할 수 없는 표예요.",
      );
      t.status = action;
    } else {
      requireValid(
        owner && ["accepted", "declined"].includes(action),
        "방장만 처리할 수 있어요.",
        403,
      );
      requireValid(t.status === "pending", "이미 처리한 신청이에요.");
      if (action === "accepted")
        requireValid(availableCount(board) > 0, "모든 칸이 이미 예약됐어요.");
      t.status = action;
    }
  }
  if (board.closed)
    for (const t of board.tickets)
      if (t.status === "pending") t.status = "declined";
}

export function viewBoard(board, user, ownerName, photo) {
  const owner = board.owner === user?.id;
  const tickets = board.tickets.filter((t) => owner || t.sender === user?.id);
  return {
    ...board,
    ownerName,
    tickets,
    available: availableCount(board),
    prizes: board.prizes.map((p, index) => ({
      ...p,
      grade: gradeAt(index),
      photo: photo(p.id),
    })),
  };
}

export function ticketRequests(board) {
  return board.tickets.map((t) => {
    const won = t.slot && board.prizes.find((p) => p.slot === t.slot);
    return {
      ...t,
      owner: board.owner,
      ownerName: board.ownerName,
      kind: "draw",
      board: board.id,
      topPrize: board.prizes[0],
      goodsName: board.title,
      message: won
        ? [t.slot + "번", won.grade && won.grade + "상", won.label || won.name]
            .filter(Boolean)
            .join(" · ")
        : "1회 " + board.price.toLocaleString("ko-KR") + "원 · 한 장 신청",
    };
  });
}
