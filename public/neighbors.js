import { demoItems } from "./catalog.js";

// Local-only rooms contain no account, purchase or request records.
const extras = [
  ["우주 곰 탐사대", "피규어", "문워크", "bear"],
  ["졸고 있는 치즈냥", "피규어", "고양이의 오후", "cat"],
  ["별이 내리는 집 엽서", "지류", "작은 우주", "postcard"],
  ["오렌지 양귀비 스탠드", "아크릴", "플라워 마켓", "flower"],
  ["목도리 토끼 키링", "키링", "포켓 프렌즈", "rabbit"],
  ["나뭇잎 미니백", "패브릭", "그린 데이", "tote"],
  ["체리 헤드폰 고양이", "키링", "나이트 플레이리스트", "headphone-cat"],
].map(([name, category, series, asset]) => ({
  name,
  category,
  series,
  photo: "/assets/" + asset + (asset === "headphone-cat" ? ".png" : ".jpg"),
}));
const catalog = [...demoItems, ...extras];
const rooms = [
  ["luna", "루나", "별을 모으는 밤", "sage", [8, 6, 2, 4, 12]],
  ["momo", "모모", "핑크 리본 클럽", "ribbon", [5, 0, 10, 3, 1, 2]],
  ["sora", "소라", "고양이의 오후", "oak", [7, 12, 4, 9]],
  ["min", "민트", "나의 첫 팬미팅", "ribbon", [1, 3, 5, 8, 0]],
  ["yuzu", "유자", "숲속 작은 상점", "clay", [9, 11, 7, 10, 6, 8]],
  ["day", "하루", "가방 속 친구들", "oak", [2, 12, 10, 0]],
];
export const neighbors = rooms.map(([slug, name, roomName, theme, keys]) => {
  const id = "local-" + slug;
  const items = keys.map((index, i) => {
    const { name, category, series, photo } = catalog[index];
    const top = Math.ceil(keys.length / 2);
    const high = i < top;
    const count = high ? top : keys.length - top;
    const pos = high ? i : i - top;
    const size = count === 2 ? 21 : 17;
    return {
      id: id + "-" + i,
      name,
      category,
      series,
      photo,
      mode: "keep",
      placement: {
        x: 50 + (pos - (count - 1) / 2) * 28,
        y: (high ? 49 : 88) - size * 0.8,
        size,
      },
    };
  });
  return {
    user: { id, name, roomName, theme, public: true, local: true },
    items,
  };
});
