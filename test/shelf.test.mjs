import test from "node:test";
import assert from "node:assert/strict";
import { anchored, rowAt, scaleOf, snap, vacant } from "../public/shelf.js";

const displaySizes = ["small", "medium", "large"];
const dolls = { category: "인형", displaySize: "large" };

test("인형과 피규어는 크기 선택에 따르고 기존 기록에는 중형을 적용한다", () => {
  for (const [category, expected] of [["인형", [12, 17, 21]], ["피규어", [9, 14, 19]]]) {
    assert.deepEqual(displaySizes.map((displaySize) => scaleOf({ category, displaySize })), expected);
    assert.equal(scaleOf({ category }), expected[1]);
  }
  for (const [category, size] of Object.entries({
    키링: 9, 배지: 6, 뱃지: 6, 포토카드: 10, 지류: 12, 아크릴: 14,
    응원봉: 17, 앨범: 15, 패브릭: 16, 가챠: 10, 기타: 12, 한정판: 12,
  })) {
    for (const displaySize of displaySizes) assert.equal(scaleOf({ category, displaySize }), size);
  }
});

test("객체 속성과 같은 이름의 개인 분류도 정상 크기로 전시한다", () => {
  for (const category of ["constructor", "__proto__", "toString"]) {
    assert.equal(scaleOf({ category }), 12);
    assert.deepEqual(anchored({ category }, 2, 50, 0), anchored({ category: "기타" }, 2, 50, 0));
  }
});

test("2~30단의 모든 칸에서 고정 위치를 다시 읽어도 단과 좌표가 유지된다", () => {
  const items = [
    ...["인형", "피규어"].flatMap((category) =>
      displaySizes.map((displaySize) => ({ category, displaySize }))),
    { category: "배지" }, { category: "키링" }, { category: "가챠" },
    ...["plant", "lamp", "books", "frame", "clock"].map((kind) => ({ kind })),
  ];
  for (let rows = 2; rows <= 30; rows++) {
    assert.equal(rowAt(-100, rows), 0);
    assert.equal(rowAt(150, rows), rows - 1);
    for (const item of items) {
      let last = -1;
      for (let row = 0; row < rows; row++) {
        const placement = anchored(item, rows, 50, row);
        assert.equal(placement.x, 50);
        assert.ok(placement.size >= 5 && placement.size <= 35);
        assert.ok(placement.y > last && placement.y <= 100);
        assert.equal(rowAt(placement.y, rows), row);
        assert.deepEqual(snap({ ...item, placement }, rows), placement);
        last = placement.y;
      }
    }
  }
});

test("선반 경계에서 좌우와 상하를 제한하고 이전 배치의 크기를 다시 계산한다", () => {
  const left = anchored(dolls, 3, -10, -1);
  const right = anchored(dolls, 3, 110, 4);
  assert.equal(left.x, 3 + left.size / 2);
  assert.equal(right.x, 97 - right.size / 2);
  assert.equal(rowAt(left.y, 3), 0);
  assert.equal(rowAt(right.y, 3), 2);
  const keyring = { category: "키링" };
  assert.ok(anchored(keyring, 3, 50, 1).y < anchored(dolls, 3, 50, 1).y);
  for (const [y, row] of [[35, 0], [74, 1]]) {
    const placement = { x: 40, y, size: 18 };
    assert.deepEqual(snap({ ...keyring, placement }, 2), anchored(keyring, 2, 40, row));
  }
});

test("빈자리 검색은 이동 중인 본인과 미전시 품목을 제외하고 소품을 피한다", () => {
  const moving = { ...dolls, placement: anchored(dolls, 4, 50, 2) };
  const hidden = { category: "피규어", placement: null };
  assert.deepEqual(vacant(moving, 4, [moving, hidden], 2, 50), moving.placement);
  const lamp = { kind: "lamp", row: 2, x: 50 };
  const free = vacant(moving, 4, [moving, lamp], 2, 50);
  assert.equal(rowAt(free.y, 4), 2);
  assert.ok(Math.abs(lamp.x - free.x) >= (free.size + scaleOf(lamp)) / 2 + 0.5);
});

test("지정한 선반이 꽉 차면 다음 단을 찾고, 빈 선반이 없으면 null을 돌려준다", () => {
  const full = (row) => [17, 50, 83].map((x) => ({
    ...dolls, placement: anchored(dolls, 3, x, row),
  }));
  const occupied = [...full(0), ...full(1)];
  assert.equal(vacant(dolls, 3, occupied, 0, 50, true), null);
  assert.deepEqual(vacant(dolls, 3, occupied), anchored(dolls, 3, 50, 2));
  assert.deepEqual(vacant(dolls, 3, full(2), 2), anchored(dolls, 3, 50, 0));
  assert.equal(vacant(dolls, 3, [...occupied, ...full(2)]), null);
});
