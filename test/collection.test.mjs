import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";

test("계정 간 공개 전시, 권한, 사진, 구매·교환 신청과 영구 저장", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "my-goods-test-"));
  let server, base;
  async function start() {
    server = spawn(process.execPath, ["server.mjs"], {
      cwd: new URL("../", import.meta.url),
      env: { ...process.env, HOST: "127.0.0.1", DATA_DIR: dir, PORT: "0" },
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
    assert.equal((await call("requests", b.cookie)).data[0].status, state);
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
