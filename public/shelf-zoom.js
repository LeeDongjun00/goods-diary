const limit = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function shelfZoom(stage) {
  if (!stage || stage.classList.contains("editing")) return;
  const box = stage.parentElement;
  const tools = box.querySelector(".zoom-controls");
  let scale = 1,
    x = 0,
    y = 0,
    last = null,
    mouse = null,
    moved = false;
  function apply() {
    x = limit(x, box.clientWidth * (1 - scale), 0);
    y = limit(y, stage.offsetHeight * (1 - scale), 0);
    stage.style.transform = `translate(${x}px,${y}px) scale(${scale})`;
    tools.children[0].disabled = scale === 1;
    tools.children[1].textContent = Math.round(scale * 100) + "%";
    tools.children[2].disabled = scale === 4;
    box.classList.toggle("enlarged", scale > 1);
  }
  function zoom(factor, cx, cy, dx = 0, dy = 0) {
    const rect = box.getBoundingClientRect();
    const ax = cx - rect.left,
      ay = cy - rect.top;
    const next = limit(scale * factor, 1, 4);
    x = ax + dx - ((ax - x) * next) / scale;
    y = ay + dy - ((ay - y) * next) / scale;
    scale = next;
    apply();
  }
  tools.onclick = (e) => {
    const key = e.target.dataset.zoom;
    if (!key) return;
    const r = box.getBoundingClientRect();
    const mid = (Math.max(0, r.top) + Math.min(innerHeight, r.bottom)) / 2;
    zoom(
      key === "reset" ? 1 / scale : key === "in" ? 1.5 : 1 / 1.5,
      r.left + r.width / 2,
      mid,
    );
  };
  box.onwheel = (e) => {
    if (!e.ctrlKey && !e.altKey) return;
    e.preventDefault();
    zoom(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.clientX, e.clientY);
  };
  function touch(touches) {
    const [a, b = a] = touches;
    if (!a) return null;
    return {
      x: (a.clientX + b.clientX) / 2,
      y: (a.clientY + b.clientY) / 2,
      gap: Math.max(
        1,
        Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
      ),
      count: touches.length,
    };
  }
  stage.addEventListener(
    "touchstart",
    (e) => {
      last = touch(e.touches);
      moved = last.count > 1;
      if (moved) e.preventDefault();
    },
    { passive: false },
  );
  stage.addEventListener(
    "touchmove",
    (e) => {
      const point = touch(e.touches);
      if (!last || !point || (point.count === 1 && scale === 1)) return;
      if (point.count !== last.count) {
        last = point;
        return;
      }
      e.preventDefault();
      const dx = point.x - last.x,
        dy = point.y - last.y;
      if (!moved && Math.hypot(dx, dy) < 4) return;
      moved = true;
      const before = y;
      zoom(point.gap / last.gap, last.x, last.y, dx, dy);
      if (point.count === 1 && Math.abs(dy) > Math.abs(dx))
        window.scrollBy(0, y - before - dy);
      last = point;
    },
    { passive: false },
  );
  stage.ontouchend = (e) => {
    last = touch(e.touches);
  };
  stage.ontouchcancel = () => {
    last = null;
  };
  stage.onpointerdown = (e) => {
    if (e.pointerType === "touch") return;
    moved = false;
    if (scale > 1 && e.button === 0) mouse = { x: e.clientX, y: e.clientY };
  };
  stage.onpointermove = (e) => {
    if (!mouse || !e.buttons) return;
    const dx = e.clientX - mouse.x,
      dy = e.clientY - mouse.y;
    if (!moved && Math.hypot(dx, dy) < 4) return;
    moved = true;
    stage.setPointerCapture(e.pointerId);
    x += dx;
    y += dy;
    apply();
    mouse = { x: e.clientX, y: e.clientY };
  };
  stage.onpointercancel = stage.onpointerup = () => {
    mouse = null;
  };
  stage.ondragstart = () => false;
  stage.addEventListener(
    "click",
    (e) => {
      if (moved && e.detail !== 0) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
    true,
  );
  apply();
  const observer = new ResizeObserver(apply);
  observer.observe(box);
  return () => observer.disconnect();
}
