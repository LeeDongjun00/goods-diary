import test from "node:test";
import assert from "node:assert/strict";
import {once} from "node:events";
import {spawn} from "node:child_process";
import {mkdtemp,readFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {DatabaseSync} from "node:sqlite";

async function fixture(t) {
  const dir=await mkdtemp(join(tmpdir(),"moayo-exchange-"));
  let child,base;
  async function start() {
    child=spawn(process.execPath,["server.mjs"],{env:{...process.env,DATA_DIR:dir,PORT:"0",HOST:"127.0.0.1",NODE_ENV:"test",GOODS_MAIL_URL:"",GOODS_REQUIRE_VERIFICATION:"0"},stdio:["ignore","pipe","inherit"]});
    base="http://127.0.0.1:"+String((await once(child.stdout,"data"))[0]).trim().split(" ").at(-1)+"/api/";
  }
  async function stop() {
    const end=once(child,"exit");child.kill();await end;
  }
  await start();
  const db=new DatabaseSync(join(dir,"goods.sqlite"));
  t.after(async()=>{db.close();await stop();await rm(dir,{force:true,recursive:true});});
  async function client(name) {
    let cookie="";
    const call=async(path,b,status=200,method=b?"POST":"GET")=>{
      const res=await fetch(base+path,{method,headers:{Cookie:cookie,"Content-Type":"application/json"},body:b&&JSON.stringify(b)});
      const data=res.headers.get("content-type")?.includes("json")?await res.json():Buffer.from(await res.arrayBuffer());
      assert.equal(res.status,status,path+" "+JSON.stringify(data).slice(0,120));
      cookie=res.headers.get("set-cookie")?.split(";")[0]||cookie;
      return data;
    };
    await call("register",{name,email:name+"@example.test",password:"password-exchange"});
    call.id=(await call("me")).user.id;
    call.patch=(path,b,status)=>call(path,b,status,"PATCH");
    return call;
  }
  const a=await client("seller"),b=await client("buyer"),c=await client("third");
  await a.patch("profile",{public:true});
  const photo="data:image/jpeg;base64,"+(await readFile("public/assets/bear.jpg")).toString("base64");
  return {a,b,c,photo,db,restart:async()=>{await stop();await start();}};
}

test("채팅 사진과 읽음·퇴장·재입장·공동 모임 차단·신고·재시작",async t=>{
  const {a,b,c,photo,db,restart}=await fixture(t);
  const {id}=await b("chats",{kind:"dm",target:a.id});
  const room="chats/"+id;
  const msg={action:"send",text:"만나요",photo,requestId:"sample-chat-1"};
  const m=await b(room,msg);
  assert.deepEqual(await b(room,msg),m);
  assert.equal((await a("chats"))[0].unread,1);
  assert.equal((await a("notifications")).items[0].targetId,id);
  const src="chats/photos/"+m.id;
  assert.equal((await a(src))[0],255);
  await c(src,null,404);
  await c(room,{action:"send",text:"no"},404);
  await a(room,{action:"read",through:m.id});
  assert.equal((await b(room)).items[0].read,1);
  assert.equal((await a("notifications")).unread,0);
  await a("reports",{type:"message",id:m.id,reason:"채팅 신고"});
  db.prepare("INSERT INTO moderation VALUES('message',?)").run(String(m.id));
  await a(src,null,404);
  assert.equal((await a(room)).items.length,0);
  db.exec("DELETE FROM moderation");
  await restart();
  assert.equal((await a(room)).items[0].text,"만나요");
  for (const kind of ["club","flash"]) {
    const post=await a("social",{kind,title:"모임",body:"안내",place:"서울",capacity:4,endsAt:Date.now()+600000});
    const target=post.id;
    await b.patch("social/"+target,{action:"join"});
    const chat="chats/"+(await a("chats",{kind,target})).id;
    const sent=await a(chat,{action:"send",photo});
    await c("chats",{kind,target},404);
    await b.patch("social/"+target,{action:"leave"});
    await b("chats/photos/"+sent.id,null,404);
    await b.patch("social/"+target,{action:"join"});
    await b("chats",{kind,target});
    assert.equal((await b(chat)).items.length,0);
    await b(chat,{action:"leave"});
    await b(chat,null,404);
    await b("chats",{kind,target});
    if (kind==="flash") {
      await a.patch("social/"+target,{action:"close"});
      await b(chat,{action:"send",text:"도착했어요."});
      await a.patch("social/"+target,{action:"attendance",target:b.id,status:"present"});
      await a.patch("social/"+target,{action:"finish"});
      await b(chat,{action:"send",text:"종료"},409);
      assert.equal((await b(chat)).closed,true);
    }
  }
  const owned=(await b("chats")).find(r=>r.kind==="club");
  const post=await c("social",{kind:"club",title:"공동 모임",body:"모임",place:"서울",capacity:4});
  await a.patch("social/"+post.id,{action:"join"});
  await b.patch("social/"+post.id,{action:"join"});
  const group=await c("chats",{kind:"club",target:post.id});
  const channel="chats/"+group.id;
  const old=await a(channel,{action:"send",photo});
  for(let i=0;i<51;i++) await a(channel,{action:"send",text:"이전 메시지 "+i});
  const latest=await b(channel);
  const before=channel+"?before="+latest.items[0].id;
  assert.equal((await b(before)).items[0].id,old.id);
  assert.ok((await b("notifications")).items.some(n=>n.targetId===group.id));
  await a("people/"+b.id,{action:"block"});
  await b("chats/"+owned.id,null,404);
  await b(room,null,404);
  await a(src,null,404);
  await a(channel,{action:"send",text:"차단"});
  assert.equal((await b(channel)).items.length,0);
  assert.notEqual((await b(channel)).access,latest.access);
  assert.equal((await b(before)).items.length,0);
  await b("chats/photos/"+old.id,null,404);
  assert.ok(!(await b("notifications")).items.some(n=>n.targetId===group.id));
});

test("거래 가격 경합, 배송지와 운송장, 분쟁, 후기와 찜 권한",async t=>{
  const {a,b,c,photo,db,restart}=await fixture(t);
  const purchase=async()=>{
    const {id:item}=await a("goods",{name:"피규어",category:"피규어",series:"별",note:"",price:4000,date:"2026-10-11",visible:true,mode:"sell",photo});
    const {id:postId}=await a("social",{kind:"sell",title:"판매합니다",body:"문의",item,price:4000});
    await b("deals/watch",{postId,active:true});
    assert.equal((await b("deals")).watch[0].id,postId);
    await b("deals/watch",{postId,active:false});
    const {id}=await b("requests",{kind:"sell",item,message:"구매 희망"});
    return (await a.patch("requests/"+id,{status:"accepted"})).tradeId;
  };
  const id=await purchase(),path="deals/"+id;
  const address={recipient:"구매자",phone:"01000001111",location:"테스트 배송지"};
  await c(path,null,404);
  await c("chats",{kind:"trade",target:id},404);
  await a("chats",{kind:"trade",target:id});
  await a(path,{action:"address",address},403);
  await b(path,{action:"address",address,requestId:"set-address"});
  assert.ok(!JSON.stringify(await a("deals")).includes(address.phone));
  assert.ok(!JSON.stringify(db.prepare("SELECT * FROM mutations").all()).includes(address.phone));
  assert.deepEqual((await a(path)).address,address);
  await b(path,{action:"offer",amount:3000,version:0});
  await b(path,{action:"accept",version:1},403);
  await a(path,{action:"counter",amount:3500,version:1});
  await b(path,{action:"accept",version:1},409);
  const accept={action:"accept",version:2};
  await b(path,accept);
  await b(path,accept,409);
  await a.patch("trades/"+id,{action:"send",method:"shipping",carrier:"other",tracking:"123"},400);
  await a.patch("trades/"+id,{action:"send",method:"shipping",carrier:"cj",tracking:"1234567890"});
  await restart();
  assert.equal((await b(path)).tracking,"1234567890");
  await b.patch("trades/"+id,{action:"receive"});
  assert.equal(db.prepare("SELECT count(*) n FROM trade_shipping").get().n,0);
  await b.patch("trades/"+id,{action:"record",amount:2});
  assert.equal((await b("ledger")).entries[0].price,3500);
  const review={action:"review",stars:4,text:"좋아요"};
  await b(path,review);
  await b(path,review,409);
  await c(path,review,404);
  const reviews=await c("deals/reviews/"+a.id);
  assert.equal(reviews.average,4);
  db.prepare("INSERT INTO moderation VALUES('review',?)").run(reviews.reviews[0].id);
  assert.equal((await a("deals/reviews/"+a.id)).count,0);
  const second=await purchase();
  await b("deals/"+second,{action:"address",address});
  await b("reports",{type:"trade",id:second,reason:"분쟁 접수"});
  await a("deals/"+second,{action:"offer",amount:1000,version:0},409);
  await b("deals/"+second,{action:"address",address:null});
  await a.patch("trades/"+second,{action:"send",method:"direct"},409);
  await a.patch("trades/"+second,{action:"cancel"},409);
});
