export const categories = [
  "인형",
  "포토카드",
  "피규어",
  "배지",
  "앨범",
  "응원봉",
  "키링",
  "지류",
  "아크릴",
  "패브릭",
  "가챠",
  "기타",
];
export const displaySizes = ["small", "medium", "large"];
export const roomDecor = ["plain", "sunny", "night", "garden"];
const propKinds = ["plant", "lamp", "clock", "books", "frame"];
export function validProps(props) {
  return Array.isArray(props) && props.length <= 24 && props.every((prop) =>
    prop && Object.keys(prop).length === 3 && propKinds.includes(prop.kind) &&
    Number.isFinite(prop.x) && prop.x >= 0 && prop.x <= 100 &&
    Number.isInteger(prop.row) && prop.row >= 0 && prop.row <= 29);
}
export const accessLabels = {
  keep: "소장 중",
  sell: "구매 가능",
  trade: "교환 가능",
  both: "구매·교환 가능",
};
export const backdrops = {
  milk: "밀크 화이트",
  maple: "내추럴 우드",
  ribbon: "딸기 리본",
  oak: "오크 선반",
  sage: "세이지 벽",
  clay: "피치 벽",
};
export const demoUser = {
  id: "studio",
  name: "오브제 스튜디오",
  roomName: "작은 수집방",
  theme: "oak",
  decor: "plain",
  props: [],
  shelfRows: 2,
  public: true,
};
const samples = [
  ["딸기 리본 토끼 봉제인형", "인형", "래빗 클럽", 32000, "bunny"],
  ["하루 팬미팅 한정 포카", "포토카드", "오로라 · 하루", 12500, "card"],
  ["소다 펭귄 미니 키링", "키링", "포켓 프렌즈", 15000, "penguin"],
  ["리루 스테이지 아크릴 스탠드", "아크릴", "스타라이트 · 리루", 18000, "idol"],
  ["민트냥 랜덤 피규어", "피규어", "포켓 프렌즈", 22000, "mint"],
  ["체리 리본 배지 세트", "배지", "래빗 클럽", 9000, "pin"],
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
    displaySize: "medium",
    note: "오브제 스튜디오의 예시 컬렉션입니다.",
    favorite: i === 0 || i === 2,
    placement:
      i < 6
        ? {
            x: [23, 50, 77, 23, 50, 77][i],
            y: [35, 35, 35, 74, 74, 74][i],
            size: 18,
          }
        : null,
  }),
);
