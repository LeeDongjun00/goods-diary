import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";

import { DatabaseSync } from "node:sqlite";
import { createServer } from "node:http";
import { randomUUID, scryptSync } from "node:crypto";

async function fixture(t, env = {}, init) {
  const dir = await mkdtemp(path.join(tmpdir(), "goods-diary-test-"));
  const db = new DatabaseSync(path.join(dir, "goods.sqlite"));
  init?.(db);
  let server, base;
  async function start() {
    server = spawn(process.execPath, ["server.mjs"], {
      cwd: new URL("../", import.meta.url),
      env: {
        ...process.env, NODE_ENV: "test", GOODS_MAIL_URL: "", GOODS_MAIL_TOKEN: "",
        GOODS_REQUIRE_VERIFICATION: "0", ...env,
        HOST: "127.0.0.1", DATA_DIR: dir, PORT: "0",
      },
      stdio: ["ignore", "pipe", "inherit"],
    });
    const [line] = await once(server.stdout, "data");
    base = "http://127.0.0.1:" + String(line).trim().split(" ").at(-1);
  }
  async function stop() {
    const ended = once(server, "exit");
    server.kill();
    await ended;
  }
  await start();
  t.after(async () => {
    await stop();
    db.close();
    await rm(dir, { recursive: true, force: true });
  });
  async function call(route, cookie = "", method = "GET", body) {
    const res = await fetch(base + "/api/" + route, {
      method,
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: body && JSON.stringify(body),
    });
    let data = res.headers.get("content-type")?.includes("json")
      ? await res.json()
      : Buffer.from(await res.arrayBuffer());
    return {
      status: res.status,
      data,
      cookie: res.headers.get("set-cookie")?.split(";")[0],
    };
  }
  return { call, start, stop, db, base };
}

test("계정 간 공개 전시, 권한, 사진, 구매·교환 신청과 영구 저장", async (t) => {
  const { call, start, stop, base } = await fixture(t);
  const register = (name) =>
    call("register", "", "POST", {
      name,
      email: name + "@example.test",
      password: "collection-pass",
    });
  const a = await register("owner"),
    b = await register("visitor");
  assert.equal(a.status, 200);
  assert.equal(b.status, 200);
  const photo =
    "data:image/jpeg;base64," +
    (
      await readFile(new URL("../public/assets/bear.jpg", import.meta.url))
    ).toString("base64");
  const goods = {
    visible: true,
    name: "새 굿즈",
    category: "피규어",
    series: "숲",
    price: 31000,
    date: "2026-12-10",
    mode: "both",
    note: "개인 메모",
    photo,
  };

  const entry = {
    id: "1913b413-8b69-48e6-85f3-e2ab1e2385f2",
    kind: "expense",
    name: "기록 전용",
    category: "포토카드",
    series: "하루",
    date: "2026-12-10",
    price: 24500,
    note: "비공개",
  };
  const entryPath = "entries/" + entry.id;
  assert.equal((await call("entries", a.cookie, "POST", entry)).status, 200);
  assert.equal((await call("entries", a.cookie, "POST", entry)).status, 409);
  assert.equal((await call("ledger", b.cookie)).data.entries.length, 0);
  assert.equal((await call(entryPath, b.cookie, "DELETE")).status, 404);
  assert.equal((await call("goods", a.cookie)).data.length, 0);
  const fromEntry = { ...goods, purchaseId: entry.id };
  assert.equal((await call("goods", b.cookie, "POST", fromEntry)).status, 409);
  assert.equal(
    (await call("goods", a.cookie, "POST", { ...fromEntry, photo: null }))
      .status,
    400,
  );
  assert.equal((await call("ledger", a.cookie)).data.entries[0].price, 24500);
  assert.equal(
    (await call(entryPath, a.cookie, "PUT", { ...entry, kind: "income" }))
      .status,
    200,
  );
  assert.equal((await call("goods", a.cookie, "POST", fromEntry)).status, 409);
  assert.equal((await call(entryPath, a.cookie, "PUT", entry)).status, 200);
  const results = await Promise.all([
    call("goods", a.cookie, "POST", fromEntry),
    call("goods", a.cookie, "POST", fromEntry),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  const afterCollect = (await call("ledger", a.cookie)).data;
  assert.equal(afterCollect.entries.length, 0);
  assert.equal(afterCollect.items.length, 1);
  assert.equal(afterCollect.items[0].id, entry.id);
  assert.equal(
    (await call("goods/" + entry.id, a.cookie, "DELETE")).status,
    200,
  );
  const add = await call("goods", a.cookie, "POST", goods);
  assert.equal(add.status, 200);
  const id = add.data.id;
  const getId = "goods/" + id,
    room = "rooms/" + a.data.id,
    photoPath = "photos/" + id;
  assert.equal((await call("goods", a.cookie)).data[0].price, 31000);
  assert.equal((await call("goods", b.cookie)).data.length, 0);
  assert.equal((await call(getId, b.cookie, "PUT", goods)).status, 404);
  assert.equal((await call(room, b.cookie)).status, 404);
  assert.equal((await call(photoPath, b.cookie)).status, 404);
  assert.equal(
    (
      await call("layout", a.cookie, "PUT", {
        placements: [{ id, placement: { x: 22, y: 33, size: 18 } }],
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await call("layout", a.cookie, "PUT", {
        placements: [
          { id, placement: null },
          { id: "missing", placement: null },
        ],
      })
    ).status,
    409,
  );
  const profile = {
    ...a.data,
    roomName: "초록 진열장",
    theme: "sage",
    public: true,
  };
  assert.equal((await call("profile", a.cookie, "PATCH", profile)).status, 200);
  const pub = (await call(room)).data;
  assert.equal(pub.items[0].placement.x, 22);
  assert.equal(pub.items[0].note, undefined);
  assert.equal(pub.items[0].price, undefined);
  assert.equal((await call(photoPath)).status, 200);
  assert.equal((await call("rooms")).data[0].count, 1);
  // Transparent 1x1 lossless WebP. Old JPEGs and new cutouts must share the same access checks.
  const webp = "UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==";
  assert.equal(
    (
      await call(getId, a.cookie, "PUT", {
        ...goods,
        photo: "data:image/webp;base64," + webp,
      })
    ).status,
    200,
  );
  const bytes = await fetch(base + "/api/" + photoPath + "?cutout");
  assert.equal(bytes.headers.get("content-type"), "image/webp");
  assert.equal(Buffer.from(await bytes.arrayBuffer()).toString("base64"), webp);
  assert.equal(
    (await call(room)).data.items[0].photo,
    "/api/" + photoPath + "?cutout",
  );
  assert.equal((await call("rooms")).data[0].pieces[0].cutout, 1);
  assert.equal(
    (
      await call(getId, a.cookie, "PUT", {
        ...goods,
        photo: "data:image/webp;base64,ZmFrZQ==",
      })
    ).status,
    400,
  );
  assert.equal((await call(getId, a.cookie, "PUT", goods)).status, 200);
  for (const kind of ["sell", "trade"]) {
    const payload = { item: id, kind, message: "신청합니다." };
    assert.equal(
      (await call("requests", b.cookie, "POST", payload)).status,
      200,
    );
    assert.equal(
      (await call("requests", b.cookie, "POST", payload)).status,
      409,
    );
    const r = (await call("requests", a.cookie)).data[0];
    assert.equal(r.senderName, "visitor");
    assert.equal(
      (
        await call("requests/" + r.id, b.cookie, "PATCH", {
          status: "accepted",
        })
      ).status,
      404,
    );
    const state = kind === "sell" ? "accepted" : "declined";
    assert.equal(
      (await call("requests/" + r.id, a.cookie, "PATCH", { status: state }))
        .status,
      200,
    );
    const latest = (await call("requests", b.cookie)).data[0];
    assert.equal(latest.status, state);
    if (state === "accepted") {
      assert.ok(latest.tradeId);
      assert.equal((await call("requests", b.cookie, "POST", payload)).status, 409);
      assert.equal((await call("trades/" + latest.tradeId, b.cookie, "PATCH", { action: "cancel" })).status, 200);
    }
  }
  await call("requests", b.cookie, "POST", {
    item: id,
    kind: "trade",
    message: "다시 신청",
  });
  const pending = (await call("requests", b.cookie)).data[0];
  assert.equal(
    (
      await call("requests/" + pending.id, b.cookie, "PATCH", {
        status: "cancelled",
      })
    ).status,
    200,
  );
  assert.equal(
    (await call(getId, a.cookie, "PATCH", { favorite: true })).status,
    200,
  );
  assert.equal(
    (await call(getId, a.cookie, "PUT", { ...goods, price: 0, photo: null }))
      .status,
    200,
  );
  await stop();
  await start();
  const saved = (await call("goods", a.cookie)).data[0];
  assert.equal(saved.favorite, true);
  assert.equal(saved.price, 0);
  assert.equal(saved.placement.y, 33);
  assert.equal(
    (await call("profile", a.cookie, "PATCH", { ...profile, public: false }))
      .status,
    200,
  );
  assert.equal((await call(room)).status, 404);
  assert.equal((await call(photoPath, b.cookie)).status, 404);
  assert.equal((await call("logout", a.cookie, "POST", {})).status, 200);
  assert.equal((await call("goods", a.cookie)).status, 401);
  const login = await call("login", "", "POST", {
    email: "owner@example.test",
    password: "collection-pass",
  });
  assert.equal(login.status, 200);
  assert.equal((await call(getId, login.cookie, "DELETE")).status, 200);
  assert.equal((await call("requests", b.cookie)).data.length, 0);

  // Two reservations and a race for the same ticket number.
  await call("profile", login.cookie, "PATCH", profile);
  const c = await register("second");
  const d = await register("third");
  const host = login.cookie;
  const prizes = [];
  for (const name of ["키링", "포카"])
    prizes.push(
      (await call("goods", host, "POST", { ...goods, name })).data.id,
    );
  const input = { title: "랜덤 굿즈", price: 3000, items: prizes };
  const make = (who, items = prizes) =>
    call("boards", who, "POST", { ...input, items });
  assert.equal((await make(host, [prizes[0], prizes[0]])).status, 400);
  assert.equal((await make(b.cookie)).status, 403);
  const board = await make(host);
  assert.equal(board.status, 200);
  const key = board.data.id;
  const play = (who, action, ticket, slot) =>
    call("boards/" + key, who, "PATCH", { action, ticket, slot });
  assert.equal((await make(host)).status, 409);
  assert.equal((await call("goods/" + prizes[0], host, "DELETE")).status, 409);
  assert.equal(
    (
      await call("requests", b.cookie, "POST", {
        item: prizes[0],
        kind: "sell",
        message: "구매",
      })
    ).status,
    409,
  );
  assert.equal((await play(host, "apply")).status, 403);
  const tickets = [];
  for (const user of [b, c, d]) {
    assert.equal((await play(user.cookie, "apply")).status, 200);
    assert.equal((await play(user.cookie, "apply")).status, 409);
    const req = (await call("requests", user.cookie)).data[0];
    assert.equal(req.kind, "draw");
    tickets.push(req.id);
    assert.equal((await play(user.cookie, "draw", req.id, 1)).status, 403);
    assert.equal((await play(user.cookie, "accepted", req.id)).status, 403);
  }
  for (const id of tickets.slice(0, 2))
    assert.equal((await play(host, "accepted", id)).status, 200);
  assert.equal((await play(host, "accepted", tickets[2])).status, 409);
  assert.equal((await play(host, "close")).status, 409);
  const list = (await call("boards")).data[0];
  assert.deepEqual(list.tickets, []);
  assert.equal(list.available, 0);
  assert.equal(list.prizes[0].note, undefined);
  assert.equal(list.prizes[0].price, undefined);
  assert.equal((await play(b.cookie, "draw", tickets[1], 1)).status, 403);
  const race = await Promise.all([
    play(b.cookie, "draw", tickets[0], 1),
    play(c.cookie, "draw", tickets[1], 1),
  ]);
  assert.deepEqual(race.map((r) => r.status).sort(), [200, 409]);
  const winner = race[0].status === 200 ? 0 : 1;
  const people = [b.cookie, c.cookie];
  assert.equal(
    (await play(people[winner], "draw", tickets[winner], 2)).status,
    403,
  );
  await stop();
  await start();
  assert.equal(
    (await play(people[1 - winner], "draw", tickets[1 - winner], 2)).status,
    200,
  );
  const done = (await call("boards", host)).data[0];
  assert.equal(done.closed, true);
  assert.deepEqual(done.prizes.map((p) => p.slot).sort(), [1, 2]);
  assert.equal(done.tickets.filter((t) => t.status === "drawn").length, 2);
  assert.equal((await call("requests", d.cookie)).data[0].status, "declined");
  assert.equal((await play(d.cookie, "apply")).status, 409);
  await call("profile", host, "PATCH", { ...profile, public: false });
  assert.deepEqual((await call("boards", c.cookie)).data, []);
});

const credentials = (name, id) => ({
  name, email: id + "@example.test", password: "collection-pass",
});
const profile = (name) => ({
  name, roomName: "기록장", theme: "ribbon", public: true,
});
const goodsData = {
  name: "한정판", category: "인형", series: "비공개작품", price: 100,
  date: "2026-12-10", mode: "both", note: "비공개", photo: "data:image/jpeg;base64,/9j/",
};

test("분류 격리와 삭제, 공개된 굿즈만 검색·조회·거래·뽑기에 노출", async (t) => {
  const { call, start, stop, base } = await fixture(t);
  const a = await call("register", "", "POST", credentials("겨울", "winter"));
  const b = await call("register", "", "POST", credentials("여름", "summer"));
  const name = "생일 카페";
  const category = (value, method = "POST", who = a) =>
    call("categories", who.cookie, method, { name: value });
  for (const value of ["인형", "전체", "최애", "", "a".repeat(25)])
    assert.equal((await category(value)).status, 400);
  assert.deepEqual((await category(" 생일  카페 ")).data, [name]);
  assert.equal((await category(name)).status, 400);
  assert.deepEqual((await call("categories", b.cookie)).data, []);
  const buy = { ...goodsData, category: name };
  const entry = { ...buy, kind: "expense", id: randomUUID() };
  assert.equal((await call("goods", b.cookie, "POST", buy)).status, 400);
  assert.equal((await call("entries", b.cookie, "POST", entry)).status, 400);
  assert.equal((await call("entries", a.cookie, "POST", entry)).status, 200);
  const id = (await call("goods", a.cookie, "POST", buy)).data.id;
  await stop();
  await start();
  assert.deepEqual((await call("categories", a.cookie)).data, [name]);
  assert.equal((await category(name, "DELETE", b)).status, 404);
  assert.deepEqual((await category(name, "DELETE")).data, []);
  const ledger = (await call("ledger", a.cookie)).data;
  assert.equal(ledger.items[0].category, "기타");
  assert.equal(ledger.entries[0].category, "기타");
  assert.equal(ledger.items[0].visible, false);
  const add = async (series) =>
    (await call("goods", a.cookie, "POST", { ...goodsData, series, visible: true })).data.id;
  const first = await add("인기");
  const second = await add("다음");
  await add("인기");
  assert.deepEqual((await call("tags")).data, []);
  await call("profile", a.cookie, "PATCH", profile("겨울"));
  const room = "rooms/" + a.data.id;
  const pub = (await call(room)).data;
  assert.equal(pub.user.email, undefined);
  assert.equal(pub.items.length, 3);
  assert.equal(pub.items.find((g) => g.id === id), undefined);
  assert.equal((await call("rooms")).data[0].count, 3);
  assert.deepEqual((await call("tags")).data, ["인기", "다음"]);
  const offer = (item) => call("requests", b.cookie, "POST", {
    item, kind: "sell", message: "신청",
  });
  for (const who of ["", b.cookie]) assert.equal((await call("photos/" + id, who)).status, 404);
  assert.equal((await call("photos/" + id, a.cookie)).status, 200);
  assert.equal((await offer(id)).status, 409);
  const make = (items) => call("boards", a.cookie, "POST", { title: "봄", price: 0, items });
  assert.equal((await make([first, id])).status, 409);
  const board = (await make([first, second])).data.id;
  const hide = () => call("goods/" + first, a.cookie, "PUT", { ...goodsData, visible: false });
  assert.equal((await hide()).status, 409);
  assert.equal((await call("boards/" + board, a.cookie, "PATCH", { action: "close" })).status, 200);
  assert.equal((await offer(first)).status, 200);
  assert.equal((await hide()).status, 200);
  assert.equal((await call("requests", a.cookie)).data[0].status, "declined");
  assert.deepEqual((await call("requests", b.cookie)).data, []);
  assert.deepEqual((await call("boards")).data, []);
  assert.equal((await call("boards/" + board, b.cookie, "PATCH", { action: "apply" })).status, 404);
  assert.equal((await call("boards", a.cookie)).data.length, 1);
  assert.equal((await call("photos/" + first)).status, 404);
});

test("이메일 검증 전후 권한과 전송 실패·재사용·시도 횟수, 닉네임 경쟁", async (t) => {
  let reject = true;
  const messages = [];
  const receiver = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const envelope = JSON.parse(body);
    messages.push({ ...envelope, code: envelope.text.match(/\d{6}/)[0] });
    res.writeHead(reject ? 502 : 200).end();
  });
  receiver.listen(0, "127.0.0.1");
  await once(receiver, "listening");
  t.after(() => receiver.close());
  const { db, call, start, stop } = await fixture(t, {
    GOODS_MAIL_URL: "http://127.0.0.1:" + receiver.address().port,
  });
  const signup = (name, id) => call("register", "", "POST", credentials(name, id));
  const racers = await Promise.all([signup(" 닉  Ａ ", "one"), signup("닉 a", "two")]);
  assert.deepEqual(racers.map((v) => v.status).sort(), [200, 409]);
  const a = racers.find((v) => v.status === 200);
  const b = await signup("바다", "three");
  assert.equal(a.data.verificationRequired, true);
  const publish = () => call("profile", a.cookie, "PATCH", profile(a.data.name));
  assert.equal((await publish()).status, 403);
  assert.equal((await call("boards", a.cookie, "POST", {})).status, 403);
  assert.equal((await call("requests", a.cookie, "POST", {})).status, 403);
  const send = () => call("verification/send", a.cookie, "POST", {});
  const verify = (code, who = a) => call("verification/confirm", who.cookie, "POST", {code});
  assert.equal((await send()).status, 502);
  assert.equal((await verify(messages[0].code)).status, 400);
  reject = false;
  assert.deepEqual((await send()).data, { sent: true });
  assert.equal((await send()).status, 429);
  const code = messages.at(-1).code;
  assert.equal(messages.at(-1).to, a.data.email);
  assert.equal((await verify(code, b)).status, 400);
  for (let i = 0; i < 5; i++)
    assert.equal((await verify(code === "123456" ? "654321" : "123456")).status, 400);
  assert.equal((await verify(code)).status, 429);
  db.exec("UPDATE email_checks SET sent=0");
  assert.equal((await verify(code)).status, 400);
  await send();
  const fresh = messages.at(-1).code;
  assert.equal((await verify(fresh)).data.emailVerified, true);
  assert.equal((await verify(fresh)).status, 400);
  assert.equal((await publish()).status, 200);
  assert.equal((await call("profile", b.cookie, "PATCH", { ...profile("닉 a"), public: false })).status, 409);
  await stop();
  await start();
  assert.equal((await call("me", a.cookie)).data.user.emailVerified, true);
  assert.equal((await call("me", b.cookie)).data.user.verificationRequired, true);
});

test("개발 환경에서 발송 설정이 없으면 인증 우회 불가", async (t) => {
  const { call } = await fixture(t, { NODE_ENV: "development" });
  const a = await call("register", "", "POST", credentials("새 계정", "new"));
  assert.equal(a.data.verificationRequired, true);
  assert.equal((await call("verification/send", a.cookie, "POST", {})).status, 503);
  assert.equal((await call("profile", a.cookie, "PATCH", profile(a.data.name))).status, 403);
});

test("이전 스키마의 중복 닉네임 로그인·기존 공개 굿즈 보존 및 새 등록 기본 비공개", async (t) => {
  const { call } = await fixture(t, { GOODS_REQUIRE_VERIFICATION: "1" }, (db) => {
    db.exec(`CREATE TABLE users(id TEXT PRIMARY KEY,email TEXT UNIQUE,password TEXT,name TEXT,roomName TEXT,theme TEXT DEFAULT 'ribbon',public INTEGER DEFAULT 0);
      CREATE TABLE goods(id TEXT PRIMARY KEY,owner TEXT REFERENCES users,name TEXT,category TEXT,series TEXT,price INTEGER,date TEXT,mode TEXT,note TEXT,favorite INTEGER,photo BLOB,placement TEXT);
    `);
    const hash = "salt:" + scryptSync("collection-pass", "salt", 64).toString("hex");
    for (const id of ["old1", "old2"]) {
      db.prepare("INSERT INTO users VALUES(?,?,?,'원래 이름','나의 방','ribbon',1)")
        .run(id, id + "@example.test", hash);
    }
    db.exec(`INSERT INTO goods VALUES('first','old1','토끼','인형','레트로',200,'2026-12-10','keep','비공개',0,x'ffd8ff',NULL);`);
  });
  for (const id of ["old1", "old2"]) {
    const user = await call("login", "", "POST", credentials("원래 이름", id));
    assert.equal(user.status, 200);
    assert.equal(user.data.verificationRequired, false);
    assert.equal(user.data.shelfRows, 2);
    assert.equal(user.data.theme, "ribbon");
    assert.equal(user.data.decor, "plain");
    assert.deepEqual(user.data.props, []);
    assert.equal(user.data.emailVerified, false);
    assert.equal((await call("profile", user.cookie, "PATCH", profile("원래 이름"))).status, 200);
    assert.equal((await call("goods", user.cookie, "POST", goodsData)).status, 200);
  }
  const items = (await call("rooms/old1")).data.items;
  assert.equal(items.length, 1);
  assert.equal(items[0].name, "토끼");
  assert.equal(items[0].displaySize, "medium");
  const newer = await call("register", "", "POST", credentials("새 이름", "fresh"));
  assert.equal(newer.data.theme, "oak");
  assert.equal((await call("register", "", "POST", credentials("원래 이름", "new"))).status, 409);
});

test("선반 단수는 배치와 함께 저장하고, 누락 시 유지하며 실패 시 함께 되돌린다", async (t) => {
  const { call, start, stop } = await fixture(t);
  const owner = await call("register", "", "POST", credentials("겨울", "winter"));
  const other = await call("register", "", "POST", credentials("여름", "summer"));
  const { cookie } = owner;
  const save = (data) => call("layout", cookie, "PUT", data);
  const rows = async (who) => (await call("me", who.cookie)).data.user.shelfRows;
  const { id } = (await call("goods", cookie, "POST", { ...goodsData, visible: true })).data;
  const placement = { x: 25, y: 95, size: 18 };
  assert.equal(owner.data.shelfRows, 2);
  for (const shelfRows of [1, 31, 2.5, "5", null, true])
    assert.equal((await save({ shelfRows, placements: [] })).status, 400);
  assert.equal((await save({ shelfRows: 30, placements: [{ id, placement }] })).status, 200);
  assert.equal(await rows(other), 2);
  assert.equal((await save({
    shelfRows: 4, placements: [{ id, placement: null }, { id: "missing", placement: null }],
  })).status, 409);
  assert.equal(await rows(owner), 30);
  assert.deepEqual((await call("goods", cookie)).data[0].placement, placement);
  assert.equal((await save({ placements: [{ id, placement }] })).status, 200);
  assert.equal((await call("profile", cookie, "PATCH", profile("겨울"))).data.shelfRows, 30);
  await stop();
  await start();
  assert.equal((await call("rooms")).data[0].shelfRows, 30);
  assert.equal((await call("rooms/" + owner.data.id)).data.user.shelfRows, 30);
  assert.equal((await save({ shelfRows: 2, placements: [] })).status, 200);
  assert.equal(await rows(owner), 2);
});

test("신규 계정의 오크 선반, 소품과 장식의 저장 및 공개 미리보기", async (t) => {
  const { call, start, stop, db } = await fixture(t);
  const { cookie, data } = await call("register", "", "POST", credentials("초록", "oak"));
  assert.equal(data.theme, "oak");
  assert.equal(data.decor, "plain");
  assert.deepEqual(data.props, []);
  const goods = { ...goodsData, visible: true, category: "가챠" };
  const { id } = (await call("goods", cookie, "POST", goods)).data;
  const edit = (v) => call("goods/" + id, cookie, "PUT", { ...goods, ...v });
  const ownItems = async () => (await call("ledger", cookie)).data.items;
  assert.equal((await ownItems())[0].displaySize, "medium");
  for (const displaySize of ["tiny", "", null, 5])
    assert.equal((await edit({ displaySize })).status, 400);
  for (const displaySize of ["small", "medium", "large"])
    assert.equal((await edit({ displaySize })).status, 200);
  await edit({});
  assert.equal((await ownItems())[0].displaySize, "large");
  const save = (v) => call("layout", cookie, "PUT", { placements: [], ...v });
  const props = Array.from({ length: 24 }, (_, i) => ({
    kind: ["plant","lamp","clock","books","frame"][i % 5],
    x: i ? 100 : 0, row: i ? 29 : 0,
  }));
  for (const invalid of [null, {}, [...props, props[0]], [null],
    ...[{ kind: "other" }, { x: -1 }, { x: 101 }, { x: "1" }, { row: -1 },
      { row: 30 }, { row: 1.1 }, { extra: "note" }].map((v) => [{ ...props[0], ...v }])])
    assert.equal((await save({ props: invalid })).status, 400);
  for (const decor of ["unknown", null, 1])
    assert.equal((await save({ decor })).status, 400);
  for (const decor of ["sunny", "night", "garden"])
    assert.equal((await save({ decor, props })).status, 200);
  const placements = (size) => [{ id, placement: { x: 50, y: 88, size } }];
  for (const size of [5, 35])
    assert.equal((await save({ placements: placements(size) })).status, 200);
  for (const size of [4.99, 35.01])
    assert.equal((await save({ placements: placements(size), decor: "plain", props: [] })).status, 400);
  const owner = (await call("profile", cookie, "PATCH", profile("초록"))).data;
  assert.deepEqual(owner.props, props);
  assert.equal(owner.decor, "garden");
  db.prepare("INSERT INTO custom_categories VALUES (?,?)").run(data.id, "가챠");
  await stop();
  await start();
  assert.deepEqual((await call("categories", cookie)).data, []);
  const room = (await call("rooms/" + data.id)).data;
  const card = (await call("rooms")).data[0];
  for (const user of [room.user, card, (await call("me", cookie)).data.user]) {
    assert.deepEqual(user.props, props);
    assert.equal(user.decor, "garden");
  }
  for (const item of [room.items[0], card.pieces[0]]) {
    assert.equal(item.category, "가챠");
    assert.equal(item.displaySize, "large");
    assert.equal(item.placement.size, 35);
  }
  await save({ decor: "plain", props: [] });
  assert.deepEqual((await call("me", cookie)).data.user.props, []);
});
