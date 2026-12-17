import { randomInt, randomBytes, createHmac, timingSafeEqual } from "node:crypto";

const endpoint = process.env.GOODS_MAIL_URL;
export const required = !(process.env.NODE_ENV === "test" && !endpoint &&
  process.env.GOODS_REQUIRE_VERIFICATION === "0" &&
  ["127.0.0.1","::1"].includes(process.env.HOST || "127.0.0.1"));

if (process.env.NODE_ENV === "production") {
  const url = URL.parse(endpoint);
  if (url?.protocol !== "https:" || url.username || url.password ||
      !process.env.GOODS_MAIL_FROM?.trim() || !process.env.GOODS_MAIL_TOKEN?.trim())
    throw new Error("운영 메일 설정이 필요합니다. GOODS_MAIL_URL (HTTPS), GOODS_MAIL_FROM, GOODS_MAIL_TOKEN");
}

export function verification(db, fail) {
  const key = randomBytes(32);
  const hash = (id, code) => createHmac("sha256", key).update(id + ":" + code).digest();
  db.exec(`CREATE TABLE IF NOT EXISTS email_checks(
    owner TEXT PRIMARY KEY REFERENCES users, hash BLOB NOT NULL,
    sent INTEGER NOT NULL, attempts INTEGER NOT NULL, delivered INTEGER NOT NULL
  )`);
  const read = db.prepare("SELECT * FROM email_checks WHERE owner=?");
  const remove = db.prepare("DELETE FROM email_checks WHERE owner=?");
  async function send(user) {
    if (!endpoint) fail(503, "이메일 발송 설정이 필요합니다.");
    if (user.email_verified) fail(409, "이미 확인한 이메일입니다.");
    const now = Date.now();
    if (read.get(user.id)?.sent > now - 60000)
      fail(429, "1분 후에 다시 요청해 주세요.");
    const code = String(randomInt(1000000)).padStart(6, "0");
    const check = hash(user.id, code);
    db.prepare("INSERT OR REPLACE INTO email_checks VALUES(?,?,?,0,0)")
      .run(user.id, check, now);
    try {
      const url = new URL(endpoint);
      if (url.protocol !== "https:" &&
        !(url.protocol === "http:" && url.hostname === "127.0.0.1"))
        throw new Error("Invalid mail endpoint");
      const headers = { "Content-Type": "application/json" };
      if (process.env.GOODS_MAIL_TOKEN)
        headers.Authorization = "Bearer " + process.env.GOODS_MAIL_TOKEN;
      const response = await fetch(url, {
        method: "POST", headers, redirect: "error", signal: AbortSignal.timeout(10000),
        body: JSON.stringify({
          from: process.env.GOODS_MAIL_FROM, to: user.email, subject: "뭐아요 이메일 확인",
          text: "인증번호 " + code + "를 10분 이내에 입력해 주세요.",
        }),
      });
      await response.body?.cancel();
      if (!response.ok) throw new Error("Mail rejected");
    } catch {
      db.prepare("DELETE FROM email_checks WHERE owner=? AND hash=?").run(user.id, check);
      fail(502, "인증 메일을 보내지 못했습니다.");
    }
    db.prepare("UPDATE email_checks SET delivered=1 WHERE owner=? AND hash=?").run(user.id, check);
    return { sent: true };
  }
  function confirm(user, code) {
    const check = read.get(user.id);
    if (!check?.delivered || check.sent <= Date.now() - 600000)
      fail(400, "유효한 인증번호를 다시 요청해 주세요.");
    if (check.attempts >= 5) fail(429, "횟수를 초과했습니다. 인증번호를 다시 요청해 주세요.");
    if (typeof code !== "string" || !/^\d{6}$/.test(code) ||
        !timingSafeEqual(check.hash, hash(user.id, code))) {
      db.prepare("UPDATE email_checks SET attempts=attempts+1 WHERE owner=?").run(user.id);
      fail(400, "인증번호를 확인해 주세요.");
    }
    remove.run(user.id);
    db.prepare("UPDATE users SET email_verified=1 WHERE id=?").run(user.id);
  }
  return { send, confirm };
}
