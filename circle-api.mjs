import {randomUUID} from "node:crypto";
import {field, jpeg, viewPost, changePost} from "./public/social-model.js";

export function circles({db,fail,trades,safety,exchange}) {
  db.exec(`CREATE TABLE IF NOT EXISTS social_media(
    id TEXT PRIMARY KEY, postId TEXT NOT NULL REFERENCES social_posts ON DELETE CASCADE,
    author TEXT NOT NULL, scope TEXT NOT NULL, bytes BLOB NOT NULL);
    CREATE INDEX IF NOT EXISTS media_post ON social_media(postId);`);
  const save=db.prepare("INSERT INTO social_media VALUES (?,?,?,?,?)");
  const drop=db.prepare("DELETE FROM social_media WHERE id=? AND postId=?");
  const read=db.prepare("SELECT m.*,p.details FROM social_media m JOIN social_posts p ON p.id=m.postId WHERE m.id=?");
  const member=db.prepare("SELECT name FROM users WHERE id=?");
  const url=id=>"/api/social/media/"+id;
  const guard=(valid,status=403,msg="처리 권한이 없어요.")=>{if(!valid)fail(status,msg);};
  const valid=(ok,msg)=>guard(ok,400,msg);
  const visible=(viewer,author)=>!author || (!safety.suspended(author) && (!viewer || !safety.blocked(viewer,author)));
  const canSee=(p,id)=>!safety.hidden("post",p.id) && visible(id,p.owner) && trades.allowed(p);
  const allowed=(v,type,id)=>!safety.hidden(type,v.id) && visible(id,v.author);
  const admin=(p,id)=>p.owner===id || p.managers?.includes(id);
  const text=(s,n=600)=>field(s,n,"내용",true);
  function media(key,id) {
    const row=read.get(key);
    if(!row)return;
    const p=JSON.parse(row.details);
    if(!canSee(p,id))return;
    if(row.scope==="album" && (!p.members.includes(id) || !allowed(row,"album",id)))return;
    return row.bytes;
  }
  function photos(p,images) {
    valid(Array.isArray(images) && images.length<=6,"사진은 6장까지 올릴 수 있어요.");
    const old=p.photos || (p.photo?[p.photo]:[]);
    const next=images.map(src=>{
      if(old.includes(src))return src;
      const key=randomUUID();
      valid(jpeg(src),"사진을 확인해 주세요.");
      save.run(key,p.id,p.owner,"feed",Buffer.from(src.split(",")[1],"base64"));
      return url(key);
    });
    valid(new Set(next).size===next.length,"같은 사진을 여러 번 선택할 수 없어요.");
    for(const src of old) if(!next.includes(src)){
      if(src.startsWith("/api/social/photos/"))db.prepare("UPDATE social_posts SET photo=NULL WHERE id=?").run(p.id);
      else drop.run(src.split("/").at(-1),p.id);
    }
    p.photos=next;
    p.photo=next[0]||null;
  }
  function init(p,d) {
    if(p.kind==="club"){
      valid(d.approval===undefined || typeof d.approval==="boolean","가입 방식을 확인해 주세요.");
      p.approval=d.approval===true;
    }
    if(p.kind==="flash") p.rendezvous=field(d.rendezvous,120,"집결지");
    if(p.kind==="feed" && d.photos!==undefined) photos(p,d.photos);
  }
  function view(p,user,now) {
    const id=user?.id;
    const {managers,banned,applications,album,events,attendance,reviews,rendezvous,likes,bookmarks,pin,...base}=p;
    const v=viewPost(base,user,now);
    const people=ids=>(ids||[]).filter(uid=>visible(id,uid)).map(uid=>({id:uid,name:member.get(uid)?.name||"탈퇴 회원"}));
    const rows=(list,type)=>(list||[]).filter(x=>allowed(x,type,id)).map(x=>({...x,name:member.get(x.author)?.name||x.name}));
    v.offers=v.offers.filter(x=>visible(id,x.sender));
    if(p.kind==="feed"){
      const comments=rows(p.comments,"comment");
      const parents=new Set(comments.filter(c=>!c.parent).map(c=>c.id));
      v.comments=comments.filter(c=>!c.parent||parents.has(c.parent));
      v.liked=!!likes?.includes(id);
      v.likeCount=(likes||[]).filter(uid=>visible(id,uid)).length;
      v.bookmarked=!!bookmarks?.includes(id);
      v.photos=p.photos||(p.photo?[p.photo]:[]);
    }
    if(p.kind==="club"){
      v.pending=!!applications?.includes(id);
      v.banned=!!banned?.includes(id);
    }
    if(!v.joined)return v;
    v.roster=people(p.members).map(person=>({...person,role:person.id===p.owner?"owner":admin(p,person.id)?"manager":"member"}));
    if(p.kind==="club"){
      v.manager=!!admin(p,id);
      if(v.manager){v.applicants=people(applications);v.excluded=people(banned);}
      v.notes=rows(p.notes,"note");
      v.pin=v.notes.some(n=>n.id===pin)?pin:null;
      v.album=rows(album,"album").map(x=>({...x,photo:url(x.id)}));
      v.events=(events||[]).filter(x=>visible(id,x.author)).map(({members,...info})=>({...info,count:members.length,joined:members.includes(id),participants:people(members)}));
    }
    if(p.kind==="flash"){
      v.rendezvous=rendezvous||p.place;
      for(const row of v.roster) if(p.owner===id || row.id===id) row.attendance=attendance?.[row.id]||null;
      v.reviews=rows(reviews,"flashReview");
    }
    return v;
  }
  function change(p,user,d) {
    const id=user.id,a=d.action,t=d.target,now=Date.now(),owner=id===p.owner,joined=p.members.includes(id);
    valid(t===undefined || typeof t==="string","대상을 확인해 주세요.");
    const staff=admin(p,id), club=p.kind==="club", flash=p.kind==="flash";
    const send=(to,type="meeting",key=randomUUID())=>{
      if(to!==id && visible(to,id))trades.notify(to,type,"social",p.id,key,id);
    };
    const broadcast=()=>p.members.forEach(uid=>send(uid));
    const toggle=(key,uid,on)=>{
      const list=p[key]??=[];
      if(on&&!list.includes(uid))list.push(uid);
      if(!on)p[key]=list.filter(x=>x!==uid);
    };
    const entry=()=>({id:randomUUID(),author:id,name:user.name,message:text(d.message),created:now});
    const remove=uid=>{
      toggle("members",uid,false);
      toggle("managers",uid,false);
      for(const e of p.events||[])e.members=e.members.filter(w=>w!==uid);
      exchange.depart(p.id,uid);
    };
    if(club){
      if(a==="join"){
        guard(!p.banned?.includes(id),403,"참여가 제한된 모임입니다.");
        if(p.approval){
          guard(!joined && !p.closed && p.members.length<p.capacity && !p.applications?.includes(id),409,"현재 가입을 신청할 수 없어요.");
          toggle("applications",id,true);
          for(const to of [p.owner,...p.managers||[]])send(to,"request");
          return;
        }
      }
      if(a==="withdraw"){
        guard(p.applications?.includes(id));
        toggle("applications",id,false);
        return;
      }
      if(["approve","reject"].includes(a)){
        guard(staff && p.applications?.includes(t) && visible(id,t));
        if(a==="approve"){
          guard(!p.closed && !p.banned?.includes(t) && visible(p.owner,t) && !p.members.includes(t) && p.members.length<p.capacity,409,"정원과 가입 상태를 다시 확인해 주세요.");
          p.members.push(t);
        }
        toggle("applications",t,false);
        send(t,"response");
        return;
      }
      if(["promote","demote","kick","ban","unban"].includes(a)){
        guard(staff && t!==p.owner && visible(id,t));
        if(a==="unban"){guard(p.banned?.includes(t));toggle("banned",t,false);return;}
        guard(p.members.includes(t) && (owner||!admin(p,t)));
        if(a==="promote" || a==="demote"){
          guard(owner);
          toggle("managers",t,a==="promote");
        }else{
          remove(t);
          if(a==="ban")toggle("banned",t,true);
        }
        send(t,"response");
        return;
      }
      if(a==="intro"){
        guard(owner);
        p.body=text(d.body,2000);
        if(d.approval!==undefined) {
          valid(typeof d.approval==="boolean","가입 방식을 확인해 주세요.");
          p.approval=d.approval;
        }
        if(!p.approval)guard(!p.applications?.length,409,"가입 대기를 먼저 처리해 주세요.");
        return;
      }
      if(a==="pin"){
        guard(owner && p.notes.some(n=>n.id===t && allowed(n,"note",id)));
        p.pin=p.pin===t?null:t;
        if(p.pin)broadcast();
        return;
      }
      if(a==="event"){
        guard(staff);
        valid(Number.isSafeInteger(d.startsAt)&&d.startsAt>now&&d.startsAt<=8640000000000000,"미래 일시를 입력해 주세요.");
        valid(Number.isInteger(d.capacity)&&d.capacity>=2&&d.capacity<=p.capacity,"모임 정원 내에서 설정해 주세요.");
        (p.events??=[]).push({id:randomUUID(),title:text(d.title,60),place:text(d.place,80),startsAt:d.startsAt,capacity:d.capacity,author:id,members:[id]});
        broadcast();
        return;
      }
      if(["attend","skip","finishEvent"].includes(a)){
        const e=p.events?.find(e=>e.id===t);
        guard(joined && e && visible(id,e.author));
        guard(!e.closed && e.startsAt>now,409,"종료된 일정입니다.");
        if(a==="finishEvent"){guard(staff);e.closed=true;return;}
        if(a==="skip")e.members=e.members.filter(w=>w!==id);
        else{
          guard(!e.members.includes(id) && e.members.length<e.capacity,409,"참여 상태와 정원을 확인해 주세요.");
          e.members.push(id);
        }
        return;
      }
      if(a==="upload"){
        guard(joined);
        valid(jpeg(d.photo),"사진을 선택하세요.");
        const key=randomUUID();
        save.run(key,p.id,id,"album",Buffer.from(d.photo.split(",")[1],"base64"));
        (p.album??=[]).unshift({id:key,author:id,message:field(d.message,120,"설명"),created:now});
        broadcast();
        return;
      }
      if(a==="removePhoto"){
        const photo=p.album?.find(x=>x.id===t);
        guard(joined && photo && (photo.author===id||staff));
        drop.run(t,p.id);
        p.album=p.album.filter(x=>x.id!==t);
        return;
      }
    }
    if(flash){
      if(a==="attendance" || a==="finish"){
        guard(owner);
        guard(!p.finished && (p.closed || now>=p.endsAt),409,"모집 마감 후 종료 전에 처리해 주세요.");
        p.attendance??={};
        if(a==="attendance"){
          guard(t!==id && p.members.includes(t) && visible(id,t));
          valid(["present","absent"].includes(d.status),"출석 상태를 선택해 주세요.");
          p.attendance[t]=d.status;
          send(t);
        }else{
          guard(p.members.every(uid=>uid===id||!visible(id,uid)||p.attendance[uid]),409,"참석 여부를 모두 확인해 주세요.");
          p.finished=true;
          broadcast();
        }
        return;
      }
      if(a==="review"){
        guard(joined && p.finished && p.attendance?.[id]==="present");
        guard(!p.reviews?.some(x=>x.author===id),409,"이미 후기를 작성했어요.");
        (p.reviews??=[]).push(entry());
        send(p.owner);
        return;
      }
    }
    if(p.kind==="feed"){
      if(a==="edit"){
        guard(owner);
        p.title=text(d.title,60);p.body=text(d.body,2000);p.edited=now;
        if(d.photos!==undefined)photos(p,d.photos);
        return;
      }
      if(a==="like"||a==="bookmark"){
        valid(typeof d.on==="boolean","선택 상태를 확인해 주세요.");
        toggle(a==="like"?"likes":"bookmarks",id,d.on);
        return;
      }
      if(a==="comment" && d.parent){
        const parent=p.comments?.find(c=>c.id===d.parent);
        guard(parent && !parent.parent && !parent.deleted && allowed(parent,"comment",id));
        const reply={...entry(),parent:parent.id};
        p.comments.push(reply);
        send(parent.author||p.owner,"comment",reply.id);
        if(parent.author!==p.owner)send(p.owner,"comment",reply.id);
        return;
      }
      if(a==="editComment"||a==="removeComment"){
        const c=p.comments?.find(x=>x.id===t);
        guard(c && c.author===id && !c.deleted);
        if(a==="editComment"){c.message=text(d.message);c.edited=now;}
        else if(p.comments.some(x=>x.parent===t)){c.deleted=true;c.message="";}
        else p.comments=p.comments.filter(x=>x.id!==t);
        return;
      }
    }
    if(["accept","decline","cancel"].includes(a)){
      const offer=p.offers.find(x=>x.id===d.offerId);
      if(offer)guard(visible(p.owner,offer.sender));
    }
    const before=structuredClone(p);
    changePost(p,user,d);
    if(a==="leave")remove(id);
    if(a==="close" && club){
      for(const uid of p.applications||[])send(uid,"response");
      p.applications=[];
    }
    trades.socialEvents(p,before,user,d);
  }
  return {view,change,media,init,canSee};
}
