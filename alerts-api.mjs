import { randomBytes } from "node:crypto";

export function alertsApi({db,one,run,fail,body,digest,token,current}) {
  db.exec(`CREATE TABLE IF NOT EXISTS devices(
    secret TEXT PRIMARY KEY,session TEXT NOT NULL REFERENCES sessions(token) ON DELETE CASCADE,
    kinds TEXT NOT NULL)`);
  return async (req,method) => {
    const key = req.headers["x-device-token"] || "";
    if (method === "GET") {
      const device = one(`SELECT s.owner,d.kinds FROM devices d JOIN sessions s ON d.session=s.token
        WHERE secret=? AND s.expires>?`,digest(key),Date.now());
      if (!device) fail(401,"기기 등록이 만료됐어요.");
      return one(`SELECT count(*) AS unread,max(id) AS latest FROM notifications
        WHERE recipient=? AND readAt IS NULL AND type IN (SELECT value FROM json_each(?))`,device.owner,device.kinds);
    }
    if (method !== "POST") fail(405,"지원하지 않는 요청입니다.");
    const {kinds} = await body(req);
    if (!current(req)) fail(401,"다시 로그인해 주세요.");
      if (!Array.isArray(kinds) || kinds.length > 7 ||
        kinds.some(k=>!["request","response","win","comment","meeting","trade","chat"].includes(k))) fail(400,"종류를 확인해 주세요.");
    const session = digest(token(req));
    const secret = randomBytes(32).toString("hex");
    db.exec("BEGIN IMMEDIATE");
    try {
      run("DELETE FROM devices WHERE secret=? OR session=?",digest(key),session);
      if (kinds.length) run("INSERT INTO devices VALUES(?,?,?)",digest(secret),session,JSON.stringify(kinds));
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
    return {secret:kinds.length ? secret : ""};
  };
}
