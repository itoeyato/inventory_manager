// Presentaciones: el stock se guarda en la unidad más chica (tableta, cápsula,
// unidad…) y cada presentación (tira, caja, paquete…) equivale a N unidades.
import { num, qty } from "./utils.js";

/** "tira" → "tiras", "unidad" → "unidades", "tira x10" → "tiras x10". */
export function plural(word, n) {
  const w = String(word || "").trim();
  if (!w || Math.abs(num(n)) === 1) return w;
  if (/^medi[ao] /i.test(w)) return w.split(" ").map((x) => plural(x, 2)).join(" "); // media docena → medias docenas
  const i = w.indexOf(" ");
  const head = i < 0 ? w : w.slice(0, i), tail = i < 0 ? "" : w.slice(i);
  if (head.length <= 2 || /^(kg|gr|ml|lb|cc|mg|oz)$/i.test(head)) return w; // abreviaturas: 2 kg, 3 ml
  const last = head.slice(-1).toLowerCase();
  let p;
  if ("aeiouáéó".includes(last)) p = head + "s";
  else if (last === "z") p = head.slice(0, -1) + "ces";
  else if (last === "s" || last === "x") p = head;
  else if ("lrndj".includes(last)) p = head.replace(/ó(?=n$)/, "o").replace(/á(?=n$)/, "a") + "es";
  else p = head + "s"; // pack → packs, display → displays
  return p + tail;
}

export const baseUnit = (p) => String(p?.unidad || "").trim() || "unidad";

/** Lista de presentaciones con la unidad base primero (id ""). */
export function presList(p) {
  const base = { id: "", nombre: baseUnit(p), factor: 1, precio: num(p?.precio), codigo: p?.codigo || "" };
  const extra = (p?.presentaciones || [])
    .filter((x) => x && num(x.factor) > 1)
    .map((x) => ({ id: x.id, nombre: String(x.nombre || "").trim() || "paquete", factor: num(x.factor), precio: num(x.precio), codigo: x.codigo || "" }))
    .sort((a, b) => a.factor - b.factor);
  return [base, ...extra];
}
export const hasPres = (p) => presList(p).length > 1;
export const getPres = (p, presId) => { const l = presList(p); return l.find((x) => x.id === (presId || "")) || l[0]; };

/** "246 tabletas" */
export const unitsText = (p, n) => `${qty(n)} ${plural(baseUnit(p), n)}`;
/** "1 caja (100 tabletas)" o "3 tabletas" */
export function presQtyText(p, pres, n) {
  const t = `${qty(n)} ${plural(pres.nombre, n)}`;
  return pres.factor > 1 ? `${t} (${unitsText(p, n * pres.factor)})` : t;
}

/** "2 cajas · 4 tiras · 6 tabletas" */
export function breakdown(p, base) {
  const list = presList(p).slice().sort((a, b) => b.factor - a.factor);
  if (list.length === 1 || base <= 0) return unitsText(p, base);
  let rest = Math.round(base * 1000) / 1000;
  const parts = [];
  for (const x of list) {
    if (x.factor === 1) { if (rest > 0) parts.push(`${qty(rest)} ${plural(x.nombre, rest)}`); rest = 0; break; }
    const n = Math.floor(rest / x.factor + 1e-9);
    if (n > 0) { parts.push(`${n} ${plural(x.nombre, n)}`); rest = Math.round((rest - n * x.factor) * 1000) / 1000; }
  }
  return parts.join(" · ") || unitsText(p, 0);
}

/** Opciones <option> para elegir unidad/presentación. */
export const presOptions = (list, sel = "") =>
  list.map((x) => `<option value="${x.id}" ${x.id === sel ? "selected" : ""}>${x.factor > 1 ? `${x.nombre} (${qty(x.factor)})` : x.nombre}</option>`).join("");
