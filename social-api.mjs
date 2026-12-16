import { kinds, createPost, changePost, removePost, viewPost } from "./public/social-model.js";

export function socialApi({ db, transaction, current, privateUser, body, fail }) {
  db.exec(`CREATE TABLE IF NOT EXISTS social_posts(
    id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users,
    kind TEXT NOT NULL, details TEXT NOT NULL, photo BLOB
  );
  CREATE INDEX IF NOT EXISTS social_kind ON social_posts(kind);`);
  const list = db.prepare(`SELECT s.details,u.name,u.public,u.avatarKey FROM social_posts s JOIN users u
    ON u.id=s.owner WHERE s.kind=? ORDER BY s.rowid DESC`);
  const writer = db.prepare("SELECT name FROM users WHERE id=?");
  const image = db.prepare("SELECT photo FROM social_posts WHERE id=?");
  const find = db.prepare("SELECT details FROM social_posts WHERE id=?");
  const add = db.prepare("INSERT INTO social_posts(id,owner,kind,details,photo) VALUES(?,?,?,?,?)");
  const update = db.prepare("UPDATE social_posts SET details=? WHERE id=?");
  const remove = db.prepare("DELETE FROM social_posts WHERE id=?");

  return async (req, res, path) => {
    const method = req.method;
    const key = path.match(/^\/api\/social\/([\w-]+)$/)?.[1];
    const photoId = path.match(/^\/api\/social\/photos\/([\w-]+)$/)?.[1];
    if (method === "GET" && photoId) {
      const photo = image.get(photoId)?.photo;
      if (!photo) fail(404, "사진을 찾을 수 없어요.");
      res.writeHead(200, { "Content-Type": "image/jpeg" });
      res.end(photo);
      return;
    }
    if (method === "GET" && kinds.includes(key)) {
      const user = current(req);
      const now = Date.now();
      const names = new Map();
      const posts = list.all(key).map(({ details, name, public: visible, avatarKey }) => {
        const post = JSON.parse(details);
        post.ownerName = name;
        const view = viewPost(post, user, now);
        if (visible && avatarKey) view.ownerAvatar = "/api/avatars/" + post.owner + "?v=" + avatarKey;
        for (const entry of [...(view.comments || []), ...view.notes, ...view.offers]) {
          const id = entry.author || entry.sender;
          if (!id) continue;
          if (!names.has(id)) names.set(id, writer.get(id)?.name);
          entry.name = names.get(id) || entry.name;
        }
        return view;
      });
      return { now, posts };
    }
    const creating = path === "/api/social" && method === "POST";
    if (!creating && !(key && ["DELETE", "PATCH"].includes(method)))
      fail(404, "게시판을 찾을 수 없어요.");
    if (!current(req)) fail(401, "로그인이 필요합니다.");
    const data = method === "DELETE" ? null : await body(req);
    let id = key;
    transaction(() => {
      const user = current(req);
      if (!user) fail(401, "로그인이 필요합니다.");
      if (privateUser(user).verificationRequired)
        fail(403, "설정에서 이메일을 먼저 확인해 주세요.");
      if (creating) {
        const post = createPost(user, data);
        id = post.id;
        const bytes = post.photo ? Buffer.from(post.photo.split(",")[1], "base64") : null;
        post.photo = bytes ? "/api/social/photos/" + id : null;
        add.run(id, user.id, post.kind, JSON.stringify(post), bytes);
        return;
      }
      const row = find.get(id);
      if (!row) fail(404, "게시글을 찾을 수 없어요.");
      const post = JSON.parse(row.details);
      if (method === "DELETE") {
        removePost(post, user);
        remove.run(id);
      } else {
        changePost(post, user, data);
        update.run(JSON.stringify(post), id);
      }
    });
    return { id };
  };
}
