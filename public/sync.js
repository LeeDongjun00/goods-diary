import {personalStorage} from "./device.js";
import {room,record} from "./sync-record.js";
import {categories} from "./catalog.js";
import {score} from "./progress.js";

const bytes = new TextEncoder();
async function digest(value) {
  if (!value) return "";
  const buffer = await crypto.subtle.digest("SHA-256",bytes.encode(JSON.stringify(value)));
  return [...new Uint8Array(buffer)].map(b=>b.toString(16).padStart(2,"0")).join("");
}

function nativeRequest(body) {
  return new Promise((resolve,reject)=>{
    const bridge = window.GoodsDiarySync;
    if (!bridge) return reject(Error("앱을 업데이트하고 다시 시도해 주세요."));
    const id = crypto.randomUUID();
    const timer = setTimeout(()=>reject(Error("응답이 늦어지고 있어요. 다시 비교해 주세요.")),45000);
    bridge.onmessage = event=>{
      try {
        const reply = JSON.parse(event.data);
        if (reply.id!==id) return;
        clearTimeout(timer);
        resolve({status:reply.status,data:JSON.parse(reply.body)});
      } catch { reject(Error("온라인 응답을 확인할 수 없어요.")); }
    };
    bridge.postMessage(JSON.stringify({id,body}));
  });
}

async function request(input) {
  if (localStorage.getItem("goods-sample")==="on") throw Error("샘플은 전송할 수 없어요.");
  const body = JSON.stringify(input);
  let result;
  if (location.origin==="https://appassets.androidplatform.net") result=await nativeRequest(body);
  else {
    const response = await fetch("/api/sync",{method:"POST",headers:{"Content-Type":"application/json"},
      body,redirect:"error",signal:AbortSignal.timeout(45000)});
    result={status:response.status,data:await response.json()};
  }
  if (result.status!==200) throw Object.assign(Error(result.data?.error || "서버 연결을 확인해 주세요."),{status:result.status});
  return result.data;
}

export function direction(base,local,remote) {
  if (local===remote) return "equal";
  if (local===base) return "pull";
  if (remote===base) return "push";
  return "conflict";
}

export async function compare(owner) {
  const local=await personalStorage();
  if (local.sync && local.sync.owner!==owner)
    throw Error("이 기기 보관함은 다른 계정과 연결되어 있어요. 처음 연결한 계정으로 로그인해 주세요.");
  const send = (action,data)=>request({action,owner,...data});
  const remote=await send("manifest");
  const sync=local.sync ?? {owner,links:[]};
  const restored=!!local.sync && (sync.restore ?? "")!==remote.restore;
  const links=new Map(sync.links.map(link=>[link.id,link]));
  const incoming=new Map(sync.links.map(link=>[link.server,link.id]));
  const items=new Map();
  function link(id,server) {
    const row={id,server,base:""};
    sync.links.push(row);
    links.set(id,row);
    incoming.set(server,id);
  }
  for (const [list,goods] of [[local.goods,true],[local.entries,false]]) {
    for (const item of list) {
      if (!links.has(item.id)) link(item.id,crypto.randomUUID());
      items.set(item.id,{value:record(item,goods),created:item.created});
    }
  }
  const online=new Map();
  for (const row of remote.rows) {
    if (!incoming.has(row.id) && row.digest) link(crypto.randomUUID(),row.id);
    online.set(row.id,row);
  }
  const jobs=[];
  for (const ref of sync.links) {
    const item=items.get(ref.id);
    const data=item?.value ?? null;
    const left=await digest(data);
    const right=online.get(ref.server) ?? {rev:"",digest:""};
    let action=direction(ref.base,left,right.digest);
    if (restored && action!=="equal" && (ref.base || ref.deleted)) action="conflict";
    if (left && !right.rev && ref.base || ref.deleted && right.digest) action="conflict";
    if (ref.pending!==undefined && ref.pending===right.digest && action!=="equal") action="conflict";
    if (right.visible && action==="push") action="conflict";
    if (action==="equal") {
      ref.base=left;
      ref.name=data?.name ?? ref.name;
      ref.deleted=!left;
      delete ref.pending;
      continue;
    }
    jobs.push({ref,item,data,right,action,name:data?.name||right.name||ref.name,
      inspect:async()=> (await send("read",{id:ref.server,base:right.rev})).value});
  }
  const roomValue=room({...local,pickId:links.get(local.profile?.pickId)?.server ?? "",theme:local.profile?.theme});
  const localRoom=await digest(roomValue);
  const defaultRoom=await digest(room({}));
  const roomAction=direction(sync.room ?? defaultRoom,localRoom,remote.room.digest);
  const layout={action:roomAction,name:"전시룸과 대표 최애",data:roomValue,right:remote.room,isRoom:true};
  if (restored && roomAction!=="equal") layout.action="conflict";
  if (roomAction!=="equal") jobs.push(layout);
  else sync.room=localRoom;
  const names=[...new Set([...remote.categories,...(local.categories??[]).filter(n=>!categories.includes(n))])];
  async function save(fields={}) {
    local.revision=await personalStorage({revision:local.revision,sync,...fields});
  }
  async function apply(progress=()=>{}) {
    if (jobs.some(job=>!["push","pull"].includes(job.action))) throw Error("충돌한 기록마다 남길 쪽을 선택해 주세요.");
    const check=await request({action:"hello"});
    if (check.owner!==owner) throw Error("로그인 계정이 바뀌었어요. 다시 확인해 주세요.");
    for (const job of jobs) {
      if (!job.isRoom && job.action==="push") job.ref.pending=await digest(job.data);
    }
    await save();
    const merged=names.length===remote.categories.length ? names : await send("categories",{names});
    await save({categories:merged});
    let done=0;
    for (const job of jobs) {
      progress(++done,jobs.length);
      const {ref,item,data,right,action}=job;
      if (job.isRoom) continue;
      const params={id:ref.server,base:right.rev};
      ref.name=job.name;
      delete ref.pending;
      if (action==="push") {
        const result=await send("write",{...params,value:data});
        ref.base=result.digest;
        ref.deleted=!result.digest;
        await save();
      } else {
        const {value}=await send("read",params);
        ref.base=right.digest;
        ref.deleted=!right.digest;
        await save({pull:{id:ref.id,value,created:item?.created??Date.now()}});
        if (value) items.set(ref.id,{value});
        else items.delete(ref.id);
      }
    }
    const fresh=await send("status");
    const fields={xp:Math.max(fresh.xp,score(local.goods.length,local.goods.filter(g=>g.placement).length))};
    if (layout.action==="push") {
      if (roomValue.pickId && !items.get(incoming.get(roomValue.pickId))?.value.favorite) roomValue.pickId="";
      if (fresh.digest!==await digest(roomValue)) {
        await send("room",{value:roomValue,base:remote.room.digest,public:remote.room.public});
      }
      sync.room=await digest(roomValue);
    } else if (layout.action==="pull") {
      if (fresh.digest!==remote.room.digest) throw Error("전시룸이 변경됐어요. 다시 비교해 주세요.");
      const pickId=incoming.get(fresh.value.pickId) ?? "";
      if (fresh.value.pickId&&!items.get(pickId)?.value.favorite) throw Error("대표 최애가 변경됐어요. 다시 비교해 주세요.");
      fields.room={...fresh.value,pickId};
      sync.room=fresh.digest;
    }
    sync.restore=remote.restore;
    await save(fields);
  }
  return {jobs,apply,first:!local.sync,restored};
}

function node(parent,tag,text,className="") {
  const el=document.createElement(tag);
  el.className=className;
  el.textContent=text;
  parent.append(el);
  return el;
}

function summary(parent,side,value) {
  node(parent,"strong",side);
  if (!value) return node(parent,"small","삭제됨");
  if (value.shelfRows) {
    node(parent,"small",value.shelfRows+"단 · "+value.decor+" · "+value.theme+" · 소품 "+value.props.length+"개");
    return;
  }
  node(parent,"small",[value.name,value.series,value.category,value.date,
    value.price.toLocaleString()+"원",value.note,
    value.favorite?"최애":"",value.placement?"전시 중":""].filter(Boolean).join(" · "));
  if (value.photo) {
    const image=node(parent,"img","");
    image.alt=value.name;
    image.width=100;
    image.src=value.photo;
  }
}

function showChanges(container,jobs) {
  for (const job of jobs) {
    const row=node(container,"label","");
    const left=job.isRoom?"기기 전시룸":job.data?.name||"삭제됨";
    const right=job.isRoom?"온라인 전시룸":job.right.name||"삭제됨";
    const description=job.action==="push"?(job.data?"온라인에 저장":"온라인에서 삭제"):
      job.action==="pull"?(job.right.digest?"기기에 저장":"기기에서 삭제"):"양쪽 기록 확인 필요";
    node(row,"strong",job.name+" · "+description);
    if (job.isRoom && job.right.public)
      node(row,"small","공개 전시룸의 선반과 소품도 바뀔 수 있어요.");
    if (job.right.visible) node(row,"small","기기 쪽을 적용하면 공개가 해제되고 대기 중인 신청이 종료돼요.");
    if (job.action==="conflict") {
      const detail=node(row,"details","");
      node(detail,"summary","두 기록 비교하기");
      const preview=node(detail,"div","");
      preview.style.cssText="display:grid;gap:6px;padding:10px 0";
      detail.ontoggle=async()=>{
        if (!detail.open) return;
        preview.replaceChildren();
        summary(preview,"기기",job.data);
        try {
          const remote=job.isRoom?job.right.value:await job.inspect();
          summary(preview,"온라인",remote);
        } catch (e) { node(preview,"small",e.message); }
      };
      const select=node(row,"select","");
      for (const [value,label] of [["conflict","남길 기록 선택"],["push","기기 · "+left],["pull","온라인 · "+right]])
        select.add(new Option(label,value));
      select.onchange=()=>{job.action=select.value;};
    }
  }
}

export async function openSync(onlineHome) {
  if (document.getElementById("personal-sync")) return;
  const dialog=node(document.body,"dialog","");
  dialog.id="personal-sync";
  dialog.setAttribute("aria-label","개인 보관함 동기화");
  const head=node(dialog,"div","","modal-head");
  node(head,"h2","개인 보관함 동기화");
  const close=node(head,"button","닫기","btn text-btn");
  const body=node(dialog,"div","","modal-body");
  const content=node(body,"div","");
  content.style.cssText="display:grid;gap:16px;overflow-wrap:anywhere";
  const status=node(body,"p","계정을 확인하고 있어요.","form-error");
  status.setAttribute("role","status");
  let refresh=false;
  close.onclick=()=>dialog.close();
  dialog.oncancel=e=>{if (close.disabled) e.preventDefault();};
  dialog.onclose=()=>{
    dialog.remove();
    if (refresh) location.reload();
  };
  dialog.showModal();
  try {
    const local=await personalStorage();
    const {owner,email}=await request({action:"hello"});
    if (local.sync && local.sync.owner!==owner) throw Error("기존에 연결한 계정으로 로그인해 주세요.");
    const plan=await compare(owner);
    status.textContent="";
    node(content,"strong",email);
    if (plan.restored) node(content,"strong","서버 백업이 복원됐어요. 기기의 최신 기록과 비교하고 남길 쪽을 선택해 주세요.");
    node(content,"div",plan.first?
      "처음 동기화하면 이 기기 보관함은 위 계정에만 연결됩니다. 다른 계정과 공유할 수 없어요.":
      "마지막 동기화 뒤 바뀐 기록을 양쪽에 반영합니다.");
    node(content,"small","굿즈 사진·메모, 가계부, 대표 최애, 전시 배치와 추가 카테고리가 대상입니다. 새 굿즈는 비공개로 저장돼요. 샘플·체험 기록과 프로필 사진, 개인 배경 사진은 전송하지 않아요.");
    node(content,"strong","변경 사항 "+plan.jobs.length+"건");
    showChanges(content,plan.jobs);
    const submit=node(content,"button",plan.first?"이 계정에 연결하고 동기화":"변경 사항 적용","btn primary wide");
    submit.onclick=async()=>{
      if (plan.jobs.some(job=>job.action==="conflict")) {
        status.textContent="남길 기록을 모두 선택해 주세요.";
        return;
      }
      submit.disabled=close.disabled=true;
      refresh=true;
      try {
        await plan.apply((i,n)=>{status.textContent="동기화 중 "+i+" / "+n;});
        content.replaceChildren();
        node(content,"strong","동기화를 완료했어요.");
        status.textContent="";
        close.textContent="확인";
      } catch (e) {
        status.textContent=e.message+" 완료한 기록은 유지돼요. 닫은 뒤 다시 비교해 주세요.";
      } finally {
        close.disabled=false;
      }
    };
  } catch (e) {
    status.textContent=e.message;
    if (onlineHome) node(content,"a","온라인 계정 열기","btn primary wide").href=onlineHome;
  }
}
