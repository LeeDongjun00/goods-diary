import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const dir = process.argv[2];
assert(dir, "node scripts/pack-demo.mjs <sample directory>");
const json = (name) => JSON.parse(readFileSync(join(dir, name), "utf8"));
const pack = json("themed.json");
const photos = json("fandom.json");
assert.equal(pack.profile.id, "sample-device");
assert.equal(pack.goods.length, 27);
assert.equal(pack.entries.length, 7);
assert.equal(pack.boards.length, 3);
pack.profile.theme = "oak";
pack.decor = "night";
pack.props = [
  { kind: "plant", row: 0, x: 91 },
  { kind: "books", row: 1, x: 12 },
  { kind: "lamp", row: 1, x: 88 },
  { kind: "frame", row: 2, x: 10 },
];
for (const g of pack.goods) {
  if (g.name === "이브이 블록 키링")
    g.placement = { x: 10, y: 14.4 / 1.39, size: 9 };
  if (g.name === "잠자는 커비 마스코트")
    g.placement = { x: 91, y: 106.4 / 1.39, size: 9 };
  if (g.name === "커비 올스타 S" || (g.category === "피규어" && g.placement))
    g.displaySize = "large";
}
pack.goods.push({
  id: "sample-hachi-capsule",
  name: "스야스야 하치와레",
  category: "가챠",
  series: "치이카와",
  price: 4500,
  date: "2026-12-15",
  note: "파란 이불 그대로 두고 캡슐에 쏙",
  mode: "keep",
  visible: false,
  photo:
    "data:image/webp;base64," +
    readFileSync(join(dir, "gc3.jpg.webp"), "base64"),
  created: Date.parse("2026-12-15T20:18:00+09:00"),
  placement: { x: 50, y: 80.6 / 1.39, size: 10 },
  favorite: false,
});
assert.equal(new Set(pack.goods.map((g) => g.id)).size, 28);
for (const b of pack.boards) {
  assert.equal(b.owner, pack.profile.id);
  for (const p of b.prizes)
    assert(pack.goods.some((g) => g.id === p.id && g.boardId === b.id));
}
assert.equal(Object.keys(photos).length, 20);
for (const photo of [
  ...pack.goods.map((g) => g.photo),
  ...Array.from({ length: 20 }, (_, i) => photos["fd" + i]),
]) {
  assert.match(photo, /^data:image\/webp;base64,UklGR/);
  const bytes = Buffer.from(photo.split(",")[1], "base64");
  assert.equal(bytes.readUInt32LE(4) + 8, bytes.length);
}
const out = fileURLToPath(
  new URL("../android/app/src/debug/assets/demo/", import.meta.url),
);
mkdirSync(out, { recursive: true });
writeFileSync(join(out, "pack.json"), JSON.stringify({ ...pack, photos }));
