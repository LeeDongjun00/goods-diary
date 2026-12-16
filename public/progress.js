export const shelfThemes = [
  ["milk", "밀크 화이트"], ["maple", "내추럴 우드"], ["oak", "오크 선반"],
  ["flora", "로즈 가든"], ["luna", "별빛 극장"], ["palace", "골든 팔레스"],
];
export const perItem = 20;
export const perDisplay = 10;
export const perLevel = 100;
export const score = (owned, shown) => owned * perItem + shown * perDisplay;
export const levelFor = xp => 1 + Math.floor(xp / perLevel);
export function canUseShelf(key, xp) {
  const index = shelfThemes.findIndex(([theme]) => key === theme);
  return index < 0 ? ["ribbon","sage","clay"].includes(key)
    : index < 3 || levelFor(xp) >= index + 1;
}
