export const categories = [
  "피규어",
  "키링",
  "지류",
  "아크릴",
  "패브릭",
  "기타",
];
export const accessLabels = {
  keep: "소장 중",
  sell: "구매 가능",
  trade: "교환 가능",
  both: "구매·교환 가능",
};
export const backdrops = {
  oak: "오크 선반",
  sage: "세이지 벽",
  clay: "피치 벽",
};
export const demoUser = {
  id: "studio",
  name: "오브제 스튜디오",
  roomName: "작은 수집방",
  theme: "oak",
  public: true,
};
const samples = [
  ["우주곰 탐사대 피규어", "피규어", "코스모 베어", 38000, "bear"],
  ["크림 래빗 인형 키링", "키링", "래빗 클럽", 16000, "rabbit"],
  ["별이 내리는 밤 엽서 세트", "지류", "문라이트 스튜디오", 6500, "postcard"],
  ["치즈 고양이 미니 피규어", "피규어", "캣츠 테이블", 22000, "cat"],
  ["오렌지 포피 아크릴 스탠드", "아크릴", "가든 아카이브", 14000, "flower"],
  ["리프 드로잉 캔버스백", "패브릭", "가든 아카이브", 29000, "tote"],
];
export const demoItems = samples.map(
  ([name, category, series, price, asset], i) => ({
    id: "sample-" + asset,
    name,
    category,
    series,
    price,
    photo: "/assets/" + asset + ".jpg",
    date: "2026-" + ["12-10", "12-04", "11-28", "11-19", "10-22", "10-04"][i],
    mode: "keep",
    note: "오브제 스튜디오의 예시 컬렉션입니다.",
    favorite: i === 0 || i === 2,
    placement:
      i < 4
        ? { x: [21, 50, 79, 32][i], y: [33, 33, 33, 73][i], size: 18 }
        : null,
  }),
);
