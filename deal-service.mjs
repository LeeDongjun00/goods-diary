import {randomUUID} from "node:crypto";
import {carriers} from "./public/carriers.js";

export function dealService({db,one,all,run,body,fail,str,choice,trades,safety}) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS trade_prices(
      tradeId TEXT PRIMARY KEY REFERENCES trades,author TEXT REFERENCES users,
      amount INTEGER,status TEXT,version INTEGER);
    CREATE TABLE IF NOT EXISTS trade_shipping(
      tradeId TEXT PRIMARY KEY REFERENCES trades,address TEXT,carrier TEXT,tracking TEXT);
    CREATE TRIGGER IF NOT EXISTS trade_cleanup AFTER UPDATE OF status ON trades
      WHEN NEW.status IN ('received','cancelled')
      BEGIN DELETE FROM trade_shipping WHERE tradeId=NEW.id; END;
    CREATE TABLE IF NOT EXISTS trade_reviews(
      id TEXT PRIMARY KEY,tradeId TEXT REFERENCES trades,author TEXT REFERENCES users,recipient TEXT REFERENCES users,
      stars INTEGER,text TEXT,created INTEGER,UNIQUE(tradeId,author));
    CREATE INDEX IF NOT EXISTS reviews_received ON trade_reviews(recipient,created);
    CREATE TABLE IF NOT EXISTS trade_watch(
      owner TEXT REFERENCES users,post TEXT REFERENCES social_posts(id) ON DELETE CASCADE,PRIMARY KEY(owner,post));
  `);
  const price=id=>one("SELECT author,amount,status,version FROM trade_prices WHERE tradeId=?",id);
  const agreed=id=>one("SELECT amount FROM trade_prices WHERE tradeId=? AND status='accepted'",id)?.amount ?? null;
  const missing=()=>fail(404,"거래 내역을 찾을 수 없어요.");
  const unavailable=(user,peer)=>safety.suspended(peer)||(user&&safety.blocked(user,peer));
  const peer=(t,user)=>user===t.giver?t.receiver:t.giver;
  function reviewVisible(id,user) {
    const r=one("SELECT * FROM trade_reviews WHERE id=?",id);
    return !!r&&!safety.hidden("review",id)&&!unavailable(user,r.recipient)&&!unavailable(user,r.author);
  }
  function ratings(id,viewer,details) {
    if (!id||unavailable(viewer,id)) return {average:null,count:0,completed:0,reviews:[]};
    const rows=all(`SELECT r.id,r.author,u.name,r.stars,r.text,r.created FROM trade_reviews r JOIN users u
      ON u.id=r.author WHERE r.recipient=? ORDER BY r.created DESC`,id)
      .filter(r=>!safety.hidden("review",r.id)&&!unavailable(viewer,r.author));
    const completed=one("SELECT count(*) AS n FROM trades WHERE ? IN (giver,receiver) AND status='received'",id).n;
    return {average:rows.length?Math.round(rows.reduce((sum,r)=>sum+r.stars,0)*10/rows.length)/10:null,
      count:rows.length,completed,...(details?{reviews:rows}:{})};
  }
  function shipping(t,data) {
    if (safety.disputed(t.id)||price(t.id)?.status==="pending") fail(409,"분쟁이나 가격 협상을 먼저 마무리해 주세요.");
    if (data.method==="direct") {
      run("DELETE FROM trade_shipping WHERE tradeId=?",t.id);
      return;
    }
    if (data.method!=="shipping"||(!data.carrier&&!data.tracking)) return;
    const courier=choice(data.carrier,Object.keys(carriers));
    const tracking=str(data.tracking,24,true).replaceAll("-","");
    if (!/^\d{8,18}$/.test(tracking)) fail(400,"운송장 번호를 확인해 주세요.");
    run(`INSERT INTO trade_shipping(tradeId,carrier,tracking) VALUES(?,?,?)
      ON CONFLICT(tradeId) DO UPDATE SET carrier=excluded.carrier,tracking=excluded.tracking`,t.id,courier,tracking);
  }
  function watchable(id,user) {
    const row=one("SELECT details FROM social_posts WHERE id=? AND kind IN ('buy','sell','swap')",id);
    if (!row||safety.hidden("post",id)) return;
    const post=JSON.parse(row.details);
    if (post.owner===user||unavailable(user,post.owner)||!trades.allowed(post)) return;
    return {id,title:post.title,kind:post.kind,closed:post.closed,price:post.price};
  }
  function info(t,user,detail=false) {
    const restricted=unavailable(user,peer(t,user));
    const delivery=restricted?null:one("SELECT * FROM trade_shipping WHERE tradeId=?",t.id);
    return {id:t.id,restricted,disputed:!!safety.disputed(t.id),price:price(t.id),
      addressShared:!!delivery?.address,
      ...(detail&&delivery?{address:delivery.address&&JSON.parse(delivery.address),carrier:delivery.carrier,tracking:delivery.tracking}:{}),
      reviewed:!!one("SELECT 1 FROM trade_reviews WHERE tradeId=? AND author=?",t.id,user)};
  }
  function modify(user,id,b) {
    if (id==="watch") {
      const postId=str(b.postId,80,true);
      if (typeof b.active!=="boolean") fail(400,"찜 상태를 선택해 주세요.");
      if (b.active) {
        if (!watchable(postId,user)) missing();
        run("INSERT OR IGNORE INTO trade_watch VALUES(?,?)",user,postId);
      } else run("DELETE FROM trade_watch WHERE owner=? AND post=?",user,postId);
      return {active:b.active};
    }
    const t=one("SELECT * FROM trades WHERE id=? AND ? IN (giver,receiver)",id,user);
    if (!t) missing();
    if (b.action==="address"&&b.address===null&&user===t.receiver) {
      run("UPDATE trade_shipping SET address=NULL WHERE tradeId=?",id);
      return {id};
    }
    const other=peer(t,user);
    if (unavailable(user,other)) missing();
    if (safety.disputed(id)) fail(409,"분쟁 처리 중인 거래예요.");
    const action=choice(b.action,["address","review","offer","counter","accept","decline"]);
    if (action==="review") {
      if (t.status!=="received"||!Number.isInteger(b.stars)||b.stars<1||b.stars>5)
        fail(400,"수령 완료 후 별점을 선택해 주세요.");
      if (info(t,user).reviewed) fail(409,"이미 후기를 작성했어요.");
      run("INSERT INTO trade_reviews VALUES(?,?,?,?,?,?,?)",randomUUID(),id,user,other,b.stars,str(b.text,400,true),Date.now());
    } else if (action==="address") {
      if (user!==t.receiver||t.status!=="reserved"||!b.address) fail(403,"예약 중인 수령자만 배송지를 공유할 수 있어요.");
      const recipient=str(b.address.recipient,40,true),phone=str(b.address.phone,20,true),location=str(b.address.location,180,true);
      if (!/^\d{9,12}$/.test(phone.replace(/[ -]/g,""))) fail(400,"연락처를 확인해 주세요.");
      run(`INSERT INTO trade_shipping(tradeId,address) VALUES(?,?)
        ON CONFLICT(tradeId) DO UPDATE SET address=excluded.address`,id,JSON.stringify({recipient,phone,location}));
    } else {
      const old=price(id);
      if (t.kind!=="sale"||t.status!=="reserved"||old?.status==="accepted"||b.version!==(old?.version??0))
        fail(409,"협상 상태가 변경됐어요. 새로고침해 주세요.");
      if (action==="offer" ? old?.status==="pending" : old?.status!=="pending"||(old.author===user&&action!=="decline"))
        fail(403,"제안에 응답할 수 없어요.");
      if (["offer","counter"].includes(action)) {
        if (!Number.isSafeInteger(b.amount)||b.amount<0||b.amount>9999999999) fail(400,"제안 금액을 확인해 주세요.");
        run("INSERT OR REPLACE INTO trade_prices VALUES(?,?,?,'pending',?)",id,user,b.amount,b.version+1);
      } else run("UPDATE trade_prices SET version=version+1,status=? WHERE tradeId=?",action==="accept"?"accepted":"declined",id);
    }
    trades.notify(other,"trade","trade",id,randomUUID(),user);
    return {id};
  }
  async function handle(req,url,user) {
    const path=url.pathname;
    const reviews=path.match(/^\/api\/deals\/reviews\/([\w-]+)$/)?.[1];
    const id=path.match(/^\/api\/deals\/([\w-]+)$/)?.[1];
    if (req.method==="GET") {
      if (reviews) return ratings(reviews,user,true);
      if (path==="/api/deals") return {
        watch:all("SELECT post FROM trade_watch WHERE owner=? ORDER BY rowid DESC",user)
          .map(r=>watchable(r.post,user)).filter(Boolean),
        deals:all("SELECT * FROM trades WHERE ? IN (giver,receiver)",user).map(t=>info(t,user))};
      const t=id&&one("SELECT * FROM trades WHERE id=? AND ? IN (giver,receiver)",id,user);
      if (!t) missing();
      return info(t,user,true);
    }
    if (!id||req.method!=="POST") missing();
    const b=await body(req);
    return trades.mutate(req,b,u=>{
      if (u.id!==user||safety.suspended(user)) missing();
      return modify(user,id,b);
    });
  }
  return {handle,agreed,shipping,reviewVisible,rating:(id,user)=>ratings(id,user,false)};
}
