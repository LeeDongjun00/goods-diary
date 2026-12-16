import { neighbors } from "./neighbors.js";

const examples = [
  [
    "local-sora-2",
    "sell",
    "pending",
    1,
    "이누마키 아직 있나요? 박스 없어도 괜찮아요. 이번 주 토요일 홍대입구에서 직거래 가능해요!",
  ],
  [
    "local-min-0",
    "trade",
    "pending",
    19,
    "네즈코랑 제 치이카와 모몽가 미니 피규어 교환은 어떠세요? 원하시면 바닥 각인도 찍어 드릴게요.",
  ],
  [
    "local-luna-1",
    "sell",
    "accepted",
    78,
    "메탈가루몬 3만 원에 구매하고 싶어요. 보내실 때 날개만 따로 포장 부탁드려도 될까요?",
  ],
  [
    "local-momo-2",
    "trade",
    "declined",
    154,
    "블랙 매지션 걸 구하고 있어요. 피카츄 앉은 포즈랑 이브이 키링 두 개로 교환 가능할까요?",
  ],
  [
    "local-yuzu-2",
    "sell",
    "cancelled",
    272,
    "리바이 받침대까지 같이 오는 거죠? 반값택배로 받고 싶어요.",
  ],
];

export function sentExamples(now) {
  return examples.map(([item, kind, status, hours, message]) => ({
    id: "sent-" + item,
    item,
    kind,
    status,
    message,
    created: new Date(now - hours * 3600000).toISOString(),
  }));
}

export function sentView(rows) {
  return rows.map((row) => {
    const room = neighbors.find((r) => r.items.some((g) => g.id === row.item));
    const item = room.items.find((g) => g.id === row.item);
    return {
      ...row,
      owner: room.user.id,
      ownerName: room.user.name,
      goodsName: item.name,
      sender: "sample-device",
      demoPhoto: item.photo,
    };
  });
}

export function sampleSent(transaction, id, status) {
  return transaction("settings", "readwrite", (store, finish, tx, abort) => {
    const read = store.get("sent-v1");
    read.onsuccess = () => {
      const rows = read.result ?? sentExamples(Date.now());
      if (id !== undefined) {
        const row = rows.find((r) => r.id === id);
        if (!row || status !== "cancelled" || row.status !== "pending")
          return abort(new Error("대기 중인 신청만 취소할 수 있어요."));
        row.status = status;
      }
      if (!read.result || id !== undefined) store.put(rows, "sent-v1");
      finish(id === undefined ? sentView(rows) : { ok: true });
    };
  });
}
