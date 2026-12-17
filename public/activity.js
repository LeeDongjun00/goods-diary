import {exchange,shippingFields} from "./exchange.js";
const types = {request:"새 신청",response:"신청 결과",win:"당첨",comment:"댓글",meeting:"모임 소식",trade:"거래 변경",chat:"채팅"};
const states = {reserved:"예약 중",sent:"인도 중",received:"수령 완료",cancelled:"취소 완료",missing:"미수령"};
const actions = {reserve:"예약",send:"인도",receive:"수령 확인",cancel:"취소 의사 표시",missing:"미수령 신고",record:"기록 저장"};
const date = time => new Date(time).toLocaleString("ko-KR",{dateStyle:"short",timeStyle:"short"});
function destination(n) {
  const id = encodeURIComponent(n.targetId);
  if (n.target==="chat") return "requests/chats/"+id;
  if (n.target==="request") return "requests/incoming/"+id;
  if (n.target==="trade") return "requests/deals/"+id;
  if (n.target==="board") return "boards/"+id;
  if (n.kind==="feed") return "news/"+id;
  return (["club","flash"].includes(n.kind)?"groups/":"trade/")+n.kind+"/"+id;
}

export function activity(options) {
  const {s,api,esc,btn,toast,modal,close,render,route,personal}=options;
  let page = {items:[],unread:0}, trades = [], owner;
  const section = () => location.hash.split("/")[1] || "";
  const focus = () => location.hash.split("/")[2];
  const button = (text,op,id="",primary=false) => btn(text,"activity-"+op,"btn small"+(primary?" primary":""),"",`data-id="${id}"`);
  const extra=exchange(options,button,date);
  async function load(more=false) {
    const account=s.user.id, hash=location.hash, tab=section();
    const [result,records] = await Promise.all([
      api("notifications"+(more && page.next ? "?before="+page.next : "")),
      tab==="deals" ? api("trades") : [],
      extra.load(tab,focus())
    ]);
    if (s.user?.id!==account || location.hash!==hash) return;
    if (more && owner===account) result.items = page.items.concat(result.items);
    page=result;
    owner=account;
    s.unread=page.unread;
    trades=records;
    if (tab==="incoming" && focus()) {
      const request=s.requests.find(r=>r.id===focus());
      if (request) s.inbox=request.owner===account?"received":"sent";
    }
  }
  function notice(n) {
    return `<button class="activity-row panel" data-act="activity-read" data-id="${n.id}">
      <small>${!n.readAt?"● 새 알림 · ":""}${types[n.type]} · ${date(n.created)}</small>
      <strong>${n.hidden?"지금은 볼 수 없는 내용이에요":esc(n.title)}</strong></button>`;
  }
  function deal(t) {
    const giver=t.giver===s.user.id, sale=t.kind==="sale", id=t.id;
    const controls=[];
    if (giver && t.status==="reserved") controls.push(button("택배 발송","shipping",id,true),button("직접 전달","direct",id));
    if (!giver && ["sent","missing"].includes(t.status)) {
      controls.push(button("수령 확인","receive",id,true));
      if (t.status==="sent") controls.push(button("미수령 신고","missing",id));
    }
    if (!["received","cancelled"].includes(t.status) && t.cancelBy!==s.user.id)
      controls.push(button(t.cancelBy?"취소 동의":t.status==="reserved"?"예약 취소":"취소 요청","cancel",id));
    if (t.status==="received" && !t.recorded && (sale || !giver))
      controls.push(button(sale?"가계부 기록":"내 컬렉션에 등록","record",id,true));
    return `<article class="panel activity-row" id="activity-${id}">
      <small>${sale?(giver?"판매":"구매"):t.kind==="swap"?"교환":"경품"} · ${states[t.status]}${t.method?(t.method==="shipping"?" · 택배":" · 직거래"):""}</small>
      <strong>${esc(t.goodsName)}</strong>
      <span>${esc(t.giverName)} → ${esc(t.receiverName)}</span>
      ${extra.extras(t,controls)}
      ${t.cancelBy?"<p>취소 동의 대기 중 · 양쪽 모두 동의해야 예약이 풀려요.</p>":""}
      <details><summary>거래 이력</summary>${t.history.map(h=>`<p>${date(h.created)} · ${h.actor===s.user.id?"나":"상대방"} · ${actions[h.action]||esc(h.action)}</p>`).join("")}</details>
      ${t.recorded?"<small>내 기록에 저장됨</small>":""}<div class="actions">${controls.join("")}</div></article>`;
  }
  function html(requests,pending) {
    const tab=section();
    const nav=[["","알림 "+(s.unread||0)],["chats","채팅"],["incoming","신청 · 대기 "+pending],["deals","거래·인도"],["watch","찜"]];
    const header=`<nav class="tabs inbox-tabs">${nav.map(([key,label])=>`<a class="chip ${tab===key?"selected":""}" href="#requests${key?"/"+key:""}">${label}</a>`).join("")}</nav>`;
    if (owner!==s.user.id) return header;
    if (tab==="chats") return header+extra.chats();
    if (tab==="watch") return header+extra.saved();
    if (tab==="incoming") return header+requests();
    if (tab==="deals") return header+(trades.map(deal).join("")||"<p>예약한 거래와 당첨된 경품이 여기에 표시돼요.</p>");
    return header+`<div class="actions">${page.unread?button("모두 읽음","all"):""}${button("새로고침","reload")}</div>`+
      (page.items.map(notice).join("")||"<p>새 알림이 없어요.</p>")+(page.next?button("이전 알림 더 보기","more"):"");
  }
  window.addEventListener("alert-settings",({detail})=>{
    if (detail.error) return toast(detail.error);
    if (detail.saved) { close(); return toast("기기 알림 설정을 저장했어요."); }
    modal("기기 알림",`<form id="alert-form"><p>약 15분 간격으로 확인해요. 절전 모드에 따라 더 늦어질 수 있어요. 모두 끄면 확인을 중지해요.</p>
      ${Object.entries(types).map(([kind,text])=>`<label class="toggle-row">${text}<input type="checkbox" name="kind" value="${kind}" ${detail.kinds.includes(kind)?"checked":""}></label>`).join("")}
      <button class="btn primary">설정 저장</button></form>`);
  });
  async function action(op,id) {
    if (op==="settings") {
      if (!window.MoayoAlerts) return toast("앱에서 다시 열어 주세요.");
      return window.MoayoAlerts.postMessage("{}");
    }
    if (op==="reload") return route();
    if (op==="more") { await load(true); return render(); }
    if (op==="read" || op==="all") {
      const n=page.items.find(row=>String(row.id)===id);
      const account=s.user.id;
      const result=await api("notifications/"+(n?id:"all"),"PATCH",{});
      if (s.user?.id!==account || s.page!=="requests") return;
      page.unread=s.unread=result.unread;
      for (const row of page.items) if (!n || row===n) row.readAt ||= Date.now();
      render();
      if (n && !n.hidden) location.hash=destination(n);
      return;
    }
    const t=trades.find(t=>t.id===id);
    if (op==="copy" && /^\d{8,18}$/.test(id)) {
      await navigator.clipboard.writeText(id);
      return toast("운송장 번호를 복사했어요.");
    }
    if (await extra.action(op,id,t)) return;
    if (!t) return;
    const price=extra.detail(id).price;
    const sale=t.kind==="sale", record=op==="record";
    const label={shipping:"택배 발송",direct:"직접 전달",receive:"수령 확인",missing:"미수령 신고",cancel:t.status==="reserved"?"예약 취소":t.cancelBy?"취소 동의":"취소 요청",record:"기록 저장"}[op];
    modal(label,`<form id="delivery-form" data-op="${op}" data-id="${id}"><h3>${esc(t.goodsName)}</h3>
      ${record?`<p>한 번만 저장할 수 있어요. 상대방의 사진과 메모는 가져오지 않아요.</p>
      ${sale?`<label>실제 거래 금액(원)<input name="amount" type="number" min="0" max="9999999999" required ${price?.status==="accepted"?'readonly value="'+price.amount+'"':""}></label>`:""}
      ${t.receiver===s.user.id && sale?'<label class="toggle-row">비공개 컬렉션에도 등록<input type="checkbox" name="collect"></label>':""}`:
      `<p>${op==="receive"?"실제로 물건을 받은 뒤 확인해 주세요. 완료 후 취소할 수 없어요.":op==="cancel" && t.status!=="reserved"?"반환 여부를 먼저 확인해 주세요. 양측 동의 후 예약이 해제돼요.":label+" 처리를 진행할까요?"}</p>`}
      ${op==="shipping"?shippingFields:""}
      <p class="form-error"></p><button class="btn primary">${label}</button></form>`);
  }
  async function submit(form,b) {
    if (form.id==="alert-form") return window.MoayoAlerts.postMessage(JSON.stringify({kinds:new FormData(form).getAll("kind")}));
    if (await extra.submit(form,b)) return;
    const {id,op}=form.dataset;
    const data=["direct","shipping"].includes(op)?{action:"send",method:op}:{action:op};
    if (op==="shipping") Object.assign(data,{carrier:b.carrier,tracking:b.tracking});
    if (op==="record") {
      data.collect=b.amount===undefined || !!b.collect;
      if (b.amount!==undefined) data.amount=Number(b.amount);
    }
    await api("trades/"+id,"PATCH",data);
    close();
    await personal();
    await route();
    toast("거래 내역을 업데이트했어요.");
  }
  return {html,load,action,submit};
}
