// Efectos de interfaz (solo con "Animaciones" encendidas en Más → Apariencia):
//  · Onda al tocar botones, tarjetas y filas.
//  · Pastilla que se desliza al cambiar de opción (selectores y barra inferior).
//  · Números que cuentan hasta su valor al entrar a una pantalla.
// Todo usa transform/opacity y crea muy pocos elementos, así que es liviano.

const on = () => document.documentElement.classList.contains("anim-on");

// ── Onda al tocar ──
const RIPPLE = "button, .btn, .pcard, .chip, .set, .stat, .res-main, .act-btn, label.switch, .mini, .lote-btn, .pick-btn, .date-btn";
document.addEventListener("pointerdown", (e) => {
  if (!on() || e.button > 0) return;
  const t = e.target.closest(RIPPLE);
  if (!t || t.disabled || t.closest(".tabbar")) return;
  const r = t.getBoundingClientRect();
  if (r.width < 24 || r.height < 20) return;
  const fixPos = getComputedStyle(t).position === "static";
  if (fixPos) t.style.position = "relative";
  // <x-rpl> (etiqueta propia) para no chocar con estilos de los span/b de cada botón; se quita al terminar.
  let wrap = t.querySelector(":scope > x-rpl");
  if (!wrap) { wrap = document.createElement("x-rpl"); t.append(wrap); }
  const d = Math.hypot(r.width, r.height) * 2;
  const s = document.createElement("i");
  s.style.cssText = `width:${d}px;height:${d}px;left:${e.clientX - r.left - d / 2}px;top:${e.clientY - r.top - d / 2}px`;
  wrap.append(s);
  setTimeout(() => {
    s.remove();
    if (!wrap.childElementCount) { wrap.remove(); if (fixPos) t.style.position = ""; }
  }, 650);
}, { passive: true });

// ── Pastilla que se desliza ──
// Al tocar una opción se recuerda dónde estaba la marcada; cuando la nueva aparece marcada,
// una pastilla viaja de la vieja a la nueva.
let memo = null;
const boxOf = (container, b) => (container.matches(".tabbar") ? b.querySelector(".ic") || b : b);
document.addEventListener("pointerdown", (e) => {
  if (!on()) return;
  const b = e.target.closest(".seg button, .tabbar > button:not(.tab-fab)");
  if (!b) return;
  const c = b.parentElement;
  const cur = c.querySelector(":scope > .on");
  if (!cur || cur === b) return;
  const key = c.matches(".tabbar") ? "tabbar" : c.dataset.seg || "";
  memo = { key, from: boxOf(c, cur).getBoundingClientRect(), t: Date.now() };
  watch();
}, { capture: true, passive: true });

function glide() {
  if (!memo || Date.now() - memo.t > 1500) { memo = null; unwatch(); return; }
  const c = memo.key === "tabbar" ? document.querySelector(".tabbar") : [...document.querySelectorAll(".seg")].find((s) => (s.dataset.seg || "") === memo.key && s.isConnected);
  const now = c?.querySelector(":scope > .on");
  if (!now) return;
  const to = boxOf(c, now).getBoundingClientRect();
  const from = memo.from;
  if (Math.abs(to.left - from.left) < 2) return; // todavía no cambió: esperar al siguiente cambio
  memo = null;
  unwatch();
  const cr = c.getBoundingClientRect();
  const g = document.createElement("span");
  g.className = "glider" + (c.matches(".tabbar") ? " tab" : "");
  g.style.cssText = `left:${to.left - cr.left + c.scrollLeft}px;top:${to.top - cr.top}px;width:${to.width}px;height:${to.height}px;transform:translateX(${from.left - to.left}px) scaleX(${from.width / to.width})`;
  c.classList.add("gliding");
  c.append(g);
  requestAnimationFrame(() => requestAnimationFrame(() => { g.style.transform = "none"; }));
  setTimeout(() => { c.classList.remove("gliding"); g.remove(); }, 380);
}
const mo = new MutationObserver(() => { if (memo) requestAnimationFrame(glide); });
let watching = false, watchT = 0;
function watch() {
  if (!watching) { mo.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["class"] }); watching = true; }
  clearTimeout(watchT);
  watchT = setTimeout(() => { memo = null; unwatch(); }, 1600);
}
function unwatch() { if (watching) { mo.disconnect(); watching = false; } }

// ── Números que cuentan ──
const fmt = (v, dec) => v.toLocaleString("de-DE", { minimumFractionDigits: dec, maximumFractionDigits: dec });
export function countUp(root) {
  if (!on()) return;
  root.querySelectorAll(".stat-txt b, .big-num, .kpi-row b").forEach((el) => {
    if (el.dataset.counted || el.children.length) return;
    const txt = el.textContent;
    const m = txt.match(/\d{1,3}(?:\.\d{3})*(?:,\d+)?|\d+(?:,\d+)?/);
    if (!m) return;
    const raw = m[0], dec = raw.includes(",") ? raw.split(",")[1].length : 0;
    const val = parseFloat(raw.replace(/\./g, "").replace(",", "."));
    if (!(val > 0) || val > 1e9) return;
    el.dataset.counted = "1";
    const pre = txt.slice(0, m.index), post = txt.slice(m.index + raw.length);
    const t0 = performance.now(), dur = 750;
    const step = (t) => {
      if (!el.isConnected) return;
      const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      el.textContent = pre + fmt(val * e, dec) + post;
      if (k < 1) requestAnimationFrame(step);
      else el.textContent = txt;
    };
    requestAnimationFrame(step);
  });
}
