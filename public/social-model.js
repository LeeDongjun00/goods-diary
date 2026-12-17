export const kinds = ["club", "flash", "feed", "buy", "sell", "swap"];

function check(valid, message, status = 400) {
  if (!valid) throw Object.assign(new Error(message), { status });
}

export function field(value, limit, label, required = false) {
  if (value == null && !required) return "";
  check(typeof value === "string" && value.trim().length <= limit,
    label + " 항목은 " + limit + "자까지 입력할 수 있어요.");
  check(!required || value.trim(), label + " 항목을 입력해 주세요.");
  return value.trim();
}

export function jpeg(photo) {
  if (photo == null || photo === "") return null;
  const prefix = "data:image/jpeg;base64,";
  check(typeof photo === "string" && photo.startsWith(prefix), "JPEG 사진을 선택해 주세요.");
  const encoded = photo.slice(prefix.length);
  check(encoded.length <= 1398104, "사진은 1MB까지 등록할 수 있어요.", 413);
  let bytes;
  try {
    bytes = atob(encoded);
  } catch {
    check(false, "사진을 읽을 수 없어요.");
  }
  check(bytes.length <= 1048576, "사진은 1MB까지 등록할 수 있어요.", 413);
  check(bytes.startsWith("\xff\xd8\xff") && bytes.endsWith("\xff\xd9") &&
    btoa(bytes) === encoded, "JPEG 사진을 확인해 주세요.");
  return photo;
}

const meeting = (kind) => kind === "club" || kind === "flash";
const trade = (kind) => ["buy", "sell", "swap"].includes(kind);
const closed = (post, now) => post.closed || (post.kind === "flash" && now >= post.endsAt);

export function createPost(user, data, now = Date.now(), id = crypto.randomUUID()) {
  const { kind } = data;
  check(kinds.includes(kind), "게시판을 선택해 주세요.");
  const capacity = meeting(kind) ? data.capacity : null;
  if (meeting(kind))
    check(Number.isInteger(capacity) && capacity >= 2 && capacity <= 100,
      "정원은 2명부터 100명까지 설정해 주세요.");
  const endsAt = kind === "flash" ? data.endsAt : null;
  if (kind === "flash")
    check(Number.isSafeInteger(endsAt) && endsAt > now && endsAt <= 8640000000000000,
      "마감 시각을 현재보다 나중으로 설정해 주세요.");
  const price = trade(kind) ? data.price ?? null : null;
  check(price === null || (Number.isInteger(price) && price >= 0 && price <= 9999999999),
    "가격은 0원부터 9,999,999,999원까지 입력해 주세요.");
  return {
    id, kind,
    title: field(data.title, 60, "제목", kind !== "feed"),
    body: field(data.body, 2000, "내용", true),
    place: field(data.place, 60, "장소", meeting(kind)),
    topic: field(data.topic, 30, "관심사"),
    capacity, endsAt, price, photo: jpeg(data.photo),
    owner: user.id, ownerName: user.name, created: now,
    members: meeting(kind) ? [user.id] : [],
    closed: false, notes: [], offers: [],
  };
}

export function removePost(post, user) {
  check(user.id === post.owner, "작성자만 삭제할 수 있어요.", 403);
}

export function changePost(post, user, data, now = Date.now()) {
  const { action, offerId } = data;
  const owner = post.owner === user.id;
  const clubMemberAction = post.kind === "club" && (action === "note" || action === "leave");
  check(clubMemberAction || !closed(post, now), "마감된 글입니다.", 409);
  if (action === "close") {
    check(owner, "작성자만 마감할 수 있어요.", 403);
    check(post.kind !== "feed", "이 글은 마감할 수 없어요.");
    post.closed = true;
  } else if (action === "join" || action === "leave") {
    check(meeting(post.kind), "모임에서만 참여할 수 있어요.");
    const index = post.members.indexOf(user.id);
    if (action === "join") {
      check(index === -1, "이미 참가 중입니다.", 409);
      check(post.members.length < post.capacity, "정원이 찼어요.", 409);
      post.members.push(user.id);
    } else {
      check(!owner && index !== -1, "참여자만 나갈 수 있어요.", 403);
      post.members.splice(index, 1);
    }
  } else if (action === "comment") {
    check(post.kind === "feed", "소식에만 댓글을 남길 수 있어요.");
    const message = field(data.message, 600, "댓글", true);
    (post.comments ??= []).push({
      id: crypto.randomUUID(), author: user.id, name: user.name, message, created: now,
    });
  } else if (action === "note") {
    check(post.kind === "club" && post.members.includes(user.id),
      "가입한 모임에서만 글을 쓸 수 있어요.", 403);
    post.notes.push({
      id: crypto.randomUUID(), author: user.id, name: user.name,
      message: field(data.message, 600, "메시지", true), created: now,
    });
  } else {
    check(trade(post.kind), "거래 게시판에서만 제안할 수 있어요.");
    if (action === "offer") {
      check(!owner, "내 글에는 제안할 수 없어요.", 403);
      check(!post.offers.some((o) => o.sender === user.id && o.status === "pending"),
        "대기 중인 제안이 있어요.", 409);
      post.offers.push({
        id: crypto.randomUUID(), sender: user.id, name: user.name,
        message: field(data.message, 600, "메시지", true),
        status: "pending", created: now,
      });
    } else {
      check(["accept", "decline", "cancel"].includes(action), "처리 방법을 확인해 주세요.");
      const offer = post.offers.find((o) => o.id === offerId);
      check(offer && (action === "cancel" ? user.id === offer.sender : owner),
        "제안을 처리할 권한이 없어요.", 403);
      check(offer.status === "pending", "이미 처리한 제안입니다.", 409);
      offer.status = { accept: "accepted", decline: "declined", cancel: "cancelled" }[action];
      if (action === "accept") post.closed = true;
    }
  }
  if (post.closed)
    for (const offer of post.offers)
      if (offer.status === "pending") offer.status = "declined";
}

export function viewPost(post, user, now = Date.now()) {
  const { members, notes, offers, ...fields } = post;
  const joined = members.includes(user?.id);
  return {
    ...fields, joined, count: members.length, closed: closed(post, now),
    notes: joined && post.kind === "club" ? notes : [],
    offers: offers.filter((o) => post.owner === user?.id || o.sender === user?.id),
  };
}
