export const moods = {
  plain: "기본",
  sunny: "오후 햇살",
  night: "별빛 전구",
  garden: "초록 덩굴",
};
export const props = {
  plant: "화분",
  lamp: "조명",
  books: "책",
  frame: "액자",
  clock: "벽시계",
};
export const sizes = { small: "소형", medium: "중형", large: "대형" };
export const variable = (c) => c === "인형" || c === "피규어";
export const shelfHeight = (rows) => 100 + (rows - 2) * 39;
export function scaleOf(g) {
  const index = { small: 0, medium: 1, large: 2 }[g.displaySize] ?? 1;
  if (Object.hasOwn(props, g.kind))
    return { plant: 13, lamp: 16, books: 12, frame: 13, clock: 10 }[g.kind];
  if (g.category === "인형") return [12, 17, 21][index];
  if (g.category === "피규어") return [9, 14, 19][index];
  const standard = {
    키링: 9,
    배지: 6,
    뱃지: 6,
    포토카드: 10,
    지류: 12,
    아크릴: 14,
    응원봉: 17,
    앨범: 15,
    패브릭: 16,
    가챠: 10,
  };
  return Object.hasOwn(standard, g.category) ? standard[g.category] : 12;
}
export const rowAt = (y, rows) =>
  Math.max(
    0,
    Math.min(rows - 1, Math.floor(((y * shelfHeight(rows)) / 100 - 12) / 39)),
  );
export function anchored(g, rows, x, row) {
  const size = scaleOf(g),
    margin = size / 2 + 3;
  row = Math.max(0, Math.min(rows - 1, row));
  const ceiling = row ? 53 + (row - 1) * 39 : 0;
  const center =
    g.category === "키링"
      ? ceiling + size * 1.6
      : g.kind === "clock"
        ? ceiling + 10
        : 49.6 + row * 39 - size * 0.8;
  return {
    x: Math.min(100 - margin, Math.max(margin, x)),
    y: (center * 100) / shelfHeight(rows),
    size,
  };
}
export function snap(g, rows) {
  return anchored(g, rows, g.placement.x, rowAt(g.placement.y, rows));
}
export function vacant(
  g,
  rows,
  others,
  preferred = 0,
  x = 50,
  onlyRow = false,
) {
  const occupied = others
    .filter((o) => o !== g && (o.placement || o.kind))
    .map((o) => (o.kind ? anchored(o, rows, o.x, o.row) : snap(o, rows)));
  for (let i = 0; i < (onlyRow ? 1 : rows); i++) {
    const row = (preferred + i) % rows;
    for (let offset = 0; offset <= 100; offset++)
      for (const sign of [1, -1]) {
        const p = anchored(g, rows, x + sign * offset, row);
        if (
          occupied.every(
            (a) =>
              Math.abs(p.x - a.x) >= (p.size + a.size) / 2 + 0.5 ||
              (Math.abs(p.y - a.y) * shelfHeight(rows)) / 100 >=
                (p.size + a.size) * 0.8 + 1,
          )
        )
          return p;
      }
  }
  return null;
}

const svg = (body, w = 100, h = 100) =>
  "data:image/svg+xml;charset=utf-8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="none" width="${w * 3}" height="${h * 3}" viewBox="0 0 ${w} ${h}">${body}</svg>`,
  );
const glaze =
  '<defs><linearGradient id="g"><stop stop-color="#956441"/><stop offset=".22" stop-color="#fff3ce"/><stop offset=".65" stop-color="#ebbc7b"/><stop offset="1" stop-color="#72513a"/></linearGradient></defs>';
const propArt = {
  plant: svg(
    glaze +
      `<path stroke="#435d36" stroke-width="2" fill="none" d="M46 80Q27 34 52 10M56 69Q56 42 80 32M49 75Q39 53 20 48"/>
  ${[
    [47, 19, 20],
    [32, 34, -56],
    [69, 36, 49],
    [20, 48, -65],
    [45, 49, 10],
    [76, 53, 60],
    [58, 54, 38],
  ]
    .map(
      ([x, y, a], i) =>
        `<g transform="translate(${x} ${y})rotate(${a})"><path d="M0 15Q-20 1 0-17Q17 2 0 15" fill="${["#4c794e", "#688e49", "#91ad6d"][i % 3]}"/><path d="M0 15V-10" stroke="#d2dd93"/></g>`,
    )
    .join("")}
  <path d="M24 62h52l-7 32q-18 8-38 0z" fill="url(#g)"/><ellipse cx="50" cy="63" rx="26" ry="5" fill="#6f452b"/><path d="M24 66Q50 73 76 66" stroke="#f9e6be" stroke-width="4" fill="none"/>`,
  ),
  lamp: svg(
    glaze +
      `<defs><radialGradient id="l"><stop stop-color="#fffaca"/><stop offset="1" stop-color="#ffb541" stop-opacity="0"/></radialGradient></defs><circle cx="50" cy="49" r="49" fill="url(#l)"/><path fill="url(#g)" d="M47 38h6v51l18 5v4H29v-4l18-5z"/><path fill="#d68947" d="M31 14Q50 9 69 14L83 52H17Z"/><path fill="#ffdc8a" d="M35 14H62L70 52H25Z"/><ellipse cx="50" cy="52" rx="33" ry="6" fill="#fff5b8"/><path d="M67 53v17" stroke="#925530"/><circle cx="67" cy="70" r="2" fill="#9b542b"/>`,
  ),
  books: svg(
    ["#387876", "#bd6047", "#f2c266", "#465278", "#835951"]
      .map(
        (c, i) =>
          `<g transform="translate(${8 + 16 * i} ${[24, 10, 19, 28, 12][i]})"><rect width="16" height="${[75, 89, 80, 71, 87][i]}" rx="2" fill="${c}"/><path d="M2 5h12M2 10h12M7 16v14m3-14v14" stroke="#fff3cc"/><path d="M2 0v60" stroke="#fff" opacity=".35"/></g>`,
      )
      .join(""),
  ),
  frame: svg(
    glaze +
      '<rect x="6" y="15" width="88" height="84" rx="3" fill="url(#g)"/><path fill="#fff9e9" d="M11 20h78v74H11z"/><path fill="#d4e6ee" d="M18 26h64v61H18z"/><circle cx="61" cy="43" r="11" fill="#ffbd6e"/><path fill="#7d9d89" d="M18 73l25-23 39 29v8H18"/><path fill="#476877" d="M18 85l64-29v31H18"/>',
  ),
  clock: svg(
    glaze +
      `<circle cx="50" cy="50" r="48" fill="url(#g)"/><circle cx="50" cy="50" r="42" fill="#fff5db"/>${Array.from({ length: 12 }, (_, i) => `<path d="M50 12v7" stroke="#694531" stroke-width="3" transform="rotate(${i * 30} 50 50)"/>`).join("")}<path d="M30 36L50 50 72 28" stroke="#443a35" stroke-width="4" fill="none" stroke-linecap="round"/><circle cx="50" cy="50" r="4" fill="#b85a32"/>`,
  ),
};
const ring = svg(
  glaze +
    '<path d="M40 2h20M50 2v9" stroke="#4d3b32" stroke-width="4" stroke-linecap="round"/><g fill="none" stroke="url(#g)" stroke-width="4"><circle cx="50" cy="24" r="15"/><rect x="46" y="36" width="8" height="18" rx="4"/></g>',
  100,
  56,
);
const lid = svg(
  '<defs><radialGradient id="c" cx=".36" cy=".24" r=".75"><stop stop-color="#fff8dd"/><stop offset=".65" stop-color="#ffbc7c"/><stop offset="1" stop-color="#d96148"/></radialGradient></defs><circle cx="50" cy="43" r="40" fill="url(#c)" stroke="#b24d39" stroke-width="2"/><circle cx="50" cy="43" r="36" fill="none" stroke="#ffe7ab" stroke-width="3"/><ellipse cx="50" cy="63" rx="46" ry="10" fill="#8f544093"/>',
);
const cup = svg(
  '<defs><linearGradient id="c"><stop stop-color="#8aceeb"/><stop offset=".21" stop-color="#fff" stop-opacity=".58"/><stop offset=".45" stop-color="#d8f5ff" stop-opacity=".21"/><stop offset=".85" stop-color="#7babc9" stop-opacity=".57"/><stop offset="1" stop-color="#fff"/></linearGradient></defs><path d="M4 62Q50 78 96 62Q90 100 50 99Q10 98 4 62" fill="url(#c)" stroke="#e7faff" stroke-width="2"/><path d="M7 68Q51 84 93 68M16 75l9 10" stroke="white" stroke-width="3" fill="none" stroke-linecap="round"/>',
);
function layer(src, x = 0, y = 0, w = 100, h = 100) {
  return `<img src="${src}" alt="" draggable="false" style="left:${x}%;top:${y}%;width:${w}%;height:${h}%">`;
}
export function layers(g, src) {
  if (Object.hasOwn(propArt, g.kind)) return layer(propArt[g.kind]);
  if (g.category === "가챠")
    return layer(lid) + layer(src, 18, 15, 64, 64) + layer(cup);
  if (g.category === "키링") return layer(src) + layer(ring, 0, -50, 100, 56);
  return layer(src).replace("<img ", '<img class="standing" ');
}
function atmosphere(mode) {
  if (mode === "sunny")
    return '<path fill="#ffdc78" opacity=".12" d="M0 0h1000v250H0z"/><path fill="#fffbe1" opacity=".25" d="M65 0h125l200 250H265zM211 0h62l200 250h-62z"/>';
  if (mode === "garden")
    return [0, 1]
      .map(
        (i) =>
          `<g transform="translate(${i * 1000},0) scale(${i ? -1 : 1},1)"><path d="M10 0Q60 90 183 0M18 0Q90 100 40 192" fill="none" stroke="#405733" stroke-width="4"/>${Array.from({ length: 17 }, (_, j) => `<ellipse cx="0" cy="0" rx="7" ry="14" fill="${["#355943", "#69904a", "#94b16b"][j % 3]}" transform="translate(${j < 9 ? 24 + j * 18 : 44 + 15 * Math.sin(j * 1.2)} ${j < 9 ? 13 + 33 * Math.sin(j * 0.39) : 35 + 19 * (j - 9)}) rotate(${j % 2 ? 52 : -40})"/>`).join("")}</g>`,
      )
      .join("");
  if (mode !== "night") return "";
  return `<defs><radialGradient id="a"><stop stop-color="#fff7ad"/><stop offset="1" stop-color="#ffad42" stop-opacity="0"/></radialGradient></defs><path fill="#20193f" opacity=".46" d="M0 0h1000v250H0z"/><path d="M0 0Q250 102 500 0Q750 102 1000 0" stroke="#503836" fill="none" stroke-width="3"/>${Array.from(
    { length: 18 },
    (_, i) => {
      let f = ((i % 9) + 0.5) / 9;
      return `<g transform="translate(${((i + 0.5) * 1000) / 18} ${204 * f * (1 - f)})"><circle cy="8" r="38" fill="url(#a)"/><circle cy="8" r="6" fill="#fffbd2"/></g>`;
    },
  ).join("")}`;
}
export function lighting(mode, rows) {
  const art = atmosphere(mode);
  if (!art) return "";
  const src = svg(art, 1000, 250);
  return Array.from({ length: rows }, (_, i) => {
    const start = i ? 53 + 39 * (i - 1) : 0;
    return `<img class="ambience" src="${src}" alt="" style="top:${(100 * start) / shelfHeight(rows)}%;height:${(100 * (i ? 35 : 49)) / shelfHeight(rows)}%">`;
  }).join("");
}
const motion = new WeakMap();
const reduced = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)");
export function swing(el, impulse = 2.8) {
  if (!el?.classList.contains("hanging") || reduced.matches) return;
  const current = motion.get(el);
  if (current) {
    current.velocity = Math.max(-5, Math.min(5, current.velocity + impulse));
    return;
  }
  const state = { angle: 0, velocity: impulse, time: performance.now() };
  motion.set(el, state);
  function tick(now) {
    const dt = Math.max(0, Math.min(0.035, (now - state.time) / 1000));
    state.time = now;
    state.velocity -= (55 * Math.sin(state.angle) + 2.45 * state.velocity) * dt;
    state.angle += state.velocity * dt;
    if (
      !el.isConnected ||
      document.hidden ||
      reduced.matches ||
      (Math.abs(state.angle) < 0.003 && Math.abs(state.velocity) < 0.025)
    ) {
      motion.delete(el);
      el.style.removeProperty("--swing");
      return;
    }
    el.style.setProperty("--swing", state.angle + "rad");
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}
let lastX,
  lastY,
  lastImpulse = 0;
function shake(e) {
  if (document.hidden || reduced.matches) return;
  const a = e.accelerationIncludingGravity;
  if (a?.x == null || a.y == null) return;
  const delta = screen.orientation?.angle % 180 ? a.y - lastY : a.x - lastX;
  lastX = a.x;
  lastY = a.y;
  if (!(Math.abs(delta) > 2.4) || e.timeStamp - lastImpulse < 140) return;
  lastImpulse = e.timeStamp;
  document
    .querySelectorAll("#stage .hanging")
    .forEach((el) =>
      swing(el, Math.sign(delta) * Math.min(4, Math.abs(delta) * 0.65)),
    );
}
export function trackMotion(active) {
  window.removeEventListener("devicemotion", shake);
  lastX = lastY = undefined;
  if (active && !reduced.matches)
    window.addEventListener("devicemotion", shake);
}

export function restOnShelf(img) {
  if (
    !img.classList.contains("standing") ||
    !img.naturalWidth ||
    img.dataset.aligned
  )
    return;
  const probe = document.createElement("canvas");
  probe.width = probe.height = 96;
  const ctx = probe.getContext("2d");
  const scale = 96 / Math.max(img.naturalWidth, img.naturalHeight);
  const w = scale * img.naturalWidth,
    h = scale * img.naturalHeight;
  ctx.drawImage(img, (96 - w) / 2, (96 - h) / 2, w, h);
  const pixels = ctx.getImageData(0, 0, 96, 96).data;
  for (let i = pixels.length - 1; i >= 0; i -= 4) {
    if (pixels[i] < 80) continue;
    img.style.top = ((95 - Math.floor(i / 384)) * 100) / 96 + "%";
    img.dataset.aligned = "true";
    return;
  }
}
