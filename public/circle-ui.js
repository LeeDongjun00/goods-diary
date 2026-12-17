export function circleUI({user,esc,when,profileButton,button,report,mine,closed,now,localDate,shrink}) {
  const who=x=>profileButton(x.id,x.name);
  const by=x=>profileButton(x.author,x.name);
  const flag=(type,x)=>x.author!==user()?.id?report(type,x.id):"";
  const text=(label,name,value="",max=60)=>`<label>${label}<input required name="${name}" maxlength="${max}" value="${esc(value)}"></label>`;
  const area=(value="",name="message",max=600)=>`<textarea required name="${name}" maxlength="${max}" aria-label="내용" rows="3">${esc(value)}</textarea>`;
  const form=(p,a,body,label,target="")=>`<form class="circle-form" data-hub-form="${a}" data-id="${p.id}" data-target="${target}">${body}<p class="form-error" role="alert"></p><button type="submit" class="btn primary">${label}</button></form>`;
  const action=(p,label,a,target="",on="")=>button(label,a,p.id,"btn small",`data-target="${target}" data-on="${on}"`);
  const box=(title,content,open=false)=>`<details class="circle-box" ${open?"open":""}><summary>${title}</summary>${content}</details>`;
  const row=(head,tail)=>`<div class="circle-row">${head}<span>${tail}</span></div>`;
  const grid=(values,draw)=>values.map(draw).join("");
  const setting=approval=>`<label>가입 방식<select name="approval"><option value="yes" ${approval?"selected":""}>승인 후 가입</option><option value="no" ${!approval?"selected":""}>즉시 가입</option></select></label>`;
  const photos=p=>p.photos?.length?`<div class="feed-roll">${grid(p.photos,(src,i)=>`<figure><img alt="소식 사진 ${i+1}" src="${esc(src)}" loading="lazy"><figcaption>${i+1} / ${p.photos.length}</figcaption></figure>`)}</div>`:"";
  function comments(p){
    const one=c=>`<div class="news-comment ${c.parent?"nested":""}">${c.deleted?"<p>삭제된 댓글입니다.</p>":`
      ${by(c)} <time>${when(c.created)}${c.edited?" · 수정됨":""}</time><p>${esc(c.message)}</p>
      <div class="circle-tools">${flag("comment",c)}${c.author===user()?.id?action(p,"삭제","removeComment",c.id):""}</div>
      ${c.author===user()?.id?box("댓글 수정",form(p,"editComment",area(c.message),"저장",c.id)):""}
      ${!c.parent?box("답글 달기",form(p,"reply",area(),"답글 등록",c.id)):""}`}</div>`;
    return grid(p.comments.filter(c=>!c.parent),c=>one(c)+grid(p.comments.filter(x=>x.parent===c.id),one));
  }
  function feed(p){
    return photos(p)+`<div class="circle-tools">${action(p,(p.liked?"♥ 좋아요 취소":"♡ 좋아요")+" "+p.likeCount,"like","",!p.liked)}
      ${action(p,p.bookmarked?"북마크 해제":"북마크","bookmark","",!p.bookmarked)}
      ${mine(p)?action(p,"소식 수정","edit"):""}</div>${p.edited?"<small>수정 "+when(p.edited)+"</small>":""}`;
  }
  function club(p){
    const staff=p.manager;
    const notes=grid([...p.notes].sort((a,b)=>Number(b.id===p.pin)-Number(a.id===p.pin)||b.created-a.created),x=>
      `<section class="hub-note">${p.pin===x.id?"<strong>고정 공지</strong> ":""}${by(x)} <time>${when(x.created)}</time><p>${esc(x.message)}</p>
      ${flag("note",x)}${mine(p)?action(p,p.pin===x.id?"고정 해제":"공지 고정","pin",x.id):""}</section>`);
    const roster=grid(p.roster,x=>{
      const controls=x.role==="member"&&staff||x.role==="manager"&&mine(p);
      return row(who(x),({owner:"방장",manager:"운영진",member:"멤버"})[x.role]+(controls?
        (mine(p)?(x.role==="member"?action(p,"운영진 임명","promote",x.id):action(p,"직책 해제","demote",x.id)):"")+
        action(p,"강퇴","kick",x.id)+action(p,"강퇴 및 재가입 차단","ban",x.id):""));
    });
    const applications=staff?grid(p.applicants,x=>row(who(x),action(p,"승인","approve",x.id)+action(p,"거절","reject",x.id)))+
      grid(p.excluded,x=>row(who(x),action(p,"재가입 허용","unban",x.id))):"";
    const schedule=grid([...p.events].sort((a,b)=>a.startsAt-b.startsAt),e=>`<section class="hub-note"><strong>${esc(e.title)}</strong><p>${when(e.startsAt)} · ${esc(e.place)} · ${e.count}/${e.capacity}</p>
      ${e.participants.map(who).join(" ")}<div class="circle-tools">${e.closed||e.startsAt<=now()?"참여 마감":
      (e.joined?action(p,"참여 취소","skip",e.id):action(p,"정모 참여","attend",e.id))+(staff?action(p,"참여 마감","finishEvent",e.id):"")}</div></section>`);
    const event=staff?box("정모 만들기",form(p,"event",text("정모 이름","title")+text("장소","place")+
      `<label>모임 일시<input name="startsAt" type="datetime-local" required min="${localDate(now()+60000)}"></label>
       <label>정원 (개설자 포함)<input name="capacity" type="number" required min="2" max="${p.capacity}" value="${p.capacity}"></label>`,"일정 등록")):"";
    const album=form(p,"upload",`<label>멤버 전용 사진<input type="file" accept="image/*" required></label><label>설명 (선택)<input name="message" maxlength="120"></label>`,"사진 올리기")+
      grid(p.album,x=>`<section class="hub-note"><img loading="lazy" class="circle-photo" src="${esc(x.photo)}" alt="모임 사진">${by(x)} · ${when(x.created)}<p>${esc(x.message)}</p>
      ${flag("album",x)}${staff||x.author===user()?.id?action(p,"사진 삭제","removePhoto",x.id):""}</section>`);
    return `<section class="circle-home"><h4>멤버 전용 홈</h4>
      ${mine(p)?box("모임 소개 · 가입 설정",form(p,"intro",area(p.body,"body",2000)+setting(p.approval),"저장")):""}
      ${applications?box("가입 대기 "+p.applicants.length+" · 재가입 관리",applications,true):""}
      ${box("멤버 "+p.count+"명",roster)}${box("정모 일정 "+p.events.length,schedule+event)}
      ${box("사진첩 "+p.album.length,album)}${box("게시판 · 공지",notes+form(p,"note",area(),"글 남기기"),true)}</section>`;
  }
  function flash(p){
    const roster=grid(p.roster,x=>row(who(x),x.role==="owner"?"주최자":
      (x.attendance==="present"?"참석":x.attendance==="absent"?"노쇼":"")+
      (mine(p)&&closed(p)&&!p.finished?action(p,"참석 확인","attendance",x.id,"present")+action(p,"노쇼 기록","attendance",x.id,"absent"):"")));
    const me=p.roster.find(x=>x.id===user()?.id);
    return `<section class="circle-home"><h4>참여자 전용 집결지</h4>
      <a class="map-link" href="https://map.naver.com/p/search/${encodeURIComponent(p.rendezvous)}" target="_blank" rel="noreferrer">${esc(p.rendezvous)} · 네이버 지도 ↗</a>
      <h4>참여 명단</h4>${roster}
      ${mine(p)&&!p.finished?(closed(p)?action(p,"번개 종료","finish"):"<p>모집 마감 후 참석과 노쇼를 기록해 주세요.</p>"):""}
      ${me?.attendance==="absent"?"<p>노쇼 기록에 이의가 있으면 글 신고로 알려 주세요.</p>":""}
      ${p.finished?"<h4>종료 후기</h4>"+grid(p.reviews,x=>`<section class="hub-note">${by(x)}<p>${esc(x.message)}</p>${flag("flashReview",x)}</section>`)+
        (me?.attendance==="present"&&!p.reviews.some(x=>x.author===me.id)?form(p,"review",area(),"후기 남기기"):""):""}</section>`;
  }
  function picker(form,initial=[]){
    const input=form.querySelector("#hub-file"),preview=document.createElement("div"),select=form.querySelector(".hub-pick");
    preview.className="circle-preview";
    input.multiple=true;
    select.textContent="사진 추가 · 최대 6장";
    select.onclick=()=>input.click();
    form.querySelector(".hub-upload").after(preview);
    form.photos=[...initial];
    function redraw(){
      preview.innerHTML=grid(form.photos,(src,i)=>`<button type="button" aria-label="사진 ${i+1} 삭제"><img src="${esc(src)}" alt="">빼기 ×</button>`);
      [...preview.children].forEach((b,i)=>b.onclick=()=>{form.photos.splice(i,1);redraw();});
      select.disabled=form.photos.length>=6;
    }
    input.onchange=async()=>{
      const files=[...input.files],err=form.querySelector(".form-error");
      input.value="";
      const submit=form.querySelector("[type=submit]");
      form.processing=select.disabled=submit.disabled=true;
      err.textContent="";
      try{
        if(files.length+form.photos.length>6)throw Error("사진은 6장까지 선택해 주세요.");
        const next=[];
        for(const file of files)next.push(await shrink(file,218000));
        form.photos.push(...next);
      }catch(e){err.textContent=e.message;}
      finally{form.processing=submit.disabled=false;redraw();}
    };
    redraw();
  }
  return {setting,feed,comments,club,flash,picker};
}
