import { DatabaseSync, backup } from "node:sqlite";
import { mkdir, mkdtemp, copyFile, constants, lstat, rm, chmod } from "node:fs/promises";
import { resolve, dirname, join } from "node:path";

async function unused(file) {
  for (const suffix of ["","-wal","-shm","-journal"]) {
    try { await lstat(file+suffix); }
    catch (e) {
      if (e.code==="ENOENT") continue;
      throw e;
    }
    throw Error("이미 사용 중인 대상입니다. 새 파일 경로를 지정하세요.");
  }
}

function verify(db) {
  const result=db.prepare("PRAGMA integrity_check").all();
  if (result.length!==1 || result[0].integrity_check!=="ok")
    throw Error("SQLite 무결성 검사 실패");
  if (db.prepare("PRAGMA foreign_key_check").get())
    throw Error("외래 키 검사 실패");
  for (const table of ["users","goods","entries"]) {
    if (!db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name=?").get(table))
      throw Error("굿즈 다이어리 데이터베이스를 확인하세요.");
  }
}

async function copy(source,target,restore) {
  const input=new DatabaseSync(source,{readOnly:true});
  try {
    await unused(target);
    await mkdir(dirname(target),{recursive:true});
    const dir=await mkdtemp(join(dirname(target),".goods-"));
    try {
      const temp=join(dir,"snapshot.sqlite");
      await backup(input,temp);
      await chmod(temp,0o600);
      const check=new DatabaseSync(temp);
      try {
        check.exec("PRAGMA journal_mode=DELETE");
        verify(check);
        if (restore) {
          check.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE; DELETE FROM sessions");
          check.exec("CREATE TABLE IF NOT EXISTS sync_restore_marker(id INTEGER PRIMARY KEY,marker TEXT); INSERT OR REPLACE INTO sync_restore_marker VALUES(1,hex(randomblob(16)))");
          if (check.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='email_checks'").get())
            check.exec("DELETE FROM email_checks");
          check.exec("COMMIT");
          verify(check);
        }
      } finally { check.close(); }
      await unused(target);
      await copyFile(temp,target,constants.COPYFILE_EXCL);
    } finally { await rm(dir,{recursive:true,force:true}); }
  } finally { input.close(); }
}

try {
  const [action,from,to,...extra]=process.argv.slice(2);
  if (!["backup","restore"].includes(action)||!from||!to||extra.length)
    throw Error("node scripts/backup.mjs backup|restore <원본.sqlite> <새경로.sqlite>");
  await copy(resolve(from),resolve(to),action==="restore");
  console.log(action==="backup"?"백업 완료":"복원 완료",resolve(to));
} catch (error) {
  console.error(error.message);
  process.exitCode=1;
}
