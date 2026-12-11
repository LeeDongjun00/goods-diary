import {
  categories,
  accessLabels,
  backdrops,
  demoUser,
  demoItems,
} from "./catalog.js";
import { icon as I } from "./icons.js";

const android = navigator.userAgent.includes("MyGoodsAndroid/1");
const onDevice = android && location.origin === "https://appassets.androidplatform.net";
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
  ["home", "stack", "나의 컬렉션"],
  ["room", "room", "나의 전시룸"],
  ["ledger", "wallet", "굿즈 가계부"],
  ["explore", "globe", "공개 전시룸"],
  ["requests", "arrows", "신청함"],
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
  requests: [],
  rooms: [],
  visit: null,
  page: "home",
  filter: "전체",
  query: "",
  sort: "new",
  view: "list",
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
  if (!s.user) {
    s.items = demoItems;
    s.requests = [];
    return;
  }
  [s.items, s.requests] = await Promise.all([api("goods"), api("requests")]);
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
function chrome() {
  const active = s.page === "visit" ? "explore" : s.page;
  const links = (arr) =>
    arr
      .map(
        ([p, i, n]) =>
          `<a href="#${p}" ${active === p ? 'aria-current="page"' : ""} class="nav-link ${active === p ? "active" : ""}">${I(i)}<span>${n}</span>${p === "requests" && counts() ? `<b>${counts()}</b>` : ""}</a>`,
      )
      .join("");
  const brand = `<a href="#home" class="brand"><img src="/assets/mark.svg" alt=""><span>오브제룸</span></a>`;
  $("#rail").innerHTML =
    `${brand}<nav aria-label="주 메뉴"><small>워크스페이스</small>${links(navs.slice(0, 3))}<small>커뮤니티</small>${links(navs.slice(3))}</nav><button class="profile" data-act="profile"><span class="avatar">${I("user", 19)}</span><span><b>${esc(s.user?.name || "게스트 컬렉터")}</b><small>${onDevice ? "이 기기에 저장 중" : s.user ? "내 계정 관리" : "로그인 · 회원가입"}</small></span>${I("right", 16)}</button>`;
  $("#mobile-nav").innerHTML = links(navs);
  $("#top").innerHTML =
    `<div class="crumb">${I("room", 15)}<span>/</span>${label()}</div><div class="mobile-brand">${brand}</div><div class="utilities">${android ? (onDevice ? btn("온라인 연결", "connect", "account", "globe") : `<a class="account" href="${localHome}">기기 보관함</a>`) : ""}${ib("신청 알림", "requests", "bell", counts() ? "data-dot" : "")}<i></i>${btn(s.user ? esc(s.user.name) : "로그인", "profile", "account", "user")}</div>`;
}
function head(title, desc, action = "") {
  return `<div class="page-head"><div><h1>${esc(title)}</h1><p>${esc(desc)}</p></div>${action}</div>`;
}
function stats(rows) {
  return `<div class="stats">${rows.map(([i, l, v, unit, color]) => `<div class="stat"><span class="stat-icon ${color}">${I(i, 21)}</span><div><small>${l}</small><strong>${v}<em>${unit}</em></strong></div></div>`).join("")}</div>`;
}
function home() {
  const g = s.items;
  return (
    head(
      "나의 컬렉션",
      s.user ? "사진과 구매 기록을 한곳에 모아 보세요." : "스튜디오의 예시 컬렉션을 둘러보세요.",
      btn("굿즈 등록", "add", "btn primary", "plus"),
    ) +
    `<section class="hero"><div><span class="hero-label">${I("room", 15)} MY DISPLAY ROOM</span><h2>${esc(s.user?.roomName || "나의 작은 수집방")}</h2><p>좋아하는 굿즈로 채운 나만의 전시 공간</p>${btn("전시룸 들어가기 " + I("arrow", 15), "room", "hero-button")}</div></section>` +
    stats([
      ["box", "소장 굿즈", money(g.length), "개", "sage"],
      [
        "wallet",
        "총 구매 금액",
        money(g.reduce((a, x) => a + x.price, 0)),
        "원",
        "peach",
      ],
      [
        "heart",
        "즐겨찾기",
        money(g.filter((x) => x.favorite).length),
        "개",
        "rose",
      ],
    ]) +
    `<section class="collection"><div class="section-head"><h2>굿즈 목록 <b>${g.length}</b></h2><div class="view-switch">${ib("리스트 보기", "list", "list", `aria-pressed="${s.view === "list"}"`)}${ib("격자 보기", "grid", "grid", `aria-pressed="${s.view === "grid"}"`)}</div></div>
 <div class="tabs" aria-label="굿즈 분류">${["전체", ...categories.filter((c) => g.some((x) => x.category === c)), "즐겨찾기"].map((c) => btn(esc(c), "filter", s.filter === c ? "chip selected" : "chip", "", `data-val="${c}" aria-pressed="${s.filter === c}"`)).join("")}</div>
 <div class="tools"><label class="search">${I("search", 17)}<input id="search" aria-label="굿즈 검색" placeholder="굿즈 이름, 시리즈 검색" value="${esc(s.query)}"></label>${pick(
   "정렬",
   [
     ["new", "구매일 최신순"],
     ["old", "구매일 오래된순"],
     ["price", "높은 가격순"],
     ["name", "이름순"],
   ],
   s.sort,
   'id="sort"',
 )}</div><div id="goods-results">${results()}</div></section>` +
    (!s.user
      ? `<div class="sample-note">예시 컬렉션을 보고 있어요. ${btn("내 컬렉션 시작하기", "add", "text-btn")}</div>`
      : "")
  );
}
function results() {
  const q = s.query.trim().toLocaleLowerCase();
  const list = s.items.filter(
    (g) =>
      (s.filter === "전체" ||
        g.category === s.filter ||
        (s.filter === "즐겨찾기" && g.favorite)) &&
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
    return s.items.length
      ? empty(
          "search",
          "찾으시는 굿즈가 없어요",
          "검색어나 분류를 바꿔 보세요.",
          btn("필터 초기화", "reset"),
        )
      : empty(
          "box",
          "첫 번째 굿즈를 기록해 보세요",
          "사진 한 장과 구매 정보를 남기면 컬렉션이 시작돼요.",
          btn("굿즈 등록", "add", "btn primary", "plus"),
        );
  return `<div class="${s.view === "grid" ? "goods-grid" : "goods-list"}">${list.map((g) => `<article class="goods"><button class="item-main" data-act="detail" data-id="${g.id}"><img loading="lazy" src="${g.photo}" alt=""><span class="item-info"><span class="badge cat${categories.indexOf(g.category)}">${esc(g.category)}</span><strong>${esc(g.name)}</strong><small>${esc(g.series || "시리즈 미지정")}</small></span><span class="item-numbers"><strong>${money(g.price)}원</strong><small>${dotted(g.date)}</small></span></button>${ib("즐겨찾기 " + (g.favorite ? "해제" : "추가"), "favorite", "heart", `data-id="${g.id}" aria-pressed="${g.favorite}"`)}</article>`).join("")}</div>`;
}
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
      action,
    ) +
    `<section class="display-wrap"><div class="display-bar"><span>${I("room", 17)} ${esc(u.name)}의 전시</span><span>${I(u.public ? "globe" : "lock", 14)} ${u.public ? "공개" : "비공개"}</span></div><div class="stage ${u.theme} ${s.draft ? "editing" : ""}" id="stage">${shown.map(art).join("")}${shown.length ? "" : '<span class="stage-empty">전시할 굿즈를 배치해 주세요</span>'}</div>${controls}</section>
 <div class="section-head"><h2>${s.draft ? "배치할 굿즈" : "소장 굿즈"} <b>${items.length}</b></h2>${!visit && !s.draft ? btn("전시룸 설정", "profile", "btn small", "settings") : ""}${u.public && !s.draft ? btn("링크 복사", "share", "btn small", "share", `data-id="${u.id}"`) : ""}</div>
 <div class="tray">${items.map((g) => `<button data-act="${s.draft ? "place" : "detail"}" data-id="${g.id}" class="tray-card"><img src="${g.photo}" alt=""><span><b>${esc(g.name)}</b><small>${s.draft ? (g.placement ? "전시 중" : "배치하기") : accessLabels[g.mode]}</small></span></button>`).join("")}</div>${items.length ? "" : empty("box", "아직 등록된 굿즈가 없어요", visit ? "컬렉터가 굿즈를 추가하면 여기에 표시돼요." : "컬렉션에 굿즈를 먼저 등록해 주세요.", visit ? "" : btn("굿즈 등록", "add"))}`
  );
}
const colors = [
  "#3c6552",
  "#d77c4d",
  "#d2ab64",
  "#8b9182",
  "#a88279",
  "#788da2",
];
function ledger() {
  const months = [...new Set(s.items.map((g) => g.date.slice(0, 7)))]
    .sort()
    .reverse();
  const gs = s.items
    .filter((g) => s.month === "all" || g.date.startsWith(s.month))
    .sort((a, b) => b.date.localeCompare(a.date));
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
      "기록한 구매 금액을 분류별로 살펴보세요.",
      pick(
        "조회 기간",
        [
          ["all", "전체 기간"],
          ...months.map((m) => [m, m.replace("-", "년 ") + "월"]),
        ],
        s.month,
        'id="month"',
      ),
    ) +
    stats([
      ["wallet", "구매 합계", money(total), "원", "peach"],
      ["box", "구매 수량", money(gs.length), "개", "sage"],
      [
        "tag",
        "평균 구매가",
        money(gs.length ? Math.round(total / gs.length) : 0),
        "원",
        "rose",
      ],
    ]) +
    `<div class="panel"><div class="section-head"><h2>지출 분포</h2>${pick(
      "분석 기준",
      [
        ["category", "카테고리별"],
        ["series", "시리즈별"],
      ],
      s.group,
      'id="group"',
    )}</div>${rows.length ? `<div class="breakdown"><div class="donut" style="background:${total ? "conic-gradient(" + stops.join(",") + ")" : "#e5e4db"}"><span><small>총 지출</small><b>${money(total)}원</b></span></div><div class="legend">${rows.map(([k, n], i) => `<div><i style="background:${colors[i % colors.length]}"></i><b>${esc(k)}</b><small>${total ? Math.round((n / total) * 100) : 0}%</small><strong>${money(n)}원</strong></div>`).join("")}</div></div>` : empty("wallet", "구매 기록이 없어요", "굿즈에 입력한 구매일과 금액이 이곳에 반영돼요.")}</div>
 <div class="section-head"><h2>구매 내역 <b>${gs.length}</b></h2></div><div class="panel transactions">${gs.map((g) => `<button data-act="detail" data-id="${g.id}"><img src="${g.photo}" alt=""><span><b>${esc(g.name)}</b><small>${dotted(g.date)} · ${esc(g.category)}</small></span><strong>${money(g.price)}원</strong></button>`).join("") || "<p>표시할 내역이 없습니다.</p>"}</div>`
  );
}
function connectPanel(page) {
  return `<div class="panel connection"><h3>온라인 컬렉션 열기</h3>
    <p>USB로 연결한 PC의 오브제룸 서버에서 로그인하면 공개 전시룸과 구매·교환 신청을 이용할 수 있어요.</p>
    <p>기기 보관함의 사진과 기록은 이 태블릿에만 저장됩니다. 온라인 계정의 컬렉션은 별도로 관리해요.</p>
    <a class="btn green" href="${onlineHome}#${page}">서버 연결하기 ${I("arrow",16)}</a></div>`;
}
function explore() {
  if (onDevice) return head("공개 전시룸","다른 컬렉터의 전시를 둘러보세요.") + connectPanel("explore");
  const cover = (u) => u.id === "studio" ? '<div class="room-cover studio"></div>' :
    `<div class="stage room-preview ${u.theme}" aria-hidden="true">${u.pieces.map(({id,placement:p}) =>
      `<span class="art" style="left:${p.x}%;top:${p.y}%;width:${p.size}%"><img loading="lazy" src="/api/photos/${id}" alt=""></span>`
    ).join("")}</div>`;
  return (
    head(
      "공개 전시룸",
      "다른 컬렉터의 방을 방문하고, 마음에 드는 굿즈를 발견해요.",
    ) +
    `<div class="rooms-grid">${[...s.rooms, { ...demoUser, count: demoItems.length }].map((u) => `<a class="room-card" href="#visit/${u.id}">${cover(u)}<div><small>${esc(u.name)}</small><h2>${esc(u.roomName)}</h2><span>${I("box", 15)} 소장 굿즈 ${u.count}개 ${I("arrow", 17)}</span></div></a>`).join("")}</div>`
  );
}
function requests() {
  if (onDevice) return head("신청함","구매와 교환 신청을 관리해요.") + connectPanel("requests");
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
    modal("기기 보관함 설정", `<form id="profile-form">
      <label>닉네임<input name="name" value="${esc(u.name)}" maxlength="24" required></label>
      <label>전시룸 이름<input name="roomName" value="${esc(u.roomName)}" maxlength="44" required></label>
      <label>전시룸 배경${pick("전시룸 배경", Object.entries(backdrops), u.theme, 'name="theme"')}</label>
      <p class="form-intro">기기에 저장한 컬렉션은 비공개예요. 앱을 삭제하면 기기 보관함의 기록도 삭제됩니다.</p>
      <p class="form-error" role="alert"></p><button class="btn primary">변경 저장</button></form>`);
    return;
  }
  modal(
    "계정 및 전시룸 설정",
    `<form id="profile-form"><label>닉네임<input name="name" value="${esc(u.name)}" maxlength="24" required></label><label>전시룸 이름<input name="roomName" value="${esc(u.roomName)}" maxlength="44" required></label><label>전시룸 배경${pick("전시룸 배경", Object.entries(backdrops), u.theme, 'name="theme"')}</label><label class="toggle-row"><span><b>전시룸 공개</b><small>방 배치와 소장 목록을 다른 컬렉터에게 공개해요. 구매가와 메모는 나만 볼 수 있어요.</small></span><input type="checkbox" name="public" ${u.public ? "checked" : ""}></label><p class="form-error" role="alert"></p><div class="actions">${btn("로그아웃", "logout", "text-btn")}<button class="btn primary">변경 저장</button></div></form>`,
  );
}
const today = () => {
  const now = new Date();
  return new Date(now - now.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
};
function goodsForm(g) {
  photoDraft = null;
  modal(
    g ? "굿즈 수정" : "굿즈 등록",
    `<form id="goods-form" data-id="${g?.id || ""}"><div class="photo-upload"><div id="photo-preview">${g ? `<img src="${g.photo}" alt="등록된 사진">` : I("camera", 35)}</div><div><b>굿즈 사진</b><small>앨범에서 고르거나 바로 촬영해요.</small><div class="actions">${btn("사진 선택", "upload", "btn small")}${btn("촬영", "capture", "btn small", "camera")}</div></div><input hidden type="file" id="file" accept="image/*"><input hidden type="file" id="camera" capture="environment" accept="image/*"></div>
 <label>굿즈 이름<input name="name" value="${esc(g?.name)}" placeholder="예) 우주곰 탐사대 피규어" required maxlength="80"></label><div class="form-cols"><label>카테고리${pick(
   "카테고리",
   categories.map((c) => [c, c]),
   g?.category || categories[0],
   'name="category"',
 )}</label><label>시리즈 · 작품명<input name="series" value="${esc(g?.series)}" maxlength="80" placeholder="선택 입력"></label></div><div class="form-cols"><label>구매일<input type="date" name="date" value="${g?.date || today()}" required></label><label>구매 가격 (원)<input type="number" inputmode="numeric" name="price" min="0" max="9999999999" step="1" value="${g?.price ?? ""}" required placeholder="0"></label></div>${onDevice ? '<input type="hidden" name="mode" value="keep">' : `<label>거래 상태${pick("거래 상태", Object.entries(accessLabels), g?.mode || "keep", 'name="mode"')}</label>`}<label>나만의 메모<textarea name="note" rows="2" maxlength="2000" placeholder="구매처나 기억하고 싶은 이야기를 적어 주세요.">${esc(g?.note)}</textarea></label><p class="form-error" role="alert"></p><button class="btn primary wide">${g ? "수정 저장" : "굿즈 등록하기"}</button></form>`,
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
          btn("굿즈 수정", "edit", "btn green", "edit", `data-id="${id}"`)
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
function selectArt(id) {
  s.selected = id;
  const g = s.draft.find((x) => x.id === id);
  if (!g.placement) g.placement = { x: 50, y: 50, size: 18 };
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
      s.query = "";
      await personal();
      close();
      go("home");
      toast("로그아웃했어요.");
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
        toast(favorite ? "즐겨찾기에 추가했어요." : "즐겨찾기에서 해제했어요.");
        return;
      }
    case "filter":
      s.filter = val;
      render();
      return;
    case "list":
    case "grid":
      s.view = a;
      render();
      return;
    case "reset":
      s.query = "";
      s.filter = "전체";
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
  if (submit) submit.disabled = true;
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
      s.query = "";
      s.month = "all";
      close();
      render();
      toast("내 컬렉션을 열었어요.");
      const fn = nextAfterAuth;
      nextAfterAuth = null;
      if (fn) await fn();
    } else if (f.id === "goods-form") {
      b.price = Number(b.price);
      if (photoDraft) b.photo = photoDraft;
      const id = f.dataset.id;
      if (!id && !b.photo) throw new Error("저장할 굿즈 사진을 선택해 주세요.");
      await api(id ? "goods/" + id : "goods", id ? "PUT" : "POST", b);
      await personal();
      close();
      s.filter = "전체";
      s.query = "";
      render();
      toast(id ? "변경 내용을 저장했어요." : "컬렉션에 굿즈를 등록했어요.");
    } else if (f.id === "profile-form") {
      s.user = await api("profile", "PATCH", {
        ...b,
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
    if (submit) submit.disabled = false;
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
  if (["sort", "month", "group"].includes(el.id)) {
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
