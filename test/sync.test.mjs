import {test} from "node:test";
import assert from "node:assert/strict";
import {spawn,spawnSync} from "node:child_process";
import {once} from "node:events";
import {mkdtemp,readFile,rm,writeFile} from "node:fs/promises";
import {DatabaseSync} from "node:sqlite";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {randomUUID} from "node:crypto";

function copy(action,from,to,success=true) {
  const r=spawnSync(process.execPath,["scripts/backup.mjs",action,from,to],{encoding:"utf8"});
  assert.equal(r.status,success?0:1,r.stderr);
}

test("개인 동기화 계정·수정 충돌·전환·삭제와 WAL 백업 복구",async t=>{
  const dir=await mkdtemp(join(tmpdir(),"goods-sync-"));
  let server,base;
  async function start(data) {
    server=spawn(process.execPath,["server.mjs"],{
      env:{...process.env,DATA_DIR:data,PORT:"0",HOST:"127.0.0.1",NODE_ENV:"test",GOODS_REQUIRE_VERIFICATION:"0",GOODS_MAIL_URL:"",GOODS_MAIL_TOKEN:""},
      stdio:["ignore","pipe","inherit"]
    });
    const [line]=await once(server.stdout,"data");
    base="http://127.0.0.1:"+String(line).trim().split(" ").at(-1)+"/api/";
  }
  async function stop() {
    if (server?.exitCode===null && server.signalCode===null) {
      const done=once(server,"exit");
      server.kill();
      await done;
    }
  }
  t.after(async()=>{await stop();await rm(dir,{recursive:true,force:true});});
  await start(dir);
  async function post(route,body,cookie="",status=200) {
    const res=await fetch(base+route,{method:"POST",headers:{"Content-Type":"application/json",Cookie:cookie},body:JSON.stringify(body)});
    const data=await res.json();
    assert.equal(res.status,status,JSON.stringify(data).slice(0,150));
    return ["register","login"].includes(route)?res.headers.get("set-cookie").split(";")[0]:data;
  }
  const register=name=>post("register",{name,email:name+"@example.test",password:"personal-test"});
  let a=await register("diaryA");
  const b=await register("diaryB");
  const {owner}=await post("sync",{action:"hello"},a);
  const call=(action,body={},status=200,cookie=a)=>post("sync",{action,owner,...body},cookie,status);
  const id=randomUUID();
  const entry={kind:"expense",name:"기록",series:"",category:"피규어",note:"메모",date:"2026-03-01",price:300};
  const first=await call("write",{id,value:entry,base:""});
  await call("read",{id,base:first.rev},403,b);
  const photo="data:image/jpeg;base64,"+(await readFile("public/assets/bear.jpg")).toString("base64");
  const value={...entry,kind:"goods",photo,favorite:true,displaySize:"small",placement:{x:30,y:40,size:20},visible:true};
  const updated=await call("write",{id,value,base:first.rev});
  assert.equal(updated.visible,false);
  await call("write",{id,base:first.rev,value:null},409);
  const view=await call("manifest");
  assert.equal(view.rows.length,1);
  assert.equal(view.room.xp,30);
  await call("room",{value:{...view.room.value,pickId:id},public:false,base:view.room.digest});
  const path=join(dir,"goods.sqlite"),snap=join(dir,"snap.sqlite"),out=join(dir,"new","goods.sqlite");
  copy("backup",path,snap);
  copy("backup",path,snap,false);
  copy("restore",snap,path,false);
  const removed=await call("write",{id,value:null,base:updated.rev});
  assert.ok(removed.rev && !removed.digest);
  assert.equal((await call("manifest")).room.value.pickId,"");
  await call("write",{id,value,base:updated.rev},409);
  await stop();
  copy("restore",snap,out);
  await start(join(dir,"new"));
  await call("manifest",{},401);
  a=await post("login",{email:"diaryA@example.test",password:"personal-test"});
  assert.equal((await call("read",{id,base:updated.rev})).value.photo,photo);
  const restored=await call("manifest");
  assert.equal(restored.room.value.pickId,id);
  assert.notEqual(restored.restore,view.restore);
  await post("logout",{},a);
  await call("manifest",{},401);
  await writeFile(join(dir,"bad.sqlite"),"invalid");
  copy("restore",join(dir,"bad.sqlite"),join(dir,"scratch.sqlite"),false);
  const db=new DatabaseSync(snap);
  db.exec("PRAGMA foreign_keys=OFF; UPDATE goods SET owner='missing'");
  db.close();
  copy("restore",snap,join(dir,"scratch.sqlite"),false);
});
