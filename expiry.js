// Selector rápido de fecha de vencimiento: escribir MM/AA, atajos o tocar mes y año.
// Si no se elige día, se guarda el último día del mes (como en los envases).
import { ic } from "./icons.js";
import { openSheet, closeSheet } from "./ui.js";
import * as U from "./utils.js";

const MES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
const MES_L = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
const lastDay = (y, m) => new Date(y, m + 1, 0).getDate();
const pad = (n) => String(n).padStart(2, "0");

// Meses que un producto vencido todavía se puede vender (lo fija la app según el negocio).
let margen = 3;
export const setExpiryMargin = (m) => { margen = m; };
/** Explica qué pasa con una fecha: cuánto falta, o si ya venció, hasta cuándo se puede vender. */
function estadoFecha(iso) {
  const left = U.daysUntil(iso);
  if (left >= 0) return { cls: "", text: U.venceText(left) };
  const lim = margen ? U.addMonths(iso, margen) : iso;
  const dl = U.daysUntil(lim);
  if (dl >= 0) return { cls: "grace", text: dl === 0 ? "Vencido · hoy es el último día para venderlo" : `Vencido · se puede vender hasta el ${U.shortDay(lim)}` };
  return { cls: "bad", text: margen ? "Vencido hace más de " + (margen === 1 ? "1 mes" : margen + " meses") + " · ya no se vende" : "Ya vencido · no se vende" };
}

/** Texto corto para mostrar una fecha guardada. */
export function expiryLabel(iso) {
  if (!iso) return "Sin vencimiento";
  const d = U.parseDay(iso);
  const endOfMonth = d.getDate() === lastDay(d.getFullYear(), d.getMonth());
  return endOfMonth ? `${MES_L[d.getMonth()]} ${d.getFullYear()}` : `${d.getDate()} de ${MES_L[d.getMonth()].toLowerCase()} ${d.getFullYear()}`;
}

/** Abre el selector. Devuelve "AAAA-MM-DD", "" (sin vencimiento) o null (cancelado). */
export function pickExpiry(current = "") {
  return new Promise((resolve) => {
    const now = new Date();
    let y, m, d = null; // d = null → fin de mes
    if (current) {
      const c = U.parseDay(current);
      y = c.getFullYear(); m = c.getMonth();
      d = c.getDate() === lastDay(y, m) ? null : c.getDate();
    } else { y = now.getFullYear() + 1; m = now.getMonth(); }
    let result = null;
    const years = [];
    for (let i = -1; i <= 8; i++) years.push(now.getFullYear() + i);

    const iso = () => `${y}-${pad(m + 1)}-${pad(Math.min(d || lastDay(y, m), lastDay(y, m)))}`;

    openSheet({
      title: "Fecha de vencimiento",
      cls: "expiry",
      body: `
        <div class="exp-display"><b data-disp></b><small data-sub></small></div>
        <label class="field"><span>Escríbela rápido (mes/año)</span>
          <input data-mmyy inputmode="numeric" autocomplete="off" placeholder="Ej.: 05/27" maxlength="7">
        </label>
        <div class="exp-quick">${[[6, "6 meses"], [12, "1 año"], [18, "1 año y medio"], [24, "2 años"], [36, "3 años"]].map(([n, l]) => `<button type="button" class="chip" data-add="${n}">+ ${l}</button>`).join("")}</div>
        <div class="exp-years" data-years>${years.map((yy) => `<button type="button" class="chip" data-y="${yy}">${yy}</button>`).join("")}</div>
        <div class="exp-months">${MES.map((mm, i) => `<button type="button" data-m="${i}">${mm}</button>`).join("")}</div>
        <label class="field exp-day"><span>Día</span>
          <select data-day></select>
        </label>`,
      footer: `<div class="row gap"><button class="btn ghost grow" data-none>Sin vencimiento</button><button class="btn primary grow" data-ok>${ic("check")} Listo</button></div>`,
      mount(el) {
        const paint = () => {
          el.querySelector("[data-disp]").textContent = `${MES_L[m]} ${y}`;
          const left = U.daysUntil(iso()), est = estadoFecha(iso());
          const sub = el.querySelector("[data-sub]");
          sub.textContent = `Vence el ${pad(Math.min(d || lastDay(y, m), lastDay(y, m)))}/${pad(m + 1)}/${y} · ${left < 0 ? est.text.replace(/^Vencido · /, "vencido · ") : U.venceText(left).replace("Vence ", "").replace(/^en /, "faltan ")}`;
          sub.classList.toggle("red", est.cls === "bad");
          sub.classList.toggle("coral", est.cls === "grace");
          el.querySelectorAll("[data-y]").forEach((b) => b.classList.toggle("on", +b.dataset.y === y));
          el.querySelectorAll("[data-m]").forEach((b) => b.classList.toggle("on", +b.dataset.m === m));
          const sel = el.querySelector("[data-day]");
          const ld = lastDay(y, m);
          sel.innerHTML = `<option value="">Fin de mes (${ld})</option>` + Array.from({ length: ld }, (_, i) => `<option value="${i + 1}" ${d === i + 1 ? "selected" : ""}>${i + 1}</option>`).join("");
          if (d && d > ld) d = null;
          el.querySelector(`[data-y="${y}"]`)?.scrollIntoView({ inline: "center", block: "nearest" });
        };
        el.querySelector(".sheet-body").addEventListener("click", (e) => {
          const b = e.target.closest("[data-y],[data-m],[data-add]");
          if (!b) return;
          if (b.dataset.y) y = +b.dataset.y;
          if (b.dataset.m) m = +b.dataset.m;
          if (b.dataset.add) {
            const t = new Date(now.getFullYear(), now.getMonth() + +b.dataset.add, 1);
            y = t.getFullYear(); m = t.getMonth(); d = null;
          }
          paint();
        });
        el.querySelector("[data-day]").onchange = (e) => { d = e.target.value ? +e.target.value : null; paint(); };
        const mmyy = el.querySelector("[data-mmyy]");
        mmyy.addEventListener("input", () => {
          let v = mmyy.value.replace(/\D/g, "").slice(0, 6);
          if (v.length >= 3) mmyy.value = v.slice(0, 2) + "/" + v.slice(2);
          else mmyy.value = v;
          const mm = +v.slice(0, 2);
          if (v.length === 4 || v.length === 6) {
            const yy = v.length === 4 ? 2000 + +v.slice(2) : +v.slice(2);
            if (mm >= 1 && mm <= 12 && yy >= 2000 && yy < 2100) {
              m = mm - 1; y = yy; d = null;
              if (!years.includes(y)) {
                el.querySelector("[data-years]").insertAdjacentHTML("beforeend", `<button type="button" class="chip" data-y="${y}">${y}</button>`);
                years.push(y);
              }
              paint();
              mmyy.classList.remove("bad");
            } else mmyy.classList.add("bad");
          }
        });
        mmyy.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); el.querySelector("[data-ok]").click(); } });
        el.querySelector("[data-ok]").onclick = () => { result = iso(); closeSheet(); };
        el.querySelector("[data-none]").onclick = () => { result = ""; closeSheet(); };
        paint();
      },
      onClose: () => resolve(result),
    });
  });
}

/** Conecta un botón de fecha + un input oculto dentro de un formulario. */
export function bindExpiryField(btn, input, onChange) {
  const paint = () => {
    const v = input.value;
    const left = v ? U.daysUntil(v) : null;
    btn.querySelector("[data-exptext]").textContent = expiryLabel(v);
    const est = v ? estadoFecha(v) : null;
    btn.querySelector("[data-expsub]").textContent = v ? est.text : "Toca para elegir";
    btn.classList.toggle("empty", !v);
    btn.classList.toggle("bad", est?.cls === "bad");
    btn.classList.toggle("grace", est?.cls === "grace");
  };
  btn.onclick = async () => {
    const r = await pickExpiry(input.value);
    if (r === null) return;
    input.value = r;
    paint();
    onChange?.(r);
  };
  paint();
}
export const expiryFieldHtml = (name, value = "", label = "Vence") => `
  <div class="field"><span>${label}</span>
    <button type="button" class="date-btn" data-expbtn="${name}">${ic("calendar")}<span><b data-exptext></b><small data-expsub></small></span>${ic("chev", "chev")}</button>
    <input type="hidden" name="${name}" value="${U.esc(value)}">
  </div>`;
