import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { createPost, changePost, viewPost } from "../public/social-model.js";

async function service(t, verify = false) {
  const root = await mkdtemp(path.join(tmpdir(), "diary-social-"));
  let child, base;
  async function start() {
    child = spawn(process.execPath, ["server.mjs"], {
      cwd: new URL("../", import.meta.url),
      env: {
        ...process.env, DATA_DIR: root, PORT: "0", HOST: "127.0.0.1",
        NODE_ENV: "test", GOODS_REQUIRE_VERIFICATION: verify ? "1" : "0",
        GOODS_MAIL_URL: "", GOODS_MAIL_TOKEN: "",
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
  async function call(route, cookie = "", method = "GET", data) {
    const res = await fetch(base + "/api/" + route, {
      method, headers: { Cookie: cookie, "Content-Type": "application/json" },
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
    register, call,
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
  const { register, post, list, edit } = await service(t);
  const a = await register("owner"), b = await register("guest"), c = await register("third");
  for (const kind of ["buy", "sell", "swap"]) {
    const { id } = (await post(a, { kind, title: "굿즈", body: "거래", price: 0 })).data;
    const offer = (cookie) => edit(cookie, id, "offer", { message: "교환 문의" });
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
