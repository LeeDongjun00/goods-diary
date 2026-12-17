import { circles } from "./circle-api.mjs";
import { kinds, createPost, removePost } from "./public/social-model.js";

const legacy = post => (["sell","swap"].includes(post.kind) && !post.item) ||
  (post.kind === "buy" && !post.linked);

export function socialApi({ db, current, body, fail, trades, safety, exchange }) {
  db.exec(`CREATE TABLE IF NOT EXISTS social_posts(
    id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES users,
    kind TEXT NOT NULL, details TEXT NOT NULL, photo BLOB
  );
  CREATE INDEX IF NOT EXISTS social_kind ON social_posts(kind);`);
  const circle=circles({db,fail,trades,safety,exchange});
  const list = db.prepare(`SELECT s.details,u.name,u.public,u.avatarKey FROM social_posts s JOIN users u
    ON u.id=s.owner WHERE s.kind=? ORDER BY s.rowid DESC`);
  const writer = db.prepare("SELECT name FROM users WHERE id=?");
  const image = db.prepare("SELECT details,photo FROM social_posts WHERE id=?");
  const find = db.prepare("SELECT details FROM social_posts WHERE id=?");
  const add = db.prepare("INSERT INTO social_posts(id,owner,kind,details,photo) VALUES(?,?,?,?,?)");
  const update = db.prepare("UPDATE social_posts SET details=? WHERE id=?");
  const remove = db.prepare("DELETE FROM social_posts WHERE id=?");

  return async (req, res, path) => {
    const method = req.method;
    const key = path.match(/^\/api\/social\/([\w-]+)$/)?.[1];
    const photoId = path.match(/^\/api\/social\/photos\/([\w-]+)$/)?.[1];
    const mediaId = path.match(/^\/api\/social\/media\/([\w-]+)$/)?.[1];
    if (method === "GET" && (photoId || mediaId)) {
      const id=current(req)?.id;
      const row = photoId && image.get(photoId);
      const photo = mediaId ? circle.media(mediaId,id) : row && circle.canSee(JSON.parse(row.details),id) && row.photo;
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
        if (!circle.canSee(post,user?.id)) return null;
        post.ownerName = name;
        const view = circle.view(post, user, now);
        if (legacy(post)) {
          view.legacy = true;
          view.closed = true;
        }
        if (visible && avatarKey) view.ownerAvatar = "/api/avatars/" + post.owner + "?v=" + avatarKey;
        for (const entry of [...(view.comments || []), ...view.notes, ...view.offers]) {
          const id = entry.author || entry.sender;
          if (!id) continue;
          if (!names.has(id)) names.set(id, writer.get(id)?.name);
          entry.name = names.get(id) || entry.name;
        }
        trades.expose(view);
        return view;
      }).filter(Boolean);
      return { now, posts };
    }
    const creating = path === "/api/social" && method === "POST";
    if (!creating && !(key && ["DELETE", "PATCH"].includes(method)))
      fail(404, "게시판을 찾을 수 없어요.");
    if (!current(req)) fail(401, "로그인이 필요합니다.");
    const data = method === "DELETE" ? null : await body(req);
    let id = key;
    return trades.mutate(req,data,user => {
      if (safety.suspended(user.id)) fail(403,"이용 정지된 계정이에요.");
      if (creating) {
        const post = createPost(user, data);
        id = post.id;
        if (["sell","swap"].includes(post.kind))
          post.item = trades.available(data.item,user.id).id;
        if (post.kind === "buy") post.linked = true;
        const bytes = post.photo ? Buffer.from(post.photo.split(",")[1], "base64") : null;
        post.photo = bytes ? "/api/social/photos/" + id : null;
        add.run(id, user.id, post.kind, JSON.stringify(post), bytes);
        circle.init(post,data);
        update.run(JSON.stringify(post),id);
        return {id};
      }
      const row = find.get(id);
      if (!row) fail(404, "게시글을 찾을 수 없어요.");
      const post = JSON.parse(row.details);
      if (method === "DELETE") {
        removePost(post, user);
        remove.run(id);
      } else {
        if (!circle.canSee(post,user.id)) fail(404, "공개된 글을 찾을 수 없어요.");
        if (legacy(post)) fail(409,"이전 버전의 거래글은 조회와 삭제만 가능합니다.");
        circle.change(post,user,data);
        update.run(JSON.stringify(post), id);
      }
      return {id};
    });
  };
}
