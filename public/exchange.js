import {carriers} from "./carriers.js";

const names={dm:"1:1",trade:"거래",club:"모임",flash:"번개"};
const currency=n=>n.toLocaleString("ko-KR")+"원";
async function jpeg(file) {
  if (!file?.size) return;
  if (file.size>15000000||!file.type.startsWith("image/")) throw Error("15MB 이하 사진을 선택해 주세요.");
  const bitmap=await createImageBitmap(file);
  const scale=Math.min(1,1080/Math.max(bitmap.width,bitmap.height));
  const canvas=document.createElement("canvas");
  canvas.width=Math.max(1,Math.round(bitmap.width*scale));
  canvas.height=Math.max(1,Math.round(bitmap.height*scale));
  const ctx=canvas.getContext("2d");
  ctx.fillStyle="#fff";
  ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
  bitmap.close();
  const url=canvas.toDataURL("image/jpeg",.82);
  if (url.length>1460000) throw Error("사진 크기를 줄여 주세요.");
  return url;
}
export function exchange({s,api,esc,toast,modal,close,route,report=()=>"",profileButton},button,date) {
  let room,rooms=[],watch=[],deals=[],account,fetching=false;
  const active=()=>room&&location.hash==="#requests/chats/"+room.id&&s.user?.id===account;
  async function load(tab,id) {
    const user=s.user.id,hash=location.hash;
    const data=tab==="chats"?await api(id?"chats/"+id:"chats"):
      ["deals","watch"].includes(tab)?await api("deals"):{};
    if (user!==s.user?.id||hash!==location.hash) return;
    account=user;
    room=tab==="chats"&&id?data:null;
    rooms=Array.isArray(data)?data:[];
    deals=data.deals||[];
    watch=data.watch||[];
  }
  function bubbles() {
    return room.items.map(m=>`<article class="chat-line ${m.author===account?"own":""}">
      <small>${m.author===account?"나":profileButton?.(m.author,m.name)||esc(m.name)}</small>
      ${m.image?`<img loading="lazy" src="/api/chats/photos/${m.id}" alt="대화 사진">`:""}
      ${m.text?`<p>${esc(m.text)}</p>`:""}<footer>${date(m.created)}
      ${m.author===account?(m.read?" · 읽음 "+m.read:" · 안 읽음"):report("message",String(m.id))}</footer></article>`).join("")||
      '<p class="form-intro">첫 메시지를 남겨 보세요.</p>';
  }
  async function read() {
    if (!active()||document.hidden) return;
    const last=room.items.at(-1)?.id;
    if (last&&room.seen!==last) {
      const target=room;
      await api("chats/"+target.id,"POST",{action:"read",through:last});
      target.seen=last;
    }
  }
  async function refresh(history=false) {
    const panel=document.querySelector(".chat-scroll");
    if (!panel||!active()||fetching) return;
    fetching=true;
    const old=room;
    try {
      const latest=await api("chats/"+room.id+(history?"?before="+room.items[0].id:""));
      if (room!==old||!active()||!panel.isConnected) return;
      if (old.access!==latest.access || old.count!==latest.count) return route();
      const previous=panel.scrollHeight;
      const bottom=previous-panel.scrollTop-panel.clientHeight<70;
      if (history) latest.items.push(...old.items);
      else if (old.items.length>50 && latest.items.some(m=>m.id===old.items.at(-1)?.id)) {
        latest.items.unshift(...old.items.filter(m=>m.id<latest.items[0].id));
        latest.more=old.more;
      }
      room={...latest,seen:old.seen};
      if (JSON.stringify(room.items)!==JSON.stringify(old.items)) {
        panel.innerHTML=bubbles();
        if (history) panel.scrollTop+=panel.scrollHeight-previous;
        else if (bottom) panel.scrollTop=panel.scrollHeight;
      }
      const earlier=document.querySelector(".chat-earlier");
      if (earlier) earlier.hidden=!room.more;
      if (room.closed&&!old.closed) return route();
      if (!history&&bottom) await read();
    } catch (error) {
      if (active()&&panel.isConnected) {
        room=null;
        panel.textContent=error.message;
        location.hash="requests/chats";
      }
    } finally {fetching=false;}
  }
  setInterval(()=>{if (active()&&!document.hidden&&!document.querySelector("dialog[open]")) refresh();},4000);
  function chats() {
    if (account!==s.user?.id) return "";
    if (!room) return rooms.map(r=>`<a class="activity-row panel" href="#requests/chats/${r.id}"><small>${names[r.kind]} · ${r.created?date(r.created):"새 대화"}</small><strong>${esc(r.title)} ${r.unread?`<b class="badge cat1">${r.unread}</b>`:""}</strong></a>`).join("")||"<p>프로필이나 모임, 거래 내역에서 채팅을 시작해 보세요.</p>";
    requestAnimationFrame(()=>{
      const panel=document.querySelector(".chat-scroll");
      if (panel&&active()) {
        panel.scrollTop=panel.scrollHeight;
        read().catch(e=>toast(e.message));
      }
    });
    return `<section class="chat-room panel"><a href="#requests/chats">‹ 대화 목록</a>
      <h3>${esc(room.title)} · ${room.count}명</h3>
      <div class="chat-earlier" ${room.more?"":"hidden"}>${button("이전 대화","earlier")}</div>
      <div class="chat-scroll">${bubbles()}</div>
      ${room.closed?"종료된 대화방이에요.":`<form id="chat-form" data-id="${room.id}">
        <textarea name="text" rows="2" maxlength="1500" placeholder="메시지 입력" aria-label="메시지"></textarea>
        <input type="file" name="image" accept="image/*" aria-label="사진 첨부">
        <button class="btn primary">보내기</button><p class="form-error"></p></form>`}
      ${button("대화방 나가기","leave-chat",room.id)}</section>`;
  }
  const saved=()=>watch.map(p=>`<article class="activity-row panel">
    <a href="#trade/${p.kind}/${p.id}"><strong>${esc(p.title)}</strong> · ${p.closed?"마감":p.price==null?"가격 협의":currency(p.price)}</a>
    ${button("찜 해제","unwatch",p.id)}</article>`).join("")||"<p>찜한 거래 글이 여기에 표시돼요.</p>";
  const detail=id=>deals.find(d=>d.id===id)||{};
  function extras(t,controls) {
    const id=t.id,d=detail(id),p=d.price;
    const other=t.giver===account?t.receiver:t.giver;
    const active=["reserved","missing","sent"].includes(t.status);
    if (d.disputed) controls.length=0;
    if (!d.restricted) controls.push(button("거래 채팅","chat-trade",id),button("상대 후기","reviews",other));
    if (active) controls.push(button("배송 정보","delivery",id));
    if (t.status==="received"&&!d.reviewed&&!d.restricted&&!d.disputed) controls.push(button("후기 작성","review",id));
    if (t.status==="reserved"&&!d.restricted&&!d.disputed&&t.kind==="sale"&&p?.status!=="accepted") {
      if (p?.status!=="pending") controls.push(button("가격 제안","offer",id));
      else {
        if (p.author!==account) controls.push(button("수락","accept",id,true),button("다른 가격","counter",id));
        controls.push(button(p.author===account?"제안 철회":"거절","decline",id));
      }
    }
    controls.push(report("trade",id));
    return (d.disputed?"<p>분쟁 검토 중</p>":"")+(p?`<strong>${p.status==="accepted"?"합의 금액":p.status==="declined"?"거절된 제안":p.author===account?"보낸 제안":"받은 제안"} · ${currency(p.amount)}</strong>`:"");
  }
  const form=(op,id,content,label)=>`<form id="delivery-form" data-op="${op}" data-id="${id}" data-version="${detail(id).price?.version||0}">
    ${content}<p class="form-error"></p><button class="btn primary">${label}</button></form>`;
  async function action(op,id,t) {
    const user=s.user?.id;
    if (op.startsWith("chat-")) {
      const r=await api("chats","POST",{kind:op.slice(5),target:id});
      if (s.user?.id===user) location.hash="requests/chats/"+r.id;
    } else if (op==="earlier") await refresh(true);
    else if (op==="leave-chat") {
      modal("대화방 나가기",form(op,id,"<p>다시 들어와도 이전 메시지와 사진은 볼 수 없어요.</p>","나가기"));
    } else if (op==="watch"||op==="unwatch") {
      await api("deals/watch","POST",{postId:id,active:op==="watch"});
      toast(op==="watch"?"알림의 찜 목록에 저장했어요.":"찜을 해제했어요.");
      if (op==="unwatch") await route();
    } else if (op==="reviews") {
      const d=await api("deals/reviews/"+id);
      if (user===s.user?.id) modal("거래 후기",`<h3>거래 완료 ${d.completed}건 · ${d.average===null?"평가 전":"★ "+d.average+" ("+d.count+"건)"}</h3>`+
        d.reviews.map(r=>`<article class="activity-row panel"><strong>${esc(r.name)} · ★ ${r.stars}</strong><p>${esc(r.text)}</p>${report("review",r.id)}</article>`).join(""));
    } else if (!t) return false;
    else if (op==="review") modal("거래 후기",form(op,id,`<label>별점<select name="stars">${[5,4,3,2,1].map(n=>`<option value="${n}">${"★".repeat(n)}</option>`).join("")}</select></label><label>후기<textarea name="text" maxlength="400" required></textarea></label><small>닉네임과 함께 공개돼요. 연락처와 주소를 쓰지 마세요.</small>`,"후기 등록"));
    else if (["offer","counter","accept","decline"].includes(op)) {
      modal("가격 협상",form(op,id,["offer","counter"].includes(op)?
        '<label>제안 금액(원)<input type="number" name="amount" required min="0" max="9999999999"></label>':
        `<p>${currency(detail(id).price.amount)} 제안을 ${op==="accept"?"수락하면 금액을 다시 바꿀 수 없어요.":"종료할까요?"}</p>`,op==="accept"?"금액 확정":op==="decline"?"제안 종료":"제안 보내기"));
    } else if (op==="delivery") {
      const d=await api("deals/"+id);
      if (user!==s.user?.id) return true;
      const a=d.address,carrier=carriers[d.carrier];
      modal("배송 정보",(a?`<p>${esc(a.recipient)} · ${esc(a.phone)}</p><p>${esc(a.location)}</p>`:"<p>공유된 배송지가 없어요.</p>")+
        (carrier?`<p>${carrier[0]} · ${esc(d.tracking)}</p>${button("번호 복사","copy",d.tracking)} <a href="${carrier[1]}" rel="noreferrer">택배사 조회 ↗</a>`:"")+
        (user===t.receiver&&(a||d.restricted)?button("배송지 공유 취소","withdraw",id):"")+
        (user===t.receiver&&t.status==="reserved"&&!d.disputed&&!d.restricted?form("address",id,`
        <label>받는 분<input name="recipient" required maxlength="40"></label>
        <label>연락처<input type="tel" name="phone" required maxlength="20"></label>
        <label>배송지<input name="location" required maxlength="180"></label>
        <small>배송을 위해 상대방에게 공유합니다. 거래 종료 시 배송 정보는 삭제돼요.</small>`,"배송지 공유"):""));
    } else if (op==="withdraw") {
      await api("deals/"+id,"POST",{action:"address",address:null});
      close();toast("배송지 공유를 취소했어요.");
    } else return false;
    return true;
  }
  async function submit(f,b) {
    const {op,id,version}=f.dataset;
    if (f.id==="chat-form") {
      const photo=await jpeg(b.image);
      if (!active()||room.id!==id) return true;
      await api("chats/"+id,"POST",{action:"send",text:b.text,photo});
      f.reset();
      await refresh();
      const panel=document.querySelector(".chat-scroll");
      if (panel) panel.scrollTop=panel.scrollHeight;
      return true;
    }
    if (op==="leave-chat") {
      await api("chats/"+id,"POST",{action:"leave"});
      close();location.hash="requests/chats";return true;
    }
    if (!["offer","counter","accept","decline","address","review"].includes(op)) return false;
    const data={action:op,version:Number(version)};
    if (op==="address") data.address={recipient:b.recipient,phone:b.phone,location:b.location};
    if (op==="review") Object.assign(data,{stars:Number(b.stars),text:b.text});
    if (b.amount!==undefined) data.amount=Number(b.amount);
    await api("deals/"+id,"POST",data);
    close();await route();toast("거래 정보를 저장했어요.");
    return true;
  }
  return {load,chats,saved,detail,extras,action,submit};
}

export const shippingFields=`<label>택배사<select name="carrier" required><option value="">선택</option>${Object.entries(carriers).map(([key,[name]])=>`<option value="${key}">${name}</option>`).join("")}</select></label>
  <label>운송장 번호<input name="tracking" inputmode="numeric" required maxlength="24"></label>`;
