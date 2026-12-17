import test from "node:test";
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {once} from "node:events";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";

const photo="data:image/jpeg;base64,/9j/2Q==";
const club={kind:"club",approval:true,title:"모임",body:"소개",place:"서울",capacity:3};
async function setup(t) {
  const dir=await mkdtemp(join(tmpdir(),"diary-circle-"));
  const child=spawn(process.execPath,["server.mjs"],{cwd:new URL("../",import.meta.url),
    env:{...process.env,DATA_DIR:dir,NODE_ENV:"test",HOST:"127.0.0.1",PORT:"0",GOODS_REQUIRE_VERIFICATION:"0",GOODS_MAIL_URL:""},
    stdio:["ignore","pipe","inherit"]});
  t.after(async()=>{
    if(child.exitCode===null){
      const stopped=once(child,"exit");
      child.kill();
      await stopped;
    }
    await rm(dir,{recursive:true,force:true});
  });
  const [out]=await once(child.stdout,"data");
  const url="http://127.0.0.1:"+String(out).trim().split(" ").at(-1);
  async function api(who,path,method="GET",data,status=200){
    const r=await fetch(url+path,{method,headers:{Cookie:who?.cookie||"","Content-Type":"application/json"},body:data&&JSON.stringify(data)});
    assert.equal(r.status,status,[path,data?.action,status,r.status].join(" "));
    if(path==="/api/register")return {cookie:r.headers.get("set-cookie").split(";")[0],id:(await r.json()).id};
    if(r.headers.get("content-type").includes("json"))return r.json();
    return r.arrayBuffer();
  }
  const [a,b,c]=await Promise.all(["host","bee","see"].map(name=>api(null,"/api/register","POST",{name,email:name+"@example.test",password:"circle-pass"})));
  const post=async data=>(await api(a,"/api/social","POST",data)).id;
  const view=async (who,kind="club")=>(await api(who,"/api/social/"+kind)).posts[0];
  const act=(id)=>(who,action,data={},status=200)=>api(who,"/api/social/"+id,"PATCH",{action,...data},status);
  return {a,b,c,api,post,view,act};
}

test("모임 권한, 정모, 공지, 강퇴·재가입 및 사진첩 직접 접근",async t=>{
  const {a,b,c,api,post,view,act}=await setup(t);
  const change=act(await post(club));
  await change(b,"join");
  assert.ok((await view(b)).pending);
  assert.equal((await view(c)).applicants,undefined);
  await change(b,"approve",{target:b.id},403);
  await change(a,"reject",{target:b.id});
  await change(b,"join");
  await change(a,"approve",{target:b.id});
  await change(a,"promote",{target:b.id});
  await change(c,"join");
  await change(b,"approve",{target:c.id});
  await change(b,"promote",{target:c.id},403);
  await change(b,"intro",{body:"수정"},403);
  await change(a,"intro",{body:"새 소개",approval:true});
  await change(b,"event",{title:"정모",place:"서울",startsAt:Date.now()+60000,capacity:2});
  const event=(await view(c)).events[0].id;
  await change(c,"attend",{target:event});
  await change(a,"attend",{target:event},409);
  await change(c,"note",{message:"공지"});
  await change(a,"pin",{target:(await view(a)).notes[0].id});
  await change(b,"upload",{photo,message:"회원만"});
  const src=(await view(c)).album[0].photo;
  await api(c,src);
  await api(null,src,"GET",null,404);
  await change(b,"kick",{target:a.id},403);
  await change(b,"ban",{target:c.id});
  await api(c,src,"GET",null,404);
  const denied=await view(c);
  for(const key of ["pin","events","roster","album","applicants","managers"])assert.equal(denied[key],undefined);
  assert.deepEqual(denied.notes,[]);
  assert.equal((await view(a)).events[0].count,1);
  await change(c,"join",{},403);
  await change(a,"unban",{target:c.id});
  await change(c,"join");
  await change(a,"approve",{target:c.id});
  await api(c,"/api/people/"+b.id,"POST",{action:"block"});
  await api(c,src,"GET",null,404);
  assert.equal((await view(c)).roster.length,2);
  assert.equal((await view(b)).notes.length,0);
  await change(c,"leave");
  await change(b,"leave");
  await api(b,src,"GET",null,404);
});

test("모임 동시 승인 시 마지막 한 자리만 배정",async t=>{
  const {a,b,c,post,act,view}=await setup(t);
  const change=act(await post({...club,capacity:2}));
  await Promise.all([b,c].map(w=>change(w,"join")));
  const r=await Promise.allSettled([b,c].map(w=>change(a,"approve",{target:w.id})));
  assert.equal(r.filter(x=>x.status==="fulfilled").length,1);
  assert.match(r.find(x=>x.status==="rejected").reason.message,/409/);
  assert.equal((await view(a)).count,2);
});

test("번개 집결지와 출석 공개 범위 및 노쇼·종료·후기 권한",async t=>{
  const {a,b,c,post,act,view}=await setup(t);
  const change=act(await post({...club,kind:"flash",endsAt:Date.now()+60000,rendezvous:"비밀 장소"}));
  await change(b,"join");
  assert.equal((await view(c,"flash")).rendezvous,undefined);
  assert.equal((await view(b,"flash")).rendezvous,"비밀 장소");
  await change(c,"join");
  await change(a,"finish",{},409);
  await change(a,"close");
  await change(b,"attendance",{target:b.id,status:"present"},403);
  await change(a,"attendance",{target:b.id,status:"absent"});
  await change(a,"attendance",{target:c.id,status:"present"});
  const guest=await view(c,"flash");
  assert.equal(guest.roster.find(x=>x.id===b.id).attendance,undefined);
  await change(c,"review",{message:"종료 전"},403);
  await change(a,"finish");
  await change(b,"review",{message:"불참"},403);
  await change(c,"review",{message:"후기"});
  await change(c,"review",{message:"중복"},409);
  assert.equal((await view(a,"flash")).reviews.length,1);
  assert.equal((await view(null,"flash")).reviews,undefined);
});

test("소식 다중 사진 변경·원본 폐기·댓글 권한·답글·북마크·차단",async t=>{
  const {a,b,c,post,act,view,api}=await setup(t);
  const id=await post({kind:"feed",title:"처음",body:"본문",photos:[photo,photo]});
  const change=act(id);
  const [first,second]=(await view(a,"feed")).photos;
  await change(b,"edit",{title:"변경",body:"타인"},403);
  await change(a,"edit",{title:"변경",body:"수정",photos:[second]});
  await api(a,first,"GET",null,404);
  await api(b,second);
  await change(b,"like",{on:true});
  await change(b,"bookmark",{on:true});
  assert.equal((await view(c,"feed")).bookmarked,false);
  assert.equal((await view(b,"feed")).bookmarked,true);
  await change(b,"comment",{message:"댓글"});
  const target=(await view(a,"feed")).comments[0].id;
  await change(a,"editComment",{target,message:"악용"},403);
  await change(b,"editComment",{target,message:"수정"});
  await change(a,"comment",{parent:target,message:"답글"});
  const reply=(await view(b,"feed")).comments[1];
  await change(c,"comment",{parent:reply.id,message:"중첩"},403);
  await api(c,"/api/people/"+b.id,"POST",{action:"block"});
  const filtered=await view(c,"feed");
  assert.equal(filtered.likeCount,0);
  assert.deepEqual(filtered.comments,[]);
  await change(b,"removeComment",{target});
  const [deleted,kept]=(await view(a,"feed")).comments;
  assert.ok(deleted.deleted);
  assert.equal(kept.parent,target);
  await api(b,"/api/people/"+a.id,"POST",{action:"block"});
  await api(b,second,"GET",null,404);
  await api(a,"/api/social/"+id,"DELETE");
  await api(a,second,"GET",null,404);
});

test("거래 상대 차단은 당사자 양쪽의 제안 열람·거절·수락·취소·재제안을 차단한다",async t=>{
  const {a,b,api,post,view,act}=await setup(t);
  await api(a,"/api/profile","PATCH",{public:true});
  const {id:item}=await api(a,"/api/goods","POST",{name:"테스트",category:"인형",series:"별",price:300,
    date:"2026-01-01",note:"",mode:"both",visible:true,photo});
  const change=act(await post({kind:"sell",item,title:"판매",body:"문의"}));
  await change(b,"offer",{message:"신청"});
  const offerId=(await view(a,"sell")).offers[0].id;
  await api(b,"/api/people/"+a.id,"POST",{action:"block"});
  assert.deepEqual((await view(a,"sell")).offers,[]);
  assert.equal(await view(b,"sell"),undefined);
  await change(a,"accept",{offerId},403);
  await change(a,"decline",{offerId},403);
  await change(b,"cancel",{offerId},404);
  await change(b,"offer",{message:"다시"},404);
  assert.deepEqual(await api(a,"/api/trades"),[]);
  await api(b,"/api/people/"+a.id,"POST",{action:"unblock"});
  assert.equal((await view(a,"sell")).offers[0].status,"cancelled");
  await change(b,"offer",{message:"다시 신청"});
  await api(a,"/api/people/"+b.id,"POST",{action:"block"});
  assert.deepEqual((await view(a,"sell")).offers,[]);
  assert.equal(await view(b,"sell"),undefined);
});
