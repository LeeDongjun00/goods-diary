import { canUseShelf, shelfThemes, perLevel, perItem, perDisplay } from "./progress.js";
import { gradeAt } from "./lottery.js";
import { people } from "./people.js";
import { activity } from "./activity.js";
import { community } from "./community.js";
import { prepareCutout, readPhoto, setPhotoMode } from "./photo.js";
import { moods, props, sizes, variable, shelfHeight, rowAt, anchored, snap, vacant, layers, lighting, swing, restOnShelf, trackMotion } from "./shelf.js";
import { neighbors, loadFandom } from "./neighbors.js";
import { shelfZoom } from "./shelf-zoom.js";
import { categoryName } from "./categories.js";
import { categories as builtIn, accessLabels, demoUser, demoItems } from "./catalog.js";
import { icon as I } from "./icons.js";

let categories = [...builtIn];
const android = /(?:GoodsDiary|MyGoods)Android\/1/.test(navigator.userAgent);
const onDevice =
  android && location.origin === "https://appassets.androidplatform.net";
let demoSocial =
  (localStorage.getItem("goods-social-demo") ?? (onDevice ? "on" : "off")) ===
  "on";
const localHome = "https://appassets.androidplatform.net/";
const onlineHome = onDevice ? (window.moayoOrigin || "http://127.0.0.1:3218") + "/" : location.origin + "/";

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
  ["explore", "globe", "소통"],
  ["requests", "inbox", "알림"],
  ["settings", "settings", "설정"],
];
const statusNames = {
  drawn: "당첨 완료",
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
  boards: [],
  boardId: "",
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
  publicItem = false;
const me = () => s.user || demoUser;
const activeItems = () => (s.page === "visit" ? s.visit?.items || [] : s.items);
const counts = () => onDevice ? pendingCount() : s.unread || 0;
const pendingCount = () =>
  s.requests.filter((r) => r.owner === s.user?.id && r.status === "pending")
    .length;
const waiting = new Map();
async function mutationKey(path,method,data) {
  const raw = JSON.stringify([s.user.id,path,method,data]);
  if (!crypto.subtle) return raw;
  const digest = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(raw));
  return "moayo-retry-"+Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,"0")).join("");
}

async function api(path, method = "GET", data) {
  if (onDevice) {
    const { deviceApi } = await import("./device.js");
    return deviceApi(path, method, data);
  }
  let key;
  if (s.user && ["POST","PATCH"].includes(method) && ["social","requests","boards","trades","reports","people","chats","deals"].includes(path.split("/")[0])) {
    key = await mutationKey(path,method,data);
    const requestId = waiting.get(key) || (crypto.subtle && sessionStorage.getItem(key)) || newEntryKey();
    waiting.set(key,requestId);
    if (crypto.subtle) sessionStorage.setItem(key,requestId);
    data = {...data,requestId};
  }
  const r = await fetch("/api/" + path, {
    method,
    headers: data ? { "Content-Type": "application/json" } : {},
    body: data ? JSON.stringify(data) : undefined,
  });
  const b = await r.json();
  if (key && r.status<500) {
    waiting.delete(key);
    if (crypto.subtle) sessionStorage.removeItem(key);
  }
  if (!r.ok) throw new Error(b.error || "요청을 처리할 수 없습니다.");
  return b;
}
async function personal() {
  await loadWallpapers();
  if (!s.user) {
    categories = [...builtIn];
    s.items = demoItems;
    s.entries = [];
    s.requests = [];
    s.unread = 0;
    return;
  }
  const [ledger, requests, custom, inbox] = await Promise.all([
    api("ledger"),
    api("requests"),
    api("categories"),
    onDevice ? null : api("notifications?limit=1"),
  ]);
  categories = [...new Set([...builtIn, ...custom])];
  s.unread = inbox?.unread || 0;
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
function profileButton(id, name, avatar = "") {
  const label = id && id === s.user?.id ? s.user.name : name;
  const content = avatar + "<strong>" + esc(label) + "</strong>";
  if (!id) return `<button type="button" class="profile-visit" data-act="unknown-profile">${content}</button>`;
  return `<button type="button" class="profile-visit" data-act="visit-profile" data-id="${esc(id)}" aria-label="${esc(label)} ${onDevice?"전시룸":"프로필"} 보기">${content}</button>`;
}

// Only the sample storage has simulated draw participants without accounts.
function sampleParticipant(id) {
  if (!sampling()) return;
  const ticket = s.requests.find(r => r.kind === "draw" && r.sender === id);
  if (!ticket) return;
  const start = Array.from(id).reduce((n,c)=>n+c.charCodeAt(0),0) % demoItems.length;
  const items = Array.from({length:3},(_,i) => ({
    ...demoItems[(start+i)%demoItems.length], mode:"keep",
    placement:{x:24+26*i,y:35,size:18},
  }));
  return { user:{id,name:ticket.senderName,roomName:ticket.senderName+"의 수집방",
    local:true,level:1,pick:0,theme:"oak",bio:"샘플 참여자"}, items };
}

let roomOrigin;
function discussionInput(post) {
  return post ? $('#dialog[open] [data-hub-form="note"] textarea, #dialog[open] [data-hub-form="offer"] textarea')
    : $('.news-comments [data-hub-form="comment"] textarea');
}
function visitProfile(id,person=false) {
  if (!id) return;
  const own = id === s.user?.id;
  const target = person ? "#people/"+encodeURIComponent(id) : own ? "#room" : "#visit/" + encodeURIComponent(id);
  if (location.hash === target) return;
  const post = $("#dialog[open] .hub-detail")?.dataset.post;
  const input = discussionInput(post);
  roomOrigin = {hash:location.hash, post, draft:input?.value, y:window.scrollY,
    dialogY:$("#dialog").scrollTop, account:s.user?.id};
  history.pushState({profileVisit:true}, "", target);
  return route();
}

function resumeAfterVisit() {
  if (!roomOrigin || history.state?.profileVisit) return;
  const previous = roomOrigin;
  roomOrigin = null;
  if (previous.hash !== location.hash || previous.account !== s.user?.id) return;
  if (previous.post && social.active()) {
    social.resume(previous.post);
    $("#dialog").scrollTop = previous.dialogY;
  }
  const input = discussionInput(previous.post);
  if (input && previous.draft) input.value = previous.draft;
  window.scrollTo(0,previous.y);
}


const network = people({s,api,esc,btn,toast,modal,close,route,onDevice});
const center = activity({report:network.report,profileButton,s,api,esc,btn,toast,modal,close,render,route,personal});
const social = community({
  tools:network.tools,report:network.report,
  goods:()=>s.items,
  profileButton,
  api, esc, btn, icon:I, modal, close, toast, authNeeded, verificationDialog,
  openNews(id) {
    history.pushState({ fromNews: true }, "", "#news/" + id);
    return route();
  },
  returnToNews() {
    if (history.state?.fromNews) return history.back();
    history.replaceState(null, "", "#news");
    return route();
  },
  render, onDevice, onlineHome, user:()=>s.user, current:()=>s.page,
});
async function route() {
  const seq = ++sequence;
  if (location.hash === "#groups/feed") history.replaceState(null, "", "#news");
  const [page, id] = location.hash.slice(1).split("/");
  s.newsId = page === "news" ? id : "";
  s.boardId = page === "boards" ? id || "" : "";
  s.page =
    (!onDevice && ["people","admin","reports"].includes(page)) || ["groups","trade","boards","news"].includes(page)
      ? page
      : page === "visit" && id
        ? "visit"
        : navs.some((n) => n[0] === page)
          ? page
          : "home";
  s.draftProps = structuredClone(s.user?.props || []);
  s.draftDecor = s.user?.decor || "plain";
  s.lastShelf = false;
  s.draftRows = s.user?.shelfRows ?? 2;
  s.draft =
    s.page === "room" && id === "edit" && s.user
      ? structuredClone(s.items)
      : null;
  if (s.draft) history.replaceState(null, "", "#room");
  s.selected = null;
  if ($("#dialog").open) close();
  try {
    if (["people","admin","reports"].includes(s.page)) {
      if (!s.user) { $("#content").innerHTML=empty("user","온라인 로그인이 필요해요.","",btn("로그인","login","btn primary")); chrome();return; }
      await network.load(page,id);
      if(seq!==sequence) return;
    }
    if (social.active()) {
      const kind = social.kindFor(page,id);
      if (!onDevice && page==="trade" && s.user) await personal();
      const data = await api("social/"+kind);
      if(seq!==sequence) return;
      social.set(kind,data);
    }
    if (s.page === "boards" && (!onDevice || sampling())) {
      const boards = await api("boards");
      if (seq !== sequence) return;
      s.boards = boards;
      if (s.user) await personal();
      if (seq !== sequence) return;
    }
    if (s.page === "explore") {
      const rooms = demoSocial ? [] : await api("rooms");
      if (seq !== sequence) return;
      s.rooms = rooms;
    }
    if (s.page === "visit") {
      const local = neighbors.find((r) => r.user.id === id) || sampleParticipant(id);
      const r =
        local ||
        (id === "studio"
          ? { user: demoUser, items: demoItems }
          : await api("rooms/" + encodeURIComponent(id)));
      if (seq !== sequence) return;
      s.visit = r;
    }
    if (s.page === "requests" && s.user) {
      const rs = await api("requests");
      if (seq !== sequence) return;
      s.requests = rs;
      if (!onDevice) await center.load();
      if (seq!==sequence) return;
    }
    render();
    window.scrollTo(0, 0);
    const target=location.hash.split("/")[2];
    if (target && page==="requests") document.getElementById("activity-"+target)?.scrollIntoView({block:"center"});
    if (target && ["groups","trade"].includes(page) && !roomOrigin?.post) await social.action("detail",{dataset:{id:target}});
    resumeAfterVisit();
  } catch (e) {
    if (seq === sequence) {
      if (s.page==="visit") s.visit=null;
      chrome();
      $("#content").innerHTML = empty(
        "room",
        esc(e.message),
        s.page === "visit" ? "비공개이거나 현재 볼 수 없는 전시룸이에요." : "접근 권한이나 연결 상태를 확인해 주세요.",
        history.state?.profileVisit ? btn("돌아가기","visit-back") : btn("전시룸 둘러보기", "explore"),
      );
    }
  }
}
const label = () =>
  ["people","reports","admin"].includes(s.page) ? "커뮤니티" : social.active() ? social.label() : s.page === "boards"
    ? "도전 뽑기"
    : navs.find((n) => n[0] === s.page)?.[2] || "공개 전시룸";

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
  const active = ["visit", "boards","groups","trade","news"].includes(s.page) ? "explore" : s.page;
  const links = navs
    .map(
      ([p, i, n]) =>
        `<a class="nav-link ${active === p ? "active" : ""}" href="#${p}" ${active === p ? 'aria-current="page"' : ""}>${I(i, 20)}<span>${n}</span>${p === "requests" && counts() ? `<b>${counts()}</b>` : ""}</a>`,
    )
    .join("");
  $("#mobile-nav").innerHTML = links;
}
const sampling = () => onDevice && s.user?.id === "sample-device";
function settings() {
  const row = (icon, title, action, value = "") =>
    `<button class="preference" data-act="${action}"><i>${I(icon)}</i>${title}<small>${esc(value)}</small>${I("right", 16)}</button>`;
  const palette = palettes.find(
    ([key]) => key === document.documentElement.dataset.palette,
  );
  const banner = themes.home.find(([key]) => key === choiceFor("home").theme);
  const sample = sampling();
  return `<section class="preferences">
    <div class="my-profile"><button class="my-room-link" ${s.user?`data-act="visit-profile" data-id="${esc(s.user.id)}"`:'data-act="profile"'}>
      <img src="${portrait(s.user)}" alt="">
      <span><strong>${esc(s.user?.name || "로그인")}</strong>
      <small>${s.user ? esc(s.user.roomName) + " · " + (s.user.public ? "공개" : "비공개") : "계정을 만들고 내 전시룸을 시작하세요"}</small></span>
      </button>${ib("프로필 설정","profile","edit")}
    </div>
    <div class="preference-groups">
      <section><h2>나의 다이어리</h2><div>
        ${row("palette", "커스텀", "customize", palette[1])}
        ${row("room", "전시룸 설정", "custom-room")}
        ${row("tag", "카테고리 관리", "categories")}
      </div></section>
      <template id="custom-menu"><section><div>
        ${row("image", "홈 배너", "custom-home", banner?.[1] || "내 사진")}
        ${row("stack", "앱 배경", "custom-page")}
        ${row("room", "전시룸 설정", "custom-room")}
        ${row("palette", "최애 컬러", "palette", palette[1])}
      </div></section></template>
      <section><h2>계정 및 보관함</h2><div>
        ${row("user", s.user ? "프로필 설정" : "로그인 및 회원가입", "profile")}
        ${s.user && !onDevice ? (s.user.emailVerified
          ? '<p>이메일 인증 완료</p>'
          : row("user", "이메일 인증", "verify", s.user.verificationRequired ? "공개·거래 전 필요" : "선택")) : ""}
        ${onDevice && !sample ? row("box","개인 보관함 동기화","sync-personal") : ""}
        ${!onDevice && s.user ? row("user","내 활동 · 프로필","my-activity")+row("globe","컬렉터 검색 · 차단 · 신고","network"):""}
        ${!onDevice && s.user?.admin ? row("bell","운영자 대시보드","operations"):""}
        ${android && !onDevice && s.user ? row("bell","기기 알림 설정","activity-settings") : ""}
        ${row("bell", "알림 및 신청", "requests", counts() ? counts() + "건" : "")}
        ${
          onDevice
            ? row("globe", "온라인 로그인 · 회원가입", "connect") +
              row(
                "box",
                sample ? "내 보관함으로 전환" : "샘플 보관함 열기",
                "switch-storage",
                sample ? "샘플 사용 중" : "",
              ) + (sample && s.user.hasStarter ? row("box", localStorage.getItem("goods-sample-view")==="starter" ? "모찌서랍 샘플 열기" : "이전 샘플 보관함 열기", "sample-view") : "")
            : android
              ? row("box", "기기 보관함", "local-home")
              : ""
        }
      </div>
      ${onDevice ? "<p>샘플 보관함에서 추가하거나 바꾼 기록은 내 보관함과 별도로 저장돼요.</p>" : ""}
      </section>
    </div></section>`;
}
function stats(rows) {
  return `<div class="stats">${rows.map(([i, l, v, unit, color]) => `<div class="stat"><span class="stat-icon ${color}">${I(i, 21)}</span><div><small>${l}</small><strong>${v}<em>${unit}</em></strong></div></div>`).join("")}</div>`;
}
function home() {
  const items = s.items;
  const favorites = items.filter((g) => g.favorite).sort((a,b)=>Number(b.id===s.user?.pickId)-Number(a.id===s.user?.pickId));
  const badge = sampling()
    ? btn("샘플 종료", "switch-storage", "exit-sample")
    : s.user
      ? ""
      : '<span class="sample-tag">예시 컬렉션</span>';
  const xp = (s.user?.xp ?? 0) % perLevel;
  const favRail = s.user
    ? `<section class="collector-card" aria-label="내 프로필과 최애 픽">
      <button class="collector-info" data-act="visit-profile" data-id="${esc(s.user.id)}" aria-label="내 전시룸 보기">
        <img src="${portrait(s.user)}" alt="">
        <strong>${esc(s.user.name)}</strong>
        <span><b>Lv.${s.user.level}</b> ${xp} / ${perLevel} XP</span>
        <progress aria-label="경험치" value="${xp}" max="${perLevel}"></progress>
      </button>
      <section class="picks" aria-label="최애 바로가기"><button data-act="filter" data-val="즐겨찾기" class="pick-title">${I("heart", 17)} 최애 픽 ${I("right", 13)}</button><div>${favorites.length ? favorites.map((g) => `<button data-act="detail" data-id="${g.id}" aria-label="${esc(g.name)}"><img src="${g.photo || "/assets/bee.png"}" alt="" loading="lazy"><span>${esc(g.name)}</span></button>`).join("") : "<small>하트를 눌러 최애를 담아 보세요</small>"}</div></section>
    </section>`
    : "";
  return `<section class="hero">
   <div class="wall"></div><div class="hero-copy">
     <h1>${esc(s.user?.roomName || "나의 작은 수집방")}</h1>
     <div class="totals"><button data-act="reset">소장 굿즈 <b>${items.length}</b></button><i></i><button data-act="filter" data-val="즐겨찾기">${I("heart", 15)} 최애 <b>${favorites.length}</b></button></div>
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
  return `<div class="tools"><div class="tabs" aria-label="굿즈 분류">${filters.map((c) => btn(c === "즐겨찾기" ? "최애" : esc(c), "filter", s.filter === c ? "chip selected" : "chip", c === "즐겨찾기" ? "heart" : "", `data-val="${esc(c)}" aria-pressed="${s.filter === c}"`)).join("")}</div>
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
 <div class="starter-grid">${demoItems.map((g) => `<button class="starter-card" data-act="start-category" data-val="${g.category}"><div><img src="${g.photo || "/assets/bee.png"}" alt=""><span>${I("plus", 16)}</span></div><b>${g.category}</b></button>`).join("")}</div></section>`;
}
function tradeLabel(g) {
  if (g.reserved) return "예약 중";
  return g.boardId
    ? g.drawn
      ? "당첨 완료"
      : "도전 뽑기"
    : accessLabels[g.mode];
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
        ? "굿즈에 하트를 누르면 홈의 최애 픽에 추가돼요."
        : "검색어나 분류를 바꿔 보세요.",
      btn("전체 굿즈 보기", "reset"),
    );
  return `<div class="${s.view === "grid" ? "goods-grid" : "goods-list"}">${list
    .map(
      (
        g,
      ) => `<article class="goods"><button class="item-main" data-act="detail" data-id="${g.id}">
 <img loading="lazy" src="${g.photo || "/assets/bee.png"}" alt=""><span class="item-info"><span class="item-tags"><span class="badge cat${categories.indexOf(g.category)}">${esc(g.category)}</span>${g.placement ? `<span class="display-tag">${I("room", 12)} 전시 중</span>` : ""}${g.reserved || g.boardId || g.mode !== "keep" ? `<span class="badge cat2">${tradeLabel(g)}</span>` : ""}</span>
 <strong>${esc(g.name)}</strong>${g.series ? `<small>${esc(g.series)}</small>` : ""}</span>
 <span class="item-numbers"><strong>${money(g.price)}원</strong><small>${dotted(g.date)}</small></span></button>
 ${ib("최애 " + (g.favorite ? "해제" : "추가"), "favorite", "heart", `data-id="${g.id}" aria-pressed="${g.favorite}"`)}</article>`,
    )
    .join("")}</div>`;
}
const defaults = {
  home: { theme: "banner-08" },
  page: { theme: "plain", opacity: 25 },
  room: { theme: "oak" },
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
  room: shelfThemes,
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
document.addEventListener("load",e=>{
  if(e.target.matches?.(".mounted .standing")) restOnShelf(e.target);
},true);
let stopZoom;
function decorate() {
  paintWall($("#page-wall"), choiceFor("page"));
  if (s.page === "home") {
    const hero = choiceFor("home");
    paintWall($(".hero .wall"), hero);
    $(".hero").classList.toggle(
      "contrast",
      !hero.theme.startsWith("banner-") &&
        !["pouch", "sky"].includes(hero.theme),
    );
  }
  if (s.page === "explore" && $(".social-mine .wall"))
    paintWall($(".social-mine .wall"), choiceFor("room"));
  if (s.page === "room") {
    paintWall($("#stage .wall"), choiceFor("room"));
  }
  extendWalls();
  stopZoom?.();
  stopZoom = shelfZoom($("#stage"));
  trackMotion(!!$("#stage .hanging"));
}
function wallChoices(target) {
  if (target === "room") return themes.room.map(([key,name],index) => {
    const level=index+1, locked=!canUseShelf(key,s.user?.xp??0);
    return `<button type="button" data-act="${locked?"locked-theme":"preset"}" data-val="${key}" data-level="${level}"
      aria-label="${level>3?`Lv.${level} `:""}${name}${locked?" 잠김":""}">
      <span class="wall ${key}">${locked?`<i>${I("lock",13)} 잠김</i>`:""}</span>
      <span>${level>3?`<b>Lv.${level}</b> `:""}${name}</span></button>`;
  }).join("");
  const presets = themes[target].map(([key, name]) => {
    const badge =
      target === "home" && key === defaults.home.theme
        ? '<em class="default-badge">기본</em>'
        : "";
    return `<button type="button" data-act="preset" data-val="${key}"><span class="${wallClass(key)}">${badge}</span>${name}</button>`;
  });
  if (target === "home")
    presets.push(
      `<button type="button" data-act="choose-wall" data-val="photo"><span class="wall upload-tile">${I("camera", 22)}</span>내 사진 선택</button>`,
    );
  return presets.join("");
}
function showStyle(target) {
  area = target;
  const previous = choiceFor(target);
  draft = { ...previous };

  modal(
    target === "room" ? "전시룸 설정" : "내 취향으로 꾸미기",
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
 <section class="wall-form${target === "home" ? " banner-form" : target==="room"?" room-form":""}">
 ${target==="room" && s.user ? `<label>전시룸 이름<input id="room-title" maxlength="44" required value="${esc(s.user.roomName)}"></label>
 ${!onDevice ? `<label class="toggle-row"><span><b>전시룸 공개</b><small>프로필과 공개 굿즈, 전시 배치를 보여 줘요.</small></span><input type="checkbox" id="room-public" ${s.user.public?"checked":""}></label>`:""}`:""}
 ${target==="room"?'<strong>선반 테마</strong>':""}
 <div class="wall-preview ${target}"><div class="wall"></div>${target === "home" ? `<b>${esc(s.user?.roomName || "나의 작은 수집방")}</b>` : target === "page" ? "<b>내 굿즈</b>" : ""}</div>
 <div class="wall-choices">${wallChoices(target)}</div>
 ${target==="room"?'<div class="unlock-info" role="status"></div>':""}
 <div class="wall-upload">${target === "home" ? '<strong aria-live="polite"></strong>' : btn("내 사진 선택", "choose-wall", "btn", "camera")}<input hidden type="file" id="wall-file" accept="image/*">${btn("기본값 복원", "default-wall", "text-btn")}</div>
 <div class="adjust" hidden>${[["zoom", "확대", 100, 260], ["x", "좌우 위치", 0, 100], ["y", "상하 위치", 0, 100], ...(target === "page" ? [["opacity", "선명도", 10, 70]] : [])].map(([key, name, min, max]) => `<label>${name}<input type="range" data-adjust="${key}" min="${min}" max="${max}"><output></output></label>`).join("")}</div>
 <p class="hint">${target === "room" && !onDevice && s.user ? "기본 테마는 공개한 방에도 적용돼요. 내 사진은 이 기기에서만 보여요." : "선택한 배경 사진은 이 기기에만 저장돼요."}</p>
 <p class="form-error" role="alert"></p>${btn(target==="room"?"변경 저장":"배경 적용", "save-wall", "btn primary wide", "check")}</section>`,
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
  if (area==="room") {
    $(".unlock-info").textContent="";
    $('[data-act="save-wall"]').disabled=false;
  }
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
  const roomName = $("#room-title")?.value.trim();
  if (target==="room" && s.user && !roomName) {
    $(".room-form .form-error").textContent="전시룸 이름을 입력해 주세요.";
    $("#room-title").focus();
    return;
  }
  const roomPublic = $("#room-public")?.checked ?? s.user?.public;
  const previous = cache;
  const next = { ...cache, [target]: value };
  try {
    await stored(key, next);
    if (target === "room" && s.user) {
      try {
        s.user = await api("profile", "PATCH", {
          roomName, public: roomPublic,
          theme: value.theme==="photo" ? s.user.theme : value.theme,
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
    toast(target==="room"?"전시룸 설정을 저장했어요.":"선택한 배경을 적용했어요.");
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

const currentRows = () => s.draft ? s.draftRows : (s.user?.shelfRows ?? 2);
function stageSize(rows = 2) {
  return `data-rows="${rows}" style="aspect-ratio:160 / ${shelfHeight(rows)}"`;
}
function extendWalls() {
  for (const stage of document.querySelectorAll(".stage[data-rows]")) {
    const rows = Number(stage.dataset.rows);
    const wall = stage.querySelector(".wall");
    if (rows <= 2 || !wall || wall.classList.contains("photo")) continue;
    const height = shelfHeight(rows);
    wall.style.bottom = "auto";
    wall.style.height = 10000 / height + "%";
    for (let i = 2; i < rows; i++) {
      const section = document.createElement("div");
      section.className = "shelf-section";
      section.style.top = (88 + (i - 2) * 39) * 100 / height + "%";
      const slice = document.createElement("div");
      slice.className = wall.className;
      slice.style.top = -4900 / (height - 88 - (i - 2) * 39) + "%";
      slice.style.height = 10000 / (height - 88 - (i - 2) * 39) + "%";
      section.append(slice);
      stage.append(section);
    }
  }
}
function piece(g, rows, preview=false) {
  const p = g.kind ? anchored(g,rows,g.x,g.row) : snap(g,rows);
  const editing = !preview && s.draft;
  const tag = preview || (g.kind && !editing) ? "span" : "button";
  const src = g.photo || (g.cutout != null ? "/api/photos/" + g.id + (g.cutout ? "?cutout" : "") : "/assets/bee.png");
  const chosen = editing && s.selected === g.id;
  const hanging = g.category === "키링";
  const act = editing ? "select-art" : hanging && !preview ? "swing" : "detail";
  const control = tag === "span" ? "" : `data-act="${act}" data-id="${esc(g.id)}" aria-label="${esc(g.name)}${act==="swing"?" 흔들기":""}"`;
  return `<${tag} class="art mounted${chosen?" chosen":""}${hanging?" hanging":""}${g.kind?" prop":""}" ${control} style="left:${p.x}%;top:${p.y}%;width:${p.size}%">${layers(g,src)}</${tag}>`;
}
function furnishings(user,rows,preview) {
  const edit = !preview && s.draft;
  const list = edit ? s.draftProps : user.props || [];
  return lighting(edit ? s.draftDecor : user.decor,rows) + list.map((g,i)=>
    piece({...g,id:"prop:"+i,name:props[g.kind]},rows,preview)).join("");
}
function selectedPiece(id) {
  if (!id) return null;
  return id.startsWith("prop:") ? s.draftProps[Number(id.slice(5))] : s.draft.find(g=>g.id===id);
}
function tools() {
  const picked = selectedPiece(s.selected);
  const title = picked ? esc(picked.name || props[picked.kind]) : "끌어서 선반 사이로 옮겨 보세요";
  const buttons = (list,act)=>Object.entries(list).map(([key,label])=>
    btn(label,act,"chip","",`data-val="${key}"`+(act==="mood" ? ` aria-pressed="${s.draftDecor===key}"`:""))).join("");
  return `<div class="shelf-tools">
  <div><b>분위기</b>${buttons(moods,"mood")}</div>
  <div><b>소품</b>${buttons(props,"add-prop")}</div>
  <div><b>선반 ${currentRows()}줄</b>${btn("선반 추가","add-shelf","btn small","plus")}${btn("편집 취소","cancel-layout","text-btn")}</div>
  <div><span>${title}</span>${picked ? btn(picked.kind?"소품 빼기":"전시 해제","remove-art","btn small"):""}</div></div>`;
}
function room() {
  const visit = s.page === "visit",
    u = visit ? s.visit.user : me(),
    items = s.draft || activeItems(),
    shown = items.filter((g) => g.placement);
  const action = visit
    ? history.state?.profileVisit ? btn("돌아가기","visit-back","btn") : btn("전시룸 목록", "explore", "btn", "globe")
    : s.draft
      ? btn("배치 저장", "save-layout", "btn primary", "check")
      : btn("방 꾸미기", "edit-room", "btn primary", "edit");
  const controls = s.draft ? tools() : "";
  const rows = visit ? u.shelfRows ?? 2 : currentRows();
  return `<section class="display-wrap">${visit ? `<div class="neighbor-visit">${neighborIntro(u,items)}${!onDevice && !u.local && s.user?`<a class="btn small" href="#people/${u.id}">프로필 보기</a>`:""}${u.bio?`<p>${esc(u.bio)}</p>`:""}</div>` : ""}<div class="display-bar">
    <div class="room-meta"><strong>${esc(u.roomName)}</strong><span>${I(u.public ? "globe" : "lock", 14)} ${visit ? esc(u.name) : u.public ? "공개" : "비공개"} · 전시 ${shown.length}개</span></div>
    <div class="room-actions">${visit ? action : (s.draft ? btn("자동 정렬", "arrange", "btn small", "grid") : "") + action}</div>
    </div><div class="shelf-window"><div class="stage ${u.theme} ${s.draft ? "editing" : ""}" id="stage" ${stageSize(visit ? u.shelfRows : currentRows())}><div class="wall ${u.theme}"></div>${furnishings(u,rows,false)}${shown.map(g=>piece(g,rows)).join("")}${shown.length || s.draft || u.props?.length ? "" : visit ? '<span class="stage-empty">아직 전시한 굿즈가 없어요.</span>' : s.draft ? '<span class="stage-empty">아래에서 굿즈를 골라 주세요.</span>' : items.length ? btn("첫 굿즈 배치하기", "edit-room", "btn stage-empty", "plus") : btn("전시할 굿즈 등록", "add", "btn stage-empty", "plus")}</div>${s.draft ? "" : `<div class="zoom-controls" role="group" aria-label="선반 확대">
    <button type="button" data-zoom="out" aria-label="선반 축소">−</button>
    <button type="button" data-zoom="reset" aria-label="원래 크기">100%</button>
    <button type="button" data-zoom="in" aria-label="선반 확대">＋</button></div>`}</div>${controls}</section>
 <div class="section-head"><h2>${s.draft ? "배치할 굿즈" : "소장 굿즈"} <b>${items.length}</b></h2>${!visit && !s.draft ? btn("전시룸 설정", "custom-room", "btn small", "settings") : ""}${u.public && !u.local && !s.draft ? btn("링크 복사", "share", "btn small", "share", `data-id="${u.id}"`) : ""}</div>
 <div class="tray">${items.map((g) => `<button data-act="${s.draft ? "place" : "detail"}" data-id="${g.id}" class="tray-card"><img src="${g.photo || "/assets/bee.png"}" alt=""><span><b>${esc(g.name)}</b><small>${s.draft ? (g.placement ? "전시 중" : "배치하기") : tradeLabel(g)}</small></span></button>`).join("")}</div>${items.length ? "" : empty("box", "아직 등록된 굿즈가 없어요", visit ? "컬렉터가 굿즈를 추가하면 여기에 표시돼요." : "컬렉션에 굿즈를 먼저 등록해 주세요.", visit ? "" : btn("굿즈 등록", "add") + (onDevice && !sampling() ? btn("샘플로 꾸미기", "switch-storage", "text-btn", "spark", 'data-val="room"') : ""))}`;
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
function amountPad(goods = false) {
  const keys = [
    "1",
    "2",
    "3",
    "⌫",
    "4",
    "5",
    "6",
    goods ? "+천" : "±",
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
  return `<div class="amount-pad">${keys.map((k) => btn(k, "pad", "pad-key", "", "data-val=" + k + ` aria-label="${keyLabels[k] || k}"`)).join("")}</div>`;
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
  modal(
    (sampling() ? "샘플 · " : "") + (record ? "내역 수정" : "가계부 등록"),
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
      ${amountPad()}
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
  const form = $("#entry-form") || $("#goods-form");
  const editor = form.querySelector(".price-editor");
  const input = editor ? editor.querySelector("output") : form.elements.price;
  if (key === "완료") {
    if (editor) {
      form.elements.price.value = input.value || "0";
      editor.hidden = true;
    } else form.elements.name.focus();
    return;
  }
  if (key === "±") {
    setKind(form.dataset.kind === "income" ? "expense" : "income");
    return;
  }
  let raw = input.value.replaceAll(",", "");
  if (key.startsWith("+")) {
    const next = Number(raw) + {"+천": 1000, "+만원": 10000, "+오만원": 50000}[key];
    if (next > 9999999999 || !Number.isSafeInteger(next)) return;
    raw = String(next);
  } else if (key === "C") raw = "";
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
    (sampling() ? btn("샘플 종료", "switch-storage", "exit-sample") : "") +
    "</div>" +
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
    <p>뭐아요 온라인 계정에 로그인하면 공개 전시룸과 구매·교환 신청을 이용할 수 있어요.</p>
    <p>개인 보관함은 기본적으로 이 기기에 저장돼요. 로그인 후 기기 설정에서 직접 동기화할 수 있어요. 샘플은 제외됩니다.</p>
    <a class="btn green" href="${onlineHome}#${page}">서버 연결하기 ${I("arrow", 16)}</a></div>`;
}
function marketTabs() {
  const links = [["explore","전시룸","room"],["news","소식","book"],["groups","모임","group"],["trade","트레이드","arrows"]];
  const active = s.page === "boards" ? "trade" : s.page;
  return `<nav class="market-tabs" aria-label="소통 메뉴">${links.map(([key,name,icon])=>`<a href="#${key}" ${active===key?'aria-current="page"':""}>${I(icon,17)}${name}</a>`).join("")}</nav>` + social.subnav();
}
function roomCover(user, items, own = false) {
  return `<div class="stage room-preview ${user.theme}" aria-hidden="true" ${stageSize(user.shelfRows)}>
    <div class="wall ${user.theme}"></div>
    ${furnishings(user,user.shelfRows ?? 2,true)}
    ${items.filter(g=>g.placement).map(g=>piece(g,user.shelfRows ?? 2,true)).join("")}
  </div>`;
}
function neighborIntro(user, items) {
  const favorite = user.local ? items[user.pick] : user.pick;
  return `<header class="neighbor-intro">
    <img src="${user.local ? favorite.photo : portrait(user)}" alt="">
    <div><strong>${esc(user.name)}</strong> <b>Lv.${user.level||1}</b>
    ${favorite?`<small>${I("heart", 13)} 최애 ${esc(favorite.name)}</small>`:""}</div>
    <em>${I("box",14)} ${user.count??items.length}개</em>
  </header>`;
}

function neighborCard(user) {
  return `<a class="room-card neighbor-card" href="#visit/${user.id}">
    ${neighborIntro(user,user.pieces)}
    ${roomCover(user,user.pieces)}
    <footer><h2>${esc(user.roomName)} ${I("right",16)}</h2>
    ${user.bio?`<p>${esc(user.bio)}</p>`:""}</footer></a>`;
}

function explore() {
  const mine = s.user;
  const rooms = demoSocial
    ? neighbors.map(({ user, items }) => ({
        ...user,
        count: items.length,
        pieces: items,
      }))
    : s.rooms.filter((u) => u.id !== mine?.id);
  const ownCard = mine
    ? `<section class="social-mine"><button type="button" class="card-action" aria-label="내 전시룸 보기" data-act="visit-profile" data-id="${esc(mine.id)}"></button>
 ${roomCover(mine, s.items, true)}
 <div><small>${I(mine.public ? "globe" : "lock", 14)} ${sampling() ? "샘플 보관함" : mine.public ? "공개 중" : "나만 볼 수 있어요"}</small>
 <h2>${esc(mine.roomName)}</h2>
 <div class="room-actions">${btn("내 방 꾸미기", "decorate-mine", "btn primary small", "edit")}</div></div></section>`
    : "";
  return (
    marketTabs() +
    (!onDevice && s.user?`<div class="actions">${btn("컬렉터 찾기","network","btn small","user")}<a class="btn small" href="#requests/chats">채팅</a><a class="btn small" href="#requests/watch">찜한 거래</a></div>`:"")+
    ownCard +
    `<div class="community-filter"><strong>${demoSocial ? "이웃 둘러보기" : "공개 전시룸"} <span>${rooms.length}</span></strong>
 <button role="switch" aria-checked="${demoSocial}" data-act="demo-social">테스트 모드<i></i></button></div>
 ${demoSocial || !onDevice ? "" : connectPanel("explore")}
 <div class="rooms-grid">${rooms
   .map(neighborCard)
   .join("")}</div>
 ${!rooms.length && !onDevice ? empty("room", "아직 공개된 전시룸이 없어요", "테스트 모드를 켜면 이웃의 방을 둘러볼 수 있어요.") : ""}`
  );
}

function requests() {
  if (onDevice && !sampling()) return connectPanel("requests");
  if (!s.user)
    return empty(
      "inbox",
      "내 알림 열기",
      "로그인하면 주고받은 신청을 확인할 수 있어요.",
      btn("로그인", "login", "btn primary"),
    );
  const received = s.inbox === "received",
    rs = s.requests.filter((r) => (r.owner === s.user.id) === received);
  return `<div class="tabs inbox-tabs">${btn("받은 신청", "received", received ? "chip selected" : "chip")}${btn("보낸 신청", "sent", received ? "chip" : "chip selected")}${btn("도전 뽑기", "open-boards", "chip", "ticket")}</div>${
    rs
      .map((r) =>
        r.kind === "draw"
          ? drawRequest(r, received)
          : `<article class="request panel" id="activity-${r.id}">${r.tradeId?`<a class="btn small" href="#requests/deals/${r.tradeId}">거래 내역</a>`:""}<div><span class="badge cat1">${r.kind === "sell" ? "구매" : "교환"} 신청</span> <span class="status">${statusNames[r.status]}</span></div>${sampling() && r.demoPhoto ? `<a class="sent-item" href="#visit/${r.owner}"><img src="${r.demoPhoto}" alt=""><div><h3>${esc(r.goodsName)}</h3><small>${esc(r.ownerName)} · ${dotted(r.created.slice(0,10))}</small></div>${I("right",18)}</a>` : `<h3>${esc(r.goodsName)}</h3><small>${received ? "보낸 사람 " + profileButton(r.sender,r.senderName) : "받는 사람 " + profileButton(r.owner,r.ownerName)} · ${dotted(r.created.slice(0, 10))}</small>` }<p>${esc(r.message)}</p>${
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
        ? "전시룸을 공개하고 굿즈의 상태를 설정해 보세요."
        : "공개 전시룸에서 구매·교환 가능한 굿즈를 찾아보세요.",
      received
        ? btn("전시룸 설정", "custom-room")
        : btn("전시룸 둘러보기", "explore"),
    )
  }`;
}
function render() {
  chrome();
  const pages = {
    people:network.html,admin:network.html,reports:network.html,
    home,
    room,
    visit: room,
    ledger,
    explore,
    requests:()=>onDevice || !s.user ? requests() : center.html(requests,pendingCount()),
    settings,
    boards: boardPage,
    news: () => s.newsId ? social.article(s.newsId) : marketTabs()+social.html(),
    groups: ()=>marketTabs()+social.html(),
    trade: ()=>marketTabs()+social.html(),
  };
  $("#content").innerHTML = pages[s.page]();
  decorate();
  $("#content").setAttribute("aria-busy", "false");
  $("#content").setAttribute("aria-label", label());
  document.title = label() + " · 뭐아요";
}

function authForm(register) {
  modal(
    register ? "내 컬렉션 시작하기" : "로그인",
    `<p class="form-intro">${register ? "계정을 만들면 사진과 전시룸을 여러 기기에서 열 수 있어요." : "이메일로 나의 컬렉션에 로그인하세요."}</p><form id="auth" data-register="${register}">${register ? '<p class="form-intro">가입 후 설정에서 이메일 소유 확인을 진행하세요. 새 계정의 공개·거래·뽑기에 필요합니다. 닉네임은 중복 사용할 수 없습니다.</p>' : ""}${register ? '<label>닉네임<input name="name" required maxlength="24" autocomplete="nickname" placeholder="전시룸에서 사용할 이름"></label>' : ""}<label>이메일<input type="email" name="email" required maxlength="254" autocomplete="email" placeholder="you@example.com"></label><label>비밀번호<input type="password" name="password" required maxlength="128" ${register ? 'minlength="8" autocomplete="new-password"' : 'autocomplete="current-password"'} placeholder="${register ? "8자 이상 입력" : "비밀번호 입력"}"></label><p class="form-error" role="alert"></p><button class="btn primary wide">${register ? "계정 만들기" : "로그인"}</button></form><div class="switch-auth">${register ? "이미 계정이 있나요?" : "처음 방문하셨나요?"} ${btn(register ? "로그인" : "회원가입", register ? "auth-login" : "auth-register", "text-btn")}</div>`,
  );
}
const defaultAvatar = "/assets/headphone-cat.png";
function portrait(user) {
  return esc(user?.avatar || defaultAvatar);
}
function progressText(user) {
  const remaining = perLevel - user.xp % perLevel;
  const next = shelfThemes.find(([key]) => !canUseShelf(key,user.xp));
  return next ? `Lv.${shelfThemes.indexOf(next)+1} · ${next[1]}까지 ${(shelfThemes.indexOf(next)*perLevel-user.xp)} XP`
    : `다음 레벨까지 ${remaining} XP`;
}
async function syncCollector(message) {
  const before=s.user.level;
  const {user}=await api("me").catch(()=>({user:null}));
  if(!user || s.user?.id!==user.id) return message;
  s.user=user;
  if(user.level<=before) return message;
  const theme=user.level>=4 && shelfThemes[user.level-1];
  return `Lv.${user.level} 달성! ${theme ? theme[1]+" 선반을 열었어요." : "레벨이 올랐어요."}`;
}
function profile() {
  const u=s.user;
  if(!u) return authForm(false);
  const eligible=s.items.filter(g=>onDevice || g.visible || g.id===u.pickId);
  eligible.sort((a,b)=>Number(b.favorite)-Number(a.favorite));
  const selected=eligible.find(g=>g.id===u.pickId);
  modal("내 프로필",`<form id="profile-form">
    <section class="profile-top">
      <label class="portrait-edit"><img src="${portrait(u)}" alt="프로필"><span>${I("camera",16)}</span>
        <input type="file" accept="image/*" aria-label="프로필 사진 변경"></label>
      <div><strong>Lv.${u.level}</strong><span>${u.xp%perLevel} / ${perLevel} XP</span>
        <progress aria-label="경험치" value="${u.xp%perLevel}" max="${perLevel}"></progress>
        <small>${progressText(u)}</small></div>
    </section>
    <button type="button" class="text-btn reset-avatar" ${u.avatar?"":"hidden"}>기본 사진으로 변경</button>
    <details class="xp-help"><summary>경험치는 어떻게 쌓이나요?</summary>
      소장 굿즈 한 개당 ${perItem} XP, 전시 중인 굿즈 한 개당 ${perDisplay} XP를 더해요. 지금까지 가장 높았던 합계를 유지하고 ${perLevel} XP마다 레벨이 올라요.</details>
    <label>닉네임<input name="name" maxlength="24" required value="${esc(u.name)}"></label>
    <label>자기소개<textarea name="bio" maxlength="100" rows="2" placeholder="좋아하는 작품이나 수집 이야기를 들려주세요">${esc(u.bio||"")}</textarea></label>
    <label>대표 최애<div class="pick-row"><img alt="" ${selected?'src="'+esc(selected.photo || "/assets/bee.png")+'"':"hidden"}>
    ${pick("대표 최애",[["","선택 안 함"],...eligible.map(g=>[g.id,g.name+(g.series?" · "+g.series:"")])],u.pickId,'name="pickId"')}</div></label>
    <p class="hint">${onDevice?"대표 최애는 최애 픽 맨 앞에 표시돼요. 기기 기록은 앱을 삭제하면 사라져요.":"전시룸을 공개하면 사진과 소개, 레벨, 대표 최애가 보여요. 공개 굿즈를 선택하면 최애 픽 맨 앞에 표시돼요."}</p>
    <p class="form-error" role="alert"></p><div class="actions">${onDevice?"":btn("로그아웃","logout","text-btn")}<button type="submit" class="btn primary wide">변경 저장</button></div></form>`);
  const f=$("#profile-form"), input=f.querySelector('[type=file]'), reset=f.querySelector(".reset-avatar");
  const img=f.querySelector(".portrait-edit img"),save=f.querySelector("[type=submit]");
  f.elements.pickId.onchange=()=>{
    const item=eligible.find(g=>g.id===f.elements.pickId.value);
    const thumb=f.querySelector(".pick-row img");
    thumb.hidden=!item;
    if(item) thumb.src=item.photo || "/assets/bee.png";
  };
  reset.onclick=()=>{img.src=defaultAvatar;f.avatarChange=null;reset.hidden=true};
  input.onchange=async()=>{
    const file=input.files[0];
    if(!file)return;
    input.value="";
    input.disabled=save.disabled=reset.disabled=true;
    const err=f.querySelector(".form-error");
    err.textContent="";
    try {
      const bitmap=await createImageBitmap(file);
      const side=Math.min(bitmap.width,bitmap.height);
      const canvas=document.createElement("canvas");
      canvas.width=canvas.height=320;
      const ctx=canvas.getContext("2d");
      ctx.fillStyle="#fff";
      ctx.fillRect(0,0,320,320);
      ctx.drawImage(bitmap,(bitmap.width-side)/2,(bitmap.height-side)/2,side,side,0,0,320,320);
      bitmap.close();
      img.src=f.avatarChange=canvas.toDataURL("image/jpeg",.88);
      reset.hidden=false;
    }catch{err.textContent="사진을 읽지 못했어요. 다른 사진을 선택해 주세요."}
    finally{input.disabled=save.disabled=reset.disabled=false}
  };
}

const today = () => {
  const now = new Date();
  return new Date(now - now.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
};
function categoryControls() {
  return `<div class="category-add">
    <input aria-label="새 카테고리" maxlength="24" placeholder="예) 생일카페 특전">
    ${btn("추가", "category-add", "btn small", "plus")}
    <small role="status"></small>
  </div>`;
}
function manageCategories() {
  const custom = categories.slice(builtIn.length);
  modal("카테고리 관리", `${categoryControls()}
    <p class="hint">직접 만든 분류는 최대 50개까지 사용할 수 있어요. 삭제하면 해당 굿즈와 가계부 내역은 기타로 이동합니다.</p>
    ${custom.map(c => `<div class="category-row"><span>${esc(c)}</span>
    ${btn("삭제","category-remove","text-btn","","data-val=\"" + esc(c) + "\"")}</div>`).join("")}`);
}
async function addCategory(el) {
  const box = el.closest(".category-add");
  const field = box.querySelector("input");
  const status = box.querySelector("small");
  try {
    const name = categoryName(field.value, categories.slice(builtIn.length));
    const custom = await api("categories", "POST", { name });
    categories = [...new Set([...builtIn, ...custom])];
    if (!el.form) return manageCategories();
    const select = el.form.elements.category;
    select.add(new Option(name, name, true, true));
    select.dispatchEvent(new Event("change"));
    field.value = "";
    status.textContent = name + " 분류를 추가했어요.";
  } catch (err) {
    status.textContent = err.message;
  }
}
function prepareGoodsInputs(form) {
  const { price, series } = form.elements;
  const editor = form.querySelector(".price-editor");
  function showPrice() {
    if (!editor.hidden) return;
    editor.querySelector("output").value = price.value || "0";
    editor.hidden = false;
    editor.scrollIntoView({block:"nearest"});
  }
  price.addEventListener("click", showPrice);
  price.addEventListener("keydown", e => {
    if (["Enter", " "].includes(e.key)) {
      e.preventDefault();
      showPrice();
    }
  });
  const tags = form.querySelector(".tag-list");
  const recent = [...s.items, ...s.entries].sort((a,b) => b.date.localeCompare(a.date)).map(g => g.series);
  let popular = [];
  function refresh() {
    const term = series.value.trim().toLowerCase();
    const shown = new Set();
    tags.replaceChildren();
    for (const [label, values] of [["내 기록", recent], ["공개 인기", popular]]) {
      const row = document.createElement("div");
      row.textContent = label;
      for (const value of values) {
        if (!value || shown.has(value) || !value.toLowerCase().includes(term)) continue;
        const choice = document.createElement("button");
        choice.type = "button";
        choice.className = "chip";
        choice.textContent = value;
        choice.onclick = () => { series.value = value; refresh(); };
        row.append(choice);
        shown.add(value);
        if (row.childElementCount >= 5) break;
      }
      if (row.childElementCount) tags.append(row);
    }
  }
  series.addEventListener("input", refresh);
  refresh();
  if (!onDevice) api("tags").then(values => { popular = values; refresh(); }).catch(() => {});
}
function verificationDialog() {
  modal("이메일 인증", `<form id="verification-form">
    <p class="form-intro">${esc(s.user.email)} 주소의 소유 여부를 확인합니다. 실명 인증은 포함하지 않습니다.</p>
    ${btn("인증번호 받기", "send-code", "btn")}
    <small role="status"></small>
    <label>인증번호<input required name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" placeholder="숫자 6자리"></label>
    <p class="form-error" role="alert"></p>
    <button class="btn primary" type="submit">인증 완료</button>
    </form>`);
}
function displayFields(form) {
  const c=form.elements.category.value;
  form.querySelector(".goods-scale").hidden=!variable(c);
  form.querySelector(".mount-note").textContent=c==="키링" ? "각 선반의 천장에 고리로 걸려요." :
    c==="가챠" ? "뚜껑이 열린 투명 캡슐에 담겨요." :
    variable(c) ? "선택한 크기로 선반 위에 놓여요." : "분류에 맞는 크기로 전시돼요.";
}
function goodsForm(g, category) {
  prepareCutout();
  const collecting = g?.kind === "expense";
  modal(
    (sampling() ? "샘플 · " : "") +
      (collecting ? "컬렉션 등록" : g ? "굿즈 수정" : "굿즈 등록"),
    `<form id="goods-form" data-id="${collecting ? "" : g?.id || ""}" data-purchase="${collecting ? g.id : ""}">${collecting ? `<div class="entry-source"><span>${I("wallet", 16)} 구매 기록을 불러왔어요.</span>${btn("기록 수정", "edit-entry", "text-btn", "edit", `data-id="${g.id}"`)}</div>` : ""}<div class="photo-upload ${g?.photo ? "has-picture" : ""}"><div id="photo-preview">${g?.photo ? `<img src="${g.photo || "/assets/bee.png"}" alt="등록된 사진">` : I("camera", 35)}</div><div><b>굿즈 사진</b><small class="photo-status" aria-live="polite">${g?.photo ? "선택한 사진만 저장돼요." : "사진을 넣으면 자동으로 배경을 지워요."}</small><div class="actions">${btn("사진 선택", "upload", "btn small")}${btn("촬영", "capture", "btn small", "camera")}</div>
 ${g?.photo ? btn("배경 지우기", "cut-existing", "text-btn", "spark") : ""}
 <div class="photo-modes" role="group" aria-label="저장할 사진" hidden>
 ${btn("배경 제거", "photo-mode", "chip", "", 'data-val="cutout"')}${btn("원본", "photo-mode", "chip", "", 'data-val="original"')}
 </div></div><input hidden type="file" id="file" accept="image/*"><input hidden type="file" id="camera" capture="environment" accept="image/*"></div>
 <label>굿즈 이름<input name="name" value="${esc(g?.name)}" placeholder="예) 첫 팬미팅 한정 포토카드" required maxlength="80"></label><div class="form-cols"><label>카테고리${pick(
   "카테고리",
   categories.map((c) => [c, c]),
   g?.category || category || categories[0],
   'name="category"',
 )}</label><label>작품 · 그룹 · 멤버<input name="series" value="${esc(g?.series)}" maxlength="80" autocomplete="off" placeholder="직접 입력 또는 추천"></label></div>
 <div class="tag-list"></div>
 <label class="goods-scale">전시 크기${pick("전시 크기",Object.entries(sizes),g?.displaySize||"medium",'name="displaySize"')}</label>
 <small class="mount-note"></small>
 <details class="category-inline"><summary>새 카테고리 추가</summary>${categoryControls()}</details><div class="form-cols"><label>구매일<input type="date" name="date" value="${g?.date || today()}" required></label><label>구매 가격 (원)<input type="text" inputmode="none" readonly name="price" value="${g ? money(g.price) : ""}" placeholder="금액 입력"></label></div>
 <section class="price-editor" hidden>
 <div class="price-display"><span>구매 가격</span><output></output> 원</div>
 <div class="actions">${["+만원", "+오만원"].map(k => btn(k, "pad", "chip", "", `data-val="${k}"`)).join("")}${btn("취소", "price-cancel", "text-btn")}</div>
 ${amountPad(true)}</section>
 ${onDevice ? '<input type="hidden" name="mode" value="keep"><p class="form-intro">기기 보관함은 비공개입니다. 온라인 계정에서 공개 범위와 상태를 설정할 수 있어요.</p>' : `<label class="toggle-row"><span><b>굿즈 공개</b><small>전시룸도 공개해야 다른 사람이 볼 수 있어요. 비공개로 바꾸면 대기 중인 신청이 종료됩니다.</small></span><input type="checkbox" name="visible" ${g?.visible ? "checked" : ""}></label><label>상태${pick("상태", Object.entries(accessLabels), g?.mode || "keep", 'name="mode"')}</label>`}<label>나만의 메모<textarea name="note" rows="2" maxlength="2000" placeholder="구매처나 기억하고 싶은 이야기를 적어 주세요.">${esc(g?.note)}</textarea></label><p class="form-error" role="alert"></p><button type="submit" class="btn primary wide">${collecting ? "컬렉션에 등록" : g ? "수정 저장" : "굿즈 등록하기"}</button></form>`,
  );
  const form=$("#goods-form");
  prepareGoodsInputs(form);
  displayFields(form);
  form.elements.category.addEventListener("change",()=>displayFields(form));
}
function detail(id) {
  const g = activeItems().find((g) => g.id === id);
  if (!g) return;
  publicItem = s.page === "visit";
  const own = s.user && !publicItem;
  modal(
    "굿즈 상세",
    `<div class="detail-photo"><img src="${g.photo || "/assets/bee.png"}" alt="${esc(g.name)}"></div><div class="detail-title"><span class="badge cat${categories.indexOf(g.category)}">${esc(g.category)}</span><h3>${esc(g.name)}</h3><p>${esc(g.series || "시리즈 미지정")}</p></div><dl class="detail-fields">${!publicItem ? `<dt>구매 가격</dt><dd>${money(g.price)}원</dd><dt>구매일</dt><dd>${dotted(g.date)}</dd>` : ""}${!onDevice && !publicItem ? `<dt>공개 설정</dt><dd>${g.visible ? (s.user?.public ? "공개" : "전시룸 비공개") : "비공개"}</dd>` : ""}${variable(g.category)?`<dt>전시 크기</dt><dd>${sizes[g.displaySize]||"중형"}</dd>`:""}<dt>상태</dt><dd>${tradeLabel(g)}${publicItem && s.visit.user.local && g.mode !== "keep" ? " · 체험용" : ""}</dd></dl>${publicItem && s.visit.user.local && g.caption ? `<p class="note">${esc(g.caption)}</p>`:""}${!publicItem && g.note ? `<h4>나만의 메모</h4><p class="note">${esc(g.note)}</p>` : ""}<div class="actions">${
      g.boardId
        ? `<a class="btn primary" href="#boards/${g.boardId}">뽑기판 보기</a>`
        : own
          ? btn("삭제", "delete", "btn danger", "", `data-id="${id}"`) +
            btn(
              g.placement ? "전시 해제" : "내 방에 전시",
              "display-item",
              "btn",
              "room",
              `data-id="${id}"`,
            ) +
            btn("수정", "edit", "btn green", "edit", `data-id="${id}"`)
          : publicItem && !s.visit.user.local && s.visit.user.id !== s.user?.id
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
  if (s.visit?.user.local) return;
  const g = activeItems().find((x) => x.id === id);
  if (!g) return;
  const type = kind === "sell" ? "구매" : "교환";
  modal(
    type + " 신청",
    `<p class="form-intro"><b>${esc(g.name)}</b> · ${esc(s.visit.user.name)} 컬렉터에게 보내요.</p><form id="request-form" data-id="${id}" data-kind="${kind}"><label>신청 메시지<textarea rows="4" name="message" required maxlength="600" placeholder="${kind === "trade" ? "교환하고 싶은 굿즈와 제안을 알려 주세요." : "희망 가격과 구매 제안을 알려 주세요."}"></textarea></label><p class="form-error" role="alert"></p><button class="btn primary wide">신청 보내기</button></form>`,
  );
}
function confirmAction(title, message, action, id, val = "", label = "확인") {
  const prize = action==="board-run" && (s.boards.find(b=>b.id===id)?.prizes[0] ||
    s.requests.find(r=>r.board===id)?.topPrize);
  modal(
    title,
    `${prize?topPrize(prize):""}<p class="form-intro">${esc(message)}</p><div class="actions">${btn("돌아가기", "close")}${btn(label, action, "btn green", "", `data-id="${esc(id)}" data-val="${esc(val)}"`)}</div>`,
  );
}
function freeSpot(g) {
  const rows = currentRows();
  const all = s.draft ? [...s.draft,...s.draftProps] : [...s.items,...(s.user.props||[])];
  return vacant(g,rows,all,s.draft && s.lastShelf ? rows-1 : 0);
}
function selectArt(id) {
  const g = selectedPiece(id);
  if (!g.kind && !g.placement) {
    const p = freeSpot(g);
    if (!p) return toast("자리가 부족해요. 선반을 추가해 주세요.");
    g.placement = p;
  }
  s.selected = id;
  render();
  if (g.category==="키링") swing($(".art.chosen"));
}
async function action(a, el) {
  const { id, val } = el.dataset;
  if (a==="sync-personal" && onDevice && !sampling()) {
    await (await import("./sync.js")).openSync(onlineHome);
    return;
  }
  if (a==="network") return go("people");
  if (a==="operations") return go("admin");
  if (a==="my-activity") return go("people/"+s.user.id);
  if (a.startsWith("people-")) return network.action(a.slice(7),el);
  if (a.startsWith("activity-")) return center.action(a.slice(9),id);
  if (a.startsWith("hub-")) return social.action(a.slice(4),el);
  if (a.startsWith("board-")) return boardAction(a, el);
  if (navs.some((n) => n[0] === a)) {
    go(a);
    return;
  }
  switch (a) {
    case "unknown-profile": {
      const message="이전 기록에 작성자 정보가 없어 전시룸을 열 수 없어요.";
      const notice=$("#dialog[open] .hub-detail > .form-error");
      if(notice) notice.textContent=message;
      else toast(message);
      return;
    }
    case "visit-profile":
      if (!onDevice && s.user && el.classList.contains("profile-visit") && !neighbors.some(n=>n.user.id===id)) return visitProfile(id,true);
      return visitProfile(id);
    case "visit-back":
      return history.back();
    case "demo-social":
      demoSocial = !demoSocial;
      localStorage.setItem("goods-social-demo", demoSocial ? "on" : "off");
      await route();
      return;
    case "decorate-mine":
      go(s.items.length ? "room/edit" : "room");
      return;
    case "open-boards":
      guestBoard = "";
      go("boards");
      return;
    case "local-home":
      location.href = localHome;
      return;
    case "sample-view":
      if (!sampling() || !s.user.hasStarter) return;
      localStorage.setItem("goods-sample-view", localStorage.getItem("goods-sample-view")==="starter" ? "fandom" : "starter");
      history.replaceState(null,"","#home");
      location.reload();
      return;
    case "switch-storage":
      if (!onDevice) return;
      localStorage.removeItem("goods-sample-view");
      localStorage.setItem("goods-sample", sampling() ? "off" : "on");
      history.replaceState(
        null,
        "",
        val === "retro" && !sampling()
          ? "#boards/retro"
          : val === "room"
            ? "#room/edit"
            : s.page === "boards" && !sampling()
              ? "#boards"
              : "#home",
      );
      location.reload();
      return;
    case "verify":
      return verificationDialog();
    case "send-code": {
      const status = el.form.querySelector("small");
      status.textContent = "인증번호를 요청하고 있어요.";
      try {
        await api("verification/send", "POST", {});
        status.textContent = "메일로 받은 번호를 10분 안에 입력하세요. 60초 후 다시 요청할 수 있어요.";
      } catch (err) {
        status.textContent = err.message;
      }
      return;
    }
    case "categories":
      return authNeeded(manageCategories);
    case "category-add":
      return addCategory(el);
    case "category-remove":
      return confirmAction("카테고리를 삭제할까요?", val + " 항목은 기타로 이동합니다.", "category-delete", "", val, "삭제");
    case "category-delete":
      await api("categories", "DELETE", {name: val});
      s.filter = "전체";
      await personal();
      render();
      return manageCategories();
    case "customize":
      modal("커스텀", '<div class="preference-groups">' + $("#custom-menu").innerHTML + '</div>');
      return;
    case "palette":
      paletteDialog();
      return;
    case "color":
      localStorage.setItem("goods-palette", val);
      setPalette(val);
      close();
      if (s.page === "settings") render();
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
    case "locked-theme":
      if ($(".wall-preview .wall").classList.contains(val)) return refreshPreview();
      $(".adjust").hidden=true;
      paintWall($(".wall-preview .wall"), {theme:val});
      $('[data-act="save-wall"]').disabled=true;
      $(".unlock-info").textContent=`Lv.${el.dataset.level}까지 ${(Number(el.dataset.level)-1)*perLevel-(s.user?.xp??0)} XP 남았어요. 다시 누르면 미리보기가 닫혀요.`;
      return;
    case "preset":
      if (area==="room" && !canUseShelf(val,s.user?.xp??0))return;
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
      const placement = item.placement ? null : freeSpot(item);
      if (!item.placement && !placement) throw new Error("방 꾸미기에서 선반을 추가해 주세요.");
      await api("layout", "PUT", { placements: [{ id, placement }] });
      item.placement = placement;
      const notice=await syncCollector(placement ? "내 전시룸에 올렸어요." : "전시룸에서 내렸어요.");
      close();
      render();
      toast(notice);
      return;
    }
    case "swing":
      if(matchMedia("(prefers-reduced-motion: reduce)").matches) detail(id);
      else swing(el);
      return;
    case "mood":
      s.draftDecor = val;
      render();
      return;
    case "add-prop": {
      if (s.draftProps.length>=24) return toast("소품은 24개까지 놓을 수 있어요.");
      const p=freeSpot({kind:val});
      if(!p) return toast("자리가 부족해요. 선반을 추가해 주세요.");
      s.selected="prop:"+s.draftProps.length;
      s.draftProps.push({kind:val,x:p.x,row:rowAt(p.y,currentRows())});
      render();
      $(".art.chosen")?.scrollIntoView({block:"nearest"});
      return;
    }
    case "add-shelf": {
      if (!s.draft) return;
      if (s.draftRows >= 30) return toast("선반은 30줄까지 추가할 수 있어요.");
      const height = shelfHeight(s.draftRows);
      s.draftRows++;
      for (const g of s.draft)
        if (g.placement) g.placement.y *= height / shelfHeight(s.draftRows);
      s.lastShelf = true;
      render();
      $("#stage").scrollIntoView({ block: "end" });
      return;
    }
    case "arrange": {
      const selected = s.draft.filter((g) => g.placement);
      if (!selected.length) {
        toast("전시할 굿즈를 먼저 골라 주세요.");
        return;
      }
      const rows = currentRows();
      const arranged=[];
      for (const g of selected.sort((a,b)=>snap(b,rows).size-snap(a,rows).size)) {
        const placement=vacant(g,rows,[...s.draftProps,...arranged],arranged.length%rows);
        if(!placement) return toast("선반을 추가하거나 소품을 옮겨 주세요.");
        arranged.push({...g,placement});
      }
      for(const g of arranged) selectedPiece(g.id).placement=g.placement;
      render();
      return;
    }
    case "close":
      close();
      return;
    case "connect":
      modal("온라인 연결", connectPanel("settings"));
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
    case "price-cancel":
      $(".price-editor").hidden = true;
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
    case "photo-mode":
      setPhotoMode(el.closest("form"), val);
      return;
    case "cut-existing":
      return readPhoto(el.closest("form"), $("#photo-preview img").src);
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
        if (!favorite && s.user.pickId===id) s.user.pickId="";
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
      if(s.user.pickId===id) s.user.pickId="";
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
        s.lastShelf = false;
        s.draftRows = s.user.shelfRows ?? 2;
        s.draftProps = structuredClone(s.user.props || []);
        s.draftDecor = s.user.decor || "plain";
        s.draft = structuredClone(s.items);
        s.selected = null;
        render();
      });
    case "cancel-layout":
      s.draft = null;
      s.selected = null;
      render();
      return;
    case "save-layout": {
      for (const g of s.draft)
        if(g.placement) g.placement=snap(g,s.draftRows);
      await api("layout", "PUT", {
        shelfRows: s.draftRows,
        props:s.draftProps, decor:s.draftDecor,
        placements: s.draft.map(({ id, placement }) => ({ id, placement })),
      });
      Object.assign(s.user,{shelfRows:s.draftRows,props:s.draftProps,decor:s.draftDecor});
      const notice=await syncCollector("전시 배치를 저장했어요.");
      await personal();
      s.draft = null;
      s.selected = null;
      render();
      toast(notice);
      return;
    }
    case "place":
    case "select-art":
      selectArt(id);
      return;
    case "remove-art":
      if (s.selected.startsWith("prop:")) s.draftProps.splice(Number(s.selected.slice(5)),1);
      else selectedPiece(s.selected).placement = null;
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
document.addEventListener("keydown", e => {
  if (e.key === "Enter" && !e.isComposing && e.target.matches(".category-add input")) {
    e.preventDefault();
    e.target.nextElementSibling.click();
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
    if (f.id.startsWith("people-")) return await network.submit(f,b);
    if (["delivery-form","alert-form","chat-form"].includes(f.id)) return await center.submit(f,b);
    if (f.matches("[data-hub-form]")) {
      await social.submit(f,b);
    } else if (f.id === "verification-form") {
      s.user = await api("verification/confirm", "POST", { code: b.code });
      close();
      await route();
      toast("이메일 인증을 마쳤어요.");
    } else if (f.id === "board-form") {
      await createDraw(f, b);
    } else if (f.id === "auth") {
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
      if (s.page === "boards" || social.active()) await route();
      else render();
      toast("내 컬렉션을 열었어요.");
      const fn = nextAfterAuth;
      nextAfterAuth = null;
      if (fn) await fn();
      else if (s.user.verificationRequired && f.dataset.register === "true") verificationDialog();
    } else if (f.id === "entry-form") {
      await saveEntry(f, b, submit?.name === "next");
    } else if (f.id === "goods-form") {
      if (!f.querySelector(".price-editor").hidden)
        throw new Error("금액 입력을 완료하거나 취소해 주세요.");
      if (!b.price) throw new Error("구매 가격을 입력해 주세요. 무료라면 0원을 선택하세요.");
      b.price = Number(b.price.replaceAll(",", ""));
      if (!Number.isSafeInteger(b.price) || b.price < 0 || b.price > 9999999999)
        throw new Error("금액을 확인해 주세요.");
      b.visible = !!f.elements.visible?.checked;
      const photo = f.photoState;
      if (photo?.busy)
        throw new Error("사진을 처리하고 있어요. 잠시만 기다려 주세요.");
      if (photo && (!photo.existing || photo.mode === "cutout"))
        b.photo = photo[photo.mode];
      const id = f.dataset.id;
      if (f.dataset.purchase) b.purchaseId = f.dataset.purchase;
      if (!id && !b.photo) throw new Error("저장할 굿즈 사진을 선택해 주세요.");
      await api(id ? "goods/" + id : "goods", id ? "PUT" : "POST", b);
      const notice=await syncCollector(id ? "변경 내용을 저장했어요." : "컬렉션에 굿즈를 등록했어요.");
      if (s.page === "ledger" && s.month !== "all")
        s.month = b.date.slice(0, 7);
      await personal();
      close();
      s.filter = "전체";
      s.series = "";
      s.query = "";
      if (s.draft) {
        const positions = new Map(s.draft.map((g) => [g.id, g.placement]));
        s.draft = structuredClone(s.items);
        for (const g of s.draft)
          if (positions.has(g.id)) g.placement = positions.get(g.id);
        s.selected = null;
      }
      render();
      toast(notice);
    } else if (f.id === "profile-form") {
      if(f.querySelector("[type=file]").disabled) throw Error("사진을 처리하고 있어요.");
      s.user = await api("profile", "PATCH", {
        ...b, avatar:f.avatarChange,
      });
      const pinned=s.items.find(g=>g.id===s.user.pickId);
      if(pinned) pinned.favorite=true;
      close();
      await route();
      toast("프로필을 저장했어요.");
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
});
document.addEventListener("change", (e) => {
  const el = e.target;
  if (["sort", "month", "group", "series"].includes(el.id)) {
    s[el.id] = el.value;
    render();
  }
  if (el.id === "file" || el.id === "camera") {
    readPhoto(el.form, el.files[0]);
    el.value = "";
  }
});
let drag = null, dragged = false;
function movePiece(g,el,x,row) {
  const p=anchored(g,currentRows(),x,row);
  if(g.kind) Object.assign(g,{x:p.x,row:rowAt(p.y,currentRows())});
  else g.placement=p;
  el.style.left=p.x+"%";
  el.style.top=p.y+"%";
}
document.addEventListener("pointerdown",e=>{
  const el=e.target.closest("#stage .art");
  if(!el || e.button!==0 || !e.isPrimary) return;
  if(!s.draft) return;
  swing(el);
  dragged=false;
  const g=selectedPiece(el.dataset.id);
  drag={id:e.pointerId,g,el,rect:$("#stage").getBoundingClientRect(),
    startX:e.clientX,startY:e.clientY,x:parseFloat(el.style.left),y:parseFloat(el.style.top)};
  el.setPointerCapture(e.pointerId);
});
document.addEventListener("pointermove",e=>{
  if(!drag || drag.id!==e.pointerId || !s.draft) return;
  const {g,el,rect,startX,startY,x,y}=drag;
  if(Math.hypot(e.clientX-startX,e.clientY-startY)>3) dragged=true;
  if(!dragged) return;
  movePiece(g,el,x+(e.clientX-startX)/rect.width*100,
    rowAt(y+(e.clientY-startY)/rect.height*100,currentRows()));
});
function finishDrag(e) {
  if(!drag || drag.id!==e.pointerId) return;
  const {el,startX}=drag;
  drag=null;
  if(!dragged || !s.draft || !el.isConnected) return;
  s.selected=el.dataset.id;
  render();
  swing($(".art.chosen"),Math.sign(e.clientX-startX||1)*4);
  setTimeout(()=>dragged=false,0);
}
document.addEventListener("pointerup",finishDrag);
document.addEventListener("pointercancel",finishDrag);
document.addEventListener("keydown",e=>{
  const el=e.target.closest(".editing .art");
  if(!el || !["ArrowUp","ArrowDown","ArrowLeft","ArrowRight"].includes(e.key)) return;
  e.preventDefault();
  const x=parseFloat(el.style.left);
  const row=rowAt(parseFloat(el.style.top),currentRows());
  movePiece(selectedPiece(el.dataset.id),el,x+(e.key==="ArrowLeft"?-1:e.key==="ArrowRight"?1:0),
    row+(e.key==="ArrowUp"?-1:e.key==="ArrowDown"?1:0));
  swing(el);
});
window.addEventListener("hashchange", route);
// Pick up approvals and newly opened slots without resetting the user's place.
let checkingBoard = false;
setInterval(async () => {
  const seq = sequence;
  if (
    onDevice ||
    checkingBoard || $("#chat-form") ||
    document.hidden ||
    $("#dialog").open ||
    (!s.user && s.page!=="boards")
  )
    return;
  checkingBoard = true;
  try {
    if (s.user) {
      const count=(await api("notifications?limit=1")).unread;
      if (seq!==sequence || !s.user || $("#dialog").open) return;
      if (s.unread!==count) {
        s.unread=count;
        if (s.page==="requests") { await center.load(); if (seq===sequence) render(); }
        else chrome();
      }
    }
    if (!["boards","requests"].includes(s.page)) return;
    const [boards, requests] = await Promise.all([
      s.page === "boards" ? api("boards") : s.boards,
      s.user ? api("requests") : s.requests,
    ]);
    if (seq !== sequence || $("#dialog").open || document.hidden) return;
    if (
      JSON.stringify(boards) !== JSON.stringify(s.boards) ||
      JSON.stringify(requests) !== JSON.stringify(s.requests)
    ) {
      s.boards = boards;
      s.requests = requests;
      render();
    }
  } catch {
    // Keep the last view available until the next refresh.
  } finally {
    checkingBoard = false;
  }
}, 10000);

let guestBoard = "";
function gradeIcon(grade) {
  return grade ? `<i class="prize-grade grade-${grade}" aria-label="${grade}상">${grade}</i>` : "";
}
function prizeTitle(p) {
  return esc(p.label || p.name);
}
function topPrize(p) {
  return `<div class="prize-feature"><img src="${p.photo}" alt="${esc(p.name)}"><div>${gradeIcon("A")}<strong>${prizeTitle(p)}</strong>${p.slot?"<small>당첨 완료</small>":""}</div></div>`;
}
function boardPreview(b) {
  return `<div class="grade-preview">
    <div class="grade-hero"><img src="${b.prizes[0].photo}" alt="${esc(b.prizes[0].name)}">${gradeIcon("A")}${b.prizes[0].slot?"<small>당첨 완료</small>":""}</div>
    <div class="grade-summary">${b.prizes.slice(0,5).map(p=>`<div>${gradeIcon(p.grade)}<span class="${p.slot?"graded-done":""}">${prizeTitle(p)}</span></div>`).join("")}
    ${b.prizes.length>5?`<small>그 외 경품 ${b.prizes.length-5}개</small>`:""}</div></div>`;
}
function drawRequest(r, received) {
  const options =
    r.status === "pending"
      ? received
        ? [
            ["승인", "accepted"],
            ["거절", "declined"],
          ]
        : [["신청 취소", "cancelled"]]
      : [];
  return `<article class="request panel" id="activity-${r.id}">${r.tradeId?`<a class="btn small" href="#requests/deals/${r.tradeId}">거래 내역</a>`:""}<div><span class="badge cat1">도전 뽑기</span> <span class="status">${r.status === "accepted" ? "뽑기 가능" : statusNames[r.status]}</span></div>
 <h3>${esc(r.goodsName)}</h3><small>${received ? profileButton(r.sender,r.senderName) : profileButton(r.owner,r.ownerName)} · ${dotted(r.created.slice(0, 10))}</small>
 ${r.topPrize?topPrize(r.topPrize):""}<p>${esc(r.message)}</p><div class="actions"><a class="btn small" href="#boards/${r.board}">뽑기판 보기</a>
 ${options.map(([name, status]) => ticketButton(name, status, r.board, r.id)).join("")}</div></article>`;
}
function ticketButton(label, status, id, ticket = "") {
  return btn(
    label,
    "board-confirm",
    status === "accepted" ? "btn primary small" : "btn small",
    "",
    `data-id="${id}" data-val="${status}" data-ticket="${ticket}"`,
  );
}
function guestView(id) {
  return sampling() && (guestBoard ? guestBoard === id : id === "retro");
}

const paperStar = `<svg viewBox="0 0 64 64" aria-hidden="true">
  <path fill="#e6dcff" stroke="#e6dcff" stroke-width="2" stroke-linejoin="round" d="M32 3 41 21 61 24 46 39 50 59 32 49 14 59 18 39 3 24 23 21Z"/>
  <g stroke="#725f7c" stroke-linecap="round" stroke-width="3.1" fill="none"><path d="M25 29v3m14-3v3"/><path d="M28 37q4 5 8 0" stroke-width="2.4"/></g>
</svg>`;
function prizeGroups(b) {
  const groups = new Map();
  for (const p of b.prizes) {
    const key = sampling() && b.id === "retro" && !p.grade ? "other:"+p.name : p.id;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(p);
  }
  return [...groups.values()];
}
function boardPage() {
  const active = s.boards.find((b) => b.id === s.boardId);
  if (onDevice && !sampling())
    return (
      marketTabs() +
      `<button class="sample-board paper-board" data-act="switch-storage" data-val="retro"><span class="paper-title">도전 뽑기</span><span class="draw-sheet">${`<span class="ticket slip">${paperStar}</span>`.repeat(12)}</span><strong>샘플 보관함에서 뽑아보기 ${I("right", 18)}</strong></button>
    <a class="btn wide online-board" href="${onlineHome}#boards">온라인 뽑기판 열기 ${I("arrow", 16)}</a>`
    );
  if (s.boardId)
    return active
      ? boardDetail(active)
      : empty(
          "ticket",
          "뽑기판을 볼 수 없어요",
          "목록에서 공개된 판을 확인해 주세요.",
          btn("목록으로", "open-boards"),
        );
  return (
    marketTabs() +
    `
 <div class="board-buttons">${sampling() ? btn("온라인 연결", "connect", "text-btn") : ""}${ib("새로고침", "board-refresh", "refresh")}${btn("뽑기 만들기", "board-new", "btn primary small", "plus")}</div>
 <div class="board-list">${s.boards
   .map((b) => {
     const left = b.prizes.filter((p) => !p.slot).length;
     const guest = guestView(b.id);
     const own = !guest && b.owner === s.user?.id;
     const mine = b.tickets.filter(
       (t) => t.sender === (guest ? "guest" : s.user?.id),
     );
     const state = b.closed
       ? "마감"
       : own
         ? "내 뽑기판"
         : mine.some((t) => t.status === "accepted")
           ? "뽑기 가능"
           : mine.some((t) => t.status === "pending")
             ? "승인 대기"
             : !b.available
               ? "예약 완료"
               : "참여 가능";
     return `<article class="board-card panel"><a class="card-action" href="#boards/${b.id}" aria-label="${esc(b.title)} 뽑기판 보기"></a>
    <div class="ticket-caption">${profileButton(b.owner,b.ownerName)}<b>${state}</b></div>
    <h3><i class="slip">${paperStar}</i>${esc(b.title)}</h3>
    ${boardPreview(b)}
    <div class="ticket-caption"><strong>1회 ${money(b.price)}원</strong><span>${left} / ${b.prizes.length}장 ${I("right", 16)}</span></div></article>`;
   })
   .join(
     "",
   )}</div>${s.boards.length ? "" : empty("ticket", "열린 뽑기판이 없어요", "소장한 굿즈로 첫 뽑기판을 만들어 보세요.")}`
  );
}

function boardDetail(b) {
  const guest = guestView(b.id);
  const own = !guest && b.owner === s.user?.id;
  const meId = guest ? "guest" : s.user?.id;
  const active = b.tickets.find(
    (t) => t.sender === meId && ["pending", "accepted"].includes(t.status),
  );
  const ready = active?.status === "accepted" && !b.closed;
  const pending = b.tickets.filter((t) => t.status === "pending");
  const waiting = b.tickets.filter((t) => t.status === "accepted").length;
  const drawn = new Map(b.prizes.filter((p) => p.slot).map((p) => [p.slot, p]));
  const n = b.prizes.length;
  const cols =
    n <= 3 ? n : n === 4 ? 2 : n <= 9 ? 3 : n <= 16 ? 4 : n <= 25 ? 5 : 6;
  const controls = b.closed
    ? "마감"
    : own
      ? `<div class="host-queue">${pending.map((t) => `<div>${profileButton(t.sender,t.senderName)}${ticketButton("거절", "declined", b.id, t.id)}${b.available ? ticketButton("승인", "accepted", b.id, t.id) : "예약 완료"}</div>`).join("")}
    ${waiting ? `승인된 표 ${waiting}장` : ticketButton("뽑기 마감", "close", b.id)}</div>`
      : active
        ? `<strong>${ready ? "한 장 골라 주세요" : "승인 대기 중"}</strong>${ticketButton("신청 취소", "cancelled", b.id, active.id)}`
        : b.available
          ? btn(
              "한 장 신청하기",
              "board-apply",
              "btn primary wide",
              "ticket",
              `data-id="${b.id}"`,
            )
          : "예약 완료";
  return `<section class="draw-detail">
    <div class="draw-tools">${ib("뽑기판 목록", "open-boards", "right")}<strong>1회 ${money(b.price)}원</strong>
    ${sampling() ? btn(guest ? "방장으로 보기" : "참여자로 보기", "board-role", "btn small", "", `data-id="${b.id}"`) : profileButton(b.owner,b.ownerName)}${ib("새로고침", "board-refresh", "refresh")}</div>
    ${topPrize(b.prizes[0])}
    <div class="draw-layout"><div>
    <div class="paper-board">
    <div class="paper-head"><h1 class="paper-title ${b.title.length > 13 ? "long" : ""}">${esc(b.title)}</h1><strong aria-label="총 ${n}장 중 ${n - drawn.size}장 남음">${n - drawn.size} / ${n}장</strong></div>
    <div class="draw-sheet" ${cols < 6 ? `style="--cols:${cols}"` : ""}>${b.prizes
      .map((_, i) => {
        const slot = i + 1,
          p = drawn.get(slot);
        return `<button type="button" class="ticket ${p ? "torn" : "slip"}" data-act="board-pick" data-id="${b.id}" data-val="${slot}" data-ticket="${active?.id || ""}" ${ready && !p ? "" : "disabled"} aria-label="${slot}번 ${p ? (p.grade?p.grade+"상 ":"")+prizeTitle(p) + " 당첨 완료" : "뽑기 쪽지"}">${p ? `<img src="${p.photo}" alt="">${gradeIcon(p.grade)}` : paperStar}</button>`;
      })
      .join("")}</div></div>
    <div class="draw-controls">${controls}</div>
    </div><section class="prizes"><h2>경품</h2><div class="prize-list">${prizeGroups(
      b,
    )
      .map((group) => {
        const p = group[0],
          left = group.filter((g) => !g.slot).length;
        const wins = b.tickets.filter(
          (t) => t.slot && group.includes(drawn.get(t.slot)),
        );
        const mine = wins.some((t) => t.sender === meId);
        const status =
          group.length > 1
            ? left + " / " + group.length
            : !left && own && wins.length
              ? profileButton(wins[0].sender,wins[0].senderName) + " 당첨"
              : "";
        return `<div class="${left ? "" : "claimed"}">${gradeIcon(p.grade)}<img src="${p.photo}" loading="lazy" alt=""><span>${prizeTitle(p)}${p.label && p.label!==p.name?`<small class="original-prize">${esc(p.name)}</small>`:""}</span>${mine ? "<b>내 당첨</b>" : ""}${status ? `<strong>${status}</strong>` : ""}${!left && !mine && !status ? "<b>당첨</b>" : ""}</div>`;
      })
      .join("")}</div></section></div></section>`;
}

function newBoard() {
  if (!s.user) return authNeeded(newBoard);
  if (!sampling() && !s.user.public)
    return modal(
      "전시룸 공개가 필요해요",
      '<p class="form-intro">다른 사람이 뽑기판과 굿즈를 볼 수 있도록 전시룸을 먼저 공개해 주세요.</p>' +
        btn("전시룸 설정", "custom-room", "btn primary wide"),
    );
  const blocked = new Set(
    s.requests
      .filter((r) => ["pending", "accepted"].includes(r.status))
      .map((r) => r.item),
  );
  const pool = s.items.filter((g) => (sampling() || g.visible) && !g.boardId && !g.reserved && g.photo && !blocked.has(g.id));
  modal(
    "도전 뽑기 만들기",
    `<form id="board-form">
 <label>뽑기 이름<input name="title" maxlength="48" required placeholder="예) 겨울 팝업 랜덤 키링"></label>
 <label>1회 가격 (원)<input name="price" inputmode="numeric" type="number" min="0" max="99999999" required placeholder="예) 3500"></label>
 <div><b>경품 선택 <output>0개</output></b><p class="hint">2~60개 선택 · 굿즈 한 개당 한 장${sampling() ? "" : " · 공개 굿즈만 선택 가능"}</p></div>
 <p class="hint">선택한 순서대로 A~E상을 지정해요. 여섯 번째부터는 등급이 없어요.</p>
 <div class="prize-choices">${pool.map((g) => `<label><input type="checkbox" name="items" value="${g.id}"><img src="${g.photo || "/assets/bee.png"}" alt=""><span>${esc(g.name)}</span></label>`).join("")}</div>
 <section class="rank-editor" hidden><b>경품 순서와 표시 이름</b>
 <p class="hint">A상이 대표 사진이에요. 표시 이름을 비워 두면 굿즈 이름이 그대로 보여요.</p><div class="rank-list"></div></section>
 ${pool.length < 2 ? '<p class="hint">선택 가능한 굿즈가 부족해요. 컬렉션에 굿즈를 먼저 등록해 주세요.</p>' : ""}
 <p class="hint">${sampling() ? "샘플에서만 체험해요." : "가격은 안내용이며 앱에서 결제되지 않아요."} 경품은 다른 거래에 사용할 수 없어요. 마감하면 뽑히지 않은 굿즈만 다시 사용할 수 있어요.</p>
 <p class="form-error" role="alert"></p><button type="submit" class="btn primary wide" disabled>뽑기판 열기</button></form>`,
  );
  const f = $("#board-form");
  const chosen = f.prizes = [];
  const editor=f.querySelector(".rank-editor");
  function update() {
    editor.hidden=!chosen.length;
    f.querySelector("output").textContent=chosen.length+"개";
    f.querySelector("[type=submit]").disabled=chosen.length<2||chosen.length>60;
    editor.querySelector(".rank-list").innerHTML=chosen.map(({item,label},i)=>{
      const grade=gradeAt(i);
      return `<div class="rank-row" data-index="${i}">
        ${gradeIcon(grade)||`<small>${i+1}</small>`}<img src="${item.photo}" alt="">
        <div><b>${esc(item.name)}</b>${grade?`<input aria-label="${grade}상 표시 이름" maxlength="60" value="${esc(label)}" placeholder="${esc(item.name)}">`:""}</div>
        <button type="button" data-shift="-1" aria-label="${esc(item.name)} 위로" ${i?"":"disabled"}>↑</button>
        <button type="button" data-shift="1" aria-label="${esc(item.name)} 아래로" ${i+1<chosen.length?"":"disabled"}>↓</button></div>`;
    }).join("");
  }
  f.onchange = ({target})=>{
    if(target.name!=="items")return;
    if(target.checked)chosen.push({item:pool.find(g=>g.id===target.value),label:""});
    else chosen.splice(chosen.findIndex(g=>g.item.id===target.value),1);
    update();
  };
  editor.oninput=({target})=>{
    chosen[Number(target.closest(".rank-row").dataset.index)].label=target.value;
  };
  editor.onclick=({target})=>{
    const button=target.closest("[data-shift]");
    if(!button)return;
    const i=Number(button.closest(".rank-row").dataset.index);
    const j=i+Number(button.dataset.shift);
    if(!chosen[j])return;
    [chosen[i],chosen[j]]=[chosen[j],chosen[i]];
    update();
    editor.querySelector(`[data-index="${j}"]`).scrollIntoView({block:"nearest"});
  };
}
async function createDraw(f, data) {
  const { id } = await api("boards", "POST", {
    title: data.title,
    price: Number(data.price),
    items: f.prizes.map(g=>g.item.id),
    labels: f.prizes.slice(0,5).map(g=>g.label),
  });
  close();
  go("boards/" + id);
}
async function boardAction(a, el) {
  const { id, val, ticket } = el.dataset;
  const board = s.boards.find((b) => b.id === id);
  switch (a) {
    case "board-new":
      return newBoard();
    case "board-refresh":
      return route();
    case "board-role":
      guestBoard = guestView(id) ? "host" : id;
      render();
      return;
    case "board-apply":
      if (!s.user) return authForm(false);
      return confirmAction(
        "한 장 신청할까요?",
        board.title +
          " · 1회 " +
          money(board.price) +
          "원\n방장이 승인하면 한 장을 뽑을 수 있어요. 앱에서 결제되지 않아요.",
        "board-run",
        id,
        "apply",
        "신청하기",
      );
    case "board-confirm": {
      const prompts = {
        accepted: ["한 장을 승인할까요?", "남은 한 칸을 신청자에게 배정해요."],
        declined: ["신청을 거절할까요?", "신청자는 다시 신청할 수 있어요."],
        cancelled: ["신청을 취소할까요?", "예약된 표가 있다면 반납돼요."],
        close: [
          "이 뽑기판을 마감할까요?",
          "대기 중인 신청이 종료되고 미추첨 굿즈가 해제돼요. 다시 열 수 없어요.",
        ],
      };
      return confirmAction(
        ...prompts[val],
        "board-run",
        id,
        val + ":" + ticket,
        "확인",
      );
    }
    case "board-pick":
      return modal(
        "이 별을 뜯을까요?",
        `<div class="win"><div class="picked slip">${paperStar}</div>${btn("뜯어보기", "board-run", "btn primary wide", "", `data-id="${id}" data-val="draw:${ticket}:${val}"`)}</div>`,
      );
    case "board-run": {
      const [action, key, slot] = val.split(":");
      const guest = guestView(id) && s.page === "boards";
      try {
        await api("boards/" + id, "PATCH", {
          action,
          ticket: key,
          slot: Number(slot),
          guest,
        });
      } catch (error) {
        close();
        await route();
        toast(error.message);
        return;
      }
      close();
      await route();
      if (action === "draw") {
        const prize = s.boards
          .find((b) => b.id === id)
          ?.prizes.find((p) => p.slot === Number(slot));
        if (prize)
          modal(
            "당첨!",
            `<section class="win"><div class="reveal"><img src="${prize.photo}" alt=""><div class="slip" aria-hidden="true">${paperStar}</div></div><h3>${gradeIcon(prize.grade)} ${prizeTitle(prize)}</h3>${btn("확인", "close", "btn primary wide")}</section>`,
          );
      } else
        toast(
          {
            accepted: "한 장을 승인했어요.",
            apply: "방장에게 신청을 보냈어요.",
            declined: "신청을 거절했어요.",
            cancelled: "신청을 취소했어요.",
            close: "뽑기판을 마감했어요.",
          }[action],
        );
    }
  }
}

async function boot() {
  try {
    if(onDevice) {
      try {
        const db=await wallDB;
        const read=db.transaction("choices").objectStore("choices").get("fandom-v1");
        const photos = await new Promise((resolve,reject)=>{
          read.onsuccess=()=>resolve(read.result);
          read.onerror=()=>reject(read.error);
        });
        if(photos) loadFandom(photos);
      } catch {
        console.warn("샘플 사진을 읽지 못해 기본 포스터를 사용해요.");
      }
    }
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
