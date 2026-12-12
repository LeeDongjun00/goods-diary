import { categories, accessLabels, demoUser, demoItems } from "./catalog.js";
import { icon as I } from "./icons.js";

const android = navigator.userAgent.includes("MyGoodsAndroid/1");
const onDevice =
  android && location.origin === "https://appassets.androidplatform.net";
const localHome = "https://appassets.androidplatform.net/";
const onlineHome = "http://127.0.0.1:3218/";

const $ = (s) => document.querySelector(s);
const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const money = (n) => Number(n).toLocaleString("ko-KR");
const dotted = (s) => s.replaceAll("-", ".");
const btn = (text, act, classes = "btn", ico = "", attrs = "") =>
  `<button type="button" class="${classes}" data-act="${act}" ${attrs}>${ico ? I(ico, 17) : ""}${text}</button>`;
const ib = (label, act, ico, attrs = "") =>
  btn(
    "",
    act,
    "icon-btn",
    ico,
    `title="${label}" aria-label="${label}" ${attrs}`,
  );
const pick = (label, options, value, attrs = "") =>
  `<span class="pick"><select aria-label="${label}" ${attrs}>${options.map(([v, t]) => `<option value="${esc(v)}" ${v === value ? "selected" : ""}>${esc(t)}</option>`).join("")}</select>${I("down", 13)}</span>`;
const empty = (icon, title, detail, action = "") =>
  `<div class="empty">${I(icon, 32)}<h3>${title}</h3><p>${detail}</p>${action}</div>`;
const navs = [
  ["home", "stack", "컬렉션"],
  ["room", "room", "내 전시룸"],
  ["ledger", "wallet", "가계부"],
  ["explore", "globe", "구경하기"],
  ["requests", "inbox", "신청함"],
];
const statusNames = {
  pending: "대기 중",
  accepted: "수락됨",
  declined: "거절됨",
  cancelled: "취소됨",
};
const s = {
  user: null,
  items: [],
  entries: [],
  requests: [],
  rooms: [],
  visit: null,
  page: "home",
  filter: "전체",
  query: "",
  sort: "new",
  view: localStorage.getItem("goods-view") === "grid" ? "grid" : "list",
  series: "",
  month: "all",
  group: "category",
  inbox: "received",
  draft: null,
  selected: null,
};
let nextAfterAuth = null,
  sequence = 0,
  timer,
  photoDraft = null,
  publicItem = false;
const me = () => s.user || demoUser;
const activeItems = () => (s.page === "visit" ? s.visit?.items || [] : s.items);
const counts = () =>
  s.requests.filter((r) => r.owner === s.user?.id && r.status === "pending")
    .length;
async function api(path, method = "GET", data) {
  if (onDevice) {
    const { deviceApi } = await import("./device.js");
    return deviceApi(path, method, data);
  }
  const r = await fetch("/api/" + path, {
    method,
    headers: data ? { "Content-Type": "application/json" } : {},
    body: data ? JSON.stringify(data) : undefined,
  });
  const b = await r.json();
  if (!r.ok) throw new Error(b.error || "요청을 처리할 수 없습니다.");
  return b;
}
async function personal() {
  await loadWallpapers();
  if (!s.user) {
    s.items = demoItems;
    s.entries = [];
    s.requests = [];
    return;
  }
  const [ledger, requests] = await Promise.all([
    api("ledger"),
    api("requests"),
  ]);
  s.items = ledger.items;
  s.entries = ledger.entries;
  s.requests = requests;
}
function toast(message) {
  $("#toast").textContent = message;
  $("#toast").classList.add("show");
  clearTimeout(timer);
  timer = setTimeout(() => $("#toast").classList.remove("show"), 3200);
}
const close = () => $("#dialog").close();
function modal(title, html) {
  const d = $("#dialog");
  d.innerHTML = `<div class="modal-head"><h2 id="dialog-title">${esc(title)}</h2>${ib("닫기", "close", "x")}</div><div class="modal-body">${html}</div>`;
  if (!d.open) d.showModal();
  d.scrollTop = 0;
}
function authNeeded(fn) {
  if (s.user) return fn();
  nextAfterAuth = fn;
  authForm(true);
}
function go(page) {
  if (location.hash.slice(1) === page) route();
  else location.hash = page;
}
async function route() {
  const seq = ++sequence;
  const [page, id] = location.hash.slice(1).split("/");
  s.page =
    page === "visit" && id
      ? "visit"
      : navs.some((n) => n[0] === page)
        ? page
        : "home";
  s.draft = null;
  s.selected = null;
  if ($("#dialog").open) close();
  try {
    if (s.page === "explore") {
      const rooms = await api("rooms");
      if (seq !== sequence) return;
      s.rooms = rooms;
    }
    if (s.page === "visit") {
      const r =
        id === "studio"
          ? { user: demoUser, items: demoItems }
          : await api("rooms/" + encodeURIComponent(id));
      if (seq !== sequence) return;
      s.visit = r;
    }
    if (s.page === "requests" && s.user) {
      const rs = await api("requests");
      if (seq !== sequence) return;
      s.requests = rs;
    }
    render();
    window.scrollTo(0, 0);
  } catch (e) {
    if (seq === sequence) {
      chrome();
      $("#content").innerHTML = empty(
        "room",
        esc(e.message),
        "공개된 전시룸 목록을 확인해 주세요.",
        btn("전시룸 둘러보기", "explore"),
      );
    }
  }
}
const label = () => navs.find((n) => n[0] === s.page)?.[2] || "공개 전시룸";

const palettes = [
  ["berry", "딸기 밀크", "#d53568"],
  ["lilac", "라일락", "#8153cd"],
  ["sky", "소다 블루", "#2869c7"],
  ["mint", "민트 크림", "#148572"],
  ["peach", "살구 젤리", "#ce5938"],
];
function setPalette(key) {
  const palette = palettes.find(([id]) => id === key) || palettes[0];
  document.documentElement.dataset.palette = palette[0];
  document.documentElement.style.setProperty("--accent", palette[2]);
}
setPalette(localStorage.getItem("goods-palette"));
function paletteDialog() {
  modal(
    "나의 최애 컬러",
    `<p class="form-intro">버튼과 하트에 사용할 색을 골라 보세요.</p>
    <div class="swatches">${palettes.map(([key, name, color]) => `<button type="button" data-act="color" data-val="${key}" aria-pressed="${document.documentElement.dataset.palette === key}"><span style="background:${color}">${I("heart", 23)}</span>${name}${key === document.documentElement.dataset.palette ? I("check", 19) : ""}</button>`).join("")}</div>`,
  );
}
function chrome() {
  const active = s.page === "visit" ? "explore" : s.page;
  const links = navs
    .map(
      ([p, i, n]) =>
        `<a class="nav-link ${active === p ? "active" : ""}" href="#${p}" ${active === p ? 'aria-current="page"' : ""}>${I(i, 20)}<span>${n}</span>${p === "requests" && counts() ? `<b>${counts()}</b>` : ""}</a>`,
    )
    .join("");
  const brand = `<a href="#home" class="brand"><img src="/assets/mascot.jpg" alt=""><span>오브제룸</span></a>`;
  const switcher = onDevice
    ? ib("온라인 연결", "connect", "globe")
    : android
      ? `<a href="${localHome}" class="icon-btn" aria-label="기기 보관함">${I("box", 19)}</a>`
      : "";
  $("#mobile-nav").innerHTML = links;
  $("#top").innerHTML =
    `<div class="top-inner">${brand}<nav aria-label="주 메뉴">${links}</nav><div class="utilities">${switcher}${ib("배경 꾸미기", "custom-page", "image")}${ib("최애 컬러 변경", "palette", "palette")}${ib("신청 알림", "requests", "bell", counts() ? "data-dot" : "")}${btn(s.user ? `<span>${esc(s.user.name)}</span>` : "로그인", "profile", "account", "user", 'aria-label="내 계정 및 전시룸 설정"')}</div></div>`;
}
function head(title, desc, action = "") {
  return `<div class="page-head"><div><h1>${esc(title)}</h1><p>${esc(desc)}</p></div>${action}</div>`;
}
function stats(rows) {
  return `<div class="stats">${rows.map(([i, l, v, unit, color]) => `<div class="stat"><span class="stat-icon ${color}">${I(i, 21)}</span><div><small>${l}</small><strong>${v}<em>${unit}</em></strong></div></div>`).join("")}</div>`;
}
function home() {
  const items = s.items;
  const favorites = items.filter((g) => g.favorite);
  const badge = s.user ? "" : '<span class="sample-tag">예시 컬렉션</span>';
  const favRail =
    favorites.length && s.user
      ? `<section class="picks" aria-label="최애 바로가기"><button data-act="filter" data-val="즐겨찾기" class="pick-title">${I("heart", 17)} 최애 픽 ${I("right", 13)}</button><div>${favorites.map((g) => `<button data-act="detail" data-id="${g.id}" aria-label="${esc(g.name)}"><img src="${g.photo}" alt="" loading="lazy"><span>${esc(g.name)}</span></button>`).join("")}</div></section>`
      : "";
  return `<section class="hero">
   <div class="wall"></div>${ib("배경 꾸미기", "custom-home", "image")}<div class="hero-copy">
     <h1>${esc(s.user?.roomName || "나의 작은 수집방")}</h1>
     <div class="totals"><button data-act="reset">소장 굿즈 <b>${items.length}</b></button><i></i><button data-act="filter" data-val="즐겨찾기">${I("heart", 15)} 최애 <b>${favorites.length}</b></button></div>
     ${btn("전시룸 열기 " + I("arrow", 16), "room", "hero-button", "room")}
   </div>
 </section>${favRail}
 <section class="collection"><div class="section-head"><h2>내 굿즈 <b>${items.length}</b>${badge}</h2><div class="heading-tools">${items.length ? `<label class="search">${I("search", 18)}<input type="search" id="search" aria-label="굿즈 검색" placeholder="이름, 작품, 멤버 검색" value="${esc(s.query)}"></label>` : ""}${btn("굿즈 등록", "add", "btn primary", "plus")}</div></div>
 ${items.length ? filters() : ""}
 <div id="goods-results">${results()}</div></section>
 ${!s.user ? `<div class="sample-note">예시 컬렉션을 보고 있어요. ${btn("내 컬렉션 시작하기", "add", "text-btn")}</div>` : ""}`;
}
function filters() {
  const filters = [
    "전체",
    "즐겨찾기",
    ...categories.filter((c) => s.items.some((g) => g.category === c)),
  ];
  const series = [
    ...new Set(s.items.map((g) => g.series).filter(Boolean)),
  ].sort((a, b) => a.localeCompare(b, "ko"));
  return `<div class="tools"><div class="tabs" aria-label="굿즈 분류">${filters.map((c) => btn(c === "즐겨찾기" ? "최애" : esc(c), "filter", s.filter === c ? "chip selected" : "chip", c === "즐겨찾기" ? "heart" : "", `data-val="${c}" aria-pressed="${s.filter === c}"`)).join("")}</div>
 <div class="sort-tools">${series.length ? pick("작품·멤버", [["", "작품·멤버 전체"], ...series.map((v) => [v, v])], s.series, 'id="series"') : ""}
 ${pick(
   "정렬",
   [
     ["new", "최신순"],
     ["old", "오래된순"],
     ["price", "높은 가격순"],
     ["name", "이름순"],
   ],
   s.sort,
   'id="sort"',
 )}
 <div class="view-switch">${ib("리스트 보기", "list", "list", `aria-pressed="${s.view === "list"}"`)}${ib("격자 보기", "grid", "grid", `aria-pressed="${s.view === "grid"}"`)}</div></div></div>`;
}
function starter() {
  return `<section class="starter"><h3>어떤 굿즈부터 기록할까요?</h3><p>종류를 고르면 바로 사진을 등록할 수 있어요.</p>
 <div class="starter-grid">${demoItems.map((g) => `<button class="starter-card" data-act="start-category" data-val="${g.category}"><div><img src="${g.photo}" alt=""><span>${I("plus", 16)}</span></div><b>${g.category}</b></button>`).join("")}</div></section>`;
}
function results() {
  if (!s.items.length) return starter();
  const q = s.query.trim().toLocaleLowerCase();
  const list = s.items.filter(
    (g) =>
      (s.filter === "전체" ||
        g.category === s.filter ||
        (s.filter === "즐겨찾기" && g.favorite)) &&
      (!s.series || s.series === g.series) &&
      (g.name + " " + g.series).toLocaleLowerCase().includes(q),
  );
  list.sort((a, b) =>
    s.sort === "price"
      ? b.price - a.price
      : s.sort === "old"
        ? a.date.localeCompare(b.date)
        : s.sort === "name"
          ? a.name.localeCompare(b.name, "ko")
          : b.date.localeCompare(a.date),
  );
  if (!list.length)
    return empty(
      s.filter === "즐겨찾기" ? "heart" : "search",
      s.filter === "즐겨찾기"
        ? "표시할 최애가 없어요"
        : "찾으시는 굿즈가 없어요",
      s.filter === "즐겨찾기"
        ? "굿즈에 하트를 누르면 홈에 최애 픽이 생겨요."
        : "검색어나 분류를 바꿔 보세요.",
      btn("전체 굿즈 보기", "reset"),
    );
  return `<div class="${s.view === "grid" ? "goods-grid" : "goods-list"}">${list
    .map(
      (
        g,
      ) => `<article class="goods"><button class="item-main" data-act="detail" data-id="${g.id}">
 <img loading="lazy" src="${g.photo}" alt=""><span class="item-info"><span class="item-tags"><span class="badge cat${categories.indexOf(g.category)}">${esc(g.category)}</span>${g.placement ? `<span class="display-tag">${I("room", 12)} 전시 중</span>` : ""}${g.mode !== "keep" ? `<span class="badge cat2">${accessLabels[g.mode]}</span>` : ""}</span>
 <strong>${esc(g.name)}</strong>${g.series ? `<small>${esc(g.series)}</small>` : ""}</span>
 <span class="item-numbers"><strong>${money(g.price)}원</strong><small>${dotted(g.date)}</small></span></button>
 ${ib("최애 " + (g.favorite ? "해제" : "추가"), "favorite", "heart", `data-id="${g.id}" aria-pressed="${g.favorite}"`)}</article>`,
    )
    .join("")}</div>`;
}
const defaults = {
  home: { theme: "banner-08" },
  page: { theme: "plain", opacity: 25 },
  room: { theme: "ribbon" },
};
const themes = {
  home: [
    ["banner-01", "01 귤 고양이"],
    ["banner-02", "02 물범과 오리"],
    ["banner-03", "03 핑크 바이닐"],
    ["banner-04", "04 카피바라"],
    ["banner-05", "05 빵집 코기"],
    ["banner-06", "06 우주 토끼"],
    ["banner-07", "07 레트로 게임"],
    ["banner-08", "08 헤드폰 냥이"],
    ["banner-09", "09 여름 축제"],
    ["banner-10", "10 포카 바인더"],
    ["pouch", "딸기 파우치"],
    ["cabinet", "노을 진열장"],
    ["ribbon", "리본 조명"],
    ["sky", "소다 체크"],
  ],
  page: [
    ["plain", "밀크"],
    ["check", "체크"],
    ["dots", "도트"],
    ["sky", "소다 체크"],
  ],
  room: [
    ["ribbon", "딸기 리본"],
    ["oak", "오크 선반"],
    ["sage", "세이지"],
    ["clay", "피치"],
  ],
};
const names = { home: "홈 배너", page: "앱 배경", room: "전시룸" };
let cache = {},
  account,
  draft,
  area;
const wallDB = new Promise((resolve, reject) => {
  const req = indexedDB.open("goods-wallpapers", 1);
  req.onupgradeneeded = () => req.result.createObjectStore("choices");
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});
async function stored(key, value) {
  const db = await wallDB;
  return new Promise((resolve, reject) => {
    const tx = db.transaction("choices", value ? "readwrite" : "readonly");
    const store = tx.objectStore("choices");
    const req = value ? store.put(value, key) : store.get(key);
    tx.oncomplete = () => resolve(req.result);
    tx.onabort = () => reject(tx.error);
  });
}
async function loadWallpapers() {
  const key = s.user?.id || "guest";
  if (account === key) return;
  account = key;
  cache = {};
  try {
    const data = await stored(key);
    if (account === key) cache = data || {};
  } catch {
    toast("저장한 배경을 열 수 없어 기본 배경을 적용했어요.");
  }
}
function choiceFor(target) {
  const saved = cache[target];
  if (target === "room" && s.user && saved?.theme !== "photo")
    return { theme: s.user.theme };
  return saved || defaults[target];
}
function wallClass(theme) {
  return "wall " + (theme.startsWith("banner-") ? "banner " : "") + theme;
}
function paintWall(el, value) {
  el.className = wallClass(value.theme);
  el.replaceChildren();
  if (value.theme === "photo" && value.src) {
    const image = new Image();
    image.alt = "";
    image.src = value.src;
    image.draggable = false;
    image.style.objectPosition = `${value.x}% ${value.y}%`;
    image.style.transformOrigin = image.style.objectPosition;
    image.style.transform = `scale(${value.zoom / 100})`;
    image.style.opacity = (value.opacity ?? 100) / 100;
    el.append(image);
  }
}
function decorate() {
  paintWall($("#page-wall"), choiceFor("page"));
  if (s.page === "home") {
    const hero = choiceFor("home");
    paintWall($(".hero .wall"), hero);
    $(".hero").classList.toggle(
      "contrast",
      !hero.theme.startsWith("banner-") && !["pouch", "sky"].includes(hero.theme),
    );
  }
  if (s.page === "room") {
    paintWall($("#stage .wall"), choiceFor("room"));
  }
}
function wallChoices(target) {
  const presets = themes[target].map(([key, name]) => {
    const badge = target === "home" && key === defaults.home.theme
      ? '<em class="default-badge">기본</em>'
      : "";
    return `<button type="button" data-act="preset" data-val="${key}"><span class="${wallClass(key)}">${badge}</span>${name}</button>`;
  });
  if (target === "home")
    presets.push(`<button type="button" data-act="choose-wall" data-val="photo"><span class="wall upload-tile">${I("camera", 22)}</span>내 사진 선택</button>`);
  return presets.join("");
}
function showStyle(target) {
  area = target;
  const previous = choiceFor(target);
  draft = { ...previous };

  modal(
    "내 취향으로 꾸미기",
    `<div class="style-tabs" role="group" aria-label="꾸밀 영역">${Object.entries(
      names,
    )
      .map(([k, n]) =>
        btn(
          n,
          "style-tab",
          "chip" + (area === k ? " selected" : ""),
          "",
          `data-val="${k}" aria-pressed="${area === k}"`,
        ),
      )
      .join("")}</div>
 <section class="wall-form${target === "home" ? " banner-form" : ""}">
 <div class="wall-preview ${target}"><div class="wall"></div>${target === "home" ? `<b>${esc(s.user?.roomName || "나의 작은 수집방")}</b>` : target === "page" ? "<b>내 굿즈</b>" : ""}</div>
 <div class="wall-choices">${wallChoices(target)}</div>
 <div class="wall-upload">${target === "home" ? '<strong aria-live="polite"></strong>' : btn("내 사진 선택", "choose-wall", "btn", "camera")}<input hidden type="file" id="wall-file" accept="image/*">${btn("기본값 복원", "default-wall", "text-btn")}</div>
 <div class="adjust" hidden>${[["zoom", "확대", 100, 260], ["x", "좌우 위치", 0, 100], ["y", "상하 위치", 0, 100], ...(target === "page" ? [["opacity", "선명도", 10, 70]] : [])].map(([key, name, min, max]) => `<label>${name}<input type="range" data-adjust="${key}" min="${min}" max="${max}"><output></output></label>`).join("")}</div>
 <p class="hint">${target === "room" && !onDevice && s.user ? "기본 테마는 공개한 방에도 적용돼요. 내 사진은 이 기기에서만 보여요." : "선택한 배경 사진은 이 기기에만 저장돼요."}</p>
 <p class="form-error" role="alert"></p>${btn("배경 적용", "save-wall", "btn primary wide", "check")}</section>`,
  );
  if (target === "home" && $(".hero"))
    $(".wall-preview").style.aspectRatio =
      $(".hero").offsetWidth / $(".hero").offsetHeight;
  if (target === "page")
    $(".wall-preview").style.aspectRatio =
      window.innerWidth / window.innerHeight;
  refreshPreview();
}
function refreshPreview() {
  paintWall($(".wall-preview .wall"), draft);
  if (area === "home")
    $(".wall-upload strong").textContent =
      themes.home.find(([key]) => key === draft.theme)?.[1] || "내 사진";
  document
    .querySelectorAll(".wall-choices button")
    .forEach((b) =>
      b.setAttribute("aria-pressed", b.dataset.val === draft.theme),
    );
  $(".adjust").hidden = draft.theme !== "photo";
  if (draft.theme === "photo")
    document.querySelectorAll("[data-adjust]").forEach((input) => {
      input.value = draft[input.dataset.adjust];
      input.nextElementSibling.textContent = input.value + "%";
    });
}
async function pickWallpaper(file) {
  if (!file) return;
  const form = $(".wall-form"),
    save = form.querySelector('[data-act="save-wall"]');
  save.disabled = true;
  const src = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = src;
    await image.decode();
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 2400 / Math.max(image.width, image.height));
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    if (!form.isConnected) return;
    draft = {
      theme: "photo",
      src: canvas.toDataURL("image/jpeg", 0.88),
      x: 50,
      y: 50,
      zoom: 100,
      opacity: area === "page" ? 35 : 100,
    };

    form.querySelector(".form-error").textContent = "";
    refreshPreview();
  } catch {
    form.querySelector(".form-error").textContent =
      "사진을 열지 못했어요. 다른 사진을 골라 주세요.";
  } finally {
    URL.revokeObjectURL(src);
    save.disabled = false;
  }
}
async function saveWall() {
  const target = area,
    value = { ...draft },
    key = account;
  const previous = cache;
  const next = { ...cache, [target]: value };
  try {
    await stored(key, next);
    if (target === "room" && s.user && value.theme !== "photo") {
      try {
        s.user = await api("profile", "PATCH", {
          ...s.user,
          theme: value.theme,
        });
      } catch (error) {
        await stored(key, previous);
        throw error;
      }
    }
    if (key !== account) return;
    cache = next;
    close();
    render();
    toast("선택한 배경을 적용했어요.");
  } catch (error) {
    if ($(".wall-form .form-error"))
      $(".wall-form .form-error").textContent =
        error.name === "QuotaExceededError"
          ? "기기에 저장할 공간이 부족해요."
          : error.message;
  }
}
document.addEventListener("change", (e) => {
  if (e.target.id === "wall-file") {
    pickWallpaper(e.target.files[0]);
    e.target.value = "";
  }
});
document.addEventListener("input", (e) => {
  const key = e.target.dataset.adjust;
  if (!key) return;
  draft[key] = +e.target.value;
  e.target.nextElementSibling.textContent = e.target.value + "%";
  const img = $(".wall-preview img");
  img.style.objectPosition = `${draft.x}% ${draft.y}%`;
  img.style.transformOrigin = img.style.objectPosition;
  img.style.transform = `scale(${draft.zoom / 100})`;
  img.style.opacity = draft.opacity / 100;
});
function art(g) {
  const p = g.placement;
  return `<button class="art ${s.selected === g.id ? "chosen" : ""}" data-act="${s.draft ? "select-art" : "detail"}" data-id="${g.id}" aria-label="${esc(g.name)}" style="left:${p.x}%;top:${p.y}%;width:${p.size}%"><img src="${g.photo}" alt="" draggable="false"></button>`;
}
function room() {
  const visit = s.page === "visit",
    u = visit ? s.visit.user : me(),
    items = s.draft || activeItems(),
    shown = items.filter((g) => g.placement);
  const action = visit
    ? btn("전시룸 목록", "explore", "btn", "globe")
    : s.draft
      ? btn("배치 저장", "save-layout", "btn primary", "check")
      : btn("배치 편집", "edit-room", "btn primary", "edit");
  const controls = s.draft
    ? `<div class="editor-tools"><span>${s.selected ? "선택한 굿즈 크기" : "굿즈를 선택하고 끌어 배치하세요."}</span>${s.selected ? `<input type="range" aria-label="굿즈 크기" id="art-size" min="10" max="35" value="${s.draft.find((g) => g.id === s.selected).placement.size}">${btn("전시 해제", "remove-art", "btn small")}` : ""}${btn("편집 취소", "cancel-layout", "text-btn")}</div>`
    : "";
  return (
    head(
      u.roomName,
      visit
        ? u.name + " 컬렉터의 공개 전시룸"
        : "내가 모은 굿즈를 원하는 자리에 전시해요.",
      visit
        ? action
        : `<div class="room-actions">${s.draft ? btn("자동 정렬", "arrange", "btn", "grid") : btn("배경 꾸미기", "custom-room", "btn", "image")}${action}</div>`,
    ) +
    `<section class="display-wrap"><div class="display-bar"><span>${I("room", 17)} 전시 중 ${shown.length}개</span><span>${I(u.public ? "globe" : "lock", 14)} ${u.public ? "공개" : "비공개"}</span></div><div class="stage ${u.theme} ${s.draft ? "editing" : ""}" id="stage">${visit ? "" : '<div class="wall"></div>'}${shown.map(art).join("")}${shown.length ? "" : visit ? '<span class="stage-empty">아직 전시한 굿즈가 없어요.</span>' : s.draft ? '<span class="stage-empty">아래에서 굿즈를 골라 주세요.</span>' : items.length ? btn("첫 굿즈 배치하기", "edit-room", "btn stage-empty", "plus") : btn("전시할 굿즈 등록", "add", "btn stage-empty", "plus")}</div>${controls}</section>
 <div class="section-head"><h2>${s.draft ? "배치할 굿즈" : "소장 굿즈"} <b>${items.length}</b></h2>${!visit && !s.draft ? btn("전시룸 설정", "profile", "btn small", "settings") : ""}${u.public && !s.draft ? btn("링크 복사", "share", "btn small", "share", `data-id="${u.id}"`) : ""}</div>
 <div class="tray">${items.map((g) => `<button data-act="${s.draft ? "place" : "detail"}" data-id="${g.id}" class="tray-card"><img src="${g.photo}" alt=""><span><b>${esc(g.name)}</b><small>${s.draft ? (g.placement ? "전시 중" : "배치하기") : accessLabels[g.mode]}</small></span></button>`).join("")}</div>${items.length ? "" : empty("box", "아직 등록된 굿즈가 없어요", visit ? "컬렉터가 굿즈를 추가하면 여기에 표시돼요." : "컬렉션에 굿즈를 먼저 등록해 주세요.", visit ? "" : btn("굿즈 등록", "add"))}`
  );
}
const colors = [
  "var(--accent)",
  "#9874dc",
  "#efac55",
  "#53baa9",
  "#659ce3",
  "#ef809b",
  "#e47747",
  "#676395",
];

function ledgerRow(record) {
  const { id, name, date, category, price, kind, photo } = record;
  const income = kind === "income";
  const action = photo ? "detail" : income ? "edit-entry" : "collect-entry";
  const marker = photo
    ? `<img src="${photo}" alt="">`
    : `<i class="ledger-symbol">${I(income ? "wallet" : "book", 21)}</i>`;
  const status = income ? "수입" : photo ? "소장 중" : "컬렉션 등록";
  return `<div class="record ${income ? "income" : ""}">
    <button type="button" class="record-body" data-act="${action}" data-id="${id}">
      ${marker}<span class="record-label"><b>${esc(name)}</b><small>${dotted(date)} · ${esc(category)}</small></span>
      <span class="record-amount"><strong>${income ? "+" : ""}${money(price)}원</strong>
      <small class="${!photo && !income ? "collect-link" : ""}">${status}${!photo && !income ? I("right", 12) : ""}</small></span>
    </button>
    ${!photo && !income ? ib("구매 기록 수정", "edit-entry", "edit", `data-id="${id}"`) : I("right", 16)}
  </div>`;
}
function newEntryKey() {
  // Non-HTTPS LAN previews support getRandomValues but not randomUUID.
  if (crypto.randomUUID) return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(18)), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
}
function entryForm(record = null, defaults = {}) {
  const kind = record?.kind || defaults.kind || "expense";
  const date =
    record?.date ||
    defaults.date ||
    (s.month === "all" || today().startsWith(s.month)
      ? today()
      : s.month + "-01");
  const suggestions = [
    ...new Set([...s.items, ...s.entries].map((g) => g.series).filter(Boolean)),
  ];
  const keys = [
    "1",
    "2",
    "3",
    "⌫",
    "4",
    "5",
    "6",
    "±",
    "7",
    "8",
    "9",
    "C",
    "00",
    "0",
    "000",
    "완료",
  ];
  const keyLabels = {
    "⌫": "한 자리 지우기",
    "±": "수입과 지출 전환",
    C: "금액 초기화",
    완료: "금액 입력 완료",
  };
  modal(
    record ? "내역 수정" : "가계부 등록",
    `<form id="entry-form" data-id="${record?.id || ""}" data-key="${record?.id || newEntryKey()}" data-kind="${kind}">
    <div class="entry-amount">
      <div class="kind-tabs" role="group" aria-label="내역 종류">
       ${[
         ["income", "수입"],
         ["expense", "지출"],
       ]
         .map(([value, label]) =>
           btn(
             label,
             "entry-kind",
             "kind",
             "",
             "data-val=" + value + ` aria-pressed="${kind === value}"`,
           ),
         )
         .join("")}
      </div>
      <label class="amount-field"><span>금액</span><input name="price" aria-label="금액" type="text" inputmode="none" autocomplete="off" placeholder="0" value="${record ? money(record.price) : ""}" required><b>원</b></label>
      <div class="amount-pad">${keys.map((k) => btn(k, "pad", "pad-key", "", "data-val=" + k + ` aria-label="${keyLabels[k] || k}"`)).join("")}</div>
    </div>
    <div class="entry-info">
      <div class="form-cols"><label>날짜<input name="date" type="date" value="${date}" required></label>
       <label>분류${pick(
         "분류",
         categories.map((c) => [c, c]),
         record?.category || defaults.category || "기타",
         'name="category"',
       )}</label></div>
      <label>내용<input name="name" maxlength="80" required value="${esc(record?.name)}" placeholder="${kind === "expense" ? "예) 콘서트 한정 포토카드" : "예) 키링 판매금"}"></label>
      <label>작품 · 그룹 · 멤버<input name="series" list="entry-series" maxlength="80" value="${esc(record?.series ?? defaults.series)}" placeholder="선택 입력"><datalist id="entry-series">${suggestions.map((x) => `<option value="${esc(x)}"></option>`).join("")}</datalist></label>
      <label>메모<textarea name="note" rows="2" maxlength="2000" placeholder="구매처나 기억할 내용">${esc(record?.note)}</textarea></label>
      <p class="entry-hint">${kind === "expense" ? "사진은 나중에 구매 내역에서 추가할 수 있어요." : "판매금과 환불금은 수입 내역에 모아 볼 수 있어요."}</p>
    </div>
    <div class="entry-footer"><p class="form-error" role="alert"></p><div class="actions">
      <button class="btn primary" type="submit">저장</button>
      ${record ? btn("삭제", "delete-entry", "btn danger", "", `data-id="${record.id}"`) : '<button class="btn" name="next" value="yes" type="submit">저장 후 계속</button>'}
    </div></div></form>`,
  );
  const form = $("#entry-form");
  form.elements.price.addEventListener("input", () => {
    const raw = form.elements.price.value.replace(/\D/g, "").slice(0, 10);
    form.elements.price.value = raw ? money(raw) : "";
  });
  form.addEventListener("focusin", (e) => {
    if (e.target === form.elements.price) form.classList.remove("pad-folded");
    else if (e.target.closest(".entry-info")) form.classList.add("pad-folded");
  });
  form.elements.price.addEventListener("click", () =>
    form.classList.remove("pad-folded"),
  );
  form.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target === form.elements.price) {
      e.preventDefault();
      form.elements.name.focus();
    }
  });
}
function setKind(value) {
  const form = $("#entry-form");
  form.dataset.kind = value;
  for (const tab of form.querySelectorAll(".kind"))
    tab.setAttribute("aria-pressed", tab.dataset.val === value);
  form.elements.name.placeholder =
    value === "expense" ? "예) 콘서트 한정 포토카드" : "예) 키링 판매금";
  form.querySelector(".entry-hint").textContent =
    value === "expense"
      ? "사진은 나중에 구매 내역에서 추가할 수 있어요."
      : "판매금과 환불금은 수입 내역에 모아 볼 수 있어요.";
}
function enterAmount(key) {
  const form = $("#entry-form"),
    input = form.elements.price;
  if (key === "완료") {
    form.elements.name.focus();
    return;
  }
  if (key === "±") {
    setKind(form.dataset.kind === "income" ? "expense" : "income");
    return;
  }
  let raw = input.value.replaceAll(",", "");
  if (key === "C") raw = "";
  else if (key === "⌫") raw = raw.slice(0, -1);
  else if (raw.length + key.length <= 10) raw += key;
  input.value = raw ? money(raw) : "";
  form.querySelector(".form-error").textContent = "";
}
async function saveEntry(form, values, again) {
  const price = Number(values.price.replaceAll(",", ""));
  if (!Number.isSafeInteger(price) || price < 0 || price > 9999999999)
    throw new Error("금액을 확인해 주세요.");
  if (!values.name.trim()) throw new Error("내역의 내용을 입력해 주세요.");
  const { id, key, kind } = form.dataset;
  const data = {
    ...values,
    name: values.name.trim(),
    series: values.series.trim(),
    price,
    kind,
    id: key,
  };
  await api(id ? "entries/" + id : "entries", id ? "PUT" : "POST", data);
  await personal();
  if (s.month !== "all") s.month = values.date.slice(0, 7);
  if (!form.isConnected || s.page !== "ledger" || !$("#dialog").open) {
    render();
    return;
  }
  render();
  if (again) {
    entryForm(null, data);
    $("#dialog-title").textContent = "저장 완료 · 다음 내역";
  } else {
    close();
    toast(
      id
        ? "내역을 수정했어요."
        : kind === "expense"
          ? "구매 내역에 저장했어요."
          : "수입 내역에 저장했어요.",
    );
  }
}
function ledger() {
  const records = [...s.entries, ...s.items];
  const months = [...new Set(records.map((g) => g.date.slice(0, 7)))]
    .sort()
    .reverse();
  if (s.month !== "all" && !months.includes(s.month)) s.month = "all";
  const period = records
    .filter((g) => s.month === "all" || g.date.startsWith(s.month))
    .sort((a, b) => b.date.localeCompare(a.date));
  const gs = period.filter((g) => g.kind !== "income");
  const incoming = period.filter((g) => g.kind === "income");
  const income = incoming.reduce((sum, g) => sum + g.price, 0);
  const total = gs.reduce((a, g) => a + g.price, 0),
    groups = new Map();
  for (const g of gs) {
    const key = g[s.group] || "시리즈 미지정";
    groups.set(key, (groups.get(key) || 0) + g.price);
  }
  const rows = [...groups].sort((a, b) => b[1] - a[1]);
  let acc = 0;
  const stops = rows.map(([, n], i) => {
    const start = acc;
    acc += total ? (n / total) * 100 : 0;
    return `${colors[i % colors.length]} ${start}% ${acc}%`;
  });
  return (
    head(
      "굿즈 가계부",
      "수입과 지출을 기록하고 구매 내역에서 굿즈를 등록해요.",
      '<div class="ledger-actions">' +
        pick(
          "조회 기간",
          [
            ["all", "전체 기간"],
            ...months.map((m) => [m, m.replace("-", "년 ") + "월"]),
          ],
          s.month,
          'id="month"',
        ) +
        ib("가계부 내역 등록", "new-entry", "plus") +
        "</div>",
    ) +
    stats([
      ["wallet", "구매 합계", money(total), "원", "peach"],
      ["box", "수입 합계", money(income), "원", "sage"],
      ["tag", "순지출", money(total - income), "원", "rose"],
    ]) +
    `<div class="panel"><div class="section-head"><h2>지출 분포</h2>${pick(
      "분석 기준",
      [
        ["category", "카테고리별"],
        ["series", "작품·멤버별"],
      ],
      s.group,
      'id="group"',
    )}</div>${rows.length ? `<div class="breakdown"><div class="donut" style="background:${total ? "conic-gradient(" + stops.join(",") + ")" : "#e5e4db"}"><span><small>총 지출</small><b>${money(total)}원</b></span></div><div class="legend">${rows.map(([k, n], i) => `<div><i style="background:${colors[i % colors.length]}"></i><b>${esc(k)}</b><small>${total ? Math.round((n / total) * 100) : 0}%</small><strong>${money(n)}원</strong></div>`).join("")}</div></div>` : empty("wallet", "구매 기록이 없어요", "위의 + 버튼으로 사진 없이 구매 내역을 남길 수 있어요.")}</div>
  <div class="section-head"><h2>구매 내역 <b>${gs.length}</b></h2>${gs.length ? `<small>평균 ${money(Math.round(total / gs.length))}원</small>` : ""}</div>
  <div class="panel transactions">${gs.map(ledgerRow).join("") || "<p>이 기간에 기록한 구매가 없어요.</p>"}</div>
  ${incoming.length ? `<div class="section-head"><h2>수입 내역 <b>${incoming.length}</b></h2></div><div class="panel transactions">${incoming.map(ledgerRow).join("")}</div>` : ""}`
  );
}
function connectPanel(page) {
  return `<div class="panel connection"><h3>온라인 컬렉션 열기</h3>
    <p>USB로 연결한 PC의 오브제룸 서버에서 로그인하면 공개 전시룸과 구매·교환 신청을 이용할 수 있어요.</p>
    <p>기기 보관함의 사진과 기록은 이 태블릿에만 저장됩니다. 온라인 계정의 컬렉션은 별도로 관리해요.</p>
    <a class="btn green" href="${onlineHome}#${page}">서버 연결하기 ${I("arrow", 16)}</a></div>`;
}
function explore() {
  if (onDevice)
    return (
      head("공개 전시룸", "다른 컬렉터의 전시를 둘러보세요.") +
      connectPanel("explore")
    );
  const cover = (u) =>
    u.id === "studio"
      ? '<div class="room-cover studio"></div>'
      : `<div class="stage room-preview ${u.theme}" aria-hidden="true">${u.pieces
          .map(
            ({ id, placement: p }) =>
              `<span class="art" style="left:${p.x}%;top:${p.y}%;width:${p.size}%"><img loading="lazy" src="/api/photos/${id}" alt=""></span>`,
          )
          .join("")}</div>`;
  return (
    head(
      "공개 전시룸",
      "다른 컬렉터의 방을 방문하고, 마음에 드는 굿즈를 발견해요.",
    ) +
    `<div class="rooms-grid">${[...s.rooms, { ...demoUser, count: demoItems.length }].map((u) => `<a class="room-card" href="#visit/${u.id}">${cover(u)}<div><small>${esc(u.name)}</small><h2>${esc(u.roomName)}</h2><span>${I("box", 15)} 소장 굿즈 ${u.count}개 ${I("arrow", 17)}</span></div></a>`).join("")}</div>`
  );
}
function requests() {
  if (onDevice)
    return (
      head("신청함", "구매와 교환 신청을 관리해요.") + connectPanel("requests")
    );
  if (!s.user)
    return (
      head("신청함", "구매와 교환 신청을 관리해요.") +
      empty(
        "inbox",
        "내 신청함 열기",
        "로그인하면 주고받은 신청을 확인할 수 있어요.",
        btn("로그인", "login", "btn primary"),
      )
    );
  const received = s.inbox === "received",
    rs = s.requests.filter((r) => (r.owner === s.user.id) === received);
  return (
    head("신청함", "구매와 교환 신청의 내용과 진행 상태를 확인해요.") +
    `<div class="tabs">${btn("받은 신청", "received", received ? "chip selected" : "chip")}${btn("보낸 신청", "sent", received ? "chip" : "chip selected")}</div>${
      rs
        .map(
          (r) =>
            `<article class="request panel"><div><span class="badge cat1">${r.kind === "sell" ? "구매" : "교환"} 신청</span> <span class="status">${statusNames[r.status]}</span></div><h3>${esc(r.goodsName)}</h3><small>${received ? "보낸 사람 " + esc(r.senderName) : "받는 사람 " + esc(r.ownerName)} · ${dotted(r.created.slice(0, 10))}</small><p>${esc(r.message)}</p>${
              r.status === "pending"
                ? `<div class="actions">${(received
                    ? [
                        ["수락", "accepted"],
                        ["거절", "declined"],
                      ]
                    : [["신청 취소", "cancelled"]]
                  )
                    .map(([t, v]) =>
                      btn(
                        t,
                        "resolve",
                        v === "accepted" ? "btn green small" : "btn small",
                        "",
                        `data-id="${r.id}" data-val="${v}"`,
                      ),
                    )
                    .join("")}</div>`
                : ""
            }</article>`,
        )
        .join("") ||
      empty(
        "inbox",
        received ? "아직 받은 신청이 없어요" : "아직 보낸 신청이 없어요",
        received
          ? "전시룸을 공개하고 굿즈의 거래 상태를 설정해 보세요."
          : "공개 전시룸에서 구매·교환 가능한 굿즈를 찾아보세요.",
        received
          ? btn("전시룸 설정", "profile")
          : btn("전시룸 둘러보기", "explore"),
      )
    }`
  );
}
function render() {
  chrome();
  const pages = { home, room, visit: room, ledger, explore, requests };
  $("#content").innerHTML = pages[s.page]();
  decorate();
  $("#content").setAttribute("aria-busy", "false");
  document.title = label() + " · 오브제룸";
}

function authForm(register) {
  modal(
    register ? "내 컬렉션 시작하기" : "로그인",
    `<p class="form-intro">${register ? "계정을 만들면 사진과 전시룸을 여러 기기에서 열 수 있어요." : "이메일로 나의 컬렉션에 로그인하세요."}</p><form id="auth" data-register="${register}">${register ? '<label>닉네임<input name="name" required maxlength="24" autocomplete="nickname" placeholder="전시룸에서 사용할 이름"></label>' : ""}<label>이메일<input type="email" name="email" required maxlength="254" autocomplete="email" placeholder="you@example.com"></label><label>비밀번호<input type="password" name="password" required maxlength="128" ${register ? 'minlength="8" autocomplete="new-password"' : 'autocomplete="current-password"'} placeholder="${register ? "8자 이상 입력" : "비밀번호 입력"}"></label><p class="form-error" role="alert"></p><button class="btn primary wide">${register ? "계정 만들기" : "로그인"}</button></form><div class="switch-auth">${register ? "이미 계정이 있나요?" : "처음 방문하셨나요?"} ${btn(register ? "로그인" : "회원가입", register ? "auth-login" : "auth-register", "text-btn")}</div>`,
  );
}
function profile() {
  if (!s.user) {
    nextAfterAuth = null;
    authForm(false);
    return;
  }
  const u = s.user;
  if (onDevice) {
    modal(
      "기기 보관함 설정",
      `<form id="profile-form">
      <label>닉네임<input name="name" value="${esc(u.name)}" maxlength="24" required></label>
      <label>전시룸 이름<input name="roomName" value="${esc(u.roomName)}" maxlength="44" required></label>

      <p class="form-intro">기기에 저장한 컬렉션은 비공개예요. 앱을 삭제하면 기기 보관함의 기록도 삭제됩니다.</p>
      <p class="form-error" role="alert"></p><button class="btn primary">변경 저장</button></form>`,
    );
    return;
  }
  modal(
    "계정 및 전시룸 설정",
    `<form id="profile-form"><label>닉네임<input name="name" value="${esc(u.name)}" maxlength="24" required></label><label>전시룸 이름<input name="roomName" value="${esc(u.roomName)}" maxlength="44" required></label><label class="toggle-row"><span><b>전시룸 공개</b><small>방 배치와 소장 목록을 다른 컬렉터에게 공개해요. 구매가와 메모는 나만 볼 수 있어요.</small></span><input type="checkbox" name="public" ${u.public ? "checked" : ""}></label><p class="form-error" role="alert"></p><div class="actions">${btn("로그아웃", "logout", "text-btn")}<button class="btn primary">변경 저장</button></div></form>`,
  );
}
const today = () => {
  const now = new Date();
  return new Date(now - now.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
};
function goodsForm(g, category) {
  photoDraft = null;
  const collecting = g?.kind === "expense";
  modal(
    collecting ? "컬렉션 등록" : g ? "굿즈 수정" : "굿즈 등록",
    `<form id="goods-form" data-id="${collecting ? "" : g?.id || ""}" data-purchase="${collecting ? g.id : ""}">${collecting ? `<div class="entry-source"><span>${I("wallet", 16)} 구매 기록을 불러왔어요.</span>${btn("기록 수정", "edit-entry", "text-btn", "edit", `data-id="${g.id}"`)}</div>` : ""}<div class="photo-upload"><div id="photo-preview">${g?.photo ? `<img src="${g.photo}" alt="등록된 사진">` : I("camera", 35)}</div><div><b>굿즈 사진</b><small>앨범에서 고르거나 바로 촬영해요.</small><div class="actions">${btn("사진 선택", "upload", "btn small")}${btn("촬영", "capture", "btn small", "camera")}</div></div><input hidden type="file" id="file" accept="image/*"><input hidden type="file" id="camera" capture="environment" accept="image/*"></div>
 <label>굿즈 이름<input name="name" value="${esc(g?.name)}" placeholder="예) 첫 팬미팅 한정 포토카드" required maxlength="80"></label><div class="form-cols"><label>카테고리${pick(
   "카테고리",
   categories.map((c) => [c, c]),
   g?.category || category || categories[0],
   'name="category"',
 )}</label><label>작품 · 그룹 · 멤버<input name="series" value="${esc(g?.series)}" maxlength="80" list="series-options" placeholder="선택 입력"><datalist id="series-options">${[...new Set(s.items.map((g) => g.series).filter(Boolean))].map((name) => `<option value="${esc(name)}"></option>`).join("")}</datalist></label></div><div class="form-cols"><label>구매일<input type="date" name="date" value="${g?.date || today()}" required></label><label>구매 가격 (원)<input type="number" inputmode="numeric" name="price" min="0" max="9999999999" step="1" value="${g?.price ?? ""}" required placeholder="0"></label></div>${onDevice ? '<input type="hidden" name="mode" value="keep">' : `<label>거래 상태${pick("거래 상태", Object.entries(accessLabels), g?.mode || "keep", 'name="mode"')}</label>`}<label>나만의 메모<textarea name="note" rows="2" maxlength="2000" placeholder="구매처나 기억하고 싶은 이야기를 적어 주세요.">${esc(g?.note)}</textarea></label><p class="form-error" role="alert"></p><button class="btn primary wide">${collecting ? "컬렉션에 등록" : g ? "수정 저장" : "굿즈 등록하기"}</button></form>`,
  );
}
async function readPhoto(file) {
  if (!file) return;
  const form = $("#goods-form");
  if (!form) return;
  const button = form.querySelector("button[type=submit],button:not([type])");
  button.disabled = true;
  form.querySelector(".form-error").textContent = "";
  const src = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = src;
    await img.decode();
    const ratio = Math.min(1, 1200 / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(img.width * ratio));
    c.height = Math.max(1, Math.round(img.height * ratio));
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const data = c.toDataURL("image/jpeg", 0.77);
    if (data.length > 1450000)
      throw new Error("사진 크기를 줄인 뒤 다시 시도해 주세요.");
    if (form.isConnected) {
      photoDraft = data;
      $("#photo-preview").innerHTML =
        `<img src="${data}" alt="선택한 굿즈 사진">`;
    }
  } catch {
    form.querySelector(".form-error").textContent =
      "사진을 읽을 수 없어요. JPG, PNG 또는 WebP로 다시 선택해 주세요.";
  } finally {
    URL.revokeObjectURL(src);
    button.disabled = false;
  }
}
function detail(id) {
  const g = activeItems().find((g) => g.id === id);
  if (!g) return;
  publicItem = s.page === "visit";
  const own = s.user && !publicItem;
  modal(
    "굿즈 상세",
    `<div class="detail-photo"><img src="${g.photo}" alt="${esc(g.name)}"></div><div class="detail-title"><span class="badge cat${categories.indexOf(g.category)}">${esc(g.category)}</span><h3>${esc(g.name)}</h3><p>${esc(g.series || "시리즈 미지정")}</p></div><dl class="detail-fields">${!publicItem ? `<dt>구매 가격</dt><dd>${money(g.price)}원</dd><dt>구매일</dt><dd>${dotted(g.date)}</dd>` : ""}<dt>거래 상태</dt><dd>${accessLabels[g.mode]}</dd></dl>${!publicItem && g.note ? `<h4>나만의 메모</h4><p class="note">${esc(g.note)}</p>` : ""}<div class="actions">${
      own
        ? btn("삭제", "delete", "btn danger", "", `data-id="${id}"`) +
          btn(
            g.placement ? "전시 해제" : "내 방에 전시",
            "display-item",
            "btn",
            "room",
            `data-id="${id}"`,
          ) +
          btn("수정", "edit", "btn green", "edit", `data-id="${id}"`)
        : publicItem && s.visit.user.id !== s.user?.id
          ? ["sell", "trade"]
              .filter((k) => g.mode === k || g.mode === "both")
              .map((k) =>
                btn(
                  k === "sell" ? "구매 신청" : "교환 신청",
                  "apply",
                  "btn green",
                  "",
                  `data-id="${id}" data-val="${k}"`,
                ),
              )
              .join("")
          : ""
    }</div>`,
  );
}
function requestForm(id, kind) {
  const g = activeItems().find((x) => x.id === id);
  if (!g) return;
  const type = kind === "sell" ? "구매" : "교환";
  modal(
    type + " 신청",
    `<p class="form-intro"><b>${esc(g.name)}</b> · ${esc(s.visit.user.name)} 컬렉터에게 보내요.</p><form id="request-form" data-id="${id}" data-kind="${kind}"><label>신청 메시지<textarea rows="4" name="message" required maxlength="600" placeholder="${kind === "trade" ? "교환하고 싶은 굿즈와 제안을 알려 주세요." : "희망 가격과 구매 제안을 알려 주세요."}"></textarea></label><p class="form-error" role="alert"></p><button class="btn primary wide">신청 보내기</button></form>`,
  );
}
function confirmAction(title, message, action, id, val = "", label = "확인") {
  modal(
    title,
    `<p class="form-intro">${esc(message)}</p><div class="actions">${btn("돌아가기", "close")}${btn(label, action, "btn green", "", `data-id="${id}" data-val="${val}"`)}</div>`,
  );
}
function freeSpot(items) {
  for (const y of [34.6, 73.6]) {
    for (const x of [50, 29, 71, 10, 90]) {
      if (
        !items.some(
          (g) =>
            g.placement &&
            Math.abs(g.placement.x - x) < 17 &&
            Math.abs(g.placement.y - y) < 24,
        )
      )
        return { x, y, size: 18 };
    }
  }
  return { x: 50, y: 50, size: 18 };
}
function selectArt(id) {
  s.selected = id;
  const g = s.draft.find((x) => x.id === id);
  if (!g.placement) g.placement = freeSpot(s.draft);
  render();
}
function clampArt(p) {
  p.x = Math.min(100 - p.size / 2, Math.max(p.size / 2, p.x));
  // The stage and its framed pieces both have fixed aspect ratios.
  const halfY = (p.size * 1.6) / 2;
  p.y = Math.min(100 - halfY, Math.max(halfY, p.y));
}
async function action(a, el) {
  const { id, val } = el.dataset;
  if (navs.some((n) => n[0] === a)) {
    go(a);
    return;
  }
  switch (a) {
    case "palette":
      paletteDialog();
      return;
    case "color":
      localStorage.setItem("goods-palette", val);
      setPalette(val);
      close();
      toast("최애 컬러를 적용했어요.");
      return;
    case "custom-home":
      showStyle("home");
      return;
    case "custom-room":
      showStyle("room");
      return;
    case "custom-page":
      showStyle("page");
      return;
    case "style-tab":
      showStyle(val);
      return;
    case "preset":
      draft = { theme: val };
      refreshPreview();
      return;
    case "default-wall":
      draft = { ...defaults[area] };
      refreshPreview();
      return;
    case "choose-wall":
      $("#wall-file").click();
      return;
    case "save-wall":
      await saveWall();
      return;
    case "start-category":
      return authNeeded(() => goodsForm(null, val));
    case "display-item": {
      const item = s.items.find((g) => g.id === id);
      const placement = item.placement ? null : freeSpot(s.items);
      await api("layout", "PUT", { placements: [{ id, placement }] });
      item.placement = placement;
      close();
      render();
      toast(placement ? "내 전시룸에 올렸어요." : "전시룸에서 내렸어요.");
      return;
    }
    case "arrange": {
      const selected = s.draft.filter((g) => g.placement);
      if (!selected.length) {
        toast("전시할 굿즈를 먼저 골라 주세요.");
        return;
      }
      if (selected.length > 16) {
        toast("자동 정렬은 한 번에 16개까지 가능해요.");
        return;
      }
      const perRow = Math.ceil(selected.length / 2);
      selected.forEach((g, i) => {
        const size = Math.min(19, 84 / perRow);
        const inRow = i < perRow ? perRow : selected.length - perRow;
        g.placement = {
          x: 50 + ((i % perRow) - (inRow - 1) / 2) * Math.min(25, 91 / perRow),
          y: (i < perRow ? 49 : 88) - size * 0.8,
          size,
        };
      });
      render();
      return;
    }
    case "close":
      close();
      return;
    case "connect":
      modal("온라인 연결", connectPanel("home"));
      return;
    case "profile":
      profile();
      return;
    case "login":
      nextAfterAuth = null;
      authForm(false);
      return;
    case "auth-register":
      authForm(true);
      return;
    case "auth-login":
      authForm(false);
      return;
    case "logout":
      await api("logout", "POST", {});
      s.user = null;
      s.month = "all";
      s.filter = "전체";
      s.series = "";
      s.query = "";
      await personal();
      close();
      go("home");
      toast("로그아웃했어요.");
      return;
    case "new-entry":
      return authNeeded(() => entryForm());
    case "edit-entry":
      entryForm(s.entries.find((e) => e.id === id));
      return;
    case "entry-kind":
      setKind(val);
      return;
    case "pad":
      enterAmount(val);
      return;
    case "collect-entry":
      goodsForm(s.entries.find((e) => e.id === id && e.kind === "expense"));
      return;
    case "delete-entry":
      confirmAction(
        "기록을 삭제할까요?",
        "가계부 합계에서도 이 기록이 빠져요.",
        "delete-entry-now",
        id,
        "",
        "삭제하기",
      );
      return;
    case "delete-entry-now":
      await api("entries/" + id, "DELETE");
      await personal();
      close();
      render();
      toast("기록을 삭제했어요.");
      return;
    case "add":
      return authNeeded(() => goodsForm());
    case "edit":
      goodsForm(s.items.find((g) => g.id === id));
      return;
    case "upload":
      $("#file").click();
      return;
    case "capture":
      $("#camera").click();
      return;
    case "detail":
      detail(id);
      return;
    case "favorite":
      if (!s.user) {
        nextAfterAuth = null;
        authForm(true);
        return;
      }
      {
        const g = s.items.find((x) => x.id === id);
        const favorite = !g.favorite;
        await api("goods/" + id, "PATCH", { favorite });
        g.favorite = favorite;
        render();
        toast(favorite ? "최애 픽에 추가했어요." : "최애 픽에서 뺐어요.");
        return;
      }
    case "filter":
      if (el.closest(".hero,.picks")) {
        s.query = "";
        s.series = "";
      }
      s.filter = val;
      render();
      $(".tabs .selected")?.scrollIntoView({
        block: "nearest",
        inline: "nearest",
      });
      return;
    case "list":
    case "grid":
      s.view = a;
      localStorage.setItem("goods-view", a);
      render();
      return;
    case "reset":
      s.query = "";
      s.filter = "전체";
      s.series = "";
      render();
      return;
    case "delete":
      confirmAction(
        "굿즈를 삭제할까요?",
        "전시 배치, 구매 내역과 관련 신청도 함께 삭제됩니다.",
        "delete-now",
        id,
        "",
        "삭제하기",
      );
      return;
    case "delete-now":
      await api("goods/" + id, "DELETE");
      await personal();
      s.filter = "전체";
      s.series = "";
      s.month = "all";
      close();
      render();
      toast("굿즈를 삭제했어요.");
      return;
    case "edit-room":
      return authNeeded(() => {
        s.draft = structuredClone(s.items);
        s.selected = null;
        render();
      });
    case "cancel-layout":
      s.draft = null;
      s.selected = null;
      render();
      return;
    case "save-layout":
      await api("layout", "PUT", {
        placements: s.draft.map(({ id, placement }) => ({ id, placement })),
      });
      await personal();
      s.draft = null;
      s.selected = null;
      render();
      toast("전시 배치를 저장했어요.");
      return;
    case "place":
    case "select-art":
      selectArt(id);
      return;
    case "remove-art":
      s.draft.find((g) => g.id === s.selected).placement = null;
      s.selected = null;
      render();
      return;
    case "share": {
      const url = new URL(location.href);
      url.hash = "visit/" + id;
      try {
        await navigator.clipboard.writeText(url.href);
        toast("전시룸 링크를 복사했어요.");
      } catch {
        modal(
          "전시룸 공유",
          `<label>공유 링크<input value="${esc(url.href)}" readonly></label>`,
        );
      }
      return;
    }
    case "received":
    case "sent":
      s.inbox = a;
      render();
      return;
    case "apply":
      return authNeeded(() => requestForm(id, val));
    case "resolve":
      confirmAction(
        "신청을 처리할까요?",
        `이 신청의 상태를 ‘${statusNames[val]}’로 변경합니다.`,
        "resolve-now",
        id,
        val,
        "확인",
      );
      return;
    case "resolve-now":
      await api("requests/" + id, "PATCH", { status: val });
      s.requests = await api("requests");
      close();
      render();
      toast("신청 상태를 변경했어요.");
      return;
  }
}
document.addEventListener("click", async (e) => {
  const el = e.target.closest("[data-act]");
  if (!el || el.disabled) return;
  if (el.dataset.act === "select-art" && dragged) {
    dragged = false;
    return;
  }
  el.disabled = true;
  try {
    await action(el.dataset.act, el);
  } catch (err) {
    toast(err.message);
  } finally {
    el.disabled = false;
  }
});
document.addEventListener("submit", async (e) => {
  const f = e.target;
  e.preventDefault();
  const b = Object.fromEntries(new FormData(f));
  const submit = e.submitter;
  if (f.dataset.saving) return;
  f.dataset.saving = "true";
  const saveButtons = f.querySelectorAll(
    "button[type=submit],button:not([type])",
  );
  saveButtons.forEach((button) => (button.disabled = true));
  const err = f.querySelector(".form-error");
  if (err) err.textContent = "";
  try {
    if (f.id === "auth") {
      s.user = await api(
        f.dataset.register === "true" ? "register" : "login",
        "POST",
        b,
      );
      await personal();
      s.filter = "전체";
      s.series = "";
      s.query = "";
      s.month = "all";
      close();
      render();
      toast("내 컬렉션을 열었어요.");
      const fn = nextAfterAuth;
      nextAfterAuth = null;
      if (fn) await fn();
    } else if (f.id === "entry-form") {
      await saveEntry(f, b, submit?.name === "next");
    } else if (f.id === "goods-form") {
      b.price = Number(b.price);
      if (photoDraft) b.photo = photoDraft;
      const id = f.dataset.id;
      if (f.dataset.purchase) b.purchaseId = f.dataset.purchase;
      if (!id && !b.photo) throw new Error("저장할 굿즈 사진을 선택해 주세요.");
      await api(id ? "goods/" + id : "goods", id ? "PUT" : "POST", b);
      if (s.page === "ledger" && s.month !== "all")
        s.month = b.date.slice(0, 7);
      await personal();
      close();
      s.filter = "전체";
      s.series = "";
      s.query = "";
      if (s.draft) {
        s.draft = structuredClone(s.items);
        s.selected = null;
      }
      render();
      toast(id ? "변경 내용을 저장했어요." : "컬렉션에 굿즈를 등록했어요.");
    } else if (f.id === "profile-form") {
      s.user = await api("profile", "PATCH", {
        ...b,
        theme: s.user.theme,
        public: f.elements.public?.checked ?? false,
      });
      close();
      await route();
      toast("전시룸 설정을 저장했어요.");
    } else if (f.id === "request-form") {
      await api("requests", "POST", {
        item: f.dataset.id,
        kind: f.dataset.kind,
        message: b.message,
      });
      s.requests = await api("requests");
      close();
      s.inbox = "sent";
      go("requests");
      toast("신청을 보냈어요.");
    }
  } catch (x) {
    if (err) err.textContent = x.message;
    else toast(x.message);
  } finally {
    delete f.dataset.saving;
    saveButtons.forEach((button) => (button.disabled = false));
  }
});
document.addEventListener("input", (e) => {
  const el = e.target;
  if (el.id === "search") {
    s.query = el.value;
    $("#goods-results").innerHTML = results();
  }
  if (el.id === "art-size" && s.draft) {
    const p = s.draft.find((g) => g.id === s.selected).placement;
    p.size = +el.value;
    clampArt(p);
    const piece = $(".art.chosen");
    piece.style.width = p.size + "%";
    piece.style.left = p.x + "%";
    piece.style.top = p.y + "%";
  }
});
document.addEventListener("change", (e) => {
  const el = e.target;
  if (["sort", "month", "group", "series"].includes(el.id)) {
    s[el.id] = el.value;
    render();
  }
  if (el.id === "file" || el.id === "camera") readPhoto(el.files[0]);
});
let drag = null,
  dragged = false;
document.addEventListener("pointerdown", (e) => {
  const el = e.target.closest(".editing .art");
  if (!el || e.button !== 0) return;
  dragged = false;
  const g = s.draft.find((x) => x.id === el.dataset.id),
    rect = $("#stage").getBoundingClientRect();
  drag = {
    id: e.pointerId,
    el,
    g,
    rect,
    startX: e.clientX,
    startY: e.clientY,
    x: g.placement.x,
    y: g.placement.y,
  };
  el.setPointerCapture(e.pointerId);
});
document.addEventListener("pointermove", (e) => {
  if (!drag || drag.id !== e.pointerId) return;
  const { g, rect, el, startX, startY, x, y } = drag;
  if (Math.hypot(e.clientX - startX, e.clientY - startY) > 3) dragged = true;
  if (!dragged) return;
  const p = g.placement;
  p.x = x + ((e.clientX - startX) / rect.width) * 100;
  p.y = y + ((e.clientY - startY) / rect.height) * 100;
  clampArt(p);
  el.style.left = p.x + "%";
  el.style.top = p.y + "%";
});
function finishDrag(e) {
  if (drag && e.pointerId === drag.id) {
    const id = drag.g.id;
    drag = null;
    if (dragged) {
      selectArt(id);
      setTimeout(() => (dragged = false), 0);
    }
  }
}
document.addEventListener("pointerup", finishDrag);
document.addEventListener("pointercancel", finishDrag);
document.addEventListener("keydown", (e) => {
  const el = e.target.closest(".editing .art");
  if (
    !el ||
    !["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)
  )
    return;
  e.preventDefault();
  const p = s.draft.find((g) => g.id === el.dataset.id).placement;
  p.x += e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
  p.y += e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
  clampArt(p);
  el.style.left = p.x + "%";
  el.style.top = p.y + "%";
});
window.addEventListener("hashchange", route);
async function boot() {
  try {
    s.user = (await api("me")).user;
    await personal();
    await route();
  } catch {
    chrome();
    $("#content").innerHTML = empty(
      "inbox",
      "컬렉션을 불러오지 못했어요",
      "연결을 확인한 뒤 새로고침해 주세요.",
      '<a class="btn" href="/">다시 열기</a>',
    );
  }
}
boot();
