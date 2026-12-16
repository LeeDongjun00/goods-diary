import { editMask } from "./studio.js";
// Keep a warm session between registrations. Release model memory when idle.
let worker,
  idle,
  current,
  serial = 0;
function dispose() {
  clearTimeout(idle);
  worker?.terminate();
  worker = null;
  if (current) {
    clearTimeout(current.timer);
    current.reject(new Error("cutout unavailable"));
    current = null;
  }
}
export function prepareCutout() {
  if (!worker) {
    try {
      worker = new Worker("/cutout/worker.js", { type: "module" });
      worker.onerror = (e) => {
        console.warn("Cutout worker", e.message);
        dispose();
      };
      worker.onmessage = ({ data }) => {
        if (data.error) console.warn("cutout inference", data.error);
        if (data.error && !data.id) return dispose();
        if (data.id !== current?.id) return;
        clearTimeout(current.timer);
        if (data.error) current.reject(new Error("no foreground"));
        else current.resolve(data.alpha);
        current = null;
      };
    } catch {
      return;
    }
  }
  clearTimeout(idle);
  idle = setTimeout(dispose, 90000);
}
function segment(pixels) {
  if (current) dispose();
  prepareCutout();
  return new Promise((resolve, reject) => {
    if (!worker) return reject(new Error("no worker"));
    const id = ++serial;
    current = { id, resolve, reject, timer: setTimeout(dispose, 16000) };
    worker.postMessage({ id, pixels }, [pixels.buffer]);
  });
}
function canvas(width, height) {
  const el = document.createElement("canvas");
  el.width = Math.max(1, Math.round(width));
  el.height = Math.max(1, Math.round(height));
  return el.getContext("2d", { willReadFrequently: true });
}
function encode(source, transparent) {
  let c = source;
  for (let attempt = 0; attempt < 4; attempt++) {
    const data = c.toDataURL(
      transparent ? "image/webp" : "image/jpeg",
      transparent ? 0.9 : 0.81,
    );
    if (
      data.length < 1450000 &&
      data.length > 32 &&
      (!transparent || data.startsWith("data:image/webp;"))
    )
      return data;
    const smaller = canvas(c.width * 0.78, c.height * 0.78);
    smaller.drawImage(c, 0, 0, smaller.canvas.width, smaller.canvas.height);
    c = smaller.canvas;
  }
  throw new Error("image too large");
}

async function foreground(source) {
  const side = 320;
  const input = canvas(side, side);
  input.drawImage(source, 0, 0, side, side);
  const alpha = await segment(input.getImageData(0, 0, side, side).data);
  const image = input.createImageData(side, side);
  let count = 0;
  for (let y = 0; y < side; y++)
    for (let x = 0; x < side; x++) {
      const i = y * side + x;
      image.data[i * 4 + 3] = alpha[i];
      if (alpha[i] > 35) {
        count++;
      }
    }
  if (count < side * side * 0.008 || count > side * side * 0.99)
    throw new Error("no subject");
  input.putImageData(image, 0, 0);
  const result = canvas(source.width, source.height);
  result.drawImage(source, 0, 0);
  result.globalCompositeOperation = "destination-in";
  result.imageSmoothingQuality = "high";
  result.drawImage(input.canvas, 0, 0, source.width, source.height);
  return result.canvas;
}

function cropped(source) {
  const {width, height} = source;
  const pixels = source.getContext("2d").getImageData(0,0,width,height).data;
  let left=width, right=-1, top=height, bottom=-1;
  for (let y=0; y<height; y++) {
    for (let x=0; x<width; x++) {
      if (pixels[(y*width+x)*4+3] <= 35) continue;
      left=Math.min(left,x);
      right=Math.max(right,x);
      top=Math.min(top,y);
      bottom=Math.max(bottom,y);
    }
  }
  if (right < left) throw new Error("empty");
  const edge = Math.ceil(Math.max(right-left+1,bottom-top+1)*1.06);
  const out = canvas(edge,edge);
  out.drawImage(source, Math.round((edge-left-right-1)/2), Math.round((edge-top-bottom-1)/2));
  return encode(out.canvas,true);
}

function enableEditor(form) {
  const panel = form.querySelector(".photo-upload");
  if (panel.querySelector(".manual-photo")) return;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "text-btn manual-photo";
  button.textContent = "수동 편집";
  panel.querySelector(".photo-modes").after(button);
  button.onclick = () => {
    const photo = form.photoState;
    if (!photo || photo.busy) return;
    const mask = photo.mode === "cutout" ? photo.mask : photo.source;
    editMask(photo.source,mask,result => {
      photo.cutout = cropped(result);
      photo.mask = result;
      panel.querySelector(".photo-modes").hidden = false;
      setPhotoMode(form,"cutout");
      panel.querySelector(".photo-status").textContent = "보정한 사진을 선택했어요.";
    });
  };
}

export function setPhotoMode(form, mode) {
  const photo = form.photoState;
  if (!photo?.[mode]) return;
  photo.mode = mode;
  const img = form.querySelector("#photo-preview img");
  img.src = photo[mode];
  form
    .querySelector(".photo-upload")
    .classList.toggle("transparent", mode === "cutout" || photo.alpha);
  for (const btn of form.querySelectorAll("[data-act=photo-mode]"))
    btn.setAttribute("aria-pressed", btn.dataset.val === mode);
}
export async function readPhoto(form, file) {
  if (!file) return;
  const existing = typeof file === "string",
    src = existing ? file : URL.createObjectURL(file);
  const preview = form.querySelector("#photo-preview");
  const status = form.querySelector(".photo-status");
  const controls = form.querySelector(".photo-modes");
  const button = form.querySelector("button[type=submit]");
  const error = form.querySelector(".form-error");
  const panel = form.querySelector(".photo-upload");
  const state = { existing, mode: "cutout", busy: true };
  const previous = form.photoState;
  if (previous?.busy) return;
  form.photoState = state;
  const active = () => form.isConnected && form.photoState === state;
  button.disabled = true;
  panel.setAttribute("aria-busy", "true");
  status.textContent = "사진을 여는 중이에요.";
  error.textContent = "";
  try {
    const img = new Image();
    img.src = src;
    await img.decode();
    if (!active()) return;
    const ratio = Math.min(
      1,
      1200 / Math.max(img.naturalWidth, img.naturalHeight),
    );
    const ctx = canvas(img.naturalWidth * ratio, img.naturalHeight * ratio);
    ctx.drawImage(img, 0, 0, ctx.canvas.width, ctx.canvas.height);
    // Respect existing transparent images, including a pre-cut sticker from the gallery.
    const probe = canvas(96, 96);
    probe.drawImage(ctx.canvas, 0, 0, 96, 96);
    const pixels = probe.getImageData(0, 0, 96, 96).data;
    let clear = 0;
    for (let i = 3; i < pixels.length; i += 4) if (pixels[i] < 240) clear++;
    state.alpha = clear > 12;
    state.original = existing ? src : encode(ctx.canvas, state.alpha);
    state.source = ctx.canvas;
    enableEditor(form);
    preview.replaceChildren(new Image());
    preview.firstChild.alt = "굿즈 사진 미리보기";
    preview.firstChild.src = state.original;
    controls.hidden = true;
    panel.classList.add("has-picture");
    const existingButton = form.querySelector("[data-act=cut-existing]");
    if (existingButton) existingButton.hidden = true;
    panel.classList.toggle("transparent", state.alpha);
    if (state.alpha) {
      state.mode = "original";
      status.textContent = "사진의 투명한 배경을 유지했어요.";
      return;
    }
    status.textContent = "기기에서 배경을 지우고 있어요…";
    try {
      state.mask = await foreground(ctx.canvas);
      if (!active()) return;
      state.cutout = cropped(state.mask);
      if (!active()) return;
      controls.hidden = false;
      setPhotoMode(form, "cutout");
      status.textContent = "배경을 지웠어요. 저장할 사진을 골라 주세요.";
    } catch {
      if (!active()) return;
      state.mode = "original";
      status.textContent = "경계를 찾기 어려워 원본을 유지했어요.";
    }
  } catch {
    if (!active()) return;
    form.photoState = previous;
    error.textContent =
      "사진을 읽을 수 없어요. JPG, PNG 또는 WebP로 다시 선택해 주세요.";
    status.textContent = "다른 사진을 선택해 주세요.";
  } finally {
    if (!existing) URL.revokeObjectURL(src);
    if (active() || form.photoState === previous) {
      state.busy = false;
      button.disabled = false;
      panel.removeAttribute("aria-busy");
    }
  }
}
