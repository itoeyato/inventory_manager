// Avatares minimalistas: un círculo de color con la inicial o un emoji.
import { esc } from "./utils.js";

export const AV_COLORS = ["#0f766e", "#0284c7", "#4f46e5", "#7c3aed", "#db2777", "#e11d48", "#ea580c", "#ca8a04", "#16a34a", "#475569"];
export const AV_EMOJI = ["", "🐱", "🐶", "🦊", "🐼", "🐨", "🐯", "🦁", "🐸", "🐵", "🐧", "🐰", "🦄", "🐙", "🌵", "🌻", "⭐", "☕", "💊", "😎"];

const hash = (s) => [...String(s || "?")].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
export const defaultAvatar = (seed) => ({ c: AV_COLORS[hash(seed) % AV_COLORS.length], e: "" });
export const initials = (name) => {
  const w = String(name || "?").trim().split(/\s+/).filter(Boolean);
  return ((w[0]?.[0] || "?") + (w.length > 1 ? w[w.length - 1][0] : "")).toUpperCase();
};

/** perfil: { nombre, avatar: { c, e } } · size: "", "xs", "sm", "lg", "xl" */
export function avatarHtml(perfil, size = "") {
  const a = perfil?.avatar?.c ? perfil.avatar : defaultAvatar(perfil?.nombre);
  return `<span class="av ${size}" style="--av:${esc(a.c)}" aria-hidden="true">${a.e ? `<i>${esc(a.e)}</i>` : esc(initials(perfil?.nombre))}</span>`;
}

export function avatarPickerHtml(av, nombre) {
  return `<div class="av-picker">
    <div class="av-preview" data-avprev>${avatarHtml({ nombre, avatar: av }, "xl")}</div>
    <div class="av-emojis">${AV_EMOJI.map((e) => `<button type="button" class="av-opt ${e === (av.e || "") ? "on" : ""}" data-ave="${e}" aria-label="${e ? "Emoji " + e : "Inicial"}">${e || `<b data-avini>${esc(initials(nombre))}</b>`}</button>`).join("")}</div>
    <div class="av-colors">${AV_COLORS.map((c) => `<button type="button" class="av-col ${c === av.c ? "on" : ""}" data-avc="${c}" style="--av:${c}" aria-label="Color"></button>`).join("")}</div>
  </div>`;
}

/** Conecta el selector. state = { c, e }. getName() devuelve el nombre actual. */
export function bindAvatarPicker(root, state, getName) {
  const paint = () => {
    root.querySelector("[data-avprev]").innerHTML = avatarHtml({ nombre: getName(), avatar: state }, "xl");
    root.querySelectorAll("[data-ave]").forEach((b) => b.classList.toggle("on", b.dataset.ave === (state.e || "")));
    root.querySelectorAll("[data-avc]").forEach((b) => b.classList.toggle("on", b.dataset.avc === state.c));
    const ini = root.querySelector("[data-avini]");
    if (ini) ini.textContent = initials(getName());
    root.querySelectorAll(".av-opt").forEach((b) => b.style.setProperty("--av", state.c));
  };
  root.addEventListener("click", (e) => {
    const b = e.target.closest("[data-ave],[data-avc]");
    if (!b || !root.contains(b)) return;
    if (b.dataset.ave !== undefined) state.e = b.dataset.ave;
    if (b.dataset.avc) state.c = b.dataset.avc;
    paint();
  });
  paint();
  return paint;
}
