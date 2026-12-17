import {createHash} from "node:crypto";
import {categories, displaySizes, roomDecor, validProps} from "./public/catalog.js";
import {categoryName} from "./public/categories.js";
import {canUseShelf} from "./public/progress.js";
import {record, room} from "./public/sync-record.js";

const hash = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const version = value => value ? hash(value) : "";
const changed = "저장 중 다른 기기에서 변경했어요. 다시 비교해 주세요.";

export function createSyncApi({db,one,run,fail,str,choice,recordScore,custom,validatedDate,
  current,body,photo,placement,transaction,locked,closeProposals}) {
  db.exec("CREATE TABLE IF NOT EXISTS sync_deleted(owner TEXT,id TEXT,revision TEXT,PRIMARY KEY(owner,id))");
  db.exec("CREATE TABLE IF NOT EXISTS sync_restore_marker(id INTEGER PRIMARY KEY,marker TEXT)");
  for (const table of ["goods","entries"]) {
    db.exec(`CREATE TRIGGER IF NOT EXISTS sync_delete_${table} AFTER DELETE ON ${table}
      BEGIN INSERT OR REPLACE INTO sync_deleted VALUES(OLD.owner,OLD.id,hex(randomblob(16))); END;
      CREATE TRIGGER IF NOT EXISTS sync_restore_${table} AFTER INSERT ON ${table}
      BEGIN DELETE FROM sync_deleted WHERE owner=NEW.owner AND id=NEW.id; END;`);
  }
  function describe(row, goods) {
    if (goods) {
      const bytes = row.photo && Buffer.from(row.photo);
      row.photo = bytes ? "data:image/"+(bytes[0]===255?"jpeg":"webp")+";base64,"+bytes.toString("base64") : null;
      row.placement = JSON.parse(row.placement);
    }
    const value = record(row,goods);
    const digest = version(value);
    return {id:row.id, name:value.name, kind:value.kind, visible:!!row.visible,
      digest, rev:hash([digest,row.visible,row.mode]),value};
  }
  function read(owner,id) {
    const item = one("SELECT * FROM goods WHERE owner=? AND id=?",owner,id);
    if (item) return describe(item,true);
    const entry = one("SELECT * FROM entries WHERE owner=? AND id=?",owner,id);
    if (entry) return describe(entry,false);
    const deleted = one("SELECT revision FROM sync_deleted WHERE owner=? AND id=?",owner,id);
    return {id,digest:"",rev:deleted?.revision ?? "",value:null};
  }
  function showRoom(user) {
    const value = room({...user,props:JSON.parse(user.props)});
    return {value,digest:version(value),public:!!user.public,xp:user.xp};
  }
  function manifest(user) {
    const rows = [];
    for (const table of ["goods","entries"]) {
      for (const row of db.prepare("SELECT * FROM "+table+" WHERE owner=?").iterate(user.id)) {
        const {value,...meta} = describe(row,table==="goods");
        rows.push(meta);
      }
    }
    for (const row of db.prepare("SELECT id,revision FROM sync_deleted WHERE owner=?").iterate(user.id))
      rows.push({id:row.id,digest:"",rev:row.revision});
    return {rows,room:showRoom(user),categories:custom(user.id),
      restore:one("SELECT marker FROM sync_restore_marker WHERE id=1")?.marker ?? ""};
  }
  function write(owner,id,before,v) {
    const wasGoods = before?.kind==="goods";
    const picked = wasGoods && one("SELECT id FROM users WHERE id=? AND pickId=?",owner,id);
    if (wasGoods) {
      if (locked(id)) fail(409,"거래 중이거나 뽑기판에 등록한 굿즈는 온라인에서 먼저 정리해 주세요.");
      closeProposals(id);
      run("UPDATE requests SET status='declined' WHERE item=? AND status='pending'",id);
    }
    if (before && (!v || wasGoods !== (v.kind==="goods"))) {
      run("DELETE FROM "+(wasGoods?"goods":"entries")+" WHERE owner=? AND id=?",owner,id);
    }
    if (v) {
      const args = [str(v.name,80,true),choice(v.category,[...categories,...custom(owner)]),
        str(v.series,80),v.price,validatedDate(v),str(v.note,2000)];
      if (!before && (one("SELECT id FROM goods WHERE id=?",id)||one("SELECT id FROM entries WHERE id=?",id)))
        fail(409,changed);
      if (v.kind==="goods") {
        if (typeof v.favorite!=="boolean") fail(400,"즐겨찾기를 확인해 주세요.");
        const bytes = v.photo===null && wasGoods && !before.photo ? null : photo(v.photo);
        args.push(choice(v.displaySize,displaySizes),+v.favorite,placement(v.placement),bytes,owner,id);
        if (wasGoods) run("UPDATE goods SET name=?,category=?,series=?,price=?,date=?,note=?,displaySize=?,favorite=?,placement=?,photo=?,visible=0,mode='keep' WHERE owner=? AND id=?",...args);
        else run("INSERT INTO goods(name,category,series,price,date,note,displaySize,favorite,placement,photo,owner,id,visible,mode) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,0,'keep')",...args);
        if (picked && v.favorite)
          run("UPDATE users SET pickId=? WHERE id=? AND pickId=''",id,owner);
      } else {
        args.push(choice(v.kind,["expense","income"]),owner,id);
        if (before && !wasGoods) run("UPDATE entries SET name=?,category=?,series=?,price=?,date=?,note=?,kind=? WHERE owner=? AND id=?",...args);
        else run("INSERT INTO entries(name,category,series,price,date,note,kind,owner,id) VALUES(?,?,?,?,?,?,?,?,?)",...args);
      }
    }
    recordScore(owner);
  }
  return async req => {
    const b = await body(req);
    const user = current(req);
    if (!user) fail(401,"온라인 계정에 로그인한 뒤 기기 보관함으로 돌아와 주세요.");
    const owner = user.id;
    if (b.action==="hello") return {owner,email:user.email};
    if (b.owner!==owner) fail(403,"로그인 계정이 바뀌었어요. 다시 확인해 주세요.");
    if (b.action==="status") return showRoom(user);
    if (b.action==="manifest") return manifest(user);
    let result;
    transaction(()=>{
      if (b.action==="categories") {
        if (!Array.isArray(b.names) || b.names.length>50) fail(400,"카테고리 목록을 확인해 주세요.");
        for (const name of b.names) {
          if (custom(owner).includes(name)) continue;
          let valid;
          try { valid=categoryName(name,custom(owner)); } catch(e) { fail(400,e.message); }
          run("INSERT INTO custom_categories(owner,name) VALUES(?,?)",owner,valid);
        }
        result = custom(owner);
        return;
      }
      if (b.action==="room") {
        if (b.base!==showRoom(user).digest || b.public!==!!user.public) fail(409,changed);
        const v = b.value;
        if (!v || !Number.isInteger(v.shelfRows)||v.shelfRows<2||v.shelfRows>30||!validProps(v.props))
          fail(400,"선반과 소품 배치를 확인해 주세요.");
        if (!canUseShelf(v.theme,user.xp)) fail(409,"온라인 레벨에서 사용할 수 있는 선반을 선택해 주세요.");
        const pick = str(v.pickId,36);
        if (pick && !one("SELECT id FROM goods WHERE owner=? AND id=? AND favorite=1",owner,pick))
          fail(409,"대표 최애의 즐겨찾기를 확인하고 다시 비교해 주세요.");
        run("UPDATE users SET pickId=?,shelfRows=?,decor=?,props=?,theme=? WHERE id=?",
          pick,v.shelfRows,choice(v.decor,roomDecor),JSON.stringify(v.props),v.theme,owner);
        result = showRoom(one("SELECT * FROM users WHERE id=?",owner));
        return;
      }
      if (typeof b.id!=="string"||!/^([a-f0-9-]{36})$/.test(b.id)) fail(400,"기록 번호를 확인해 주세요.");
      const row = read(owner,b.id);
      if (row.rev!==b.base) fail(409,changed);
      if (b.action==="read") result=row;
      else if (b.action==="write" && Object.hasOwn(b,"value")) {
        if (b.value!==null && (!b.value || typeof b.value!=="object")) fail(400,"기록을 확인해 주세요.");
        write(owner,b.id,row.value,b.value);
        const {value,...meta}=read(owner,b.id);
        result=meta;
      } else fail(400,"동기화 요청을 확인해 주세요.");
    });
    return result;
  };
}
