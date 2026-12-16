import assert from "node:assert/strict";
import test from "node:test";
import { sentExamples, sentView } from "../public/sent-demo.js";
import { neighbors } from "../public/neighbors.js";
import { anchored, snap } from "../public/shelf.js";

test("보낸 신청은 서로 다른 이웃의 실제 전시 굿즈를 가리킨다", () => {
  const rows = sentExamples(Date.now());
  const list = sentView(rows);
  assert.equal(list.length, 5);
  assert.equal(new Set(list.map(r => r.owner)).size, 5);
  assert.equal(list.filter(r => r.status === "pending").length, 2);
  assert.deepEqual(new Set(list.map(r => r.kind)), new Set(["sell", "trade"]));
  for (const r of list) {
    const room = neighbors.find(n => n.user.id === r.owner);
    const item = room.items.find(g => g.id === r.item);
    assert.equal(item.photo, r.demoPhoto);
    assert.equal(item.name, r.goodsName);
    assert.equal(item.mode, r.kind);
    assert.notEqual(r.owner, r.sender);
  }
});

test("이웃 전시룸의 대표 사진, 소품과 굿즈 배치", () => {
  for (const { user, items } of neighbors) {
    assert.ok(items[user.pick]?.photo);
    const positions = [
      ...items.map(g => snap(g, 2)),
      ...user.props.map(p => anchored(p, 2, p.x, p.row)),
    ];
    for (const [i, a] of positions.entries()) {
      for (const b of positions.slice(i+1)) {
        const span=(a.size+b.size)/2;
        assert.ok(Math.abs(a.x-b.x)>=span || Math.abs(a.y-b.y)>=span*1.6, user.name);
      }
    }
  }
});
