import { canUseShelf, score, levelFor } from "./public/progress.js";
import http from "node:http";
import { socialApi } from "./social-api.mjs";
import { DatabaseSync } from "node:sqlite";
import {
  randomInt,
  randomBytes,
  randomUUID,
  scrypt,
  timingSafeEqual,
  createHash,
} from "node:crypto";
import { promisify } from "node:util";
import { mkdirSync, createReadStream, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { categories, accessLabels, displaySizes, roomDecor, validProps } from "./public/catalog.js";
import {
  createBoard,
  updateBoard,
  viewBoard,
  ticketRequests,
} from "./public/lottery.js";

import { verification, required } from "./verification.mjs";
import { categoryName } from "./public/categories.js";

const hashPassword = promisify(scrypt);
const root = fileURLToPath(new URL("./public/", import.meta.url));
const folder =
  process.env.DATA_DIR || fileURLToPath(new URL("./data/", import.meta.url));
mkdirSync(folder, { recursive: true });
const db = new DatabaseSync(path.join(folder, "goods.sqlite"));
db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,email TEXT UNIQUE,password TEXT,name TEXT,roomName TEXT,theme TEXT DEFAULT 'oak',public INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,owner TEXT REFERENCES users,expires INTEGER);
CREATE TABLE IF NOT EXISTS goods(id TEXT PRIMARY KEY,owner TEXT REFERENCES users,name TEXT,category TEXT,series TEXT,price INTEGER,date TEXT,mode TEXT,note TEXT,favorite INTEGER,photo BLOB,placement TEXT);
CREATE TABLE IF NOT EXISTS entries(id TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES users,kind TEXT NOT NULL,name TEXT NOT NULL,category TEXT NOT NULL,series TEXT NOT NULL,price INTEGER NOT NULL,date TEXT NOT NULL,note TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS entries_owner ON entries(owner);
CREATE INDEX IF NOT EXISTS goods_owner ON goods(owner);
CREATE TABLE IF NOT EXISTS boards(id TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES users,details TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS board_goods(item TEXT PRIMARY KEY REFERENCES goods ON DELETE CASCADE, board TEXT NOT NULL REFERENCES boards, drawn INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS requests(id TEXT PRIMARY KEY,item TEXT REFERENCES goods ON DELETE CASCADE,sender TEXT REFERENCES users,kind TEXT,message TEXT,status TEXT DEFAULT 'pending',created TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS open_request ON requests(item,sender,kind) WHERE status='pending';`);
const one = (sql, ...args) => db.prepare(sql).get(...args);
const all = (sql, ...args) => db.prepare(sql).all(...args);
const run = (sql, ...args) => db.prepare(sql).run(...args);
transaction(() => {
  db.exec(`CREATE TABLE IF NOT EXISTS custom_categories(
    owner TEXT REFERENCES users, name TEXT NOT NULL, PRIMARY KEY(owner,name)
  )`);
  for (const [table,col,initial] of [
    ["goods","visible",1], ["users","email_verified",0], ["users","needs_check",0],
    ["users", "shelfRows", 2],
    ["users", "xp", 0], ["users","bio","''"], ["users","pickId","''"], ["users","avatarKey","''"],
    ["users", "props", "'[]'"],
    ["users", "decor", "'plain'"],
    ["goods", "displaySize", "'medium'"],
  ]) {
    const type = typeof initial === "number" ? "INTEGER" : "TEXT";
    if (!all("PRAGMA table_info(" + table + ")").some((field) => field.name === col))
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type} NOT NULL DEFAULT ${initial}`);
  }
  db.exec("CREATE TABLE IF NOT EXISTS avatars(owner TEXT PRIMARY KEY REFERENCES users, photo BLOB NOT NULL)");
  db.exec(`CREATE TRIGGER IF NOT EXISTS clear_hidden_pick AFTER UPDATE OF visible ON goods WHEN NEW.visible=0
    BEGIN UPDATE users SET pickId='' WHERE id=NEW.owner AND pickId=NEW.id; END;
    CREATE TRIGGER IF NOT EXISTS clear_unliked_pick AFTER UPDATE OF favorite ON goods WHEN NEW.favorite=0
    BEGIN UPDATE users SET pickId='' WHERE id=NEW.owner AND pickId=NEW.id; END;
    CREATE TRIGGER IF NOT EXISTS clear_deleted_pick AFTER DELETE ON goods
    BEGIN UPDATE users SET pickId='' WHERE id=OLD.owner AND pickId=OLD.id; END;`);
  for (const row of all("SELECT DISTINCT owner FROM goods")) recordScore(row.owner);
  run("DELETE FROM custom_categories WHERE name=?", "가챠");
  if (required)
    db.exec("UPDATE users SET needs_check=1,public=0 WHERE needs_check=2 AND email_verified=0");
});
const emailChecks = verification(db, fail);
function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}
function str(s, max, required = false) {
  if (typeof s !== "string" || s.trim().length > max || (required && !s.trim()))
    fail(400, "입력 항목의 길이를 확인해 주세요.");
  return s.trim();
}
function choice(v, opts) {
  if (!opts.includes(v)) fail(400, "선택 항목을 확인해 주세요.");
  return v;
}
function recordScore(owner) {
  const {owned, shown} = one("SELECT COUNT(*) owned, COUNT(placement) shown FROM goods WHERE owner=?",owner);
  run("UPDATE users SET xp=MAX(xp,?) WHERE id=?",score(owned,shown),owner);
}
const safeUser = (u) => ({
  bio: u.bio, level: levelFor(u.xp),
  avatar: u.avatarKey ? "/api/avatars/"+u.id+"?v="+u.avatarKey : "",
  pick: u.pickId ? one("SELECT id,name FROM goods WHERE id=? AND owner=? AND visible=1",u.pickId,u.id) ?? null : null,
  id: u.id,
  name: u.name,
  roomName: u.roomName,
  theme: u.theme,
  shelfRows: u.shelfRows,
  decor: u.decor,
  props: JSON.parse(u.props),
  public: !!u.public,
});
const privateUser = (u) => ({
  ...safeUser(u),
  xp: u.xp, pickId: u.pickId,
  email: u.email,
  emailVerified: !!u.email_verified,
  verificationRequired: u.needs_check === 1 && !u.email_verified,
});
function nickname(value, user) {
  const clean = (s) => s.normalize("NFKC").trim().replace(/\s+/gu, " ");
  const name = str(clean(str(value,96,true)),24,true);
  const key = name.toLowerCase();
  if (user && clean(user.name).toLowerCase() === key) return user.name;
  if (all("SELECT name FROM users").some((r) => clean(r.name).toLowerCase() === key))
    fail(409,"이미 사용 중인 닉네임입니다.");
  return name;
}
function custom(owner) {
  return all("SELECT name FROM custom_categories WHERE owner=? ORDER BY rowid", owner).map((r) => r.name);
}
function validatedDate(b) {
  const date = str(b.date, 10, true);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    Number.isNaN(Date.parse(date)) ||
    new Date(date).toISOString().slice(0, 10) !== date ||
    !Number.isSafeInteger(b.price) ||
    b.price < 0 ||
    b.price > 9999999999
  )
    fail(400, "구매일과 가격을 확인해 주세요.");

  return date;
}
function items(owner, personal) {
  return all(
    "SELECT g.id,g.visible,g.displaySize,g.name,g.category,g.series,g.price,g.date,g.mode,g.note,g.favorite,g.placement,substr(g.photo,1,4)=x'52494646' AS cutout,b.board AS boardId,b.drawn FROM goods g LEFT JOIN board_goods b ON b.item=g.id WHERE g.owner=? AND (g.visible=1 OR ?=1) ORDER BY g.date DESC,g.rowid DESC",
    owner, +personal,
  ).map((g) => {
    const { id, name, category, series, mode, displaySize } = g;
    return {
      ...(personal ? { ...g, visible: !!g.visible } : { id, name, category, series, mode, displaySize }),
      ...(g.boardId
        ? { boardId: g.boardId, drawn: !!g.drawn, mode: "keep" }
        : {}),
      photo: "/api/photos/" + id + (g.cutout ? "?cutout" : ""),
      favorite: personal && !!g.favorite,
      placement: JSON.parse(g.placement),
    };
  });
}
const digest = (t) => createHash("sha256").update(t).digest("hex");
const token = (req) =>
  /(?:^|;\s*)goods_session=([0-9a-f]{64})(?:;|$)/.exec(
    req.headers.cookie || "",
  )?.[1] || "";
const current = (req) =>
  one(
    "SELECT u.* FROM users u JOIN sessions s ON s.owner=u.id WHERE token=? AND expires>?",
    digest(token(req)),
    Date.now(),
  );
const cookie = (v, age) =>
  "goods_session=" +
  v +
  "; HttpOnly; SameSite=Lax; Path=/; Max-Age=" +
  age +
  (process.env.COOKIE_SECURE === "1" ? "; Secure" : "");
function session(req, res, user) {
  const raw = randomBytes(32).toString("hex");
  run(
    "DELETE FROM sessions WHERE expires<=? OR token=?",
    Date.now(),
    digest(token(req)),
  );
  run(
    "INSERT INTO sessions VALUES(?,?,?)",
    digest(raw),
    user.id,
    Date.now() + 30 * 86400000,
  );
  res.setHeader("Set-Cookie", cookie(raw, 30 * 86400));
  return privateUser(user);
}
async function body(req) {
  if (!req.headers["content-type"]?.startsWith("application/json"))
    fail(415, "JSON 형식이 필요합니다.");
  const chunks = [];
  let length = 0;
  for await (const c of req) {
    length += c.length;
    if (length > 1600000) fail(413, "사진 용량이 너무 큽니다.");
    chunks.push(c);
  }
  try {
    const b = JSON.parse(Buffer.concat(chunks));
    if (b && typeof b === "object" && !Array.isArray(b)) return b;
  } catch {}
  fail(400, "입력 내용을 읽을 수 없습니다.");
}
const attempts = new Map();
function limit(ip) {
  const now = Date.now();
  for (const [k, v] of attempts) if (v.until <= now) attempts.delete(k);
  const v = attempts.get(ip) || { n: 0, until: now + 600000 };
  attempts.set(ip, v);
  if (++v.n > 40) fail(429, "잠시 후 다시 시도해 주세요.");
}
function isWebp(buf) {
  return (
    buf.length > 20 &&
    buf.toString("ascii", 0, 4) === "RIFF" &&
    buf.readUInt32LE(4) + 8 === buf.length &&
    buf.toString("ascii", 8, 12) === "WEBP" &&
    ["VP8X", "VP8L", "VP8 "].includes(buf.toString("ascii", 12, 16))
  );
}
function photo(data) {
  const match =
    typeof data === "string" && data.match(/^data:image\/(jpeg|webp);base64,/);
  if (!match) fail(400, "사진을 선택해 주세요.");
  const buf = Buffer.from(data.slice(match[0].length), "base64");
  const valid =
    match[1] === "webp"
      ? isWebp(buf)
      : buf[0] === 255 && buf[1] === 216 && buf[2] === 255;
  if (!valid || buf.length > 1100000)
    fail(400, "지원하는 사진을 선택해 주세요.");
  return buf;
}
function placement(p) {
  if (p === null) return null;
  if (
    !p ||
    ![p.x, p.y, p.size].every(Number.isFinite) ||
    p.size < 5 ||
    p.size > 35 ||
    p.x < p.size / 2 ||
    p.x > 100 - p.size / 2 ||
    p.y < 0 ||
    p.y > 100
  )
    fail(400, "배치 범위를 확인해 주세요.");
  return JSON.stringify({ x: p.x, y: p.y, size: p.size });
}
function transaction(fn) {
  db.exec("BEGIN IMMEDIATE");
  try {
    fn();
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
const boardAccess = `(b.owner=? OR (u.public=1 AND NOT EXISTS (
  SELECT 1 FROM json_each(b.details, '$.prizes') prize
  LEFT JOIN goods g ON g.id=json_extract(prize.value, '$.id') AND g.owner=b.owner
  WHERE g.visible IS NOT 1
)))`;
function visibleBoards(user) {
  const rows = all(
    `SELECT b.details,u.name FROM boards b JOIN users u ON u.id=b.owner
    WHERE ${boardAccess} ORDER BY b.rowid DESC`,
    user?.id || "",
  );
  return rows.map((row) =>
    viewBoard(
      JSON.parse(row.details),
      user,
      row.name,
      (id) => "/api/photos/" + id,
    ),
  );
}
function locked(id) {
  return one("SELECT drawn FROM board_goods WHERE item=?", id);
}
const social = socialApi({ db, transaction, current, privateUser, body, fail });
async function api(req, res, url) {
  const p = url.pathname,
    m = req.method,
    u = current(req);
  if (!["GET", "HEAD"].includes(m) && req.headers.origin) {
    let origin;
    try {
      origin = new URL(req.headers.origin);
    } catch {
      fail(403, "요청 주소를 확인해 주세요.");
    }
    if (origin.host !== req.headers.host)
      fail(403, "요청 주소를 확인해 주세요.");
  }
  if (p === "/api/social" || p.startsWith("/api/social/")) return social(req, res, p);
  if (p === "/api/me" && m === "GET") return { user: u ? privateUser(u) : null };
  if (["/api/register", "/api/login"].includes(p) && m === "POST") {
    limit(req.socket.remoteAddress);
    const b = await body(req),
      email = str(b.email, 254, true).toLowerCase();
    if (
      !/^\S+@\S+\.\S+$/.test(email) ||
      typeof b.password !== "string" ||
      b.password.length > 128
    )
      fail(400, "이메일과 비밀번호를 확인해 주세요.");
    if (p === "/api/register") {
      if (b.password.length < 8)
        fail(400, "비밀번호를 8자 이상 입력해 주세요.");
      const salt = randomBytes(16).toString("hex"),
        hash = await hashPassword(b.password, salt, 64),
        id = randomUUID();
      if (one("SELECT id FROM users WHERE email=?", email))
        fail(409, "이미 가입한 이메일입니다.");
      if (/[,;<>\x00-\x1f\x7f]/u.test(email) || email.split("@").length !== 2)
        fail(400, "이메일 주소를 하나만 입력해 주세요.");
      const name = nickname(b.name);
      run(
        "INSERT INTO users(id,email,password,name,roomName,needs_check,theme) VALUES(?,?,?,?,?,?,'oak')",
        id,
        email,
        salt + ":" + hash.toString("hex"),
        name,
        name + "의 수집방",
        required ? 1 : 2,
      );
      return session(req, res, one("SELECT * FROM users WHERE id=?", id));
    }
    const found = one("SELECT * FROM users WHERE email=?", email);
    const [salt, hash] = (found?.password || "0:" + "0".repeat(128)).split(":");
    const candidate = await hashPassword(b.password, salt, 64);
    if (!found || !timingSafeEqual(candidate, Buffer.from(hash, "hex")))
      fail(401, "이메일 또는 비밀번호를 확인해 주세요.");
    return session(req, res, found);
  }
  if (p === "/api/logout" && m === "POST") {
    run("DELETE FROM sessions WHERE token=?", digest(token(req)));
    res.setHeader("Set-Cookie", cookie("", 0));
    return {};
  }
  if (p === "/api/rooms" && m === "GET")
    return all(
      `SELECT u.id,u.name,u.roomName,u.theme,u.public,u.shelfRows,u.decor,u.props,u.bio,u.xp,u.avatarKey,u.pickId,COUNT(g.id) AS count,
          json_group_array(json_object('id',g.id,'category',g.category,'displaySize',g.displaySize,'placement',json(g.placement),'cutout',substr(g.photo,1,4)=x'52494646'))
            FILTER (WHERE g.placement IS NOT NULL) AS pieces
        FROM users u LEFT JOIN goods g ON g.owner=u.id AND g.visible=1
        WHERE u.public=1 GROUP BY u.id ORDER BY u.rowid DESC`,
    ).map((r) => ({
      ...safeUser(r),
      count: r.count,
      pieces: JSON.parse(r.pieces),
    }));
  if (p.startsWith("/api/rooms/") && m === "GET") {
    const r = one("SELECT * FROM users WHERE id=? AND public=1", p.slice(11));
    if (!r) fail(404, "공개된 방을 찾을 수 없습니다.");
    return { user: safeUser(r), items: items(r.id, false) };
  }
  if (p.startsWith("/api/avatars/") && m === "GET") {
    const row = one("SELECT a.photo FROM avatars a JOIN users u ON u.id=a.owner WHERE a.owner=? AND (u.public=1 OR u.id=?)",p.slice(13),u?.id || "");
    if (!row) fail(404,"프로필 사진을 찾을 수 없어요.");
    res.writeHead(200, {"Content-Type":"image/jpeg"});
    res.end(Buffer.from(row.photo));
    return;
  }
  if (p.startsWith("/api/photos/") && m === "GET") {
    const g = one(
      "SELECT photo FROM goods JOIN users ON goods.owner=users.id WHERE goods.id=? AND ((users.public=1 AND goods.visible=1) OR users.id=?)",
      p.slice(12),
      u?.id || "",
    );
    if (!g) fail(404, "사진을 찾을 수 없습니다.");
    const bytes = Buffer.from(g.photo);
    res.writeHead(200, {
      "Content-Type": isWebp(bytes) ? "image/webp" : "image/jpeg",
    });
    res.end(bytes);
    return;
  }
  if (p === "/api/boards" && m === "GET") return visibleBoards(u);
  if (p === "/api/tags" && m === "GET")
    return all(`SELECT g.series FROM goods g JOIN users u ON u.id=g.owner
      WHERE u.public=1 AND g.visible=1 AND g.series<>''
      GROUP BY g.series ORDER BY COUNT(DISTINCT g.owner) DESC, COUNT(*) DESC,
      g.series LIMIT 100`).map((r) => r.series);
  if (!u) fail(401, "로그인이 필요합니다.");
  if (p === "/api/verification/send" && m === "POST") {
    limit(req.socket.remoteAddress);
    await body(req);
    return emailChecks.send(u);
  }
  if (p === "/api/verification/confirm" && m === "POST") {
    limit(req.socket.remoteAddress);
    emailChecks.confirm(u, (await body(req)).code);
    return privateUser(one("SELECT * FROM users WHERE id=?", u.id));
  }
  if (p === "/api/categories") {
    if (m === "GET") return custom(u.id);
    if (m === "POST") {
      const b = await body(req);
      let name;
      try {
        name = categoryName(b.name, custom(u.id));
      } catch (e) {
        fail(400, e.message);
      }
      run("INSERT INTO custom_categories VALUES(?,?)", u.id, name);
      return custom(u.id);
    }
    if (m === "DELETE") {
      const name = str((await body(req)).name, 24, true);
      transaction(() => {
        if (!run("DELETE FROM custom_categories WHERE owner=? AND name=?", u.id, name).changes)
          fail(404, "추가한 카테고리를 찾을 수 없습니다.");
        for (const table of ["goods", "entries"])
          run(`UPDATE ${table} SET category='기타' WHERE owner=? AND category=?`, u.id, name);
      });
      return custom(u.id);
    }
  }
  if (privateUser(u).verificationRequired && m !== "GET" &&
      /^\/api\/(boards|requests)(\/|$)/.test(p))
    fail(403, "설정에서 이메일을 먼저 확인해 주세요.");
  if (p === "/api/boards" && m === "POST") {
    const b = await body(req);
    let board;
    transaction(() => {
      if (!one("SELECT 1 FROM users WHERE id=? AND public=1", u.id))
        fail(403, "전시룸을 공개한 뒤 뽑기를 열어 주세요.");
      const available = all(
        `SELECT id,name FROM goods g WHERE owner=? AND g.visible=1
        AND NOT EXISTS (SELECT 1 FROM board_goods WHERE item=g.id)
        AND NOT EXISTS (SELECT 1 FROM requests WHERE item=g.id AND status IN ('pending','accepted'))`,
        u.id,
      );
      board = createBoard(u, b, available);
      run(
        "INSERT INTO boards VALUES(?,?,?)",
        board.id,
        u.id,
        JSON.stringify(board),
      );
      for (const prize of board.prizes)
        run(
          "INSERT INTO board_goods(item,board) VALUES(?,?)",
          prize.id,
          board.id,
        );
    });
    return { id: board.id };
  }
  const boardId = p.match(/^\/api\/boards\/([\w-]+)$/)?.[1];
  if (boardId && m === "PATCH") {
    const b = await body(req);
    transaction(() => {
      const row = one(
        `SELECT b.details FROM boards b JOIN users u ON u.id=b.owner
        WHERE b.id=? AND ${boardAccess}`,
        boardId,
        u.id,
      );
      if (!row) fail(404, "공개된 뽑기판을 찾을 수 없어요.");
      const board = JSON.parse(row.details);
      updateBoard(board, u, b, randomInt);
      if (b.action === "draw") {
        const prize = board.prizes.find((p) => p.slot === b.slot);
        run("UPDATE board_goods SET drawn=1 WHERE item=?", prize.id);
        run("UPDATE goods SET mode='keep' WHERE id=?", prize.id);
      }
      if (board.closed)
        run("DELETE FROM board_goods WHERE board=? AND drawn=0", boardId);
      run(
        "UPDATE boards SET details=? WHERE id=?",
        JSON.stringify(board),
        boardId,
      );
    });
    return { id: boardId };
  }
  if (p === "/api/goods" && m === "GET") return items(u.id, true);
  if (p === "/api/ledger" && m === "GET") {
    return {
      items: items(u.id, true),
      entries: all(
        "SELECT id,kind,name,category,series,price,date,note FROM entries WHERE owner=? ORDER BY date DESC,rowid DESC",
        u.id,
      ),
    };
  }
  const entryId = p.match(/^\/api\/entries\/([\w-]+)$/)?.[1];
  if (entryId && m === "DELETE") {
    if (
      !run("DELETE FROM entries WHERE owner=? AND id=?", u.id, entryId).changes
    )
      fail(404, "이미 삭제되었거나 컬렉션에 등록된 내역이에요.");
    return {};
  }
  if ((p === "/api/entries" && m === "POST") || (entryId && m === "PUT")) {
    const b = await body(req);
    const date = validatedDate(b);
    const kind = choice(b.kind, ["expense", "income"]);
    const values = [
      kind,
      str(b.name, 80, true),
      choice(b.category, [...categories, ...custom(u.id)]),
      str(b.series, 80),
      b.price,
      date,
      str(b.note, 2000),
    ];
    const key = entryId || str(b.id, 36, true);
    if (!/^[a-f0-9-]{36}$/.test(key)) fail(400, "내역 번호가 올바르지 않아요.");
    if (entryId) {
      if (
        !run(
          "UPDATE entries SET kind=?,name=?,category=?,series=?,price=?,date=?,note=? WHERE owner=? AND id=?",
          ...values,
          u.id,
          key,
        ).changes
      )
        fail(409, "이미 삭제되었거나 컬렉션에 등록된 내역이에요.");
    } else {
      if (
        one("SELECT id FROM goods WHERE id=?", key) ||
        one("SELECT id FROM entries WHERE id=?", key)
      )
        fail(409, "이미 저장한 내역이에요. 새로고침해 주세요.");
      run(
        "INSERT INTO entries(kind,name,category,series,price,date,note,owner,id) VALUES(?,?,?,?,?,?,?,?,?)",
        ...values,
        u.id,
        key,
      );
    }
    return { id: key };
  }
  if (p === "/api/profile" && m === "PATCH") {
    const b = await body(req);
    const user = current(req);
    if (!user) fail(401,"다시 로그인해 주세요.");
    const isPublic = b.public === undefined ? !!user.public : b.public;
    if (typeof isPublic !== "boolean") fail(400,"공개 설정을 확인해 주세요.");
    if (isPublic && privateUser(user).verificationRequired)
      fail(403, "설정에서 이메일을 먼저 확인해 주세요.");
    const theme = b.theme === undefined ? user.theme : b.theme;
    if (!canUseShelf(theme,user.xp)) fail(400,"아직 사용할 수 없는 선반이에요.");
    const pickId = b.pickId === undefined ? user.pickId : str(b.pickId,80);
    if (pickId && !one("SELECT id FROM goods WHERE id=? AND owner=? AND visible=1",pickId,user.id))
      fail(400,"내 공개 굿즈에서 대표 최애를 선택해 주세요.");
    transaction(() => {
      if (pickId) run("UPDATE goods SET favorite=1 WHERE owner=? AND id=?",user.id,pickId);
      let key = user.avatarKey;
      if (b.avatar === null) {
        run("DELETE FROM avatars WHERE owner=?",user.id);
        key = "";
      } else if (b.avatar !== undefined && b.avatar !== safeUser(user).avatar) {
        const bytes = photo(b.avatar);
        if (bytes.length > 200000 || isWebp(bytes)) fail(400,"프로필 사진을 다시 선택해 주세요.");
        run("INSERT OR REPLACE INTO avatars(owner,photo) VALUES(?,?)", user.id,bytes);
        key = randomUUID();
      }
      run("UPDATE users SET name=?,roomName=?,public=?,theme=?,bio=?,pickId=?,avatarKey=? WHERE id=?",
        b.name === undefined ? user.name : nickname(b.name,user),
        b.roomName === undefined ? user.roomName : str(b.roomName,44,true),
        +isPublic, theme, b.bio === undefined ? user.bio : str(b.bio,100),pickId,key,user.id);
      if (!isPublic)
        run("UPDATE requests SET status='declined' WHERE status='pending' AND item IN (SELECT id FROM goods WHERE owner=?)",user.id);
    });
    return privateUser(one("SELECT * FROM users WHERE id=?", u.id));
  }
  if (p === "/api/layout" && m === "PUT") {
    const b = await body(req);
    if (!Array.isArray(b.placements)) fail(400, "배치 목록을 확인해 주세요.");
    const { shelfRows, decor, props } = b;
    if (props !== undefined && !validProps(props))
      fail(400, "소품 종류와 위치를 확인해 주세요. 최대 24개까지 배치할 수 있습니다.");
    if (decor !== undefined) choice(decor, roomDecor);
    if (shelfRows !== undefined &&
        (!Number.isInteger(shelfRows) || shelfRows < 2 || shelfRows > 30))
      fail(400, "선반은 2~30단 사이의 정수로 지정해 주세요.");
    transaction(() => {
      if (props !== undefined)
        run("UPDATE users SET props=? WHERE id=?", JSON.stringify(props), u.id);
      if (decor !== undefined)
        run("UPDATE users SET decor=? WHERE id=?", decor, u.id);
      if (shelfRows !== undefined)
        run("UPDATE users SET shelfRows=? WHERE id=?", shelfRows, u.id);
      for (const it of b.placements) {
        if (
          !it ||
          !run(
            "UPDATE goods SET placement=? WHERE owner=? AND id=?",
            placement(it.placement),
            u.id,
            it.id,
          ).changes
        )
          fail(409, "컬렉션이 변경되었습니다. 새로고침해 주세요.");
      }
      recordScore(u.id);
    });
    return {};
  }
  const id = p.match(/^\/api\/goods\/([\w-]+)$/)?.[1];
  if (
    (p === "/api/goods" && m === "POST") ||
    (id && ["PUT", "DELETE", "PATCH"].includes(m))
  ) {
    const b = m === "DELETE" ? null : await body(req);
    const previous = id && one("SELECT visible,displaySize FROM goods WHERE id=? AND owner=?", id, u.id);
    if (id && !previous)
      fail(404, "굿즈를 찾을 수 없습니다.");
    if (m === "DELETE") {
      if (locked(id)) fail(409, "뽑기 경품으로 등록된 굿즈예요.");
      run("DELETE FROM goods WHERE id=?", id);
      return {};
    }
    if (m === "PATCH") {
      if (typeof b.favorite !== "boolean")
        fail(400, "즐겨찾기 값을 확인해 주세요.");
      run("UPDATE goods SET favorite=? WHERE id=?", +b.favorite, id);
      return {};
    }
    if (id && locked(id)) fail(409, "뽑기 경품은 수정할 수 없어요.");
    const date = validatedDate(b);
    const visible = b.visible ?? !!previous?.visible;
    if ("visible" in b && typeof b.visible !== "boolean")
      fail(400, "굿즈 공개 여부를 확인해 주세요.");
    const vals = [
      visible ? 1 : 0,
      b.displaySize === undefined ? previous?.displaySize ?? "medium" : choice(b.displaySize, displaySizes),
      str(b.name, 80, true),
      choice(b.category, [...categories, ...custom(u.id)]),
      str(b.series, 80),
      b.price,
      date,
      choice(b.mode, Object.keys(accessLabels)),
      str(b.note, 2000),
    ];
    const purchaseId = !id && b.purchaseId ? str(b.purchaseId, 36, true) : null;
    const key = id || purchaseId || randomUUID();
    if (id) {
      run(
        "UPDATE goods SET visible=?,displaySize=?,name=?,category=?,series=?,price=?,date=?,mode=?,note=?,photo=COALESCE(?,photo) WHERE id=?",
        ...vals,
        b.photo ? photo(b.photo) : null,
        id,
      );
      if (!visible)
        run("UPDATE requests SET status='declined' WHERE item=? AND status='pending'", id);
    } else
      transaction(() => {
        if (
          purchaseId &&
          !run(
            "DELETE FROM entries WHERE owner=? AND id=? AND kind='expense'",
            u.id,
            purchaseId,
          ).changes
        )
          fail(409, "이미 처리했거나 구매 내역을 찾을 수 없어요.");
        run(
          "INSERT INTO goods(visible,displaySize,name,category,series,price,date,mode,note,photo,id,owner,favorite) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,0)",
          ...vals,
          photo(b.photo),
          key,
          u.id,
        );
        recordScore(u.id);
      });
    return { id: key };
  }
  if (p === "/api/requests" && m === "GET")
    return all(
      `SELECT r.*,g.name AS goodsName,g.owner,u.name AS senderName,o.name AS ownerName FROM requests r JOIN goods g ON r.item=g.id JOIN users u ON r.sender=u.id JOIN users o ON g.owner=o.id WHERE g.owner=? OR (r.sender=? AND g.visible=1 AND o.public=1) ORDER BY r.rowid DESC`,
      u.id,
      u.id,
    )
      .concat(visibleBoards(u).flatMap(ticketRequests))
      .sort((a, b) => b.created.localeCompare(a.created));
  if (p === "/api/requests" && m === "POST") {
    const b = await body(req),
      kind = choice(b.kind, ["sell", "trade"]);
    const g = one(
      "SELECT g.* FROM goods g JOIN users u ON g.owner=u.id WHERE g.id=? AND u.public=1 AND g.visible=1",
      str(b.item, 80, true),
    );
    if (
      !g ||
      locked(g.id) ||
      g.owner === u.id ||
      ![kind, "both"].includes(g.mode)
    )
      fail(409, "현재 신청할 수 없는 굿즈입니다.");
    if (
      one(
        "SELECT id FROM requests WHERE item=? AND sender=? AND kind=? AND status='pending'",
        g.id,
        u.id,
        kind,
      )
    )
      fail(409, "이미 보낸 신청이 있습니다.");
    run(
      "INSERT INTO requests(id,item,sender,kind,message,created) VALUES(?,?,?,?,?,?)",
      randomUUID(),
      g.id,
      u.id,
      kind,
      str(b.message, 600, true),
      new Date().toISOString(),
    );
    return {};
  }
  if (p.startsWith("/api/requests/") && m === "PATCH") {
    const b = await body(req),
      state = choice(b.status, ["accepted", "declined", "cancelled"]);
    const r = one(
      "SELECT r.*,g.owner FROM requests r JOIN goods g ON r.item=g.id WHERE r.id=?",
      p.slice(14),
    );
    if (!r || u.id !== (state === "cancelled" ? r.sender : r.owner))
      fail(404, "신청을 찾을 수 없습니다.");
    if (r.status !== "pending") fail(409, "이미 처리한 신청입니다.");
    run("UPDATE requests SET status=? WHERE id=?", state, r.id);
    return {};
  }
  fail(404, "요청을 찾을 수 없습니다.");
}
const mime = {
  ".js": "text/javascript; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".jpg": "image/jpeg",
  ".mjs": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".wasm": "application/wasm",
  ".onnx": "application/octet-stream",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
};
const server = http.createServer(async (req, res) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader(
    "Content-Security-Policy",
    req.url === "/cutout/worker.js"
      ? "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'"
      : "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  );
  try {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname.startsWith("/api/")) {
      res.setHeader("Cache-Control", "private, no-store");
      const data = await api(req, res, url);
      if (!res.writableEnded) {
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.end(JSON.stringify(data));
      }
      return;
    }
    if (req.method !== "GET" && req.method !== "HEAD")
      fail(405, "지원하지 않는 요청입니다.");
    const file = path.resolve(
      root,
      "." +
        decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname),
    );
    if (!file.startsWith(path.resolve(root) + path.sep))
      fail(404, "파일을 찾을 수 없습니다.");
    let st;
    try {
      st = statSync(file);
    } catch {
      fail(404, "파일을 찾을 수 없습니다.");
    }
    if (!st.isFile()) fail(404, "파일을 찾을 수 없습니다.");
    res.writeHead(200, {
      "Content-Type": mime[path.extname(file)] || "application/octet-stream",
      "Content-Length": st.size,
    });
    if (req.method === "HEAD") res.end();
    else
      createReadStream(file)
        .on("error", () => res.destroy())
        .pipe(res);
  } catch (e) {
    if (!e.status) console.error(e);
    res.writeHead(e.status || 500, {
      "Content-Type": "application/json; charset=utf-8",
    });
    res.end(
      JSON.stringify({
        error: e.status ? e.message : "저장 중 문제가 발생했습니다.",
      }),
    );
  }
});
server.listen(
  Number(process.env.PORT || 3000),
  process.env.HOST || "127.0.0.1",
  () => console.log("Goods Diary listening on " + server.address().port),
);
