import { createHash, randomUUID } from "node:crypto";

export function tradeApi({safety,db, one, all, run, transaction, fail, choice, str, recordScore, boardAccess, current, privateUser}) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS notifications(
      id INTEGER PRIMARY KEY AUTOINCREMENT,recipient TEXT NOT NULL REFERENCES users,
      type TEXT NOT NULL,target TEXT NOT NULL,targetId TEXT NOT NULL,created INTEGER NOT NULL,
      readAt INTEGER,eventKey TEXT NOT NULL,UNIQUE(recipient,eventKey));
    CREATE INDEX IF NOT EXISTS inbox ON notifications(recipient,id);
    CREATE INDEX IF NOT EXISTS unread ON notifications(recipient) WHERE readAt IS NULL;
    CREATE TABLE IF NOT EXISTS mutations(
      actor TEXT NOT NULL REFERENCES users,requestId TEXT NOT NULL,signature TEXT NOT NULL,
      result TEXT NOT NULL,PRIMARY KEY(actor,requestId));
    CREATE TABLE IF NOT EXISTS trades(
      id TEXT PRIMARY KEY,source TEXT NOT NULL,sourceId TEXT NOT NULL,proposal TEXT UNIQUE NOT NULL,
      item TEXT NOT NULL,goodsName TEXT NOT NULL,kind TEXT NOT NULL,
      giver TEXT NOT NULL REFERENCES users,receiver TEXT NOT NULL REFERENCES users,
      status TEXT NOT NULL,method TEXT,cancelBy TEXT,created INTEGER NOT NULL);
    CREATE UNIQUE INDEX IF NOT EXISTS reservation ON trades(item) WHERE status IN ('reserved','sent','missing');
    CREATE INDEX IF NOT EXISTS giving ON trades(giver);
    CREATE INDEX IF NOT EXISTS receiving ON trades(receiver);
    CREATE TABLE IF NOT EXISTS trade_history(
      tradeId TEXT NOT NULL REFERENCES trades,action TEXT NOT NULL,actor TEXT NOT NULL REFERENCES users,
      created INTEGER NOT NULL,PRIMARY KEY(tradeId,actor,action));
    CREATE TABLE IF NOT EXISTS trade_records(
      tradeId TEXT NOT NULL REFERENCES trades,actor TEXT NOT NULL REFERENCES users,
      amount INTEGER,collect INTEGER NOT NULL,recordId TEXT NOT NULL,PRIMARY KEY(tradeId,actor));`);

  function mutate(req, data, operation) {
    let result;
    transaction(() => {
      const user = current(req);
      if (!user) fail(401, "로그인이 필요합니다.");
      if (privateUser(user).verificationRequired) fail(403, "설정에서 이메일을 먼저 확인해 주세요.");
      if (data?.requestId === undefined) {
        result = operation(user);
        return;
      }
      const key = str(data.requestId, 100, true);
      const signature = createHash("sha256").update(JSON.stringify([req.method,req.url,data])).digest("hex");
      const saved = one("SELECT signature,result FROM mutations WHERE actor=? AND requestId=?",user.id,key);
      if (saved) {
        if (signature !== saved.signature) fail(409, "다른 작업에서 사용한 요청 번호입니다.");
        result = JSON.parse(saved.result);
        return;
      }
      result = operation(user);
      run("INSERT INTO mutations VALUES(?,?,?,?)",user.id,key,signature,JSON.stringify(result));
    });
    return result;
  }

  function notify(recipient, type, target, id, key, actor) {
    if (actor && safety.denied(recipient,actor)) return;
    const result=run(`INSERT INTO notifications(recipient,type,target,targetId,created,eventKey)
         VALUES(?,?,?,?,?,?) ON CONFLICT(recipient,eventKey) DO NOTHING`,
       recipient,type,target,id,Date.now(),target+":"+id+":"+key);
    if (actor && result.changes) run("INSERT INTO notice_actor VALUES(?,?)",result.lastInsertRowid,actor);
  }
  const unread = user => one("SELECT count(*) AS n FROM notifications WHERE recipient=? AND readAt IS NULL",user).n;
  const goods = item => one(`SELECT g.id,g.name,g.owner,g.mode FROM goods g JOIN users u ON u.id=g.owner
    WHERE g.id=? AND g.visible=1 AND u.public=1`,item);
  const allowed = post => !post.item || goods(post.item)?.owner === post.owner;
  function original(n) {
    const id = n.targetId;
    const actor=one("SELECT actor FROM notice_actor WHERE notice=?",n.id)?.actor;
    if (safety.denied(n.recipient,actor)) return;
    if (n.target==="chat") return safety.exchange.chatNotice(n);
    if (n.target==="request") {
      const r=one("SELECT owner,sender FROM requests JOIN goods ON requests.item=goods.id WHERE requests.id=?",id);
      if (r && safety.denied(n.recipient,r.sender===n.recipient?r.owner:r.sender)) return;
    }
    if (n.target==="board" && safety.denied(n.recipient,one("SELECT owner FROM boards WHERE id=?",id)?.owner)) return;
    if (n.target === "request")
      return one(`SELECT g.name AS title,r.kind FROM requests r JOIN goods g ON g.id=r.item
        JOIN users u ON u.id=g.owner WHERE r.id=? AND (g.owner=? OR (r.sender=? AND g.visible=1 AND u.public=1))`,
        id,n.recipient,n.recipient);
    if (n.target === "board")
      return one(`SELECT json_extract(b.details,'$.title') AS title,'draw' AS kind
        FROM boards b JOIN users u ON u.id=b.owner WHERE b.id=? AND ${boardAccess}`,id,n.recipient);
    if (n.target === "trade")
      return one("SELECT goodsName AS title,kind FROM trades WHERE id=? AND ? IN (giver,receiver)",id,n.recipient);
    const row = one("SELECT details FROM social_posts WHERE id=?",id);
    if (!row) return;
    const post = JSON.parse(row.details);
    if (safety.hidden("post",id)||safety.denied(n.recipient,post.owner)||!allowed(post) || (n.type === "meeting" && !post.members.includes(n.recipient))) return;
    return {title:post.title || post.body.slice(0,60),kind:post.kind};
  }
  function inbox(user, params) {
    const limit = Number(params.get("limit") ?? 30);
    const before = Number(params.get("before") ?? Number.MAX_SAFE_INTEGER);
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100 || !Number.isSafeInteger(before) || before < 1)
      fail(400,"알림 목록의 범위를 확인해 주세요.");
    const rows = all(`SELECT id,type,target,targetId,created,readAt,recipient FROM notifications
      WHERE recipient=? AND id<? ORDER BY id DESC LIMIT ?`,user,before,limit+1);
    const items = rows.slice(0,limit).map(row => {
      const ref = original(row);
      delete row.recipient;
      return ref ? {...row,...ref,hidden:false} : {...row,hidden:true,targetId:null,title:"",kind:null};
    });
    return {unread:unread(user),next:rows.length>limit ? items.at(-1).id : null,items};
  }
  function read(user,id) {
    transaction(() => {
      const sql = "UPDATE notifications SET readAt=coalesce(readAt,?) WHERE recipient=?";
      if (id === "all") run(sql,Date.now(),user);
      else if (!run(sql+" AND id=?",Date.now(),user,id).changes) fail(404,"알림을 찾을 수 없습니다.");
    });
    return {unread:unread(user)};
  }

  const reserved = id => one("SELECT id FROM trades WHERE item=? AND status IN ('reserved','sent','missing')",id);
  function available(item, owner, mode) {
    const product = goods(str(item,80,true));
    if (!product || (owner && owner !== product.owner) || (mode && ![mode,"both"].includes(product.mode)) ||
        reserved(product.id) || one("SELECT 1 FROM board_goods WHERE item=?",product.id) ||
        one(`SELECT 1 FROM requests r LEFT JOIN trades t ON t.proposal=r.id
          WHERE r.item=? AND r.status='accepted' AND t.id IS NULL`,product.id))
      fail(409,"공개 중이며 거래나 뽑기에 사용되지 않은 굿즈를 선택해 주세요.");
    return product;
  }

  function closeProposals(item,except = "") {
    for (const r of all("SELECT id,sender FROM requests WHERE item=? AND status='pending'",item)) {
      run("UPDATE requests SET status='declined' WHERE id=?",r.id);
      notify(r.sender,"response","request",r.id,"declined");
    }
    const rows = all(`SELECT details FROM social_posts WHERE kind IN ('sell','swap','buy') AND id<>?
      AND json_extract(details,'$.closed')=0 AND
      (json_extract(details,'$.item')=? OR EXISTS (SELECT 1 FROM json_each(details,'$.offers') o
       WHERE json_extract(o.value,'$.item')=? AND json_extract(o.value,'$.status')='pending'))`,except,item,item);
    for (const row of rows) {
      const post = JSON.parse(row.details);
      if (post.item === item) post.closed = true;
      for (const offer of post.offers) {
        if (offer.status !== "pending" || (!post.closed && offer.item !== item)) continue;
        offer.status = "declined";
        notify(offer.sender,"response","social",post.id,offer.id+":declined");
        if (!post.closed) notify(post.owner,"response","social",post.id,offer.id+":declined");
      }
      run("UPDATE social_posts SET details=? WHERE id=?",JSON.stringify(post),post.id);
    }
  }

  function log(id,action,actor) {
    run("INSERT INTO trade_history VALUES(?,?,?,?)",id,action,actor,Date.now());
  }
  function reserve(source,sourceId,proposal,product,receiver,kind,actor) {
    const id = randomUUID();
    run(`INSERT INTO trades(id,source,sourceId,proposal,item,goodsName,kind,giver,receiver,status,created)
      VALUES(?,?,?,?,?,?,?,?,?,'reserved',?)`,id,source,sourceId,proposal,product.id,product.name,
      kind,product.owner,receiver,Date.now());
    log(id,"reserve",actor);
    closeProposals(product.id,source === "social" ? sourceId : "");
    return id;
  }

  function request(user,data,id) {
    if (!id) {
      const kind = choice(data.kind,["sell","trade"]);
      const product = available(data.item,null,kind);
      if (safety.denied(user.id,product.owner)) fail(403,"신청할 수 없는 대상이에요.");
      if (product.owner === user.id) fail(409,"내 굿즈에는 신청할 수 없습니다.");
      if (one("SELECT 1 FROM requests WHERE item=? AND sender=? AND kind=? AND status='pending'",product.id,user.id,kind))
        fail(409,"이미 보낸 신청이 있습니다.");
      id = randomUUID();
      run("INSERT INTO requests(id,item,sender,kind,message,created) VALUES(?,?,?,?,?,?)",
        id,product.id,user.id,kind,str(data.message,600,true),new Date().toISOString());
      notify(product.owner,"request","request",id,"new",user.id);
      return {id};
    }
    const state = choice(data.status,["accepted","declined","cancelled"]);
    const r = one("SELECT r.*,g.owner FROM requests r JOIN goods g ON r.item=g.id WHERE r.id=?",id);
    if (!r || safety.blocked(r.owner,r.sender) || safety.suspended(r.sender) || user.id !== (state === "cancelled" ? r.sender : r.owner)) fail(404,"신청을 찾을 수 없습니다.");
    if (r.status !== "pending") fail(409,"이미 처리한 신청입니다.");
    const product = state === "accepted" && available(r.item,r.owner,r.kind);
    run("UPDATE requests SET status=? WHERE id=?",state,id);
    const tradeId = product ? reserve("request",id,id,product,r.sender,r.kind === "sell" ? "sale" : "swap",user.id) : null;
    notify(state === "cancelled" ? r.owner : r.sender,"response","request",id,state,user.id);
    return {id,tradeId};
  }

  function boardEvents(board,before,user) {
    const states = new Map(before.tickets.map(t => [t.id,t.status]));
    for (const ticket of board.tickets) {
      if (states.get(ticket.id) === ticket.status) continue;
      const key = ticket.id+":"+ticket.status;
      if (ticket.status === "drawn") {
        const prize = board.prizes.find(p => p.slot === ticket.slot);
        ticket.tradeId = reserve("board",board.id,ticket.id,{...prize,owner:board.owner},ticket.sender,"prize",user.id);
        for (const who of [board.owner,ticket.sender]) notify(who,"win","board",board.id,key,user.id);
      } else if (ticket.status === "pending") notify(board.owner,"request","board",board.id,key,user.id);
      else notify(ticket.status === "cancelled" ? board.owner : ticket.sender,"response","board",board.id,key,user.id);
    }
  }

  function socialEvents(post,before,user,data) {
    const {action,offerId} = data;
    const send = (who,type,key) => {
      if (who !== user.id) notify(who,type,"social",post.id,key,user.id);
    };
    if (action === "comment") send(post.owner,"comment",post.comments.at(-1).id);
    if (action === "note" || action === "close") {
      const key = action === "note" ? post.notes.at(-1).id : "closed";
      for (const member of post.members) send(member,"meeting",key);
    }
    if (action === "join" || action === "leave") send(post.owner,"meeting",randomUUID());
    if (action === "offer") {
      const offer = post.offers.at(-1);
      if (post.item) available(post.item,post.owner);
      if (post.kind === "buy") offer.item = available(data.item,user.id).id;
      send(post.owner,"request",offer.id);
    }
    if (action === "accept") {
      const offer = post.offers.find(o => o.id === offerId);
      if (safety.denied(post.owner,offer.sender)||safety.suspended(post.owner)) fail(403,"제안을 수락할 수 없어요.");
      const buy = post.kind === "buy";
      const item = buy ? offer.item : post.item;
      const product = available(item,buy ? offer.sender : post.owner);
      offer.tradeId = reserve("social",post.id,offer.id,product,buy ? post.owner : offer.sender,
        post.kind === "swap" ? "swap" : "sale",user.id);
    }
    const states = new Map(before.offers.map(o => [o.id,o.status]));
    for (const offer of post.offers)
      if (states.get(offer.id) === "pending" && offer.status !== "pending")
        send(offer.status === "cancelled" ? post.owner : offer.sender,"response",offer.id+":"+offer.status);
  }
  function expose(post) {
    if (post.item) post.goodsName = goods(post.item)?.name;
    for (const offer of post.offers) if (offer.item) {
      const product = goods(offer.item);
      if (product?.owner === offer.sender) offer.goodsName = product.name;
      else delete offer.item;
    }
  }
  function list(user) {
    return all(`SELECT t.*,g.name AS giverName,r.name AS receiverName FROM trades t
      JOIN users g ON g.id=t.giver JOIN users r ON r.id=t.receiver
      WHERE t.giver=? OR t.receiver=? ORDER BY t.rowid DESC`,user,user).map(t => ({
      ...t,
      history:all("SELECT action,actor,created FROM trade_history WHERE tradeId=? ORDER BY rowid",t.id),
      recorded:!!one("SELECT 1 FROM trade_records WHERE actor=? AND tradeId=?",user,t.id),
    }));
  }

  function record(t,user,data) {
    if (t.status !== "received") fail(409,"수령 확인이 필요합니다.");
    const collect = data.collect ?? false, amount = safety.exchange.agreed(t.id) ?? data.amount ?? null;
    const receiver = t.receiver === user;
    if (typeof collect !== "boolean" || (collect && !receiver)) fail(400,"수령자만 등록할 수 있습니다.");
    if (t.kind === "sale") {
      if (!Number.isSafeInteger(amount) || amount < 0 || amount > 9999999999) fail(400,"확인한 거래 금액을 입력해 주세요.");
    } else if (!collect || amount !== null) fail(400,"교환과 당첨은 금액 없이 컬렉션에만 등록할 수 있습니다.");
    const prior = one("SELECT * FROM trade_records WHERE tradeId=? AND actor=?",t.id,user);
    if (prior) {
      if (prior.amount !== amount || prior.collect !== +collect) fail(409,"이미 기록한 거래입니다.");
      return {id:t.id,recordId:prior.recordId};
    }
    const recordId = randomUUID();
    const day = new Date(Date.now()+9*3600000).toISOString().slice(0,10);
    const values = [recordId,user,t.goodsName,"기타","",amount ?? 0,day];
    if (collect) {
      run(`INSERT INTO goods(id,owner,name,category,series,price,date,mode,note,favorite,visible)
        VALUES(?,?,?,?,?,?,?,'keep','',0,0)`,...values);
      recordScore(user);
    } else {
      run(`INSERT INTO entries(id,owner,name,category,series,price,date,kind,note)
        VALUES(?,?,?,?,?,?,?,?,'')`,...values,receiver ? "expense" : "income");
    }
    run("INSERT INTO trade_records VALUES(?,?,?,?,?)",t.id,user,amount,+collect,recordId);
    log(t.id,"record",user);
    return {id:t.id,recordId};
  }

  function cancel(t) {
    if (t.source === "request") run("UPDATE requests SET status='cancelled' WHERE id=?",t.proposal);
    if (t.source === "social") {
      const row = one("SELECT details FROM social_posts WHERE id=?",t.sourceId);
      if (!row) return;
      const post = JSON.parse(row.details);
      const offer = post.offers.find(o => o.id === t.proposal);
      if (offer) offer.status = "cancelled";
      run("UPDATE social_posts SET details=? WHERE id=?",JSON.stringify(post),t.sourceId);
    }
  }

  function change(user,id,data) {
    const t = one("SELECT * FROM trades WHERE id=? AND ? IN (giver,receiver)",id,user);
    if (!t) fail(404,"거래를 찾을 수 없습니다.");
    const giver = t.giver === user;
    const action = choice(data.action,["send","receive","missing","cancel","record"]);
    if (safety.disputed(id)) fail(409,"분쟁 검토가 끝날 때까지 거래 처리가 보류됩니다.");
    if (action === "record") return record(t,user,data);
    if ((action === "send" && !giver) || (["missing","receive"].includes(action) && giver))
      fail(403,"처리 권한이 없습니다.");
    if (one("SELECT 1 FROM trade_history WHERE tradeId=? AND actor=? AND action=?",id,user,action)) return {id};
    if (["received","cancelled"].includes(t.status)) fail(409,"이미 종료된 거래입니다.");
    if (action === "cancel") {
      if (t.status === "reserved" || (t.cancelBy && t.cancelBy !== user)) {
        t.status = "cancelled";
        t.cancelBy = null;
        cancel(t);
      } else t.cancelBy = user;
    } else if (action === "send" && t.status === "reserved") {
      t.method = choice(data.method,["shipping","direct"]);
      safety.exchange.shipping(t,data);
      t.status = "sent";
    } else if (action === "missing" && t.status === "sent") {
      t.status = "missing";
    } else if (action === "receive" && ["missing","sent"].includes(t.status)) {
      t.status = "received";
      t.cancelBy = null;
      if (t.kind !== "prize") run("UPDATE goods SET visible=0,mode='keep' WHERE id=? AND owner=?",t.item,t.giver);
    } else fail(409,"현재 인도 상태에서는 처리할 수 없습니다.");
    run("UPDATE trades SET status=?,method=?,cancelBy=? WHERE id=?",t.status,t.method,t.cancelBy,id);
    log(id,action,user);
    notify(giver ? t.receiver : t.giver,"trade","trade",id,action+":"+user);
    return {id};
  }
  return {notify,mutate,inbox,read,available,allowed,expose,boardEvents,socialEvents,closeProposals,request,reserved,list,change};
}
