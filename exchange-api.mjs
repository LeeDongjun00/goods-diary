import { createHash, randomUUID } from "node:crypto";
import { dealService } from "./deal-service.mjs";

export function exchangeApi(options) {
  const {db,one,all,run,body,current,fail,str,photo,trades,safety}=options;
  db.exec(`
    CREATE TABLE IF NOT EXISTS chat_rooms(
      id TEXT PRIMARY KEY,kind TEXT,target TEXT,UNIQUE(kind,target));
    CREATE TABLE IF NOT EXISTS chat_members(
      room TEXT REFERENCES chat_rooms,member TEXT REFERENCES users,joined INTEGER,seen INTEGER,
      active INTEGER,PRIMARY KEY(room,member));
    CREATE INDEX IF NOT EXISTS chat_by_member ON chat_members(member,active);
    CREATE TABLE IF NOT EXISTS chat_messages(
      id INTEGER PRIMARY KEY AUTOINCREMENT,room TEXT REFERENCES chat_rooms,
      author TEXT REFERENCES users,text TEXT,photo BLOB,created INTEGER);
    CREATE INDEX IF NOT EXISTS chat_recent ON chat_messages(room,id);
  `);
  const deals=dealService(options);
  const member=(room,id)=>one("SELECT * FROM chat_members WHERE room=? AND member=? AND active=1",room,id);
  const blocked=(a,b)=>safety.blocked(a,b)||safety.suspended(b);
  const missing=()=>fail(404,"참여 가능한 대화방을 찾을 수 없어요.");
  const find=id=>one("SELECT * FROM chat_rooms WHERE id=?",id);
  const pair=(a,b)=>[a,b].sort().join(":");
  function describe(r,user) {
    if (!r || safety.suspended(user)) return;
    if (r.kind==="dm") {
      const ids=r.target.split(":");
      const other=ids.find(id=>id!==user);
      if (!ids.includes(user)||!other||blocked(user,other)) return;
      const person=one("SELECT name FROM users WHERE id=?",other);
      if (person) return {ids,title:person.name};
    } else if (r.kind==="trade") {
      const t=one("SELECT * FROM trades WHERE id=?",r.target);
      if (!t || ![t.giver,t.receiver].includes(user)||blocked(user,t.giver===user?t.receiver:t.giver)) return;
      return {ids:[t.giver,t.receiver],title:t.goodsName,closed:t.status==="cancelled"};
    } else {
      const row=one("SELECT details FROM social_posts WHERE id=? AND kind=?",r.target,r.kind);
      if (!row||safety.hidden("post",r.target)) return;
      const p=JSON.parse(row.details);
      if (!p.members.includes(user)||blocked(user,p.owner)) return;
      return {ids:p.members,title:p.title,closed:r.kind==="flash"&&p.finished};
    }
  }
  function join(id,user) {
    const cursor=one("SELECT coalesce(max(id),0) AS last FROM chat_messages WHERE room=?",id).last;
    run(`INSERT INTO chat_members VALUES(?,?,?,?,1) ON CONFLICT(room,member)
      DO UPDATE SET joined=excluded.joined,seen=excluded.seen,active=1 WHERE active=0`,id,user,cursor,cursor);
  }
  function enter(user,{kind,target}) {
    if (!["dm","club","flash","trade"].includes(kind)||typeof target!=="string") missing();
    const key=kind==="dm"?pair(user,target):target;
    const previous=one("SELECT * FROM chat_rooms WHERE kind=? AND target=?",kind,key);
    if (kind==="dm" && (!previous||!member(previous.id,user)) &&
      !one("SELECT id FROM users WHERE id=? AND public=1",target)) missing();
    const r=previous||{id:randomUUID(),kind,target:key};
    const details=describe(r,user);
    if (!details) missing();
    if (!previous) {
      run("INSERT INTO chat_rooms VALUES(?,?,?)",r.id,kind,key);
      for (const id of details.ids) join(r.id,id);
    } else join(r.id,user);
    return {id:r.id};
  }
  function leave(room,user) {
    run("UPDATE chat_members SET active=0 WHERE room=? AND member=?",room,user);
    run("DELETE FROM notifications WHERE recipient=? AND target='chat' AND targetId=?",user,room);
  }
  function depart(postId,userId) {
    for (const r of all("SELECT id FROM chat_rooms WHERE target=? AND kind IN ('club','flash')",postId))
      leave(r.id,userId);
  }
  function disconnect(a,b) {
    const r=one("SELECT id FROM chat_rooms WHERE kind='dm' AND target=?",pair(a,b));
    if (r) for (const user of [a,b]) leave(r.id,user);
    for (const [user,other] of [[a,b],[b,a]]) {
      run(`DELETE FROM notifications WHERE recipient=? AND target='chat' AND eventKey IN
        (SELECT 'chat:'||room||':'||id FROM chat_messages WHERE author=?)`,user,other);
    }
  }
  const visible=(m,user)=>!blocked(user,m.author)&&!safety.hidden("message",String(m.id));
  function reportable(type,id,user) {
    if (type==="review") return deals.reviewVisible(id,user);
    const m=one("SELECT id,room,author FROM chat_messages WHERE id=?",id);
    return !!(m && m.id>member(m.room,user)?.joined && describe(find(m.room),user) && visible(m,user));
  }
  function chatNotice(n) {
    const details=describe(find(n.targetId),n.recipient);
    const notice=one("SELECT eventKey FROM notifications WHERE id=?",n.id);
    if (details && notice && reportable("message",notice.eventKey.split(":").at(-1),n.recipient))
      return {title:details.title,kind:"chat"};
  }
  function listing(user) {
    return all(`SELECT r.*,m.joined,m.seen FROM chat_rooms r JOIN chat_members m ON m.room=r.id
      WHERE m.member=? AND m.active=1`,user).flatMap(r=>{
      const d=describe(r,user);
      if (!d) return [];
      const rows=all("SELECT id,author,created FROM chat_messages WHERE room=? AND id>? ORDER BY id DESC",r.id,r.joined)
        .filter(m=>visible(m,user));
      return [{id:r.id,kind:r.kind,title:d.title,created:rows[0]?.created,
        unread:rows.filter(m=>m.author!==user&&m.id>r.seen).length}];
    }).sort((a,b)=>(b.created||0)-(a.created||0));
  }
  function messages(user,r,me,d,params) {
    const before=Number(params.get("before")??Number.MAX_SAFE_INTEGER),after=Number(params.get("after")??0);
    if (![before,after].every(n=>Number.isSafeInteger(n)&&n>=0)) fail(400,"조회 범위를 확인해 주세요.");
    const members=all("SELECT * FROM chat_members WHERE room=? AND active=1",r.id)
      .filter(m=>d.ids.includes(m.member)&&!blocked(user,m.member));
    const items=[];
    const stream=db.prepare(`SELECT m.id,m.author,u.name,m.text,m.created,m.photo IS NOT NULL AS image
      FROM chat_messages m JOIN users u ON u.id=m.author WHERE room=? AND m.id>? AND m.id<?
      ORDER BY m.id ${after?"ASC":"DESC"}`).iterate(r.id,Math.max(me.joined,after),before);
    for (const m of stream) {
      if (!visible(m,user)) continue;
      items.push({...m,read:members.filter(p=>p.member!==m.author&&p.joined<m.id&&p.seen>=m.id).length});
      if (items.length===51) break;
    }
    const more=items.length>50;
    if (more) items.pop();
    const access=createHash("sha256").update(JSON.stringify([me.joined,
      all("SELECT DISTINCT author FROM chat_messages WHERE room=?",r.id).filter(x=>blocked(user,x.author)),
      all(`SELECT target FROM moderation JOIN chat_messages m ON m.id=CAST(target AS INTEGER)
        WHERE kind='message' AND room=? AND m.id>?`,r.id,me.joined)])).digest("hex");
    return {id:r.id,title:d.title,kind:r.kind,closed:!!d.closed,count:members.length,more,access,
      items:after?items:items.reverse()};
  }
  function change(user,id,data) {
    if (!id) return enter(user,data);
    const r=find(id), me=member(id,user), d=describe(r,user);
    if (!me||!d) missing();
    if (data.action==="leave") {
      leave(id,user);
      return {id};
    }
    if (data.action==="read") {
      if (!Number.isSafeInteger(data.through)) fail(400,"읽은 메시지를 확인해 주세요.");
      const m=one("SELECT id,author FROM chat_messages WHERE room=? AND id=?",id,data.through??null);
      if (!m||m.id<=me.joined||!visible(m,user)) missing();
      run("UPDATE chat_members SET seen=max(seen,?) WHERE room=? AND member=?",m.id,id,user);
      run(`UPDATE notifications SET readAt=? WHERE target='chat' AND targetId=? AND recipient=?
        AND readAt IS NULL AND CAST(substr(eventKey,length(targetId)+7) AS INTEGER)<=?`,Date.now(),id,user,m.id);
      return {id};
    }
    if (data.action!=="send"||d.closed) fail(409,"메시지를 보낼 수 없어요.");
    const text=str(data.text??"",1500,!data.photo);
    if (data.photo && !String(data.photo).startsWith("data:image/jpeg;base64,")) fail(400,"JPEG 사진을 선택해 주세요.");
    const image=data.photo?photo(data.photo):null;
    const others=d.ids.filter(peer=>peer!==user&&member(id,peer)&&!blocked(user,peer));
    if (!others.length && ["dm","trade"].includes(r.kind)) fail(409,"상대가 대화방을 나갔어요.");
    const mid=run("INSERT INTO chat_messages(room,author,text,photo,created) VALUES(?,?,?,?,?)",id,user,text,image,Date.now()).lastInsertRowid;
    for (const peer of others) trades.notify(peer,"chat","chat",id,mid,user);
    return {id:mid};
  }
  async function handle(req,res,url) {
    const user=current(req)?.id;
    if (!user||safety.suspended(user)) fail(401,"로그인이 필요합니다.");
    const path=url.pathname;
    if (path.startsWith("/api/deals")) return deals.handle(req,url,user);
    const imageId=path.match(/^\/api\/chats\/photos\/(\d+)$/)?.[1];
    if (req.method==="GET"&&imageId) {
      if (!reportable("message",imageId,user)) missing();
      const image=one("SELECT photo FROM chat_messages WHERE id=?",imageId).photo;
      if (!image) missing();
      res.writeHead(200,{"Content-Type":"image/jpeg","Cache-Control":"private, no-store"});
      res.end(image);
      return;
    }
    const match=path.match(/^\/api\/chats(?:\/([\w-]+))?$/);
    if (!match) missing();
    const id=match[1];
    if (req.method==="GET") {
      if (!id) return listing(user);
      const r=find(id), me=member(id,user), d=describe(r,user);
      if (!d||!me) missing();
      return messages(user,r,me,d,url.searchParams);
    }
    if (req.method!=="POST") missing();
    const data=await body(req);
    return trades.mutate(req,data,u=>{
      if (user!==u.id||safety.suspended(u.id)) missing();
      return change(user,id,data);
    });
  }
  return {handle,depart,disconnect,chatNotice,reportable,shipping:deals.shipping,agreed:deals.agreed,rating:deals.rating};
}
