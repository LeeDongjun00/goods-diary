import test from "node:test";
import assert from "node:assert/strict";
import {once} from "node:events";
import {spawn} from "node:child_process";
import {request} from "node:http";
import {mkdtemp,rm} from "node:fs/promises";
import path from "node:path";
import {tmpdir} from "node:os";

const env = {
  ...process.env,NODE_ENV:"production",HOST:"127.0.0.1",PORT:"0",
  GOODS_MAIL_URL:"https://mail.example.test",GOODS_MAIL_FROM:"diary@example.test",
  GOODS_MAIL_TOKEN:"test",GOODS_REQUIRE_VERIFICATION:"0",COOKIE_SECURE:"0",
  GOODS_TRUSTED_PROXY:"127.0.0.1",GOODS_PUBLIC_ORIGIN:"https://diary.example.test",
};
async function start(t,override = {}) {
  const dir = await mkdtemp(path.join(tmpdir(),"goods-production-"));
  const child = spawn(process.execPath,["server.mjs"],{
    cwd:new URL("../",import.meta.url),env:{...env,...override,DATA_DIR:dir},
    stdio:["ignore","pipe","pipe"],
  });
  t.after(async () => {
    if (child.exitCode === null && !child.signalCode) {
      const stopped = once(child,"exit");
      child.kill();
      await stopped;
    }
    await rm(dir,{recursive:true,force:true});
  });
  let err = "";
  child.stderr.on("data",line => err += line);
  return Promise.race([
    once(child.stdout,"data").then(([line]) => ({port:Number(String(line).trim().split(" ").at(-1))})),
    once(child,"close").then(([code]) => ({code,err})),
  ]);
}
test("운영 메일·HTTPS·프록시 설정 누락 시 기동 차단", async t => {
  for (const override of [
    {GOODS_MAIL_URL:""},{GOODS_MAIL_URL:"http://127.0.0.1"},
    {GOODS_MAIL_TOKEN:""},{GOODS_MAIL_FROM:""},
    {GOODS_PUBLIC_ORIGIN:"http://diary.example.test"},{GOODS_TRUSTED_PROXY:"*"},
  ]) {
    const {code,err} = await start(t,override);
    assert.equal(code,1);
    assert.match(err,/GOODS_/);
  }
});

function call(port,extra = {},data) {
  const headers = {
    Host:"diary.example.test",Origin:env.GOODS_PUBLIC_ORIGIN,"X-Forwarded-Proto":"https",
    "X-Forwarded-For":"192.0.2.1","Content-Type":"application/json",...extra,
  };
  return new Promise((resolve,reject) => {
    const req = request({hostname:"127.0.0.1",port,headers,method:data?"POST":"GET",
      path:data?"/api/register":"/api/me"},res => {
      let body = "";
      res.on("data",chunk => body += chunk);
      res.on("end",() => resolve({status:res.statusCode,headers:res.headers,data:JSON.parse(body)}));
    });
    req.on("error",reject);
    req.end(JSON.stringify(data));
  });
}
test("지정 프록시와 HTTPS 출처만 허용하고 사용자별 호출 제한·Secure·인증을 강제", async t => {
  const {port} = await start(t);
  assert.ok(port);
  for (const headers of [
    {Host:"bad.example.test"},{Origin:"http://diary.example.test"},
    {"X-Forwarded-Proto":"http"},{"X-Forwarded-For":"192.0.2.3, 192.0.2.4"},
  ]) assert.equal((await call(port,headers)).status,403);
  const user = await call(port,{},{email:"a@example.test",name:"운영",password:"safe-test-password"});
  assert.equal(user.status,200);
  assert.equal(user.data.verificationRequired,true);
  assert.match(user.headers["set-cookie"][0],/; Secure/);
  for (let i=0;i<39;i++) assert.equal((await call(port,{},{})).status,400);
  assert.equal((await call(port,{},{})).status,429);
  assert.equal((await call(port,{"X-Forwarded-For":"192.0.2.2"},{})).status,400);
  const other = await start(t,{GOODS_TRUSTED_PROXY:"192.0.2.99"});
  assert.equal((await call(other.port)).status,403);
});
