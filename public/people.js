const labels={user:"사용자",message:"채팅",review:"거래 후기",trade:"거래 분쟁",post:"게시글",comment:"댓글",album:"사진첩",note:"모임 글",flashReview:"번개 후기"};
const states={open:"검토 대기",resolve:"처리 완료",dismiss:"기각"};
const ops={pause:"점검 시작",resume:"점검 해제",suspend:"계정 정지",reinstate:"정지 해제",resolve:"처리 완료",dismiss:"기각",hide:"숨김",restore:"복원"};
const format=t=>new Date(t).toLocaleString("ko-KR");
const url=p=>p.kind==="feed"?"news/"+p.id:(["club","flash"].includes(p.kind)?"groups/":"trade/")+p.kind+"/"+p.id;

export function people({s,api,esc,btn,toast,modal,close,route,onDevice}) {
  let data,query="";
  const button=(title,action,id="",style="btn small",attrs="")=>btn(title,"people-"+action,style,"",`data-id="${esc(id)}" ${attrs}`);
  const activity=(title,action,id)=>btn(title,"activity-"+action,"btn small","",`data-id="${esc(id)}"`);
  const report=(type,id)=>onDevice||!s.user?"":button(type==="trade"?"분쟁 접수":"신고","report",id,"text-btn",`data-kind="${type}"`);
  function tools(p){
    if(onDevice||!s.user) return "";
    const group=["club","flash"].includes(p.kind);
    return `<div class="actions">${group&&p.joined?activity("단체 채팅","chat-"+p.kind,p.id):""}
      ${!group&&p.kind!=="feed"&&!p.legacy&&p.owner!==s.user.id?activity("찜하기","watch",p.id):""}
      ${p.owner!==s.user.id?report("post",p.id):""}</div>`;
  }
  async function load(page,id){
    const hash=location.hash;
    const result=await api(page==="people"?id?"people/"+encodeURIComponent(id):"people?q="+encodeURIComponent(query):page);
    if (hash===location.hash) data=result;
  }
  const link=u=>`<a class="person-line" href="#people/${u.id}"><img src="${esc(u.avatar||"/assets/headphone-cat.png")}" alt="">${esc(u.name)}<span>›</span></a>`;
  const list=rows=>rows.map(link).join("")||"<p>표시할 사용자가 없어요.</p>";
  function directory(){
    return `<h2>컬렉터 찾기</h2><form id="people-search"><input name="q" value="${esc(query)}" placeholder="공개 프로필 닉네임" maxlength="40"><button class="btn primary">검색</button></form>
      <section>${list(data.users)}</section>
      <details><summary>차단한 사용자 · ${data.blocked.length}</summary>${data.blocked.map(u=>`<p>${esc(u.name)} ${button("차단 해제","unblock",u.id)}</p>`).join("")}</details>`;
  }
  function profile(){
    const {person:u,own,followers,following,rating,posts,groups}=data;
    const items=(title,rows)=>`<section><h3>${title} · ${rows.length}</h3>${rows.map(p=>`<a class="person-line" href="#${url(p)}">${esc(p.title)}<span>›</span></a>`).join("")}</section>`;
    return `<section class="person-top"><img src="${esc(u.avatar||"/assets/headphone-cat.png")}" alt="">
      <h2>${esc(u.name)} ${u.level?`<small>Lv.${u.level}</small>`:""}</h2>
      <p>${esc(u.bio||"")}${u.pick?" · 최애 "+esc(u.pick.name):""}</p>
      <div class="actions">${own?'<a class="btn small" href="#room">내 전시룸</a>':u.public?
        `<a class="btn small" href="#visit/${u.id}">전시룸</a>${button(data.follows?"팔로우 취소":"팔로우",data.follows?"unfollow":"follow",u.id,"btn small primary")}${activity("대화하기","chat-dm",u.id)}`:"비공개 전시룸"}
        ${own?button(data.sharing?"가입 모임 숨기기":"가입 모임 공개","visibility",u.id):button("차단","block",u.id,"text-btn")+report("user",u.id)}</div>
      <div class="person-counts"><details><summary>팔로워 ${followers.length}</summary>${list(followers)}</details>
      <details><summary>팔로잉 ${following.length}</summary>${list(following)}</details></div></section>
      <section>거래 완료 ${rating.completed}건 · ${rating.count?"★ "+rating.average+" / 5":"평점 없음"} ${activity("후기 "+rating.count+"개","reviews",u.id)}</section>
      ${items("작성한 소식",posts.filter(p=>p.kind==="feed"))}
      ${items("판매",posts.filter(p=>p.kind==="sell"))}${items("교환",posts.filter(p=>p.kind==="swap"))}${items("구매",posts.filter(p=>p.kind==="buy"))}
      ${items("주최한 번개",posts.filter(p=>p.kind==="flash"))}
      ${groups.length||own?items("가입 모임",groups):""}`;
  }
  function dashboard(){
    const op=(action,id="")=>button(ops[action],"manage",id,"btn small",`data-kind="${action}"`);
    return `<h2>운영 현황</h2><section class="ops-grid">${Object.entries(data.stats).map(([k,v])=>`<div>${k}<strong>${v}</strong></div>`).join("")}</section>
    <section>${data.emergency?"비상 해제 중":data.maintenance?"쓰기 점검 중 "+op("resume"):"서비스 정상 운영 "+op("pause")} ${button("새로고침","reload")}</section>
    <h3>신고 및 분쟁</h3>${data.reports.map(r=>`<section><small>${format(r.created)} · ${states[r.state]}</small><h3>${labels[r.type]} · ${esc(r.name)}</h3>
    <p>${esc(r.excerpt)}</p><b>신고 사유</b><p>${esc(r.reason)}</p>
    <div class="actions">${r.protected?"":op(r.suspended?"reinstate":"suspend",r.id)+(["user","trade"].includes(r.type)?"":op(r.hidden?"restore":"hide",r.id))}
      ${r.state==="open"?op("resolve",r.id)+op("dismiss",r.id):""}</div></section>`).join("")||"<p>접수된 신고가 없어요.</p>"}
    <details><summary>운영 기록 · 최근 60건</summary>${data.audit.map(a=>`<p>${format(a.created)} · ${ops[a.action]}<br>담당 ${a.actor}<br>대상 ${a.target}</p>`).join("")}</details>`;
  }
  function html(){
    const title=s.page==="admin"?dashboard():s.page==="reports"?`<h2>내 신고 내역</h2>${data.map(r=>`<section>${labels[r.type]} · ${states[r.state]}<p>${esc(r.reason)}</p><small>${format(r.created)}</small></section>`).join("")||"접수한 신고가 없어요."}`:data.person?profile():directory();
    return `<div class="people"><nav><a href="#people">컬렉터 찾기</a><a href="#people/${s.user.id}">내 활동</a><a href="#reports">내 신고</a></nav>${title}</div>`;
  }
  async function action(op,el){
    const {id,kind}=el.dataset;
    if (op==="reload") return route();
    if (op==="report") return modal(labels[kind]+" 신고",`<form id="people-report" data-id="${esc(id)}" data-kind="${esc(kind)}"><p>${kind==="trade"?"검토하는 동안 인도와 취소가 보류돼요. ":""}운영자에게 전달됩니다. 주소나 연락처를 적지 마세요.</p><label>신고 사유 또는 이의 내용<textarea name="reason" required maxlength="500"></textarea></label><p class="form-error"></p><button class="btn primary">접수하기</button></form>`);
    if (op==="visibility") op=data.sharing?"private":"share";
    if (["block","manage","share"].includes(op)) {
      const description=op==="manage"?ops[kind]+" 작업을 진행할까요?":op==="share"?"프로필에 가입한 모임 이름을 공개할까요?":"팔로우, 대기 중인 제안과 미사용 뽑기 표가 취소돼요. 서로 주최한 모임·번개에서 자동 탈퇴하고 기존 1:1 대화에 접근할 수 없어요. 이미 예약된 거래는 유지됩니다. 차단할까요?";
      return modal("확인",`<form id="people-confirm" data-id="${esc(id)}" data-kind="${esc(kind)}" data-op="${op}"><p>${description}</p><p class="form-error"></p><button class="btn primary">확인</button></form>`);
    }
    await api("people/"+id,"POST",{action:op});
    return route();
  }
  async function submit(f,b){
    const {id,kind,op}=f.dataset;
    if (f.id==="people-search") { query=b.q;return route(); }
    if (f.id==="people-report") {
      await api("reports","POST",{type:kind,id,reason:b.reason});
      close();toast("접수했어요. 설정에서 처리 상태를 볼 수 있어요.");
      if(kind==="trade") await route();
      return;
    }
    if(op==="manage") await api("admin","POST",{action:kind,id});
    else await api("people/"+id,"POST",{action:op});
    close();
    if(op==="block") location.hash="people";
    else await route();
  }
  return {html,load,tools,report,submit,action};
}
