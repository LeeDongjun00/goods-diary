import { categories } from "./catalog.js";

export function categoryName(name, custom) {
  if (typeof name !== "string") throw new Error("카테고리 이름을 입력해 주세요.");
  const value = name.normalize("NFKC").trim().replace(/\s+/gu, " ");
  if (!value || value.length > 24 || /[\u0000-\u001f\u007f]/.test(value))
    throw new Error("카테고리는 1~24자로 입력해 주세요.");
  if (custom.length >= 50) throw new Error("내 카테고리는 50개까지 만들 수 있어요.");
  if ([...categories, ...custom, "전체", "최애", "즐겨찾기"].some(
    (item) => item.toLowerCase() === value.toLowerCase()))
    throw new Error("이미 사용 중인 이름이에요.");
  return value;
}
