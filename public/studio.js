import { restOnShelf } from "./shelf.js";
function bitmap(w, h) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  return canvas.getContext("2d");
}

function studio(name, exit) {
  const dialog = document.createElement("dialog");
  dialog.className = "studio";
  dialog.setAttribute("aria-label", name);
  dialog.innerHTML = `<header><strong>${name}</strong><button>${exit}</button></header>
    <div class="studio-viewport"></div><footer><output role="status"></output>
    <div class="studio-tools"><button aria-label="축소">−</button><button>원래 크기</button><button aria-label="확대">＋</button></div>
    </footer>`;
  const viewport = dialog.querySelector(".studio-viewport");
  const status = dialog.querySelector("output");
  const footer = dialog.querySelector("footer");
  const close = () => dialog.close();
  dialog.querySelector("header button").onclick = close;
  document.body.append(dialog);
  dialog.showModal();
  window.addEventListener("hashchange", close);
  dialog.onclose = () => {
    window.removeEventListener("hashchange", close);
    dialog.remove();
  };
  return {dialog, viewport, status, footer, close};
}

function zoom({viewport, dialog}, canvas, brush) {
  const points = new Map();
  let x, y, scale, fit, drawing;
  const w = () => viewport.clientWidth, h = () => viewport.clientHeight;
  const clamp = (a, b, v) => Math.max(a, Math.min(b, v));
  function position(room, image, offset) {
    return room > image ? (room - image) / 2 : clamp(room - image, 0, offset);
  }
  function show() {
    x = position(w(), canvas.width * scale, x);
    y = position(h(), canvas.height * scale, y);
    canvas.style.transform = `translate(${x}px,${y}px) scale(${scale})`;
  }
  function reset() {
    scale = fit = Math.min(w() / canvas.width, h() / canvas.height);
    x = y = 0;
    show();
  }
  function magnify(factor, cx = w()/2, cy = h()/2, dx = 0, dy = 0) {
    const next = clamp(fit, fit * 10, scale * factor);
    x = cx + dx - (cx - x) * next / scale;
    y = cy + dy - (cy - y) * next / scale;
    scale = next;
    show();
  }
  const [minus, normal, plus] = dialog.querySelectorAll(".studio-tools button");
  minus.onclick = () => magnify(1 / 1.5);
  normal.onclick = reset;
  plus.onclick = () => magnify(1.5);
  viewport.append(canvas);
  reset();
  const observer = new ResizeObserver(reset);
  observer.observe(viewport);
  dialog.addEventListener("close", () => observer.disconnect());
  function point(e) {
    const r = viewport.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }
  const local = ([a,b]) => [(a-x)/scale, (b-y)/scale];
  viewport.onwheel = e => {
    e.preventDefault();
    magnify(e.deltaY > 0 ? .85 : 1.18, ...point(e));
  };
  viewport.onpointerdown = e => {
    if (e.button !== 0 || points.size >= 2) return;
    viewport.setPointerCapture(e.pointerId);
    const pos = point(e);
    points.set(e.pointerId, pos);
    if (points.size === 2) {
      if (drawing) brush.cancel();
      drawing = false;
    } else drawing = brush?.start(local(pos), scale);
  };
  viewport.onpointermove = e => {
    const from = points.get(e.pointerId);
    if (!from) return;
    const to = point(e);
    const dx = to[0]-from[0], dy = to[1]-from[1];
    if (points.size === 2) {
      const [a,b] = [...points].find(([id]) => id !== e.pointerId)[1];
      const distance = ([u,v]) => Math.max(1, Math.hypot(u-a,v-b));
      magnify(distance(to)/distance(from), (a+from[0])/2, (b+from[1])/2, dx/2, dy/2);
    } else if (drawing) brush.line(local(from), local(to));
    else { x += dx; y += dy; show(); }
    points.set(e.pointerId, to);
  };
  viewport.onlostpointercapture = e => {
    if (!points.delete(e.pointerId)) return;
    if (drawing) brush.end();
    drawing = false;
  };
  return () => {
    const left = Math.max(0, -x/scale), top = Math.max(0, -y/scale);
    const right = Math.min(canvas.width, (w()-x)/scale);
    const bottom = Math.min(canvas.height, (h()-y)/scale);
    const cropped = bitmap(Math.max(1, Math.round(right-left)), Math.max(1, Math.round(bottom-top)));
    cropped.drawImage(canvas, -left, -top);
    return cropped.canvas;
  };
}

export function editMask(source, current, apply) {
  const box = studio("배경 편집", "취소");
  const {footer, status} = box;
  status.textContent = "한 손가락으로 칠하고 두 손가락으로 확대·이동하세요.";
  footer.insertAdjacentHTML("beforeend", `<div class="studio-tools modes"><button>지우개</button><button>복원</button><button>이동</button><button>원본 비교</button></div>
    <label>브러시 크기<input type="range" min="4" max="110" value="34"></label>
    <div class="studio-tools history"><button>실행 취소</button><button>다시</button><button>초기화</button><button class="studio-primary">완료</button></div>`);
  const size = footer.querySelector("input");
  const modes = [...footer.querySelectorAll(".modes button")];
  const [undo, redo, reset, done] = footer.querySelectorAll(".history button");
  const {width:w, height:h} = source;
  const work = bitmap(w,h);
  const history = [current];
  let tool, cursor = 0, diameter;
  function repaint() {
    work.clearRect(0,0,w,h);
    work.drawImage(tool === 3 ? source : history[cursor], 0,0);
    undo.disabled = cursor === 0;
    redo.disabled = cursor === history.length - 1;
    done.disabled = tool === 3;
  }
  function select(i) {
    tool = i;
    modes.forEach((b,j) => b.setAttribute("aria-pressed", i === j));
    repaint();
  }
  modes.forEach((b,i) => b.onclick = () => select(i === 3 && tool === 3 ? 0 : i));
  select(0);
  function push(image) {
    history.splice(cursor+1, Infinity, image);
    if (history.length > 9) history.shift();
    cursor = history.length-1;
    repaint();
  }
  undo.onclick = () => { cursor--; select(tool === 3 ? 0 : tool); };
  redo.onclick = () => { cursor++; select(tool === 3 ? 0 : tool); };
  reset.onclick = () => { select(0); push(current); };
  done.onclick = () => {
    try {
      apply(history[cursor]);
      box.close();
    } catch {
      status.textContent = "남아 있는 이미지와 용량을 확인해 주세요.";
    }
  };
  function line([a,b], [c,d]) {
    work.save();
    work.lineWidth = diameter;
    work.lineCap = "round";
    work.globalCompositeOperation = tool === 0 ? "destination-out" : "source-over";
    if (tool === 1) work.strokeStyle = work.createPattern(source, "no-repeat");
    work.beginPath();
    work.moveTo(a,b);
    work.lineTo(c === a && d === b ? c + .05 : c, d);
    work.stroke();
    work.restore();
  }
  zoom(box, work.canvas, {
    start(p, scale) {
      if (tool > 1) return false;
      diameter = Number(size.value)/scale;
      line(p,p);
      return true;
    },
    line,
    end() {
      const copy = bitmap(w,h);
      copy.drawImage(work.canvas,0,0);
      push(copy.canvas);
    },
    cancel: repaint,
  });
}

function fill(ctx, image, x,y,w,h, contain=false, ax=.5, ay=.5, factor=1) {
  const scale = factor * (contain ? Math.min : Math.max)(w/image.naturalWidth,h/image.naturalHeight);
  const dw = image.naturalWidth*scale, dh = image.naturalHeight*scale;
  ctx.drawImage(image, x+(w-dw)*ax, y+(h-dh)*ay, dw, dh);
}

async function compose(stage) {
  const wall = stage.querySelector(".wall") || stage;
  const css = getComputedStyle(wall);
  const {width} = stage.getBoundingClientRect();
  if (!width) throw Error();
  const extra = Math.max(0, Math.min(28, (Number.parseInt(stage.dataset.rows, 10) || 2) - 2));
  const height = width / 1.6 * (1 + extra * .39);
  const scale = 1920 / Math.max(width, height);
  const ctx = bitmap(Math.round(width*scale), Math.round(height*scale));
  const bg = wall.querySelector(":scope > img");
  const art = [...stage.querySelectorAll(".ambience, .art img")];
  const backdrop = bg || new Image();
  if (!bg) {
    const src = css.backgroundImage.match(/^url\(["']?([^"')]+)/)?.[1];
    if (!src) throw Error();
    backdrop.src = src;
  }
  await Promise.all([backdrop,...art].map(img => img.decode()));
  if (!stage.isConnected) throw Error();
  ctx.scale(ctx.canvas.width / width, ctx.canvas.height / height);
  ctx.save();
  ctx.fillStyle = css.backgroundColor;
  ctx.fillRect(0,0,width,height);
  if (bg) {
    const style = getComputedStyle(bg);
    const [x,y] = style.objectPosition.split(" ").map(v => parseFloat(v)/100);
    ctx.globalAlpha = Number(style.opacity);
    fill(ctx,bg,0,0,width,height,false,x,y,parseFloat(bg.style.transform.slice(6)) || 1);
  } else {
    if (css.backgroundBlendMode === "luminosity") ctx.globalCompositeOperation = "luminosity";
    const {width: outputWidth, height: outputHeight} = ctx.canvas;
    const base = outputHeight / (1 + extra * .39);
    const {naturalWidth: sw, naturalHeight: sh} = backdrop;
    ctx.resetTransform();
    if (!extra) ctx.drawImage(backdrop,0,0,outputWidth,outputHeight);
    else {
      let top = Math.round(base * .88);
      ctx.drawImage(backdrop,0,0,sw,sh*.88,0,0,outputWidth,top);
      for (let i = 1; i <= extra; i++) {
        const bottom = Math.round(base * (.88 + i * .39));
        ctx.drawImage(backdrop,0,sh*.49,sw,sh*.39,0,top,outputWidth,bottom-top);
        top = bottom;
      }
      ctx.drawImage(backdrop,0,sh*.88,sw,sh*.12,0,top,outputWidth,outputHeight-top);
    }
  }
  ctx.restore();
  for (const img of art) {
    restOnShelf(img);
    const el = img.parentElement;
    const ratio = v=>parseFloat(v)/100;
    if(img.classList.contains("ambience")) {
      ctx.drawImage(img,0,height*ratio(img.style.top),width,height*ratio(img.style.height));
      continue;
    }
    const size = width*ratio(el.style.width);
    const x = width*ratio(el.style.left) + size*(ratio(img.style.left)-.5);
    const y = height*ratio(el.style.top) + size*(ratio(img.style.top)-.5);
    ctx.save();
    if(img === el.firstElementChild) {
      ctx.shadowColor = "#50223748";
      ctx.shadowOffsetX = scale;
      ctx.shadowOffsetY = 3*scale;
      ctx.shadowBlur = 4*scale;
    }
    fill(ctx,img,x,y,size*ratio(img.style.width),size*ratio(img.style.height),true);
    ctx.restore();
  }
  return ctx.canvas;
}

let port;
window.addEventListener("message", e => {
  if (e.data === "goods-diary-export" && e.ports.length === 1 && !e.source) {
    port?.close();
    port = e.ports[0];
  }
});

async function save(canvas) {
  if (navigator.userAgent.includes("GoodsDiaryAndroid/1")) {
    if (!port) throw Error("저장 기능을 준비하지 못했어요. 앱을 다시 열어 주세요.");
    const data = canvas.toDataURL("image/jpeg",.95);
    return new Promise((resolve,reject) => {
      const id = crypto.randomUUID();
      const channel = port;
      const timer = setTimeout(() => {
        channel.removeEventListener("message", response);
        reject(Error("저장 결과를 확인할 수 없어요. 사진 앱을 확인해 주세요."));
      }, 120000);
      function response({data}) {
        if (!data.startsWith(id+":")) return;
        clearTimeout(timer);
        channel.removeEventListener("message", response);
        if (data === id+":saved") resolve("전시룸 이미지를 저장했어요.");
        else reject(Error("저장이 취소되었거나 저장 공간이 부족해요."));
      }
      channel.addEventListener("message",response);
      channel.start();
      channel.postMessage(id+":"+data);
    });
  }
  const blob = await new Promise(resolve => canvas.toBlob(resolve,"image/jpeg",.95));
  if (!blob) throw Error();
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "goods-diary-"+Date.now()+".jpg";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href),30000);
  return "이미지 다운로드를 시작했어요.";
}

export async function viewRoom(stage) {
  const box = studio("내 전시룸", "닫기");
  const {dialog, footer, status} = box;
  status.textContent = "전시룸을 준비하고 있어요.";
  try {
    const full = await compose(stage);
    if (!dialog.open) return;
    status.textContent = "두 손가락으로 확대하거나 끌어서 이동하세요.";
    footer.insertAdjacentHTML("beforeend", '<div class="studio-tools save-room"><button>전체 저장</button><button class="studio-primary">현재 영역 저장</button></div>');
    const crop = zoom(box,full);
    const buttons = footer.querySelectorAll(".save-room button");
    buttons.forEach((button,index) => button.onclick = async () => {
      buttons.forEach(b => b.disabled = true);
      status.textContent = "이미지를 저장하고 있어요.";
      try {
        status.textContent = await save(index ? crop() : full);
      } catch (e) {
        status.textContent = e.message || "저장하지 못했어요. 다시 시도해 주세요.";
      } finally {
        buttons.forEach(b => b.disabled = false);
      }
    });
  } catch {
    status.textContent = "배경이나 굿즈를 불러오지 못했어요. 닫고 다시 시도해 주세요.";
  }
}
