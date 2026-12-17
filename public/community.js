import {circleUI} from "./circle-ui.js";
import { neighbors } from "./neighbors.js";
const tabs = {
  groups: { club: "모임", flash: "번개" },
  news: { feed: "소식" },
  trade: { sell: "판매", buy: "구매", swap: "교환" },
};
const headings = {
  club: "우리 동네 모임",
  flash: "지금 만나는 번개",
  feed: "이웃 소식",
  buy: "구해요",
  sell: "팔아요",
  swap: "교환해요",
};
const createText = {
  club: "모임 만들기",
  flash: "번개 열기",
  feed: "글쓰기",
  buy: "구매 글 쓰기",
  sell: "판매 글 쓰기",
  swap: "교환 글 쓰기",
};
const status = {
  pending: "대기 중",
  accepted: "수락됨",
  declined: "거절됨",
  cancelled: "취소됨",
};
const when = (stamp) =>
  new Date(stamp).toLocaleString("ko-KR", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
const two = (n) => String(n).padStart(2, "0");
const localDate = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`;
};
function countdown(ms) {
  if (ms <= 0) return "모집 마감";
  const sec = Math.ceil(ms / 1000),
    days = Math.floor(sec / 86400);
  return (
    (days ? days + "일 " : "") +
    [Math.floor(sec / 3600) % 24, Math.floor(sec / 60) % 60, sec % 60]
      .map(two)
      .join(":") +
    " 남음"
  );
}
async function shrink(file,limit=1333333) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    for (let edge of [1440, 1080, 800, 560, 360]) {
      const k = Math.min(
        1,
        edge / Math.max(img.naturalWidth, img.naturalHeight),
      );
      canvas.width = Math.max(1, Math.round(img.naturalWidth * k));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * k));
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const src = canvas.toDataURL("image/jpeg", 0.84);
      if (src.length > 32 && src.length < limit) return src;
    }
  } catch {
    throw Error("사진을 열 수 없어요. 다른 사진을 골라 주세요.");
  } finally {
    URL.revokeObjectURL(url);
  }
  throw Error("사진 크기를 줄여 다시 올려 주세요.");
}
export function community({
  goods,
  api,
  esc,
  btn,
  icon,
  modal,
  close,
  toast,
  authNeeded,
  verificationDialog,
  render,
  onDevice,
  onlineHome,
  user,
  current,
  tools=()=>"", report=()=>"",
  profileButton,
  openNews,
  returnToNews,
}) {
  let kind = "club",
    posts = [],
    filter = "all",
    query = "",
    offset = 0,
    revision = 0;
  const active = () => Object.hasOwn(tabs, current());
  const kindFor = (page, id) =>
    Object.hasOwn(tabs[page], id) ? id : Object.keys(tabs[page])[0];
  const label = () => tabs[current()]?.[kind] || "소통";
  const trade = () => Object.hasOwn(tabs.trade, kind);
  const gathering = () => kind === "club" || kind === "flash";
  const now = () => Date.now() + offset;
  const mine = (p) => p.owner === user()?.id;
  const closed = (p) => p.closed || (p.kind === "flash" && p.endsAt <= now());
  const get = (id) => posts.find((x) => x.id === id);
  function set(next, data) {
    if (kind !== next) {
      filter = "all";
      query = "";
    }
    revision++;
    kind = next;
    posts = data.posts;
    offset = data.now - Date.now();
  }
  const filters = () =>
    trade()
      ? { all: "전체", mine: "내 글", sent: "보낸 제안", received: "받은 제안" }
      : gathering()
        ? {
            all: "전체",
            joined: "참여 중",
            mine: kind === "flash" ? "내 번개" : "내 모임",
          }
        : { all: "전체", mine: "내 글", ...(!onDevice?{saved:"북마크"}:{}) };
  function match(p) {
    if (filter === "saved") return p.bookmarked;
    if (filter === "mine") return mine(p);
    if (filter === "joined") return p.joined && (!onDevice || kind === "club" || !closed(p));
    if (filter === "sent") return !mine(p) && p.offers?.length;
    if (filter === "received") return mine(p) && p.offers?.length;
    return true;
  }
  function price(p) {
    if (kind === "swap") return "교환 희망";
    return p.price == null
      ? "가격 협의"
      : p.price === 0
        ? "무료"
        : p.price.toLocaleString("ko-KR") + "원";
  }
  function photo(p, detail = false) {
    if (!p.photo && kind === "feed") return "";
    const n = p.ownerName.codePointAt(0) % 4;
    const src =
      p.photo ||
      { flash: "/assets/banner-07.jpg", club: "/assets/banner-05.jpg" }[kind] ||
      "/assets/banner-03.jpg";
    return `<div class="hub-image hue-${n} ${detail ? "hub-large" : ""} ${p.photoFit === "contain" ? "hub-product" : ""}"><img alt="" src="${esc(src)}">${detail && p.kind === "flash" ? timer(p) : ""}</div>`;
  }
  function timer(p) {
    return `<span class="hub-time${closed(p) ? " ended" : ""}">${icon("bolt", 15)}<span data-end="${p.closed ? 0 : p.endsAt}">${countdown(p.closed ? 0 : p.endsAt - now())}</span></span>`;
  }
  function identity(p) {
    const room = onDevice && neighbors.find((r) => r.user.id === p.owner);
    const src = (mine(p) && user()?.avatar) || p.ownerAvatar;
    const avatar = src ? `<img class="neighbor-avatar" src="${esc(src)}" alt="">` : room
      ? `<img class="neighbor-avatar" src="${room.items[room.user.pick].photo}" alt="">`
      : `<i class="hue-${p.ownerName.codePointAt(0) % 4}">${esc(Array.from(p.ownerName)[0])}</i>`;
    return `<div class="hub-by">${profileButton(p.owner,p.ownerName,avatar)}<time>${when(p.created)}</time></div>`;
  }
  function meta(p) {
    const count =
      kind === "club" ? `총 ${p.count}명` : `${p.count}/${p.capacity}명`;
    return `<div class="hub-info">
      ${gathering() ? `<span class="member-count">${icon("group", 16)}${count}</span>` : ""}
      ${p.place ? `<span>${icon("pin", 15)}${esc(p.place)}</span>` : ""}
      ${kind === "flash" ? `<span>${icon("clock", 15)}${when(p.endsAt)}까지</span>` : ""}
    </div>`;
  }
  const button = (text, act, id, cl = "btn small", extra = "") =>
    btn(text, "hub-" + act, cl, "", `data-id="${esc(id)}" ${extra}`);
  const ui=circleUI({user,esc,when,profileButton,button,report,mine,closed,now,localDate,shrink});
  function join(p) {
    if(p.pending)return button("가입 신청 취소","withdraw",p.id);
    if(p.banned)return '<span class="hub-badge">가입 제한</span>';
    if(p.finished)return '<span class="hub-badge">종료</span>';
    if (kind === "club" && p.joined && !mine(p) && p.closed)
      return button("탈퇴", "leave", p.id);
    if (closed(p)) return '<span class="hub-badge">모집 마감</span>';
    if (mine(p)) return '<span class="hub-badge">주최자</span>';
    if (p.joined)
      return button(
        kind === "club" ? "탈퇴" : "참여 취소",
        "leave",
        p.id,
        "btn small",
        kind === "flash" ? `data-until="${p.endsAt}"` : "",
      );
    if (p.count >= p.capacity)
      return '<span class="hub-badge">정원 마감</span>';
    return button(
      kind === "club" ? p.approval?"가입 신청":"가입하기" : "참여하기",
      "join",
      p.id,
      "btn small primary",
      kind === "flash" ? `data-until="${p.endsAt}"` : "",
    );
  }
  function headline(p) {
    if (p.title?.trim()) return p.title;
    const line = Array.from(p.body.trim().split("\n")[0]);
    return line.slice(0, 36).join("") + (line.length > 36 ? "…" : "");
  }
  function article(id) {
    const p = get(id);
    const back = button("소식 목록", "list", "", "news-back");
    if (!p)
      return `<section class="news-page">${back}<div class="empty"><h2>삭제되었거나 찾을 수 없는 소식이에요.</h2></div></section>`;
    const comments = p.comments ?? [];
    return `<article class="news-page">
      <header>${back}${mine(p) ? button("글 삭제", "delete", p.id, "text-btn") : ""}</header>
      <section class="news-post"><h1>${esc(headline(p))}</h1>${identity(p)}
      <p class="news-body">${esc(p.body)}</p>${onDevice?photo(p,true):ui.feed(p)+tools(p)}</section>
      <section class="news-comments"><h2>댓글 <b>${comments.length}</b></h2>
      ${(onDevice?comments.map((c) => `<div class="news-comment">${profileButton(c.author,c.name)}<time>${when(c.created)}</time><p>${esc(c.message)}</p></div>`).join(""):ui.comments(p)) || '<p class="news-first">첫 댓글을 남겨 보세요.</p>'}
      <form data-hub-form="comment" data-id="${p.id}">
        <label for="comment-body">${onDevice ? "이 기기에만 저장되는 댓글" : "공개 댓글"}</label>
        <div><textarea id="comment-body" name="message" rows="2" required maxlength="600" placeholder="댓글을 입력해 주세요"></textarea>
        <button class="btn primary" type="submit">등록</button></div>
        <p class="form-error" role="alert"></p>
      </form></section></article>`;
  }
  function card(p) {
    const heading = kind === "feed" ? headline(p) : p.title;
    const open = `<button type="button" class="hub-open" data-act="hub-detail" data-id="${p.id}" aria-label="${esc(heading)} 상세">`;
    if (gathering()) {
      const topic = p.topic || (kind === "club" ? "정기 모임" : "일회성 번개");
      return `<article class="hub-card gathering">
        ${open}<div class="meet-top">${photo(p)}
        <div class="meet-info"><div class="hub-tag">${esc(topic)}${p.joined && !mine(p) ? " · 참여 중" : ""}</div>
        <h3>${esc(p.title)}</h3>${meta(p)}</div></div>
        <div class="hub-copy">${kind === "flash" ? timer(p) : ""}<p>${esc(p.body)}</p></div></button>
        <footer>${identity(p)}${join(p)}</footer></article>`;
    }
    const cardOpen = `<button type="button" class="card-action" data-act="hub-detail" data-id="${p.id}" aria-label="${esc(heading)} 상세"></button><div class="hub-open">`;
    if (trade()) {
      const offers = p.offers || [];
      const pending = offers.filter((t) => t.status === "pending").length;
      const badge = p.legacy ? "이전 버전" : closed(p)
        ? "제안 마감" +
          (!mine(p) && offers.length
            ? " · " + status[offers.at(-1).status]
            : "")
        : mine(p)
          ? pending
            ? "새 제안 " + pending
            : "내 글"
          : offers.length
            ? status[offers.at(-1).status]
            : label();
      return `<article class="hub-card listing">
        ${cardOpen}<div class="listing-photo">${photo(p)}<span class="hub-tag">${badge}</span></div>
        <div class="hub-copy"><h3>${esc(p.title)}</h3><strong class="hub-price">${price(p)}</strong>
        ${kind === "swap" ? `<p>${esc(p.body)}</p>` : ""}${meta(p)}${identity(p)}</div></div></article>`;
    }
    return `<article class="hub-card news-row">${cardOpen}${photo(p)}
      <div class="news-summary"><h3>${esc(heading)}</h3>
      <div class="news-by">${profileButton(p.owner,p.ownerName)}<time>${when(p.created)}</time>
        <span aria-label="댓글 ${p.comments?.length ?? 0}개">${icon("comment", 15)} ${p.comments?.length ?? 0}</span>
      </div>${p.body.trim()===heading?"":`<p>${esc(p.body)}</p>`}</div></div></article>`;
  }
  function visible(p) {
    return (
      !query.trim() ||
      [p.title, p.body, p.topic, p.place, p.ownerName]
        .join(" ")
        .toLocaleLowerCase()
        .includes(query.trim().toLocaleLowerCase())
    );
  }
  function listContent() {
    const list = posts.filter(match);
    if (gathering() || trade())
      list.sort((a, b) => Number(closed(a)) - Number(closed(b)));
    const shown = list.filter(visible);
    return shown.length
      ? shown.map(card).join("")
      : `<div class="empty">${icon(trade() ? "arrows" : "group", 26)}<h3>${query.trim() ? "검색 결과가 없어요" : filter === "all" ? "아직 등록된 글이 없어요" : "이 조건에 맞는 글이 없어요"}</h3>${filter === "all" && !query.trim() ? button(createText[kind], "create", "", "btn primary") : button("전체 보기", "reset", "", "btn", 'data-val="all"')}</div>`;
  }
  document.addEventListener("input", (e) => {
    if (e.target.id !== "hub-search" || !active()) return;
    query = e.target.value;
    document.querySelector(".hub-grid").innerHTML = listContent();
  });
  function subnav() {
    const page = current() === "boards" ? "trade" : current();
    if (page !== "trade" && page !== "groups") return "";
    const links = Object.entries(tabs[page]);
    if (page === "trade") links.push(["boards", "도전뽑기"]);
    const selected = current() === "boards" ? "boards" : kind;
    return `<nav aria-label="${page === "trade" ? "트레이드" : "모임"} 하위 메뉴" class="hub-nav">${links
      .map(
        ([k, title]) =>
          `<a href="#${k === "boards" ? k : page + "/" + k}" ${k === selected ? 'aria-current="page"' : ""}>${title}</a>`,
      )
      .join("")}</nav>`;
  }
  function html() {
    return `<section class="hub" data-kind="${kind}">
    ${onDevice ? `<div class="hub-local"><span>기기 체험용 · 이 기기에만 저장돼요</span><a href="${onlineHome}#${kind === "feed" ? "news" : current() + "/" + kind}">온라인 연결 ${icon("right", 13)}</a></div>` : ""}
    <header><h2>${headings[kind]}</h2>${btn(createText[kind], "hub-create", "btn primary small", "plus")}</header>
    <label class="hub-search">${icon("search", 17)}<input type="search" id="hub-search" aria-label="게시글 검색" value="${esc(query)}" placeholder="${gathering() ? "동네, 관심사, 모임 이름 검색" : "제목, 내용, 닉네임 검색"}"></label>
    <div class="hub-filter">${Object.entries(filters())
      .map(([v, title]) =>
        btn(
          title,
          "hub-filter",
          "chip",
          "",
          `data-val="${v}" aria-pressed="${filter === v}"`,
        ),
      )
      .join(
        "",
      )}${btn("", "hub-refresh", "icon-btn", "refresh", 'aria-label="새로고침"')}</div>
    <div class="hub-grid">${listContent()}</div>
  </section>`;
  }
  function goodsPicker() {
    const items = user()?.public ? goods().filter(g=>g.visible && !g.reserved && !g.boardId) : [];
    return `<label>내 컬렉션 연결<select name="item" required><option value="">공개 굿즈 선택</option>${items.map(g=>`<option value="${g.id}">${esc(g.name)}</option>`).join("")}</select>
      <small>${items.length?"개인 구매가와 메모는 공개되지 않아요.":"전시룸과 굿즈를 공개해 주세요. 예약·뽑기 중인 굿즈는 제외돼요."}</small></label>`;
  }
  function messageForm(p, type) {
    const offer = type === "offer";
    return `<form data-hub-form="${type}" data-id="${p.id}">${offer && kind==="buy" && !onDevice?goodsPicker():""}<label>${offer ? "비공개 거래 제안" : "멤버 전용 글"}<textarea required name="message" maxlength="600" rows="3" placeholder="${offer ? "작성자에게만 보이는 제안이에요." : "모임 멤버에게 소식을 전해 보세요."}"></textarea></label>
  <p class="form-error" role="alert"></p><button type="submit" class="btn primary">${offer ? "제안 보내기" : "글 남기기"}</button></form>`;
  }
  function discussion(p) {
    if (!onDevice && gathering() && p.joined) return kind==="club"?ui.club(p):ui.flash(p);
    if (kind === "club") {
      if (!p.joined && !mine(p))
        return '<p class="hub-notice">가입하면 멤버 전용 글을 볼 수 있어요.</p>';
      return `<h4>모임 게시판</h4>${(p.notes || []).map((n) => `<section class="hub-note">${profileButton(n.author,n.name)}<time>${when(n.created)}</time><p>${esc(n.message)}</p></section>`).join("")}${messageForm(p, "note")}`;
    }
    if (!trade()) return "";
    const offers = p.offers || [];
    return `${offers.length ? `<h4>${mine(p) ? "받은" : "보낸"} 제안</h4>` : ""}${offers
      .map(
        (t) => `<section class="hub-note">
    ${profileButton(t.sender,t.name)} · ${status[t.status]} <time>${when(t.created)}</time><p>${esc(t.message)}</p>${t.goodsName?`<b>${esc(t.goodsName)}</b>`:""}${t.tradeId?`<a class="btn small" href="#requests/deals/${t.tradeId}">거래 내역</a>`:""}
    ${
      t.status === "pending" && !closed(p)
        ? `<div class="actions">${(mine(p)
            ? [
                ["decline", "거절"],
                ["accept", "수락"],
              ]
            : [["cancel", "제안 취소"]]
          )
            .map(([a, text]) =>
              button(
                text,
                a,
                p.id,
                a === "accept" ? "btn small primary" : "btn small",
                `data-offer="${t.id}"`,
              ),
            )
            .join("")}</div>`
        : ""
    }</section>`,
      )
      .join("")}
    ${!mine(p) && !closed(p) && !offers.some((t) => t.status === "pending") ? messageForm(p, "offer") : ""}`;
  }
  function detail(p) {
    modal(
      kind === "feed" ? "소식" : p.title,
      `<div class="hub-detail" data-post="${p.id}">
    ${identity(p)}${photo(p, true)}${p.goodsName?`<p>연결한 굿즈 · ${esc(p.goodsName)}</p>`:""}
    ${trade() ? `<strong class="hub-price">${closed(p) ? "제안 마감 · " : ""}${price(p)}</strong>` : ""}
    ${p.topic ? `<b class="hub-tag">${esc(p.topic)}</b>` : ""}${meta(p)}
    <p class="hub-body">${esc(p.body)}</p>
    ${p.legacy?'<p class="hub-notice">이전 버전 글이에요. 새 거래는 굿즈를 연결해 다시 올려 주세요.</p>':""}
    ${gathering() ? join(p) : ""}${!onDevice?tools(p):""}${discussion(p)}
    <div class="hub-admin">${!onDevice&&gathering()?button("새로고침","detail",p.id):""}${mine(p) ? button("글 삭제", "delete", p.id, "text-btn") : ""}
    ${mine(p) && !closed(p) && kind !== "feed" ? button(trade() ? "제안 마감" : "모집 마감", "close", p.id) : ""}</div>
    <div class="form-error" role="alert"></div></div>`,
    );
  }
  function compose(editing) {
    const flash = kind === "flash";
    const hint = {
      club: "같이 하고 싶은 활동과 주기를 알려 주세요.",
      flash: "무엇을 하려고 모이는지 적어 주세요.",
      feed: "오늘의 수집 이야기를 나눠 보세요.",
      buy: "원하는 굿즈와 상태를 적어 주세요.",
      sell: "구성품과 사용감, 거래 방법을 알려 주세요.",
      swap: "가지고 있는 굿즈와 원하는 굿즈를 적어 주세요.",
    };
    modal(
      editing?"소식 수정":createText[kind],
      `<form id="hub-compose" data-hub-form="create">
    ${!onDevice && ["sell","swap"].includes(kind)?goodsPicker():""}
    <div class="hub-upload">
      <img hidden alt="선택한 사진 미리보기">
      <input hidden id="hub-file" type="file" accept="image/*">
      <button type="button" class="hub-pick">${icon("image", 18)} 사진 선택</button>
      <button type="button" hidden class="hub-remove">사진 빼기</button>
      <small>${kind === "feed" ? "글만 올려도 돼요." : "사진을 선택하지 않으면 기본 이미지가 표시돼요."}</small>
    </div>
    ${kind === "feed" ? '<label>제목<input name="title" required maxlength="60" placeholder="어떤 이야기를 나누고 싶으세요?"></label>' : `<label>${kind === "club" ? "모임 이름" : flash ? "번개 이름" : "제목"}<input name="title" required maxlength="60" placeholder="${flash ? "예) 오늘 저녁 홍대 가챠숍 한 바퀴" : kind === "club" ? "예) 주말 포카 교환 모임" : "굿즈 이름과 핵심 조건"}"></label>`}
    <label>${flash ? "번개 목적" : kind === "club" ? "모임 소개" : "내용"}<textarea name="body" required maxlength="2000" rows="${kind === "feed" ? 6 : 3}" placeholder="${hint[kind]}"></textarea></label>
    ${kind === "feed" ? "" : `<label>${gathering() ? "지역 · 장소" : "거래 지역 (선택)"}<input name="place" ${gathering() ? "required" : ""} maxlength="60" placeholder="예) 서울 성수동"></label>`}
    ${gathering() ? `<div class="form-cols"><label>관심사 (선택)<input name="topic" maxlength="30" placeholder="예) 포켓몬"></label><label>정원 (주최자 포함)<input name="capacity" type="number" inputmode="numeric" min="2" max="100" value="${flash ? 5 : 20}" required></label></div>` : ""}
    ${!onDevice&&kind==="club"?ui.setting(true):""}
    ${!onDevice&&flash?'<small>위 지역은 전체에 공개돼요. 상세 위치는 아래 집결지에만 적어 주세요.</small>':""}
    ${!onDevice&&flash?'<label>집결지 (참여자만 공개)<input name="rendezvous" maxlength="120" required placeholder="예) 3번 출구 앞"></label>':""}
    ${flash ? `<label>번개 마감 시각<input type="datetime-local" name="endsAt" required min="${localDate(now() + 60000)}" value="${localDate(now() + 7200000)}"></label><small>기기 현지 시각 기준으로 마감되면 참여할 수 없어요.</small>` : ""}
    ${trade() && kind !== "swap" ? `<label>${kind === "buy" ? "희망 구매가" : "판매가"} (원)<input type="number" name="price" min="0" max="9999999999" inputmode="numeric" placeholder="비워두면 가격 협의"></label>` : ""}
    <small>${onDevice ? "체험용 글은 이 기기에만 저장돼요." : "닉네임, 글과 선택한 사진이 전체 공개돼요. 연락처와 집 주소는 적지 마세요."}</small>
    <p class="form-error" role="alert"></p><button class="btn primary" type="submit">${gathering() ? createText[kind] : "등록하기"}</button>
  </form>`,
    );
    const form = document.querySelector("#hub-compose"),
      pick = form.querySelector("#hub-file"),
      image = form.querySelector("img"),
      remove = form.querySelector(".hub-remove"),
      save = form.querySelector("[type=submit]"),
      select = form.querySelector(".hub-pick"),
      err = form.querySelector(".form-error");
    if(kind==="feed"&&!onDevice){
      if(editing){
        form.dataset.id=editing.id;
        form.dataset.hubForm="edit";
        form.elements.title.value=editing.title;
        form.elements.body.value=editing.body;
        save.textContent="수정 저장";
      }
      return ui.picker(form,editing?.photos);
    }
    select.onclick = () => pick.click();
    remove.onclick = () => {
      image.removeAttribute("src");
      image.hidden = remove.hidden = true;
      form.photo = "";
      err.textContent = "";
    };
    pick.onchange = async () => {
      const file = pick.files[0];
      if (!file) return;
      pick.value = "";
      save.disabled = select.disabled = remove.disabled = true;
      form.processing = true;
      err.textContent = "";
      try {
        form.photo = await shrink(file);
        image.src = form.photo;
        image.hidden = remove.hidden = false;
      } catch (e) {
        err.textContent = e.message;
      } finally {
        form.processing = false;
        save.disabled = select.disabled = remove.disabled = false;
      }
    };
  }
  function guard() {
    if (!user()) {
      authNeeded(() => {
        if (user()?.verificationRequired) verificationDialog();
      });
      return false;
    }
    if (user().verificationRequired) {
      verificationDialog();
      return false;
    }
    return true;
  }
  async function refresh(openId, token = revision) {
    const result = await api("social/" + kind);
    if (
      token !== revision ||
      !active() ||
      kind !== kindFor(current(), location.hash.split("/")[1])
    )
      return;
    set(kind, result);
    render();
    if (openId) {
      const post = get(openId);
      if (post) detail(post);
      else {
        close();
        toast("더 이상 볼 수 없는 글이에요.");
      }
    }
  }
  async function change(id, action, data = {}) {
    const token = revision;
    const deleting = action === "delete";
    const expanded=[...document.querySelectorAll(".circle-home details[open]")].map(x=>x.querySelector("summary").textContent.split(" ")[0]);
    const previousScroll=document.querySelector("#dialog")?.scrollTop;
    const applying=action==="join" && get(id)?.approval;
    await api(
      "social/" + id,
      deleting ? "DELETE" : "PATCH",
      deleting ? {} : { action, ...data },
    );
    if (token !== revision || !active()) return;
    const reopen =
      !deleting && document.querySelector("#dialog[open] .hub-detail");
    if (deleting) {
      close();
      if (kind === "feed") return returnToNews();
    }
    await refresh(reopen ? id : null, token);
    if(reopen){
      for(const el of document.querySelectorAll(".circle-home details"))
        if(expanded.includes(el.querySelector("summary").textContent.split(" ")[0]))el.open=true;
      if(previousScroll)document.querySelector("#dialog").scrollTop=previousScroll;
    }
    if (action === "comment") {
      document
        .querySelector(".news-comment:last-of-type")
        ?.scrollIntoView({ block: "nearest" });
      return;
    }
    if (!reopen)
      toast(
        {
          join: applying?"가입을 신청했어요.":kind === "club" ? "모임에 가입했어요." : "번개에 참여했어요.",
          leave: "참여를 취소했어요.",
          delete: "글을 삭제했어요.",
        }[action] || "저장했어요.",
      );
  }
  async function action(a, el) {
    const { id, val, offer } = el.dataset;
    if (a === "reset") {
      filter = "all";
      query = "";
      render();
      return;
    }
    if (a === "filter") {
      filter = val;
      render();
      return;
    }
    if (a === "refresh") return refresh();
    if (a === "list") return returnToNews();
    if (a === "detail") return kind === "feed" ? openNews(id) : refresh(id);
    if (!guard()) return;
    if (a === "create") return compose();
    if (a === "edit") return compose(get(id));
    if (a === "back") return kind === "feed" ? close() : detail(get(id));
    const warnings = {
      kick:"이 멤버를 강퇴할까요? 다시 가입할 수 있어요.",
      ban:"이 멤버를 강퇴하고 재가입을 차단할까요?",
      finish:"참석 기록을 확정하고 번개를 종료할까요? 종료 후 수정할 수 없어요.",
      removePhoto:"사진을 삭제할까요?",
      removeComment:"댓글을 삭제할까요?",
      finishEvent:"정모 모집을 마감할까요?",
      delete: "글과 관련 기록을 삭제할까요?",
      close: trade()
        ? "거래 제안을 마감하고 남은 제안을 거절할까요?"
        : "새로운 참여를 마감할까요?",
      accept: "제안을 수락하고 모집을 마감할까요? 연결한 굿즈는 예약되고 인도는 별도로 확인해요. 다른 대기 제안은 거절돼요.",
    };
    if (warnings[a] && !el.dataset.confirm) {
      modal(
        "확인",
        `<div class="hub-detail"><p class="hub-body">${warnings[a]}</p><div class="actions">${button("돌아가기", "back", id)}${button("확인", a, id, "btn primary", `data-confirm="yes" data-target="${el.dataset.target||""}" data-offer="${offer || ""}"`)}</div><div class="form-error" role="alert"></div></div>`,
      );
      return;
    }
    try {
      if(el.dataset.confirm && kind==="feed")close();
      await change(id,a,offer?{offerId:offer}:{
        ...(el.dataset.target?{target:el.dataset.target}:{}),
        ...(a==="attendance"?{status:el.dataset.on}:{}),
        ...(["like","bookmark"].includes(a)?{on:el.dataset.on==="true"}:{}),
      });
    } catch (e) {
      const msg = document.querySelector(
        "#dialog[open] .hub-detail > .form-error",
      );
      if (msg) msg.textContent = e.message;
      else {
        toast(e.message);
        await refresh();
      }
    }
  }
  async function submit(form, b) {
    if (!guard() || form.processing) return;
    const a = form.dataset.hubForm;
    if (!onDevice && a!=="create" && a!=="offer") {
      if(a==="edit"){
        await api("social/"+form.dataset.id,"PATCH",{action:a,...b,photos:form.photos});
        close();
        return refresh();
      }
      if(a==="upload")b.photo=await shrink(form.querySelector("input[type=file]").files[0]);
      if(a==="intro")b.approval=b.approval==="yes";
      if(a==="event"){b.startsAt=Date.parse(b.startsAt);b.capacity=Number(b.capacity);}
      if(a==="reply")return change(form.dataset.id,"comment",{message:b.message,parent:form.dataset.target});
      return change(form.dataset.id,a,{...b,target:form.dataset.target});
    }
    if (a !== "create")
      return change(form.dataset.id, a, { message: b.message, ...(b.item?{item:b.item,linked:true}:{}) });
    if (kind === "feed" && !b.title?.trim())
      throw Error("제목을 입력해 주세요.");
    const data = { ...b, kind, photo: form.photo || null };
    if (!onDevice && kind==="feed")data.photos=form.photos;
    if (!onDevice && kind==="club")data.approval=b.approval==="yes";
    if (gathering()) data.capacity = Number(b.capacity);
    if (kind === "flash") {
      data.endsAt = Date.parse(b.endsAt);
      if (!(data.endsAt > now()))
        throw Error("마감 시각을 현재보다 나중으로 설정해 주세요.");
    }
    if (trade() && !onDevice) data.linked=true;
    if (trade()) data.price = b.price ? Number(b.price) : null;
    const token = revision;
    const result = await api("social", "POST", data);
    if (token !== revision || !active()) return;
    filter = "all";
    query = "";
    close();
    if (kind === "feed") return openNews(result.id);
    await refresh(result.id, token);
  }
  function tick() {
    if (document.hidden || !active() || kind !== "flash") return;
    for (const el of document.querySelectorAll("[data-end]")) {
      const left = Number(el.dataset.end) - now();
      const next = countdown(left);
      if (el.textContent !== next) el.textContent = next;
      el.parentElement.classList.toggle("ended", left <= 0);
    }
    for (const el of document.querySelectorAll("[data-until]")) {
      if (Number(el.dataset.until) <= now()) {
        el.disabled = true;
        el.textContent = "모집 마감";
      }
    }
    const admin = document.querySelector(
      "#dialog[open] .hub-detail [data-act=hub-close]",
    );
    if (admin && get(admin.dataset.id) && closed(get(admin.dataset.id)))
      admin.hidden = true;
  }
  setInterval(tick, 250);
  document.addEventListener("visibilitychange", tick);
  function resume(id) {
    const post = get(id);
    if (post) detail(post);
  }
  return { resume, active, kindFor, label, set, subnav, html, article, action, submit };
}
