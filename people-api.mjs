import { randomUUID } from "node:crypto";

export function peopleApi({db,one,all,run,fail,str,current,body,transaction,privateUser,safeUser}) {
  db.exec(`CREATE TABLE IF NOT EXISTS relations(actor TEXT,other TEXT,kind TEXT,PRIMARY KEY(actor,other,kind));
    CREATE TABLE IF NOT EXISTS shared_groups(owner TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS moderation(kind TEXT,target TEXT,PRIMARY KEY(kind,target));
    CREATE TABLE IF NOT EXISTS reports(id TEXT PRIMARY KEY,reporter TEXT,type TEXT,target TEXT,author TEXT,
      reason TEXT,excerpt TEXT,created INTEGER,state TEXT DEFAULT 'open');
    CREATE INDEX IF NOT EXISTS report_target ON reports(type,target,state);
    CREATE TABLE IF NOT EXISTS audit(actor TEXT,action TEXT,target TEXT,created INTEGER);
    CREATE TABLE IF NOT EXISTS notice_actor(notice INTEGER PRIMARY KEY,actor TEXT);`);
  const admins = new Set((process.env.MOAYO_ADMINS||"").toLowerCase().split(",").map(v=>v.trim()).filter(Boolean));
  const admin = u=>!!u?.email_verified && admins.has(u.email.toLowerCase());
  const user = id=>one("SELECT * FROM users WHERE id=?",id);
  const hidden = (type,id)=>!!one("SELECT 1 FROM moderation WHERE kind=? AND target=?",type,String(id));
  const suspended = id=>!!id && hidden("user",id);
  const maintenance = ()=>process.env.MOAYO_EMERGENCY_OPEN!=="1" && hidden("maintenance","all");
  const blocked = (a,b)=>!!a && !!b && !!one("SELECT 1 FROM relations WHERE kind='block' AND ((actor=? AND other=?) OR (actor=? AND other=?))",a,b,b,a);
  const denied = (a,b)=>blocked(a,b)||suspended(b);
  const disputed = id=>!!one("SELECT 1 FROM reports WHERE type='trade' AND target=? AND state='open'",id);
  const safety={admin,hidden,suspended,blocked,denied,disputed,maintenance};
  const canSee=(viewer,p)=>!denied(viewer,p.owner)&&!hidden("post",p.id)&&safety.trades.allowed(p);
  const shares=id=>!!one("SELECT 1 FROM shared_groups WHERE owner=?",id);
  const compact=u=>({id:u.id,name:u.name,avatar:u.public&&u.avatarKey?"/api/avatars/"+u.id+"?v="+u.avatarKey:""});
  function profile(viewer,id) {
    const u=user(id), own=id===viewer;
    if (!u || denied(viewer,id)) fail(404,"볼 수 없는 사용자예요.");
    const visible=own||u.public;
    const peers=field=>all(`SELECT u.* FROM users u JOIN relations r ON u.id=r.${field} WHERE r.${field==="actor"?"other":"actor"}=? AND kind='follow' AND u.public=1`,id)
      .filter(r=>!denied(viewer,r.id)).map(compact);
    const posts=[],groups=[],shared=shares(id);
    for (const {details} of all("SELECT details FROM social_posts WHERE owner=? OR kind='club' ORDER BY rowid DESC",id)) {
      const p=JSON.parse(details);
      if (!canSee(viewer,p)) continue;
      const summary={id:p.id,title:p.title||p.body.slice(0,48),kind:p.kind};
      if (p.kind==="club" && (own||(visible&&shared)) && p.members.includes(id)) groups.push(summary);
      if (p.owner===id && p.kind!=="club") posts.push(summary);
    }
    const following=visible?peers("other"):[];
    return {person:visible?safeUser(u):compact(u),own,posts,groups,sharing:own&&shared,
      rating:safety.exchange.rating(id,viewer),followers:visible?peers("actor"):[],following,
      follows:!!one("SELECT 1 FROM relations WHERE actor=? AND other=? AND kind='follow'",viewer,id)};
  }
  function target(type,id,viewer) {
    if (type==="user" && user(id) && !denied(viewer,id)) return [id,user(id).name];
    if (type==="trade") {
      const t=one("SELECT * FROM trades WHERE id=? AND ? IN (giver,receiver)",id,viewer);
      if (t) return [t.giver===viewer?t.receiver:t.giver,t.goodsName];
    }
    if (["message","review"].includes(type) && safety.exchange.reportable(type,id,viewer)) {
      const r=one("SELECT author,text FROM "+(type==="message"?"chat_messages":"trade_reviews")+" WHERE id=?",id);
      if (r) return [r.author,r.text];
    }
    const field=({comment:"comments",note:"notes",album:"album",flashReview:"reviews"})[type];
    if (type==="post" || typeof field==="string") {
      for (const {details} of db.prepare("SELECT details FROM social_posts").iterate()) {
        const p=JSON.parse(details);
        if (!canSee(viewer,p)) continue;
        if (type==="post" && p.id===id) return [p.owner,p.title+" "+p.body];
        if (!field || (["album","note","flashReview"].includes(type)&&!p.members.includes(viewer))) continue;
        const match=p[field]?.find(v=>v.id===id);
        if (match && !denied(viewer,match.author)) return [match.author,match.message];
      }
    }
    fail(404,"신고할 대상을 확인해 주세요.");
  }
  function report(u,data) {
    const type=str(data.type,24,true),id=str(String(data.id),100,true);
    const [author,text]=target(type,id,u.id);
    if (author===u.id) fail(400,"본인은 신고할 수 없어요.");
    if (one("SELECT 1 FROM reports WHERE reporter=? AND target=? AND type=? AND state='open'",u.id,id,type))
      fail(409,"이미 접수한 신고예요.");
    if (one("SELECT COUNT(*) n FROM reports WHERE reporter=? AND created>?",u.id,Date.now()-3600000).n>=20)
      fail(429,"잠시 뒤 다시 시도해 주세요.");
    run("INSERT INTO reports VALUES(?,?,?,?,?,?,?,?,'open')",randomUUID(),u.id,type,id,author,str(data.reason,500,true),String(text||"사진").slice(0,240),Date.now());
  }
  function closeContact(a,b) {
    for (const {details} of all("SELECT details FROM social_posts WHERE owner IN (?,?)",a,b)) {
      const p=JSON.parse(details);
      const other=p.owner===a?b:a;
      for (const offer of p.offers||[])
        if (offer.sender===other && offer.status==="pending") offer.status="cancelled";
      if (["club","flash"].includes(p.kind)) {
        for (const field of ["members","managers","applications"])
          if (p[field]) p[field]=p[field].filter(id=>id!==other);
        for (const event of p.events||[]) event.members=event.members.filter(id=>id!==other);
        if (p.attendance) delete p.attendance[other];
        safety.exchange.depart(p.id,other);
      }
      if (p.likes) p.likes=p.likes.filter(id=>id!==other);
      run("UPDATE social_posts SET details=? WHERE id=?",JSON.stringify(p),p.id);
    }
    for (const {details} of all("SELECT details FROM boards WHERE owner IN (?,?)",a,b)) {
      const board=JSON.parse(details);
      const other=board.owner===a?b:a;
      for (const ticket of board.tickets)
        if (ticket.sender===other && ["pending","accepted"].includes(ticket.status)) ticket.status="cancelled";
      run("UPDATE boards SET details=? WHERE id=?",JSON.stringify(board),board.id);
    }
  }
  function relation(u,id,action) {
    if (action==="share" || action==="private") {
      if (id!==u.id) fail(403,"본인만 변경할 수 있어요.");
      run(action==="share"?"INSERT OR IGNORE INTO shared_groups VALUES(?)":"DELETE FROM shared_groups WHERE owner=?",id);
      return;
    }
    const other=user(id);
    if (!other||id===u.id) fail(404,"대상을 확인해 주세요.");
    if (action==="block") {
      run("DELETE FROM relations WHERE kind='follow' AND ((actor=? AND other=?) OR (actor=? AND other=?))",u.id,id,id,u.id);
      run("INSERT OR IGNORE INTO relations VALUES(?,?,'block')",u.id,id);
      safety.exchange.disconnect(u.id,id);
      closeContact(u.id,id);
      run(`UPDATE requests SET status='cancelled' WHERE status='pending' AND
        ((sender=? AND item IN (SELECT id FROM goods WHERE owner=?)) OR
         (sender=? AND item IN (SELECT id FROM goods WHERE owner=?)))`,id,u.id,u.id,id);
      run(`UPDATE notifications SET readAt=coalesce(readAt,?) WHERE id IN
        (SELECT n.id FROM notifications n JOIN notice_actor a ON n.id=a.notice WHERE
        (a.actor=? AND n.recipient=?) OR (a.actor=? AND n.recipient=?))`,Date.now(),u.id,id,id,u.id);
    } else if (action==="unblock"||action==="unfollow")
      run("DELETE FROM relations WHERE actor=? AND other=? AND kind=?",u.id,id,action.slice(2));
    else if (action==="follow" && other.public && !denied(u.id,id))
      run("INSERT OR IGNORE INTO relations VALUES(?,?,'follow')",u.id,id);
    else fail(403,"공개된 프로필만 팔로우할 수 있어요.");
  }
  function dashboard() {
    const count=sql=>one("SELECT count(*) AS n FROM "+sql).n;
    const rows=all(`SELECT r.*,u.name FROM reports r JOIN users u ON r.author=u.id ORDER BY (state='open') DESC,r.rowid DESC`);
    return {stats:{"가입자":count("users"),"활성 세션":one("SELECT count(*) n FROM sessions WHERE expires>?",Date.now()).n,
      "게시글":count("social_posts"),"거래 중":count("trades WHERE status IN ('reserved','sent','missing')"),
      "접수 중":count("reports WHERE state='open'"),"서버 오류(재시작 이후)":safety.errors||0},
      maintenance:maintenance(),emergency:process.env.MOAYO_EMERGENCY_OPEN==="1",
      reports:rows.map(r=>({...r,suspended:suspended(r.author),hidden:hidden(r.type,r.target),protected:admins.has(user(r.author).email)})),
      audit:all("SELECT * FROM audit ORDER BY rowid DESC LIMIT 60")};
  }
  function manage(u,{action,id}) {
    const flag=(kind,target,on)=>run(on?"INSERT OR IGNORE INTO moderation VALUES(?,?)":"DELETE FROM moderation WHERE kind=? AND target=?",kind,target);
    if (action==="pause"||action==="resume") {
      flag("maintenance","all",action==="pause");
      id="all";
    } else {
      const r=one("SELECT * FROM reports WHERE id=?",str(id,100,true));
      if (!r) fail(404,"신고를 찾을 수 없어요.");
      if (action==="resolve"||action==="dismiss") {
        if (r.state!=="open") fail(409,"이미 처리했어요.");
        run("UPDATE reports SET state=? WHERE id=?",action,id);
      } else {
        if (u.id===r.author||admins.has(user(r.author).email)) fail(403,"관리자 제재는 허용되지 않아요.");
        if (["hide","restore"].includes(action)&&!["user","trade"].includes(r.type))
          flag(r.type,r.target,action==="hide");
        else if (["suspend","reinstate"].includes(action)) {
          flag("user",r.author,action==="suspend");
          if (action==="suspend") run("DELETE FROM sessions WHERE owner=?",r.author);
        } else fail(400,"작업을 확인해 주세요.");
      }
    }
    run("INSERT INTO audit VALUES(?,?,?,?)",u.id,action,id,Date.now());
  }
  safety.handle=async(req,url)=>{
    const path=url.pathname,post=req.method==="POST";
    if (!post && req.method!=="GET") fail(405,"잘못된 요청이에요.");
    const data=post?await body(req):null;
    const u=current(req);
    if (!u) fail(401,"로그인이 필요해요.");
    if (path==="/api/admin") {
      if (!admin(u)) fail(403,"운영자만 볼 수 있어요.");
      if (post) transaction(()=>manage(u,data));
      return dashboard();
    }
    if (path==="/api/reports") {
      if (!post) return all("SELECT type,reason,state,created FROM reports WHERE reporter=? ORDER BY rowid DESC",u.id);
      return safety.trades.mutate(req,data,who=>{report(who,data);return {ok:true};});
    }
    const id=path.split("/")[3];
    if (post) return safety.trades.mutate(req,data,who=>{relation(who,id,data.action);return {ok:true};});
    if (id) return profile(u.id,id);
    const q=str(url.searchParams.get("q")||"",40).toLowerCase();
    return {users:all("SELECT * FROM users WHERE public=1 AND id<>? ORDER BY rowid DESC",u.id)
      .filter(v=>!denied(u.id,v.id)&&v.name.toLowerCase().includes(q)).slice(0,60).map(compact),
      blocked:all("SELECT u.id,u.name FROM users u JOIN relations r ON u.id=r.other WHERE r.actor=? AND kind='block'",u.id)};
  };
  return safety;
}
