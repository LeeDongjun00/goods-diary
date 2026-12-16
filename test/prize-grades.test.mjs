import test from "node:test";
import assert from "node:assert/strict";
import {
  createBoard,
  viewBoard,
  updateBoard,
  ticketRequests,
} from "../public/lottery.js";
const owner = { id: "host" },
  guest = { id: "guest", name: "손님" };
const items = [3, 2, 5, 1, 6, 4],
  goods = items.map((id) => ({ id, name: "키링" }));
const data = { items, title: "포켓몬", price: 1000 };
const view = (b) => viewBoard(b, guest, "방장", (id) => "photo" + id);
test("A부터 E까지 고정하고 첫 경품을 당첨 뒤에도 대표로 유지", () => {
  const board = createBoard(
    owner,
    { ...data, labels: [" 피카츄 ", "이브이"] },
    goods,
  );
  updateBoard(board, guest, { action: "apply" });
  const ticket = board.tickets[0].id;
  assert.equal(ticketRequests(view(board))[0].topPrize.photo, "photo3");
  updateBoard(board, owner, { action: "accepted", ticket });
  updateBoard(board, guest, { action: "draw", ticket, slot: 6 }, (n) => {
    assert.equal(n, 6);
    return 0;
  });
  const b = view(board);
  assert.deepEqual(
    b.prizes.map((p) => p.grade),
    ["A", "B", "C", "D", "E", ""],
  );
  assert.equal(b.prizes[0].name, "키링");
  const [r] = ticketRequests(b);
  assert.equal(r.topPrize.slot, 6);
  assert.equal(r.message, "6번 · A상 · 피카츄");
});
test("구형 판과 2개 경품, 잘못된 경품 이름", () => {
  const b = createBoard(owner, { ...data, items: [3, 2] }, goods);
  b.prizes.forEach((p) => delete p.label);
  assert.deepEqual(
    view(b).prizes.map((p) => p.grade),
    ["A", "B"],
  );
  for (const labels of [1, ["가".repeat(61)], Array(6).fill("가"), [null]])
    assert.throws(() => createBoard(owner, { ...data, labels }, goods), {
      status: 400,
    });
});
