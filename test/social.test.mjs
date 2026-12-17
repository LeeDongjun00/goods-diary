import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import assert from "node:assert/strict";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { createPost, changePost, viewPost } from "../public/social-model.js";

async function service(t, verify = false, config = {}) {
  const root = await mkdtemp(path.join(tmpdir(), "diary-social-"));
  let child, base;
  async function start() {
    child = spawn(process.execPath, ["server.mjs"], {
      cwd: new URL("../", import.meta.url),
      env: {
        ...process.env, DATA_DIR: root, PORT: "0", HOST: "127.0.0.1",
        NODE_ENV: "test", GOODS_REQUIRE_VERIFICATION: verify ? "1" : "0",
        GOODS_MAIL_URL: "", GOODS_MAIL_TOKEN: "", ...config,
      },
      stdio: ["ignore", "pipe", "inherit"],
    });
    const [line] = await once(child.stdout, "data");
    base = "http://127.0.0.1:" + String(line).trim().split(" ").at(-1);
  }
  async function stop() {
    const exit = once(child, "exit");
    child.kill();
    await exit;
  }
  t.after(async () => {
    if (child.exitCode === null) await stop();
    await rm(root, { recursive: true, force: true });
  });
  await start();
  async function call(route, cookie = "", method = "GET", data, headers = {}) {
    const res = await fetch(base + "/api/" + route, {
      method, headers: { Cookie: cookie, "Content-Type": "application/json", ...headers },
      body: data && JSON.stringify(data),
    });
    return {
      cookie: res.headers.get("set-cookie")?.split(";")[0],
      status: res.status,
      data: res.headers.get("content-type")?.includes("json")
        ? await res.json() : Buffer.from(await res.arrayBuffer()),
    };
  }
  async function register(name) {
    const user = await call("register", "", "POST", {
      name, email: name + "@example.test", password: "example-password",
    });
    assert.equal(user.status, 200);
    return user.cookie;
  }
  return {
    register, call, root,
    list: async (kind, cookie) => (await call("social/" + kind, cookie)).data.posts,
    post: (cookie, data) => call("social", cookie, "POST", data),
    edit: (cookie, id, action, options) =>
      call("social/" + id, cookie, "PATCH", { action, ...options }),
    restart: async () => { await stop(); await start(); },
  };
}

const club = { kind: "club", title: "작은 모임", body: "회원 모집", place: "서울", capacity: 2 };

test("가입 전용 대화, 정원 경쟁, 탈퇴·재가입, 마감·삭제 및 영속성", async (t) => {
  const { register, post, list, edit, call, restart } = await service(t);
  const a = await register("owner"), b = await register("guest"), c = await register("third");
  const { id } = (await post(a, club)).data;
  assert.equal((await edit(a, id, "leave")).status, 403);
  assert.equal((await edit(a, id, "join")).status, 409);
  const results = await Promise.all([b, c].map((cookie) => edit(cookie, id, "join")));
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  const [member, outsider] = results[0].status === 200 ? [b, c] : [c, b];
  assert.equal((await edit(member, id, "note", { message: "회원 전용" })).status, 200);
  assert.equal((await edit(outsider, id, "note", { message: "회원 전용" })).status, 403);
  assert.equal((await edit(member, id, "offer", { message: "거래" })).status, 400);
  for (const who of ["", outsider]) {
    const [pub] = await list("club", who);
    assert.equal(pub.count, 2);
    assert.equal(pub.joined, false);
    assert.equal(pub.members, undefined);
    assert.deepEqual(pub.notes, []);
  }
  await restart();
  const note=(await list("club", a))[0].notes[0];
  assert.equal(note.message, "회원 전용");
  assert.equal(note.author,(await call("me", member)).data.user.id);
  assert.equal((await edit(member, id, "leave")).status, 200);
  assert.deepEqual((await list("club", member))[0].notes, []);
  assert.equal((await edit(outsider, id, "join")).status, 200);
  assert.equal((await edit(outsider, id, "close")).status, 403);
  assert.equal((await edit(a, id, "close")).status, 200);
  assert.equal((await edit(outsider, id, "note", { message: "모집 마감 뒤 대화" })).status, 200);
  assert.equal((await edit(outsider, id, "leave")).status, 200);
  assert.equal((await edit(outsider, id, "note", { message: "탈퇴 뒤" })).status, 403);
  assert.equal((await edit(member, id, "join")).status, 409);
  assert.equal((await call("social/" + id, member, "DELETE")).status, 403);
  assert.equal((await call("social/" + id, a, "DELETE")).status, 200);
  assert.deepEqual(await list("club"), []);
});

test("번개 마감은 서버 시각으로 판정하고 입력 범위를 검증한다", async (t) => {
  const { register, post, edit, call } = await service(t);
  const a = await register("owner"), b = await register("guest");
  for (const invalid of [
    { kind: "bad" }, { title: " " }, { title: "가".repeat(61) }, { place: "" },
    { place: "가".repeat(61) }, { body: "가".repeat(2001) }, { topic: "가".repeat(31) },
    { capacity: 1 }, { capacity: 101 }, { capacity: 2.5 }, { kind: "flash", endsAt: Date.now() },
    { kind: "sell", price: -1 }, { kind: "buy", price: 1.5 }, { kind: "swap", price: "3" },
    { photo: "data:image/png;base64,xxxx" }, { photo: "data:image/jpeg;base64,YWJj" },
    { photo: "data:image/jpeg;base64," + "A".repeat(1398108) },
  ]) {
    assert.ok([400, 413].includes((await post(a, { ...club, ...invalid })).status));
  }
  const data = { ...club, kind: "flash", endsAt: Date.now() + 60000 };
  const { id } = (await post(a, data)).data;
  const { now, posts } = (await call("social/flash")).data;
  assert.ok(now <= Date.now() && now < data.endsAt);
  assert.equal(posts[0].closed, false);
  assert.equal((await edit(b, id, "join")).status, 200);
  assert.equal((await edit(b, id, "note", { message: "번개 대화" })).status, 403);
  assert.equal((await edit(a, id, "close")).status, 200);
  assert.equal((await edit(b, id, "leave")).status, 409);
  const fixture = createPost({ id: "a", name: "봄" }, data, now);
  assert.equal(viewPost(fixture, null, data.endsAt).closed, true);
  assert.throws(() => changePost(fixture, {id:"b"}, {action:"join"}, data.endsAt), {status:409});
});

test("거래 제안은 당사자만 확인하고 수락 시 다른 대기 제안을 거절한다", async (t) => {
  const { register, post, list, edit, call } = await service(t);
  const a = await register("owner"), b = await register("guest"), c = await register("third");
  for (const who of [a,b,c]) await call("profile",who,"PATCH",{public:true});
  for (const kind of ["buy", "sell", "swap"]) {
    const items = new Map();
    for (const who of kind === "buy" ? [b,c] : [a])
      items.set(who,(await call("goods",who,"POST",product)).data.id);
    const { id } = (await post(a, { kind, title: "굿즈", body: "거래", price: 0, item:items.get(a) })).data;
    const offer = (cookie) => edit(cookie, id, "offer", { message: "교환 문의",item:items.get(cookie) });
    assert.equal((await offer(a)).status, 403);
    assert.equal((await offer(b)).status, 200);
    assert.equal((await offer(b)).status, 409);
    assert.equal((await offer(c)).status, 200);
    const forA = async () => (await list(kind, a))[0];
    const [first, second] = (await forA()).offers;
    assert.deepEqual((await list(kind))[0].offers, []);
    assert.deepEqual((await list(kind, b))[0].offers, [first]);
    assert.equal((await edit(c, id, "cancel", { offerId: first.id })).status, 403);
    assert.equal((await edit(b, id, "accept", { offerId: first.id })).status, 403);
    assert.equal((await edit(b, id, "cancel", { offerId: first.id })).status, 200);
    assert.equal((await edit(a, id, "decline", { offerId: second.id })).status, 200);
    await offer(b);
    await offer(c);
    const third = (await forA()).offers[2];
    assert.equal((await edit(a, id, "accept", { offerId: third.id })).status, 200);
    const final = await forA();
    assert.equal(final.closed, true);
    assert.ok(final.offers[2].tradeId);
    assert.deepEqual(final.offers.map((o) => o.status), ["cancelled", "declined", "accepted", "declined"]);
    assert.equal((await offer(c)).status, 409);
  }
});

test("피드 사진은 삭제와 함께 만료되고 가입 확인 전에는 쓸 수 없다", async (t) => {
  const { register, post, list, call } = await service(t);
  const a = await register("owner");
  const bytes = await readFile(new URL("../public/assets/bear.jpg", import.meta.url));
  const data = { kind: "feed", body: "내 인형", photo: "data:image/jpeg;base64," + bytes.toString("base64") };
  assert.equal((await post("", data)).status, 401);
  const { id } = (await post(a, data)).data;
  const [feed] = await list("feed");
  assert.equal(feed.body, data.body);
  const photo = feed.photo.slice(5);
  assert.deepEqual((await call(photo)).data, bytes);
  await call("social/" + id, a, "DELETE");
  assert.equal((await call(photo)).status, 404);
  const fresh = await service(t, true);
  const pending = await fresh.register("pending");
  assert.equal((await fresh.post(pending, data)).status, 403);
});

test("소식 댓글은 인증 후 작성하고 재시작과 삭제 시 소식에 따른다",async t=>{
 const {register,post,edit,list,restart,call}=await service(t);
 const writer=await register("paper"),other=await register("memo");
 const {id}=(await post(writer,{kind:"feed",title:"글만",body:"본문"})).data;
 const comment=(cookie,message)=>edit(cookie,id,"comment",{message,name:"위조"});
 assert.equal((await comment("","댓글")).status,401);
 for(const invalid of ["   ","한".repeat(601)])assert.equal((await comment(other,invalid)).status,400);
 const room=(await post(writer,club)).data;
 assert.equal((await edit(writer,room.id,"comment",{message:"잘못된 요청"})).status,400);
 assert.equal((await edit(writer,id,"note",{message:"다른 글"})).status,403);
 await Promise.all([comment(writer,"첫 댓글"),comment(other,"<태그>")]);
 await restart();
 const [news]=await list("feed");
 assert.equal(news.comments.length,2);
 assert.ok(news.comments.every(c=>c.author));
 assert.equal(news.comments.find(c=>c.message==="<태그>").name,"memo");
 assert.equal(news.photo,null);
 assert.equal((await call("social/"+id,other,"DELETE")).status,403);
 assert.equal((await call("social/"+id,writer,"DELETE")).status,200);
 assert.deepEqual(await list("feed"),[]);
 assert.equal((await comment(other,"삭제 뒤")).status,404);
 const fresh=await service(t,true);
 const pending=await fresh.register("unverified");
 assert.equal((await fresh.edit(pending,id,"comment",{message:"확인 전"})).status,403);
});

test("전시룸 기본 세 테마만 신규 단계에서 저장할 수 있다",async t=>{
 const {register,call}=await service(t);
 const c=await register("collector");
 const save=theme=>call("profile",c,"PATCH",{name:"collector",roomName:"선반",public:true,theme});
 for(const theme of ["milk","maple","oak"])assert.equal((await save(theme)).data.theme,theme);
 for(const theme of ["flora","luna","palace"])assert.equal((await save(theme)).status,400);
 const {user}= (await call("me",c)).data;
 assert.equal(user.theme,"oak");
 assert.equal(user.public,true);
});

test("수집과 전시 최고 기록, 선반 해금, 프로필과 대표 최애의 공개 범위", async t => {
  const { register, call, restart } = await service(t);
  const a = await register("sora"), b = await register("min");
  const patch = data => call("profile", a, "PATCH", data);
  const me = async () => (await call("me", a)).data.user;
  const photo = "data:image/jpeg;base64,/9j/2Q==";
  const item = { name:"별", category:"인형", series:"달", price:80, date:"2026-01-01",
    mode:"keep", note:"비밀", visible:true, photo };
  const ids = [];
  assert.equal((await patch({xp:999, level:9,theme:"palace"})).status,400);
  for (let i=0; i<17; i++) {
    const r = await call("goods",a,"POST",item);
    assert.equal(r.status,200);
    ids.push(r.data.id);
  }
  const user = await me();
  assert.equal(user.xp,340);
  assert.equal(user.level,4);
  assert.equal((await patch({theme:"flora"})).status,200);
  assert.equal((await patch({theme:"luna"})).status,400);
  const layout = n => call("layout",a,"PUT",{placements:ids.slice(0,n).map(id=>({id,placement:{x:50,y:60,size:20}}))});
  assert.equal((await layout(6)).status,200);
  assert.equal((await patch({theme:"luna"})).status,200);
  await layout(6);
  assert.equal((await me()).xp,400);
  await layout(16);
  assert.equal((await patch({theme:"palace",bio:"달 수집가",avatar:photo,pickId:ids[0],public:true})).status,200);
  assert.equal((await call("profile",b,"PATCH",{pickId:ids[0]})).status,400);
  await restart();
  const room = async () => (await call("rooms/"+user.id,b)).data.user;
  const profile = await room();
  assert.equal(profile.level,6);
  assert.equal(profile.theme,"palace");
  assert.equal(profile.bio,"달 수집가");
  assert.deepEqual(profile.pick,{id:ids[0],name:"별"});
  assert.equal(profile.xp,undefined);
  assert.equal(profile.email,undefined);
  assert.equal((await call(profile.avatar.slice(5),b)).status,200);
  assert.equal((await call("rooms",b)).data[0].pick.id,ids[0]);
  await call("goods/"+ids[0],a,"PUT",{...item,visible:false});
  assert.equal((await room()).pick,null);
  assert.equal((await patch({pickId:ids[0]})).status,400);
  await patch({pickId:ids[1]});
  assert.ok((await call("goods",a)).data.find(g=>g.id===ids[1]).favorite);
  await call("goods/"+ids[1],a,"PATCH",{favorite:false});
  assert.equal((await room()).pick,null);
  await patch({pickId:ids[1]});
  await call("goods/"+ids[1],a,"DELETE");
  assert.equal((await me()).pickId,"");
  assert.equal((await me()).xp,500);
  await patch({public:false});
  assert.equal((await call(profile.avatar.slice(5),b)).status,404);
  assert.equal((await call("rooms/"+user.id,b)).status,404);
  assert.equal((await patch({avatar:null})).data.avatar,"");
});

const product = { name:"거래 굿즈", category:"인형", series:"별", price:123456, date:"2026-01-01",
  mode:"both", note:"원소유자 비밀", visible:true, photo:"data:image/jpeg;base64,/9j/2Q==" };
const listing = {kind:"sell",title:"거래",body:"문의",linked:true,price:1000};

async function market(t,config) {
  const api = await service(t,false,config);
  const {register, call} = api;
  const a = await register("seller"), b = await register("buyer"), c = await register("other");
  const get = async (route,who) => (await call(route,who)).data;
  const patch = (route,who,data) => call(route,who,"PATCH",data);
  await patch("profile",a,{public:true});
  const add = async () => (await call("goods",a,"POST",product)).data.id;
  const item = await add();
  const request = (user=b) => call("requests",user,"POST",{item,kind:"sell",message:"신청"});
  const change = (id,user,action,extra) => patch("trades/"+id,user,{action,...extra});
  return {...api,a,b,c,get,patch,add,item,request,change};
}

test("알림·댓글 재전송과 기기 간 읽음, 타인 격리, 페이지 및 삭제·탈퇴 처리", async t => {
  const {a,b,c,call,get,post,edit,patch,restart} = await market(t);
  const {id} = (await post(a,{kind:"feed",body:"새 소식"})).data;
  const comment = requestId => edit(b,id,"comment",{message:"댓글",requestId});
  await Promise.all([comment("1"),comment("1"),comment("2")]);
  assert.equal((await get("social/feed")).posts[0].comments.length,2);
  assert.equal((await edit(b,id,"comment",{message:"다른 댓글",requestId:"1"})).status,409);
  const page = await get("notifications?limit=1",a);
  assert.equal(page.unread,2);
  assert.equal(page.items.length,1);
  assert.equal(page.items[0].type,"comment");
  const next = await get("notifications?before="+page.next,a);
  assert.equal(next.next,null);
  assert.ok(next.items[0].id < page.items[0].id);
  const path = "notifications/"+page.items[0].id;
  assert.equal((await patch(path,c,{})).status,404);
  assert.deepEqual((await get("notifications",c)).items,[]);
  assert.equal((await call("notifications")).status,401);
  const second = (await call("login","","POST",{email:"seller@example.test",password:"example-password"})).cookie;
  assert.equal((await patch(path,second,{})).data.unread,1);
  const readAt = (await get("notifications",a)).items[0].readAt;
  assert.ok(readAt);
  await restart();
  await patch(path,a,{});
  assert.equal((await get("notifications",second)).items[0].readAt,readAt);
  await patch("notifications/all",a,{});
  assert.equal((await get("notifications",second)).unread,0);
  await call("social/"+id,a,"DELETE");
  assert.ok((await get("notifications",a)).items.every(n => n.hidden && !n.title && !n.targetId));
  const group = (await post(a,club)).data.id;
  await edit(b,group,"join");
  await edit(a,group,"note",{message:"대화"});
  assert.equal((await get("notifications",b)).items[0].type,"meeting");
  await edit(b,group,"leave");
  assert.ok((await get("notifications",b)).items[0].hidden);
});

test("게시판·전시룸 동시 수락 시 단일 예약과 경품 배제, 발송 후 반품 합의",async t => {
  const {a,b,c,post,edit,get,call,patch,request,add,change,item} = await market(t);
  assert.equal((await post(a,listing)).status,400);
  assert.equal((await post(c,{...listing,item})).status,409);
  const {id} = (await post(a,{...listing,item})).data;
  assert.equal((await edit(b,id,"offer",{message:"제안"})).status,200);
  const offerId = (await get("social/sell",a)).posts[0].offers[0].id;
  const r = (await request()).data;
  const results = await Promise.all([
    patch("requests/"+r.id,a,{status:"accepted"}),edit(a,id,"accept",{offerId}),
  ]);
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
  const offers = (await get("social/sell",a)).posts[0].offers;
  const requests = await get("requests",a);
  assert.deepEqual([offers[0].status,requests[0].status].sort(),["accepted","declined"]);
  const trades = await get("trades",a);
  assert.equal(trades.length,1);
  const key = trades[0].id;
  assert.equal(offers[0].tradeId || requests[0].tradeId,key);
  assert.equal((await get("goods",a))[0].reserved,true);
  assert.equal((await call("goods/"+item,a,"DELETE")).status,409);
  assert.equal((await call("boards",a,"POST",{items:[item,await add()],title:"추첨",price:0})).status,409);
  assert.deepEqual(await get("trades",c),[]);
  assert.equal((await change(key,c,"cancel")).status,404);
  assert.equal((await change(key,b,"send",{method:"shipping"})).status,403);
  assert.equal((await change(key,b,"receive")).status,409);
  await change(key,a,"send",{method:"shipping"});
  await change(key,b,"missing");
  await change(key,b,"cancel");
  await change(key,b,"cancel");
  const pending = (await get("trades",a))[0];
  assert.equal(pending.status,"missing");
  assert.equal(pending.cancelBy,pending.receiver);
  assert.equal((await request()).status,409);
  await change(key,a,"cancel");
  assert.equal((await get("trades",b))[0].status,"cancelled");
  assert.equal((await request()).status,200);
  await patch("profile",a,{public:false});
  assert.equal((await get("social/sell",b)).posts.length,0);
  assert.ok((await get("notifications",b)).items.filter(n=>n.target==="request").every(n=>n.hidden));
});

test("구매 제안자 소유 검증과 수령·금액 확인 재시도, 개인 가격·메모·사진 분리", async t => {
  const {a,b,c,post,edit,get,change,item,restart} = await market(t);
  const id = (await post(b,{...listing,kind:"buy"})).data.id;
  assert.equal((await edit(a,id,"offer",{message:"문의"})).status,400);
  assert.equal((await edit(c,id,"offer",{message:"문의",item})).status,409);
  assert.equal((await edit(a,id,"offer",{message:"문의",item})).status,200);
  const offer = (await get("social/buy",b)).posts[0].offers[0];
  assert.equal(offer.goodsName,product.name);
  await edit(b,id,"accept",{offerId:offer.id});
  const [trade] = await get("trades",a);
  assert.equal(trade.giverName,"seller");
  assert.equal(trade.receiverName,"buyer");
  await change(trade.id,a,"send",{method:"direct"});
  await Promise.all([1,2].map(()=>change(trade.id,b,"receive")));
  await restart();
  assert.equal((await change(trade.id,b,"receive")).status,200);
  assert.equal((await change(trade.id,b,"record",{collect:true})).status,400);
  for (const actor of [a,b]) {
    const record = () => change(trade.id,actor,"record",{amount:550,collect:actor===b});
    const [first,second] = await Promise.all([record(),record()]);
    assert.equal(first.status,200);
    assert.equal(first.data.recordId,second.data.recordId);
    assert.equal((await change(trade.id,actor,"record",{amount:999})).status,409);
  }
  const seller = await get("ledger",a), buyer = await get("ledger",b);
  assert.deepEqual(seller.entries.map(e=>[e.kind,e.price]),[["income",550]]);
  assert.equal(seller.items[0].visible,false);
  assert.equal(buyer.entries.length,0);
  assert.equal(buyer.items.length,1);
  const [received] = buyer.items;
  assert.equal(received.price,550);
  assert.equal(received.visible,false);
  assert.equal(received.note,"");
  assert.equal(received.photo,null);
  const history = (await get("trades",b))[0].history;
  assert.deepEqual(history.map(h=>h.action),["reserve","send","receive","record","record"]);
});

test("추첨과 인도 분리, 취소 후 추첨 유지 및 무상 수령 등록",async t => {
  const {a,b,get,change,item,call,patch,add} = await market(t);
  const id = (await call("boards",a,"POST",{items:[item,await add()],price:300,title:"뽑기"})).data.id;
  const play = (actor,action,extra) => patch("boards/"+id,actor,{action,...extra});
  for (const slot of [1,2]) {
    await play(b,"apply");
    const ticket = (await get("boards",b))[0].tickets.at(-1).id;
    await play(a,"accepted",{ticket});
    const draw = () => play(b,"draw",{ticket,slot,requestId:"draw"+slot});
    assert.equal((await draw()).status,200);
    assert.equal((await draw()).status,200);
    const [trade] = await get("trades",b);
    assert.equal(trade.kind,"prize");
    if (slot===1) await change(trade.id,b,"cancel");
    else {
      await change(trade.id,a,"send",{method:"direct"});
      await change(trade.id,b,"receive");
      assert.equal((await change(trade.id,b,"record",{amount:300,collect:true})).status,400);
      assert.equal((await change(trade.id,b,"record",{collect:true})).status,200);
    }
  }
  assert.equal((await get("notifications",b)).items.filter(n=>n.type==="win").length,2);
  const [board] = await get("boards",b);
  assert.ok(board.closed);
  assert.ok(board.tickets.every(t=>t.tradeId && t.status==="drawn"));
  assert.equal((await get("ledger",b)).entries.length,0);
  assert.equal((await get("goods",b))[0].price,0);
  assert.deepEqual((await get("trades",b)).map(t=>t.status),["received","cancelled"]);
});

test("기기 알림 종류, 읽음, 토큰 교체 및 로그아웃 시 무효화",async t => {
  const {a,b,request,call,post,edit,get,patch} = await market(t);
  const register = async kinds => (await call("alerts",a,"POST",{kinds})).data.secret;
  const poll = key => call("alerts","","GET",undefined,{"X-Device-Token":key});
  const first = await register(["request"]);
  assert.ok(first);
  const id = (await post(a,{kind:"feed",body:"새 소식"})).data.id;
  await edit(b,id,"comment",{message:"댓글"});
  assert.deepEqual((await poll(first)).data,{unread:0,latest:null});
  await request();
  const latest = (await get("notifications",a)).items[0].id;
  assert.deepEqual((await poll(first)).data,{unread:1,latest});
  const second = await register(["request","comment"]);
  assert.equal((await poll(first)).status,401);
  assert.deepEqual((await poll(second)).data,{unread:2,latest});
  await patch("notifications/all",a,{});
  assert.deepEqual((await poll(second)).data,{unread:0,latest:null});
  await call("logout",a,"POST",{});
  assert.equal((await poll(second)).status,401);
});

test("교환글은 공개 해제 시 사진과 제안을 숨기고 완료 시 금액을 기록하지 않는다",async t => {
  const {a,b,post,edit,get,call,change,item} = await market(t);
  const draft = {...listing,kind:"swap",photo:product.photo,item};
  const old = (await post(a,draft)).data.id;
  await edit(b,old,"offer",{message:"교환"});
  const oldPhoto = (await get("social/swap",b)).posts[0].photo;
  await call("goods/"+item,a,"PUT",{...product,visible:false});
  assert.equal((await get("social/swap",b)).posts.length,0);
  assert.equal((await call(oldPhoto.slice(5),b)).status,404);
  assert.ok((await get("notifications",b)).items[0].hidden);
  await call("goods/"+item,a,"PUT",product);
  const id = (await post(a,draft)).data.id;
  await edit(b,id,"offer",{message:"교환"});
  const offer = (await get("social/swap",a)).posts[0].offers[0];
  await edit(a,id,"accept",{offerId:offer.id});
  const [trade] = await get("trades",a);
  assert.equal(trade.kind,"swap");
  await change(trade.id,a,"send",{method:"direct"});
  await change(trade.id,b,"receive");
  assert.equal((await change(trade.id,a,"record",{amount:500})).status,400);
  assert.equal((await change(trade.id,b,"record",{collect:true})).status,200);
  assert.equal((await get("ledger",a)).entries.length,0);
  assert.equal((await get("ledger",b)).entries.length,0);
});

test("구버전 자유글은 조회·삭제만 허용하고 신규 제안과 수락은 굿즈 연결을 강제한다", async t => {
  const {root,a,b,get,post,edit,call,restart,item} = await market(t);
  const owner = (await get("me",a)).user;
  const guest = (await get("me",b)).user;
  const db = new DatabaseSync(path.join(root,"goods.sqlite"));
  const legacy = [];
  try {
    for (const kind of ["sell","swap","buy"]) {
      const old = createPost(owner,{kind,title:"자유글",body:"이전 내용"});
      changePost(old,guest,{action:"offer",message:"예전 제안"});
      db.prepare("INSERT INTO social_posts(id,owner,kind,details) VALUES(?,?,?,?)")
        .run(old.id,owner.id,kind,JSON.stringify(old));
      legacy.push(old);
    }
  } finally {
    db.close();
  }
  await restart();
  for (const old of legacy) {
    const [saved] = (await get("social/"+old.kind,a)).posts;
    assert.equal(saved.legacy,true);
    assert.equal(saved.closed,true);
    assert.equal(saved.offers[0].message,"예전 제안");
    assert.equal((await edit(a,old.id,"accept",{offerId:saved.offers[0].id,item})).status,409);
    assert.equal((await edit(b,old.id,"offer",{message:"시도",item})).status,409);
    assert.equal((await edit(a,old.id,"close")).status,409);
    assert.equal((await call("social/"+old.id,b,"DELETE")).status,403);
    assert.equal((await call("social/"+old.id,a,"DELETE")).status,200);
  }
  assert.deepEqual(await get("trades",a),[]);
  for (const linked of [false,undefined]) {
    for (const kind of ["sell","swap"])
      assert.equal((await post(a,{...listing,kind,linked})).status,400);
    const {id} = (await post(b,{...listing,kind:"buy",linked})).data;
    assert.equal((await edit(a,id,"offer",{message:"미연결",linked})).status,400);
    assert.equal((await edit(a,id,"offer",{message:"연결",item})).status,200);
  }
});

test("동기화로 저장한 비공개 대표 최애는 재저장할 수 있고 공개 프로필에서 숨긴다",async t => {
  const {a,b,get,patch,call,item} = await market(t);
  const owner = (await get("me",a)).user.id;
  await call("goods/"+item,a,"PUT",{...product,visible:false});
  await patch("goods/"+item,a,{favorite:true});
  assert.equal((await patch("profile",a,{pickId:item})).status,400);
  const sync = data => call("sync",a,"POST",{owner,...data});
  const {room} = (await sync({action:"manifest"})).data;
  assert.equal((await sync({action:"room",value:{...room.value,pickId:item},public:true,base:room.digest})).status,200);
  const saved = await patch("profile",a,{pickId:item,bio:"수집가"});
  assert.equal(saved.status,200);
  assert.equal(saved.data.pickId,item);
  const {user} = await get("rooms/"+owner,b);
  assert.equal(user.pick,null);
  assert.equal(user.pickId,undefined);
});

test("공개 프로필·양방향 차단·관리자 권한 회수·점검 및 분쟁", async t => {
  const config={MOAYO_ADMINS:"admin@example.test"};
  const {register,root,a,b,c,call,get,post,patch,request,change,item,restart}=await market(t,config);
  const admin=await register("admin");
  const owner=(await get("me",a)).user.id;
  const path="people/"+owner;
  const command=(who,route,data)=>call(route,who,"POST",data);
  const manage=(action,id)=>command(admin,"admin",{action,id});
  assert.equal((await call("admin",admin)).status,403);
  const db=new DatabaseSync(root+"/goods.sqlite");
  db.exec("UPDATE users SET email_verified=1 WHERE name='admin'");
  db.close();
  assert.equal((await call("admin",admin)).status,200);
  assert.equal((await call("admin",b)).status,403);
  assert.equal((await command(c,"admin",{action:"pause"})).status,403);
  await patch("profile",b,{public:true});
  const feed=(await post(a,{kind:"feed",title:"판매자 소식",body:"안녕하세요"})).data.id;
  assert.equal((await command(b,path,{action:"follow"})).status,200);
  const profile=await get(path,b);
  assert.equal(profile.followers.length,1);
  assert.equal(profile.person.email,undefined);
  assert.equal(profile.posts[0].id,feed);
  const req=(await request()).data.id;
  const trade=(await patch("requests/"+req,a,{status:"accepted"})).data.tradeId;
  assert.ok(trade);
  const complaint={type:"trade",id:trade,reason:"배송 분쟁"};
  assert.equal((await command(c,"reports",complaint)).status,404);
  assert.equal((await command(b,"reports",complaint)).status,200);
  const ticket=(await get("admin",admin)).reports[0];
  assert.equal((await change(trade,a,"send",{method:"direct"})).status,409);
  assert.equal((await change(trade,b,"cancel")).status,409);
  assert.equal((await manage("resolve",ticket.id)).status,200);
  assert.equal((await command(b,path,{action:"block"})).status,200);
  assert.equal((await get("social/feed",b)).posts.length,0);
  assert.equal((await call(path,b)).status,404);
  assert.equal((await call("rooms/"+owner,b)).status,404);
  assert.equal((await call("photos/"+item,b)).status,404);
  assert.equal((await get(path,a)).followers.length,0);
  assert.equal((await get("trades",b))[0].id,trade);
  assert.equal((await command(b,path,{action:"unblock"})).status,200);
  const report={type:"post",id:feed,reason:"신고 사유"};
  await command(c,"reports",report);
  const id=(await get("admin",admin)).reports[0].id;
  await manage("hide",id);
  assert.equal((await get("social/feed",b)).posts.length,0);
  await manage("restore",id);
  assert.equal((await get("social/feed",b)).posts.length,1);
  await manage("suspend",id);
  assert.equal((await get("me",a)).user,null);
  const login=()=>command("","login",{email:"seller@example.test",password:"example-password"});
  assert.equal((await login()).status,403);
  await manage("reinstate",id);
  assert.equal((await login()).status,200);
  await manage("pause");
  await restart();
  assert.equal((await post(b,{kind:"feed",body:"점검"})).status,503);
  const dashboard=(await manage("resume")).data;
  assert.equal(dashboard.maintenance,false);
  assert.equal(JSON.stringify(dashboard.audit).includes("신고 사유"),false);
  assert.equal((await post(b,{kind:"feed",body:"점검 종료"})).status,200);
  config.MOAYO_ADMINS="";
  await restart();
  assert.equal((await call("admin",admin)).status,403);
});

test("가입 모임 노출 선택 및 방장과 차단 시 탈퇴와 채팅 종료",async t=>{
  const {a,b,c,get,post,call,edit,patch,restart}=await market(t);
  const host=(await get("me",a)).user.id,member=(await get("me",b)).user.id;
  await patch("profile",b,{public:true});
  const path="people/"+member;
  const {id}=(await post(a,club)).data;
  assert.equal((await edit(b,id,"join")).status,200);
  const chat=(await call("chats",a,"POST",{kind:"club",target:id})).data.id;
  assert.equal((await get(path,c)).groups.length,0);
  await call(path,b,"POST",{action:"share"});
  assert.equal((await get(path,c)).groups[0].id,id);
  assert.equal((await call("chats/"+chat,b)).status,200);
  await call("people/"+host,b,"POST",{action:"block"});
  await restart();
  assert.equal((await get(path,c)).groups.length,0);
  assert.equal((await call("chats/"+chat,b)).status,404);
  await call("people/"+host,b,"POST",{action:"unblock"});
  assert.equal((await get("social/club",b)).posts[0].joined,false);
  assert.equal((await call("chats/"+chat,b)).status,404);
});
