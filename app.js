// Inventario · Farmacia y tienda — aplicación principal.
import * as U from "./utils.js";
import { ic } from "./icons.js";
import { cloudEnabled, LocalStore, CloudStore, loadFirebase } from "./store.js";
import { scanBarcode, scanContinuous } from "./scanner.js";
import { generateCode, ean13Svg, toEan13, isOwnCode } from "./barcode.js";
import { plural, baseUnit, presList, hasPres, getPres, unitsText, presQtyText, breakdown, presOptions } from "./units.js";
import { pickExpiry, bindExpiryField, expiryFieldHtml, expiryLabel, setExpiryMargin } from "./expiry.js";
import { openSheet, closeSheet, refreshSheets, toast, confirmBox, promptBox, sheetCount } from "./ui.js";
import { layerCount, popLayers } from "./layers.js";
import { avatarHtml, avatarPickerHtml, bindAvatarPicker, defaultAvatar, initials } from "./avatar.js";
import { play as playSound, unlockAudio, soundOn, setSound } from "./sounds.js";
import { countUp } from "./fx.js";

const { esc, money, qty, num } = U;
const VERSION = "2.6.0";
// Colores de la app: [clave, nombre, muestra, barra del sistema (claro), barra del sistema (oscuro)]
const ACCENTS = [
  ["jade", "Jade", "#0e7c6b", "#0b5a51", "#0b1312"],
  ["oceano", "Océano", "#1d64d8", "#123f8f", "#0b0f17"],
  ["indigo", "Índigo", "#5145cd", "#2f2688", "#0e0d18"],
  ["ciruela", "Ciruela", "#b0306a", "#701543", "#140b10"],
  ["grafito", "Grafito", "#3a4757", "#1e2632", "#0d0f12"],
];
const curAccent = () => { const a = localStorage.getItem("inv-accent"); return ACCENTS.some(([k]) => k === a) ? a : "jade"; };
/** Clave para comparar códigos: "0750…" y "750…" (UPC/EAN) son el mismo producto. */
const codeKey = (c) => { const s = String(c || "").trim(); return /^\d+$/.test(s) ? s.replace(/^0+/, "") : s.toLowerCase(); };
/** Busca un código en todos los productos y sus presentaciones → { p, pres } */
// Índice de códigos (se arma en derive): buscar un código es instantáneo aunque haya miles de productos.
function findByCode(c, exceptId = null) {
  const k = codeKey(c);
  if (!k) return null;
  for (const hit of D.codes.get(k) || []) if (hit.p.id !== exceptId) return hit;
  return null;
}
const usedCodes = () => { const s = new Set(); for (const list of D.codes.values()) for (const x of list) s.add(x.pres.codigo); return s; };
const METODOS = [
  { id: "Efectivo", icon: "cash" },
  { id: "QR", icon: "qr" },
  { id: "Tarjeta", icon: "card" },
];

// ───────────────────────── Estado ─────────────────────────
const S = {
  store: null,
  mode: cloudEnabled ? "cloud" : "local",
  fb: null,
  user: { uid: "", email: "", name: "" },
  negocio: { id: null, nombre: "Mi negocio", diasAviso: 30, mesesMargen: 3, owner: null, members: [] },
  unsubNegocio: null,
  unsubPerfiles: null,
  perfiles: new Map(),
  pendingInvite: null,
  authBusy: false,
  view: "inicio",
  homePeriod: "hoy",
  salesPeriod: "semana",
  salesLimit: 60,
  q: "",
  filtro: "todos",
  adv: {},
  orden: ["nombre", "stock", "vence", "precio", "vendidos", "menos", "reciente"].includes(localStorage.getItem("inv-orden")) ? localStorage.getItem("inv-orden") : "vendidos",
  limit: 50,
};
let D = null; // datos calculados
const cart = { items: new Map(), metodo: "Efectivo", paga: "", nota: "", fecha: null };
let installEvt = null;

const $ = (s, el = document) => el.querySelector(s);
const app = () => document.getElementById("app");

// ── Pantalla de carga y precarga ──
// Al entrar se dibujan una vez (fuera de la vista, debajo de la pantalla de carga) todas las formas,
// degradados y efectos de la app, y se decodifican las fotos visibles. Así, al usarla, nada tiene que
// "prepararse" por primera vez y no hay tirones.
function hideSplash() {
  const sp = document.getElementById("splash");
  if (!sp || sp.classList.contains("out")) return;
  sp.classList.add("out");
  setTimeout(() => sp.remove(), 450);
}
const frames = (n = 1) => new Promise((r) => { const f = () => (--n <= 0 ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function warmUp() {
  if (!document.getElementById("splash")) return;
  const w = document.createElement("div");
  w.className = "warm";
  w.setAttribute("aria-hidden", "true");
  const tiers = ["top", "mid", "low", "zero", "new"];
  w.innerHTML = `
    <div class="plist">${tiers.map((t, k) => `<button class="pcard tier-${t}" style="--f:${90 - k * 18}%"><span class="pfill"></span><span class="thumb"></span><span class="pmain"><b class="pname">x</b><span class="badges"><span class="badge danger">x</span><span class="badge grace">x</span><span class="badge dead">x</span><span class="badge warn">x</span></span></span><span class="pside"><b class="price">x</b><small class="tier-tag">x</small></span></button>`).join("")}</div>
    <div class="stats">${["teal", "amber", "red", "green"].map((c) => `<button class="stat c-${c}"><span class="stat-ico ${c}"></span><span class="stat-txt"><b>1</b></span></button>`).join("")}</div>
    <section class="card"><p class="big-num">1</p><div class="bars" style="--n:3"><span class="bar cur"><i style="height:80%"></i></span></div><div class="meter"><i style="width:60%"></i></div></section>
    <section class="hero"><div class="hero-top">x</div></section>
    <div class="sheet-wrap open"><section class="sheet"><header class="sheet-head"><span class="grip"></span><h2>x</h2></header><div class="sheet-body sheet-in"><div class="sk-wrap"><div class="sk sk-sq"></div><div class="sk-card"><div class="sk" style="height:20px"></div></div></div>
      <div class="fgroup"><p class="fgroup-t">x</p><div class="field"><input></div></div><div class="secs"><details class="sec"><summary><span class="sec-ic c1"></span></summary></details></div><div class="exp-note grace"></div><div class="exp-note dead"></div></div></section></div>
    <div class="seg"><button class="on">x</button><span class="glider"></span></div><span class="chip on">x</span><button class="btn primary">x</button><button class="btn ghost">x</button>
    <x-rpl><i></i></x-rpl><div class="empty-ico"></div><div class="toast show ok"><span>x</span><i class="toast-bar"></i></div>`;
  document.body.append(w);
  await frames(2);
  // Fotos visibles ya decodificadas (las primeras de la pantalla actual).
  const imgs = [...document.querySelectorAll("#main img")].slice(0, 24).map((i) => (i.decode ? i.decode().catch(() => {}) : null));
  await Promise.race([Promise.all(imgs), wait(900)]);
  await frames(2);
  w.remove();
}

// ───────────────────────── Arranque ─────────────────────────
applyTheme();
boot();

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    // Aviso de versión nueva: aparece al detectarla, y vuelve a aparecer cada vez
    // que la app regresa a primer plano hasta que se toque "Actualizar".
    const offerUpdate = (w) => {
      if (!w || !navigator.serviceWorker.controller) return;
      toast("Hay una versión nueva de la app", {
        action: "Actualizar", ms: 30000,
        onAction: () => w.postMessage("skipWaiting"),
      });
    };
    navigator.serviceWorker.register("./sw.js").then((reg) => {
      if (reg.waiting) offerUpdate(reg.waiting);
      reg.addEventListener("updatefound", () => {
        const nw = reg.installing;
        nw?.addEventListener("statechange", () => {
          if (nw.state === "installed") offerUpdate(nw);
        });
      });
      document.addEventListener("visibilitychange", () => {
        if (document.hidden) return;
        if (reg.waiting) offerUpdate(reg.waiting);
        else reg.update().catch(() => {});
      });
    }).catch(() => {});
    let reloaded = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!reloaded) { reloaded = true; location.reload(); }
    });
  });
}
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installEvt = e; if (S.view === "mas") render(); });
// Mientras se escribe (teclado abierto) se pausan las animaciones de fondo: el teclado ya cuesta bastante.
let typingT = 0;
document.addEventListener("focusin", (e) => { if (e.target.matches("input:not([type=checkbox]):not([type=radio]), textarea, select")) { clearTimeout(typingT); document.documentElement.classList.add("typing"); } });
document.addEventListener("focusout", () => { clearTimeout(typingT); typingT = setTimeout(() => document.documentElement.classList.remove("typing"), 400); });

window.addEventListener("online", () => { S.store?.updateStatus?.(); setTimeout(() => migratePhotos(), 2000); });
window.addEventListener("offline", () => S.store?.updateStatus?.());

async function boot() {
  // Enlace de invitación: ?unirse=K7P2-QX9M
  const invParam = new URLSearchParams(location.search).get("unirse");
  if (invParam) {
    const c = parseInvite(invParam);
    if (c) sessionStorage.setItem("inv-invite", c);
    history.replaceState(null, "", location.pathname);
  }
  S.pendingInvite = sessionStorage.getItem("inv-invite") || null;
  if (!cloudEnabled) {
    S.mode = "local";
    S.user.name = localStorage.getItem("inv-user") || "";
    const lp = JSON.parse(localStorage.getItem("inv-perfil") || "null");
    S.perfiles = new Map([["", { nombre: S.user.name, avatar: lp?.avatar || defaultAvatar("local") }]]);
    Object.assign(S.negocio, JSON.parse(localStorage.getItem("inv-negocio") || "{}"));
    try {
      const st = new LocalStore();
      await st.init();
      startApp(st);
    } catch (e) {
      console.error(e);
      fatal("No se pudo abrir el almacenamiento del teléfono.", e.message);
    }
    return;
  }
  splash("Conectando…");
  try {
    S.fb = await loadFirebase();
  } catch (e) {
    console.error(e);
    return fatal("No se pudo conectar. Revisa tu internet y vuelve a intentarlo.", "", true);
  }
  const { A, auth } = S.fb;
  A.onAuthStateChanged(auth, async (u) => {
    if (S.authBusy) return; // la pantalla de registro/invitación sigue sola
    stopApp();
    if (!u) return S.pendingInvite ? renderJoin() : renderAuth();
    setUser(u);
    afterLogin();
  });
}

function splash(text) {
  app().innerHTML = `<div class="screen center"><div class="logo-badge">${ic("box")}</div><p class="muted">${esc(text)}</p></div>`;
}
function fatal(title, detail = "", retry = false) {
  hideSplash();
  app().innerHTML = `<div class="screen center">
    <div class="logo-badge danger">${ic("alert")}</div>
    <h2>${esc(title)}</h2>${detail ? `<p class="muted small">${esc(detail)}</p>` : ""}
    ${retry ? `<button class="btn primary" onclick="location.reload()">${ic("refresh")} Reintentar</button>` : ""}
  </div>`;
}
function stopApp() {
  S.store?.stop?.();
  S.store = null;
  S.unsubNegocio?.();
  S.unsubNegocio = null;
  S.unsubPerfiles?.();
  S.unsubPerfiles = null;
}

// ───────────────────────── Cuenta (modo compartido) ─────────────────────────
// Las personas invitadas entran con un usuario (sin correo). Por dentro, Firebase
// necesita un correo, así que se arma uno interno: usuario@USER_DOMAIN.
const USER_DOMAIN = "usuarios.inventario-app.com";
const toLoginEmail = (s) => { s = String(s || "").trim().toLowerCase().replace(/^@/, ""); return s.includes("@") ? s : `${s}@${USER_DOMAIN}`; };
const isUserEmail = (e) => String(e || "").endsWith("@" + USER_DOMAIN);
const userLabel = (email) => (isUserEmail(email) ? "@" + email.split("@")[0] : email || "");
const validUser = (u) => /^[a-z0-9][a-z0-9._-]{2,19}$/.test(u);

// Códigos de invitación: 8 letras/números fáciles de leer, p. ej. K7P2-QX9M.
const INV_ALPHA = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
function newInviteCode() {
  let s = "";
  for (const x of crypto.getRandomValues(new Uint32Array(8))) s += INV_ALPHA[x % INV_ALPHA.length];
  return s;
}
const fmtInvite = (c) => (c ? c.slice(0, 4) + "-" + c.slice(4) : "");
function parseInvite(text) {
  const t = String(text || "");
  const m = t.match(/unirse=([A-Za-z0-9-]+)/);
  const c = (m ? m[1] : t).toUpperCase().replace(/[^A-Z0-9]/g, "");
  return c.length === 8 ? c : null;
}
const inviteLink = (c) => `${location.origin}${location.pathname}?unirse=${fmtInvite(c)}`;

const AUTH_ERR = {
  "auth/invalid-credential": "Usuario o contraseña incorrectos.",
  "auth/wrong-password": "Usuario o contraseña incorrectos.",
  "auth/user-not-found": "No existe ese usuario.",
  "auth/email-already-in-use": "Ese usuario ya existe. Elige otro o ingresa.",
  "auth/weak-password": "La contraseña debe tener al menos 6 caracteres.",
  "auth/invalid-email": "El usuario o correo no es válido.",
  "auth/network-request-failed": "Sin conexión a internet.",
  "auth/too-many-requests": "Demasiados intentos. Espera un momento.",
};
const authMsg = (e) => AUTH_ERR[e?.code] || e?.message || "No se pudo continuar.";

function setUser(u) {
  const email = (u.email || "").toLowerCase();
  S.user = { uid: u.uid, email, name: u.displayName || email.split("@")[0] };
}

const passField = (auto) => `
  <label class="field"><span>Contraseña</span>
    <div class="affix btn-in"><input name="pass" type="password" autocomplete="${auto}" placeholder="Mínimo 6 caracteres" required>
    <button type="button" class="icon-btn sm" data-eye aria-label="Mostrar contraseña">${ic("eye")}</button></div>
  </label>`;
function bindEye(root) {
  root.querySelectorAll("[data-eye]").forEach((b) => (b.onclick = () => {
    const i = b.parentElement.querySelector("input");
    i.type = i.type === "password" ? "text" : "password";
    b.innerHTML = ic(i.type === "password" ? "eye" : "eyeOff");
  }));
}

function renderAuth(mode = "login") {
  const inv = S.pendingInvite;
  hideSplash();
  app().innerHTML = `
  <div class="screen auth">
    <div class="auth-brand"><div class="logo-badge">${ic("box")}</div><h1>Inventario</h1><p class="muted">Farmacia y tienda</p></div>
    ${inv ? `<p class="notice info">${ic("users")} <span>Ingresa con tu cuenta para aceptar la invitación, o <button class="link" data-backjoin>crea un usuario nuevo</button>.</span></p>` : ""}
    <form class="card auth-card" novalidate>
      <div class="seg full" role="tablist">
        <button type="button" data-m="login" class="${mode === "login" ? "on" : ""}">Ingresar</button>
        <button type="button" data-m="signup" class="${mode === "signup" ? "on" : ""}">Crear cuenta</button>
      </div>
      ${mode === "signup" ? `<label class="field"><span>Tu nombre</span><input name="name" autocomplete="name" placeholder="Ej.: Ana" required></label>` : ""}
      <label class="field"><span>Usuario o correo</span><input name="email" autocomplete="username" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="ana o ana@gmail.com" required></label>
      ${passField(mode === "login" ? "current-password" : "new-password")}
      ${mode === "signup" ? `<p class="hint">Si usas un correo, podrás recuperar la contraseña si la olvidas.</p>` : ""}
      <p class="form-err" hidden></p>
      <button class="btn primary block lg">${mode === "login" ? "Ingresar" : "Crear cuenta"}</button>
      ${mode === "login" ? `<button type="button" class="link center" data-forgot>Olvidé mi contraseña</button>` : ""}
    </form>
  </div>`;
  const f = $("form", app());
  bindEye(f);
  $("[data-backjoin]")?.addEventListener("click", () => renderJoin());
  f.querySelectorAll("[data-m]").forEach((b) => (b.onclick = () => renderAuth(b.dataset.m)));
  const err = (m) => { const p = $(".form-err", f); p.textContent = m; p.hidden = !m; };
  $("[data-forgot]", f)?.addEventListener("click", async () => {
    const v = f.email.value.trim();
    if (!v) return err("Escribe tu usuario o correo primero.");
    if (!v.includes("@")) return err("Los usuarios sin correo no pueden recuperar la contraseña. Pide al dueño un enlace de invitación nuevo y crea otro usuario.");
    try { await S.fb.A.sendPasswordResetEmail(S.fb.auth, v); toast("Te enviamos un correo para cambiar la contraseña"); }
    catch (e) { err(authMsg(e)); }
  });
  f.onsubmit = async (e) => {
    e.preventDefault();
    err("");
    const btn = $("button.primary", f);
    const v = f.email.value.trim().toLowerCase();
    if (!v.includes("@") && !validUser(v.replace(/^@/, ""))) return err("El usuario debe tener de 3 a 20 letras o números, sin espacios.");
    btn.disabled = true;
    const { A, auth } = S.fb;
    try {
      if (mode === "login") await A.signInWithEmailAndPassword(auth, toLoginEmail(v), f.pass.value);
      else {
        const name = f.name.value.trim();
        if (!name) throw { message: "Escribe tu nombre." };
        S.authBusy = true;
        const c = await A.createUserWithEmailAndPassword(auth, toLoginEmail(v), f.pass.value);
        await A.updateProfile(c.user, { displayName: name });
        S.authBusy = false;
        setUser(c.user);
        S.user.name = name;
        afterLogin();
      }
    } catch (e2) {
      S.authBusy = false;
      err(authMsg(e2));
      btn.disabled = false;
    }
  };
}

async function loadInvite(code) {
  const { F, db } = S.fb;
  const snap = await F.getDoc(F.doc(db, "invitaciones", code));
  return snap.exists() ? { code, ...snap.data() } : null;
}

/** Une la cuenta actual al negocio de la invitación y guarda su perfil. */
async function joinWithInvite(inv, perfil) {
  const { F, db } = S.fb;
  const nref = F.doc(db, "negocios", inv.nid);
  try {
    await F.updateDoc(nref, { members: F.arrayUnion(S.user.email), joinToken: inv.code });
  } catch (e) {
    // Si ya era miembro, la regla no deja "agregarse" de nuevo, pero sí puede leer.
    try { const s = await F.getDoc(nref); if (!s.exists()) throw e; } catch { throw e; }
  }
  await F.setDoc(F.doc(db, "usuarios", S.user.uid), { negocioId: inv.nid, email: S.user.email });
  await F.setDoc(F.doc(db, "negocios", inv.nid, "perfiles", S.user.uid), { ...perfil, email: S.user.email, actualizado: Date.now() }, { merge: true });
  localStorage.setItem("inv-nid:" + S.user.uid, inv.nid);
  S.pendingInvite = null;
  sessionStorage.removeItem("inv-invite");
}

/** Pantalla para quien abre un enlace de invitación sin haber ingresado. */
async function renderJoin() {
  splash("Abriendo invitación…");
  let inv = null;
  try { inv = await loadInvite(S.pendingInvite); } catch (e) { console.warn(e); }
  if (!inv) {
    S.pendingInvite = null;
    sessionStorage.removeItem("inv-invite");
    hideSplash();
    app().innerHTML = `<div class="screen center">
      <div class="logo-badge danger">${ic("alert")}</div>
      <h2>Invitación no válida</h2><p class="muted">El enlace venció o fue cambiado. Pide uno nuevo a quien te invitó.</p>
      <button class="btn primary" data-goauth>Ir a ingresar</button></div>`;
    $("[data-goauth]").onclick = () => renderAuth();
    return;
  }
  const av = defaultAvatar(String(Math.random()));
  hideSplash();
  app().innerHTML = `
  <div class="screen auth join">
    <div class="auth-brand"><div class="logo-badge">${ic("store")}</div><p class="muted">Te invitaron a</p><h1>${esc(inv.nombre || "un negocio")}</h1></div>
    <form class="card auth-card" novalidate>
      ${avatarPickerHtml(av, "")}
      <label class="field"><span>Tu nombre</span><input name="name" autocomplete="name" placeholder="Ej.: Ana" required></label>
      <label class="field"><span>Elige un usuario</span><div class="affix"><em>@</em><input name="user" autocomplete="username" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="ana" required></div></label>
      ${passField("new-password")}
      <p class="form-err" hidden></p>
      <button class="btn primary block lg">${ic("check")} Unirme</button>
      <p class="hint center">Guarda tu usuario y contraseña: con ellos entras desde cualquier celular.</p>
    </form>
    <button class="link center" data-have>Ya tengo una cuenta</button>
  </div>`;
  const f = $("form", app());
  bindEye(f);
  const nameOf = () => f.name.value.trim();
  bindAvatarPicker(f.querySelector(".av-picker"), av, nameOf);
  f.name.addEventListener("input", () => {
    f.querySelector("[data-avprev]").innerHTML = avatarHtml({ nombre: nameOf(), avatar: av }, "xl");
    const ini = f.querySelector("[data-avini]"); if (ini) ini.textContent = initials(nameOf());
    // Sugerir usuario a partir del nombre.
    if (!f.user.dataset.touched) f.user.value = U.norm(nameOf()).replace(/[^a-z0-9]+/g, "").slice(0, 16);
  });
  f.user.addEventListener("input", () => { f.user.dataset.touched = 1; f.user.value = f.user.value.toLowerCase().replace(/\s+/g, ""); });
  $("[data-have]").onclick = () => renderAuth("login");
  const err = (m) => { const p = $(".form-err", f); p.textContent = m; p.hidden = !m; };
  f.onsubmit = async (e) => {
    e.preventDefault();
    err("");
    const name = nameOf(), user = f.user.value.trim().toLowerCase();
    if (!name) return err("Escribe tu nombre.");
    if (!validUser(user)) return err("El usuario debe tener de 3 a 20 letras o números, sin espacios (puede llevar . _ -).");
    if (f.pass.value.length < 6) return err("La contraseña debe tener al menos 6 caracteres.");
    const btn = $("button.primary", f);
    btn.disabled = true;
    const { A, auth } = S.fb;
    S.authBusy = true;
    try {
      const c = await A.createUserWithEmailAndPassword(auth, toLoginEmail(user), f.pass.value);
      await A.updateProfile(c.user, { displayName: name });
      setUser(c.user);
      S.user.name = name;
      try {
        await joinWithInvite(inv, { nombre: name, usuario: user, avatar: { ...av } });
      } catch (e3) {
        S.authBusy = false;
        console.error(e3);
        return renderJoinLogged(inv, "La cuenta se creó, pero no se pudo entrar al negocio. Revisa tu conexión e inténtalo otra vez.");
      }
      S.authBusy = false;
      enterNegocio();
    } catch (e2) {
      S.authBusy = false;
      err(authMsg(e2));
      btn.disabled = false;
    }
  };
}

/** Ya hay sesión y llegó una invitación: unirse con esta cuenta. */
async function renderJoinLogged(invArg = null, msg = "") {
  splash("Abriendo invitación…");
  let inv = invArg;
  if (!inv) { try { inv = await loadInvite(S.pendingInvite); } catch {} }
  if (!inv) { S.pendingInvite = null; sessionStorage.removeItem("inv-invite"); toast("La invitación no es válida", { type: "error" }); return enterNegocio(); }
  const current = localStorage.getItem("inv-nid:" + S.user.uid);
  if (current === inv.nid) { S.pendingInvite = null; sessionStorage.removeItem("inv-invite"); return enterNegocio(); }
  hideSplash();
  app().innerHTML = `
  <div class="screen auth">
    <div class="auth-brand"><div class="logo-badge">${ic("store")}</div><p class="muted">Te invitaron a</p><h1>${esc(inv.nombre || "un negocio")}</h1></div>
    ${msg ? `<p class="notice warn">${esc(msg)}</p>` : ""}
    <div class="card auth-card">
      <p>Entrarás como <b>${esc(S.user.name)}</b> <span class="muted">${esc(userLabel(S.user.email))}</span>.</p>
      ${current ? `<p class="muted small">Dejarás de ver tu negocio actual en este usuario.</p>` : ""}
      <button class="btn primary block lg" data-yes>${ic("check")} Unirme</button>
      <button class="btn ghost block" data-no>Ahora no</button>
    </div>
    <button class="link center" data-logout>${ic("logout")} Usar otra cuenta</button>
  </div>`;
  $("[data-no]").onclick = () => { S.pendingInvite = null; sessionStorage.removeItem("inv-invite"); enterNegocio(); };
  $("[data-logout]").onclick = () => { localStorage.removeItem("inv-nid:" + S.user.uid); S.fb.A.signOut(S.fb.auth); };
  $("[data-yes]").onclick = async (e) => {
    e.target.disabled = true;
    try {
      await joinWithInvite(inv, { nombre: S.user.name, usuario: isUserEmail(S.user.email) ? S.user.email.split("@")[0] : "" });
      enterNegocio();
    } catch (e2) {
      console.error(e2);
      e.target.disabled = false;
      toast(e2.code === "permission-denied" ? "La invitación ya no es válida" : "No se pudo unir: " + (e2.message || ""), { type: "error" });
    }
  };
}

function afterLogin() {
  if (S.pendingInvite) return renderJoinLogged();
  enterNegocio();
}

async function enterNegocio() {
  const { F, db } = S.fb;
  splash("Cargando inventario…");
  const key = "inv-nid:" + S.user.uid;
  let nid = localStorage.getItem(key);
  if (!nid) {
    try {
      const u = await F.getDoc(F.doc(db, "usuarios", S.user.uid));
      nid = u.exists() ? u.data().negocioId : null;
    } catch (e) { console.warn(e); }
  }
  if (!nid) return renderSetup();
  try {
    await new Promise((resolve, reject) => {
      let first = true;
      S.unsubNegocio = F.onSnapshot(
        F.doc(db, "negocios", nid),
        (snap) => {
          if (!snap.exists()) { if (first) { first = false; reject(new Error("noexiste")); } return; }
          const d = snap.data();
          S.negocio = { id: nid, nombre: d.nombre || "Mi negocio", diasAviso: d.diasAviso || 30, mesesMargen: d.mesesMargen ?? 3, owner: d.owner, members: d.members || [], invite: d.invite || "" };
          if (first) { first = false; resolve(); }
          else if (S.store) { derive(); render(true); refreshSheets(); }
        },
        (e) => {
          if (first) { first = false; reject(e); }
          else if (e.code === "permission-denied") { localStorage.removeItem(key); stopApp(); renderSetup("Ya no tienes acceso a ese negocio."); }
        }
      );
    });
  } catch (e) {
    localStorage.removeItem(key);
    stopApp();
    return renderSetup(e.code === "permission-denied" ? "No tienes acceso a ese negocio. Pide un enlace de invitación." : "");
  }
  localStorage.setItem(key, nid);
  // Perfiles (nombre y avatar de cada persona).
  let firstP = true;
  S.unsubPerfiles = F.onSnapshot(F.collection(db, "negocios", nid, "perfiles"), (snap) => {
    S.perfiles = new Map(snap.docs.map((d) => [d.id, d.data()]));
    const me = S.perfiles.get(S.user.uid);
    if (me?.nombre) S.user.name = me.nombre;
    if (firstP) {
      firstP = false;
      if (!me && !snap.metadata.fromCache) {
        F.setDoc(F.doc(db, "negocios", nid, "perfiles", S.user.uid), {
          nombre: S.user.name, usuario: isUserEmail(S.user.email) ? S.user.email.split("@")[0] : "",
          email: S.user.email, avatar: defaultAvatar(S.user.uid), actualizado: Date.now(),
        }).catch(() => {});
      }
    }
    if (S.store) { render(true); refreshSheets(); }
  }, () => {});
  try {
    const st = new CloudStore(S.fb, nid);
    await st.init();
    startApp(st);
  } catch (e) {
    console.error(e);
    fatal("No se pudo cargar el inventario.", e.message, true);
  }
}

function renderSetup(msg = "") {
  const { F, db, A, auth } = S.fb;
  hideSplash();
  app().innerHTML = `
  <div class="screen auth">
    <div class="auth-brand"><div class="logo-badge">${ic("store")}</div><h1>Hola, ${esc(S.user.name)}</h1><p class="muted">${esc(userLabel(S.user.email))}</p></div>
    ${msg ? `<p class="notice warn">${esc(msg)}</p>` : ""}
    <form class="card auth-card" data-join>
      <h3>¿Te invitaron?</h3>
      <p class="muted small">Pega el enlace o el código que te mandaron.</p>
      <label class="field"><span>Enlace o código</span><input name="code" autocomplete="off" autocapitalize="characters" placeholder="Ej.: K7P2-QX9M" required></label>
      <p class="form-err" hidden></p>
      <button class="btn primary block">Unirme</button>
    </form>
    <form class="card auth-card" data-create>
      <h3>Crear mi negocio</h3>
      <p class="muted small">Serás el dueño y podrás invitar a otras personas con un enlace.</p>
      <label class="field"><span>Nombre del negocio</span><input name="nombre" placeholder="Ej.: Farmacia y tienda Ana" required></label>
      <button class="btn ghost block">Crear</button>
    </form>
    <button class="link center" data-logout>${ic("logout")} Cerrar sesión</button>
  </div>`;
  const root = app();
  $("[data-logout]", root).onclick = () => A.signOut(auth);
  $("[data-create]", root).onsubmit = async (e) => {
    e.preventDefault();
    const nombre = e.target.nombre.value.trim();
    if (!nombre) return;
    e.target.querySelector("button").disabled = true;
    const nid = U.uid();
    try {
      await F.setDoc(F.doc(db, "negocios", nid), { nombre, owner: S.user.uid, members: [S.user.email], diasAviso: 30, creado: Date.now() });
      await F.setDoc(F.doc(db, "usuarios", S.user.uid), { negocioId: nid, email: S.user.email });
      localStorage.setItem("inv-nid:" + S.user.uid, nid);
      enterNegocio();
    } catch (err) {
      e.target.querySelector("button").disabled = false;
      toast("No se pudo crear: " + err.message, { type: "error" });
    }
  };
  $("[data-join]", root).onsubmit = async (e) => {
    e.preventDefault();
    const p = $(".form-err", e.target);
    const code = parseInvite(e.target.code.value);
    if (!code) { p.hidden = false; p.textContent = "Ese código no es válido. Tiene 8 letras o números, por ejemplo K7P2-QX9M."; return; }
    S.pendingInvite = code;
    renderJoinLogged();
  };
}

// ───────────────────────── App ─────────────────────────
function startApp(store) {
  S.store = store;
  app().innerHTML = `
    <main id="main" class="main"></main>
    <nav class="tabbar" aria-label="Secciones">
      <div class="side-brand"><span class="side-logo">${ic("box")}</span><span><b>Inventario</b><small data-sidename>${esc(S.negocio.nombre || "")}</small></span></div>
      <button class="tab-fab" data-act="vender" aria-label="Registrar venta">${ic("cart")}<span class="fab-label">Registrar venta</span><em hidden></em></button>
      <button data-tab="inicio">${ic("home")}<span>Inicio</span></button>
      <button data-tab="productos">${ic("box")}<span>Productos</span></button>
      <button data-tab="ventas">${ic("receipt")}<span>Ventas</span></button>
      <button data-tab="mas">${ic("menu")}<span>Más</span></button>
    </nav>`;
  derive();
  render();
  warmUp().finally(hideSplash);
  setTimeout(() => migratePhotos(), 4000);
  let raf = 0, statusOnly = true;
  store.on((cols) => {
    if (!(cols.size === 1 && cols.has("_status"))) statusOnly = false;
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      if (statusOnly) { paintSync(); return; }
      statusOnly = true;
      derive();
      render(true);
      refreshSheets();
    });
  });
  // Accesos directos del ícono (mantener presionado): ?accion=vender | nuevo
  const accion = new URLSearchParams(location.search).get("accion");
  if (accion) {
    history.replaceState(history.state, "", location.pathname);
    setTimeout(() => (accion === "vender" ? openCart() : accion === "nuevo" ? openProductForm() : null), 200);
  }
}

document.addEventListener("click", (e) => {
  const t = e.target.closest("[data-tab],[data-act],[data-open],[data-sale],[data-go]");
  if (!t || !S.store) return;
  if (t.dataset.tab) return go(t.dataset.tab);
  if (t.dataset.open) return openProduct(t.dataset.open);
  if (t.dataset.sale) return openSale(t.dataset.sale);
  if (t.dataset.go) {
    const [view, filtro] = t.dataset.go.split(":");
    if (filtro) { S.filtro = filtro; S.q = ""; }
    return go(view);
  }
  const a = t.dataset.act;
  if (a === "vender") openCart();
  else if (a === "nuevo") openProductForm();
  else if (a === "agregar") openAddChooser();
  else if (a === "actividad") openActivity();
  else if (a === "cierre") openCierre();
  else if (a === "pedido") openPedido();
  else if (a === "parados") openStale();
});

function go(view) {
  if (S.view === view) { window.scrollTo({ top: 0, behavior: "smooth" }); return; }
  S.view = view;
  S.limit = 50;
  document.querySelectorAll(".tabbar [data-tab]").forEach((b) => b.classList.toggle("on", b.dataset.tab === view));
  const main = document.getElementById("main");
  // La pantalla anterior se desvanece y recién después se arma la nueva (no todo al mismo tiempo).
  if (main && document.documentElement.classList.contains("anim-on")) {
    main.classList.add("leaving");
    clearTimeout(go._t);
    go._t = setTimeout(() => { if (S.view !== view) return; render(); window.scrollTo(0, 0); }, 140);
  } else { render(); window.scrollTo(0, 0); }
}

function render(soft = false) {
  const main = document.getElementById("main");
  if (!main) return;
  main.className = "main view-" + S.view + (soft ? "" : " anim");
  if (!soft) { clearTimeout(render._t); render._t = setTimeout(() => main.classList.remove("anim"), 1100); }
  const sn = document.querySelector("[data-sidename]");
  if (sn) sn.textContent = S.negocio.nombre || "";
  document.querySelectorAll(".tabbar [data-tab]").forEach((b) => b.classList.toggle("on", b.dataset.tab === S.view));
  paintCartBadge();
  if (S.view === "productos") {
    if (!soft || !$("#plist", main)) main.innerHTML = viewProductos();
    paintProductList();
    bindProductos();
  } else {
    const y = window.scrollY;
    main.innerHTML = S.view === "inicio" ? viewInicio() : S.view === "ventas" ? viewVentas() : viewMas();
    if (soft) window.scrollTo(0, y);
    if (S.view === "mas") bindMas();
  }
  paintSync();
  if (!soft) countUp(main);
}

function paintSync() {
  const st = S.store?.status || "local";
  const map = {
    local: ["phone", "Guardado en este teléfono"],
    synced: ["cloud", "Sincronizado"],
    pending: ["cloudUp", "Guardando cambios…"],
    offline: ["cloudOff", "Sin conexión · se sincroniza al volver"],
  };
  const [icon, label] = map[st] || map.local;
  document.querySelectorAll("[data-sync]").forEach((b) => {
    b.innerHTML = ic(icon);
    b.title = label;
    b.dataset.state = st;
    b.onclick = () => toast(label);
  });
}
function paintCartBadge() {
  const em = document.querySelector(".tab-fab em");
  if (!em) return;
  const n = cart.items.size;
  const prev = +em.dataset.n || 0;
  em.hidden = !n;
  em.textContent = n;
  em.dataset.n = n;
  if (n > prev) { em.classList.remove("bump"); void em.offsetWidth; em.classList.add("bump"); }
}

// ───────────────────────── Datos calculados ─────────────────────────
const fefo = (a, b) => { const x = a.vence || "9999-99-99", y = b.vence || "9999-99-99"; return x < y ? -1 : x > y ? 1 : (a.creado || 0) - (b.creado || 0); };

// ── Vencimiento con margen de venta ──
// Un lote vencido todavía se puede vender durante "mesesMargen" meses (por defecto 3).
// Estados: "none" sin fecha · "ok" · "warn" por vencer · "grace" vencido pero vendible · "dead" ya no se vende.
const margenMeses = () => { const m = S.negocio.mesesMargen; return m === undefined || m === null || m === "" ? 3 : Math.max(0, Math.round(+m) || 0); };
const limCache = new Map();
/** Último día en que se puede vender un lote que vence en `vence`. */
function limiteVenta(vence) {
  const k = vence + "|" + margenMeses();
  let v = limCache.get(k);
  if (!v) { v = margenMeses() ? U.addMonths(vence, margenMeses()) : vence; limCache.set(k, v); }
  return v;
}
function loteEstado(vence) {
  if (!vence) return { st: "none", d: null, dl: null, lim: "" };
  const d = U.daysUntil(vence);
  if (d >= 0) return { st: d <= (+S.negocio.diasAviso || 30) ? "warn" : "ok", d, dl: null, lim: "" };
  const lim = limiteVenta(vence), dl = U.daysUntil(lim);
  return { st: dl >= 0 ? "grace" : "dead", d, dl, lim };
}
const vendibleLote = (l) => loteEstado(l.vence).st !== "dead";
/** Texto corto del estado de un lote. */
function estadoTexto(e, corto = false) {
  if (e.st === "grace") return e.dl === 0 ? "Vencido · hoy es el último día" : corto ? `Vencido · hasta ${U.shortDay(e.lim)}` : `Vencido · se vende hasta el ${U.shortDay(e.lim)}`;
  if (e.st === "dead") return corto ? "Ya no se vende" : "Vencido · ya no se puede vender";
  return U.venceText(e.d);
}

const margenTexto = () => { const m = margenMeses(); return m === 1 ? "1 mes" : `${m} meses`; };
/** Si lo que hay en la venta sale de un lote vencido (en margen), devuelve un aviso corto. */
function graceUse(i, units) {
  if (!i?.enMargen || units <= 0) return "";
  let left = units, q = 0, lim = "";
  for (const l of i.lotes) {
    const e = loteEstado(l.vence);
    if (e.st === "dead") continue;
    if (left <= 1e-9) break;
    const take = Math.min(left, num(l.cantidad));
    if (e.st === "grace") { q += take; lim = lim || e.lim; }
    left -= take;
  }
  return q > 0 ? `${qty(q)} sale del lote vencido · se vende hasta el ${U.dayMonth(lim)}` : "";
}
/** Aviso de vencimiento para los resultados de búsqueda de la venta. */
function expMetaHtml(i) {
  const e = i.lotes.map((l) => loteEstado(l.vence)).find((x) => x.st !== "dead" && x.st !== "none");
  if (!e) return "";
  if (e.st === "grace") return `<span class="coral">${ic("clock")} Vencido · se vende hasta ${U.dayMonth(e.lim)}</span>`;
  if (e.st === "warn") return `<span class="amber">${ic("clock")} ${U.venceText(e.d)}</span>`;
  return "";
}

const VENTAS_DIAS = 90; // periodo para "más vendidos"
const D_byId = (prods, id) => prods.find((p) => p.id === id);
const TIERS = { top: "Muy vendido", mid: "Se vende bien", low: "Se vende poco", zero: "Sin ventas", new: "Nuevo" };

const hayCache = new WeakMap(); // texto de búsqueda por producto (solo se recalcula si cambia)

function derive() {
  setExpiryMargin(margenMeses());
  const st = S.store;
  const lotesBy = new Map();
  for (const l of st.all("lotes")) {
    if (!lotesBy.has(l.productoId)) lotesBy.set(l.productoId, []);
    lotesBy.get(l.productoId).push(l);
  }
  const prods = st.all("productos");
  const info = new Map();
  const t = { descuadres: 0, unidades: 0, valor: 0, costo: 0, porVencer: 0, vencidos: 0, enMargen: 0, noVendibles: 0, reponer: 0, agotados: 0, bajos: 0 };
  const alerts = [];
  const cats = new Set(), provs = new Set(), labs = new Set(), marcas = new Set(), principios = new Set(), ubics = new Set();
  for (const p of prods) {
    if (p.categoria) cats.add(p.categoria);
    if (p.laboratorio) labs.add(p.laboratorio);
    if (p.marca) marcas.add(p.marca);
    if (p.principio) principios.add(p.principio);
    if (p.ubicacion) ubics.add(p.ubicacion);
    if (p.proveedor) provs.add(p.proveedor);
    const all = lotesBy.get(p.id) || [];
    const ls = all.filter((l) => num(l.cantidad) > 0).sort(fefo);
    // Lotes en negativo: pasa si dos celulares venden lo último a la vez sin internet.
    const negLotes = all.filter((l) => num(l.cantidad) < -1e-9);
    const neg = negLotes.reduce((a, l) => a - num(l.cantidad), 0);
    let stock = 0, vendible = 0, near = null, nearOk = null, pv = 0, vg = 0, vd = 0, graceEnd = null, qDead = 0;
    for (const l of ls) {
      const q = num(l.cantidad);
      const e = loteEstado(l.vence);
      stock += q;
      if (e.st === "dead") { vd++; qDead += q; }
      else vendible += q;
      if (e.st === "grace") { vg++; if (graceEnd === null || e.dl < graceEnd) graceEnd = e.dl; }
      else if (e.st === "warn") pv++;
      if (e.d !== null && (near === null || e.d < near)) near = e.d;
      if (e.d !== null && e.d >= 0 && (nearOk === null || e.d < nearOk)) nearOk = e.d;
    }
    if (neg) { stock -= neg; vendible = Math.max(0, vendible - neg); }
    const min = num(p.stockMin);
    // Para reponer cuenta lo que se puede vender (lo vencido sin margen no sirve).
    const agotado = vendible <= 0;
    const bajo = !agotado && min > 0 && vendible <= min;
    const lk = ls.map((l) => l.lote || "").join("|");
    let h = hayCache.get(p);
    if (!h || h.k !== lk) {
      h = { k: lk, v: U.norm([p.nombre, p.principio, p.laboratorio, p.forma, p.marca, p.descripcion, p.presentacion, p.proveedor, p.categoria, p.tipo, p.ubicacion, p.notas, ...presList(p).flatMap((x) => [x.codigo, x.nombre]), ...ls.map((l) => l.lote)].join(" ")) };
      hayCache.set(p, h);
    }
    const i = {
      stock, vendible, lotes: ls, near, nearOk, agotado, bajo, reponer: agotado || bajo,
      porVencer: pv > 0, vencido: vg + vd > 0, enMargen: vg > 0, noVendible: vd > 0,
      pv, vg, vd, vc: vg + vd, qDead, graceEnd, neg, negLotes,
      hay: h.v,
    };
    info.set(p.id, i);
    t.unidades += stock;
    t.valor += vendible * num(p.precio);
    t.costo += vendible * num(p.costo);
    t.porVencer += pv;
    t.vencidos += vg + vd;
    t.enMargen += vg;
    t.noVendibles += vd;
    if (i.reponer) t.reponer++;
    if (neg) { t.descuadres++; alerts.push({ p, kind: "danger", text: `Stock descuadrado (−${qty(neg)})`, w: -1 }); }
    if (agotado) t.agotados++;
    if (bajo) t.bajos++;
    if (vd) alerts.push({ p, kind: "dead", text: `${vd > 1 ? vd + " lotes ya" : "Ya"} no se ${vd > 1 ? "venden" : "vende"} · retirar`, w: 0 });
    if (vg) alerts.push({ p, kind: "grace", text: graceEnd === 0 ? "Vencido · último día" : `Vencido · vender en ${graceEnd} d`, w: 0.5 + graceEnd / 1000 });
    else if (pv) alerts.push({ p, kind: "warn", text: U.venceText(nearOk), w: 1 + nearOk / 1000 });
    if (agotado) alerts.push({ p, kind: "danger", text: stock > 0 ? "Sin stock vendible" : "Agotado", w: 2 });
    else if (bajo) alerts.push({ p, kind: "warn", text: `Quedan ${breakdown(p, vendible)}`, w: 3 });
  }
  alerts.sort((a, b) => a.w - b.w);

  const codes = new Map();
  for (const p of prods) for (const pres of presList(p)) {
    if (!pres.codigo) continue;
    const k = codeKey(pres.codigo);
    if (!k) continue;
    if (!codes.has(k)) codes.set(k, []);
    codes.get(k).push({ p, pres });
  }
  const ventas = st.all("ventas").sort((a, b) => b.t - a.t);
  const sold30 = new Map();
  const lastSales = new Map(); // productoId → últimas 6 ventas (para la ficha)
  const lastSaleT = new Map(); // productoId → fecha de su última venta
  const since30 = Date.now() - 30 * 86400000, since90 = Date.now() - VENTAS_DIAS * 86400000;
  const n90 = new Map(), rev90 = new Map(); // ventas (veces vendido) e ingresos de los últimos 90 días
  for (const v of ventas) {
    if (v.anulada) continue;
    const seen = v.t >= since90 ? new Set() : null;
    for (const it of v.items || []) {
      if (seen) {
        if (!seen.has(it.productoId)) { seen.add(it.productoId); n90.set(it.productoId, (n90.get(it.productoId) || 0) + 1); }
        rev90.set(it.productoId, (rev90.get(it.productoId) || 0) + num(it.precio) * num(it.cantidad));
      }
      if (v.t >= since30) sold30.set(it.productoId, (sold30.get(it.productoId) || 0) + itemUnits(it));
      if (!lastSaleT.has(it.productoId)) lastSaleT.set(it.productoId, v.t);
      let a = lastSales.get(it.productoId);
      if (!a) lastSales.set(it.productoId, (a = []));
      if (a.length < 6 && a[a.length - 1] !== v) a.push(v);
    }
  }
  // Nivel de ventas de cada producto (para ordenar y pintar las listas).
  const nuevoLim = Date.now() - 30 * 86400000;
  const sellers = prods.filter((p) => n90.get(p.id)).sort((a, b) => n90.get(b.id) - n90.get(a.id) || (rev90.get(b.id) || 0) - (rev90.get(a.id) || 0));
  const topN = Math.ceil(sellers.length * 0.2), lowFrom = sellers.length - Math.floor(sellers.length * 0.3);
  sellers.forEach((p, k) => { const i = info.get(p.id); i.rank = k + 1; i.tier = k < topN ? "top" : k >= lowFrom ? "low" : "mid"; });
  const maxN = Math.max(1, ...n90.values());
  for (const p of prods) {
    const i = info.get(p.id);
    i.n90 = n90.get(p.id) || 0;
    // Nivel del "líquido" en la tarjeta: proporcional a las ventas (raíz para que se note la diferencia abajo también).
    i.fill = i.n90 ? Math.round(24 + 76 * Math.sqrt(i.n90 / maxN)) : 0;
    i.rev90 = rev90.get(p.id) || 0;
    if (!i.tier) i.tier = p.creado && p.creado > nuevoLim ? "new" : "zero";
    if (!i.fill) i.fill = i.tier === "new" ? 16 : 11;
  }
  // Códigos de barras repetidos (p. ej. dos personas cargaron el mismo producto a la vez sin internet).
  for (const [k, list] of codes) {
    const ids = [...new Set(list.map((x) => x.p.id))];
    if (ids.length > 1) for (const pid of ids) {
      const pp = D_byId(prods, pid);
      alerts.unshift({ p: pp, kind: "danger", text: `Código repetido (${list.find((x) => x.p.id === pid).pres.codigo})`, w: -2 });
      info.get(pid).dupCode = true;
    }
  }
  D = { prods, info, t, alerts, ventas, sold30, lastSales, lastSaleT, codes, cats: [...cats].sort(U.cmpText), provs: [...provs].sort(U.cmpText), labs: [...labs].sort(U.cmpText), marcas: [...marcas].sort(U.cmpText), principios: [...principios].sort(U.cmpText), ubics: [...ubics].sort(U.cmpText), byId: new Map(prods.map((p) => [p.id, p])) };
}

function periodRange(p) {
  const now = new Date();
  if (p === "hoy") return [U.startOfDay(now), Infinity];
  if (p === "semana") return [U.startOfWeek(now), Infinity];
  if (p === "mes") return [U.startOfMonth(now), Infinity];
  if (p === "30d") return [U.startOfDay(now) - 29 * 86400000, Infinity];
  return [0, Infinity];
}

function salesStats(p) {
  const [from, to] = periodRange(p);
  const r = { total: 0, unidades: 0, n: 0, ganancia: 0, conCosto: false, metodo: {}, prod: new Map(), list: [] };
  for (const v of D.ventas) {
    if (v.t < from || v.t >= to) continue;
    r.list.push(v);
    if (v.anulada) continue;
    r.n++;
    r.total += num(v.total);
    r.metodo[v.metodo || "Efectivo"] = (r.metodo[v.metodo || "Efectivo"] || 0) + num(v.total);
    for (const it of v.items || []) {
      const q = num(it.cantidad);
      r.unidades += q;
      if (num(it.costo) > 0) { r.conCosto = true; r.ganancia += (num(it.precio) - num(it.costo)) * q; }
      const k = it.productoId;
      const cur = r.prod.get(k) || { nombre: it.nombre, q: 0, total: 0, id: k };
      cur.q += itemUnits(it); cur.total += q * num(it.precio);
      r.prod.set(k, cur);
    }
  }
  r.top = [...r.prod.values()].sort((a, b) => b.total - a.total).slice(0, 5);
  r.buckets = buckets(p);
  return r;
}

function buckets(p) {
  const now = new Date();
  let b = [];
  if (p === "hoy") {
    const s = U.startOfDay(now);
    for (let h = 0; h < 24; h++) b.push({ from: s + h * 3600000, to: s + (h + 1) * 3600000, label: h % 6 === 0 ? `${h}h` : "", tip: `${h}:00–${h + 1}:00`, cur: h === now.getHours() });
  } else if (p === "semana") {
    const s = U.startOfWeek(now);
    for (let i = 0; i < 7; i++) {
      const d = new Date(s); d.setDate(d.getDate() + i);
      const e = new Date(d); e.setDate(e.getDate() + 1);
      b.push({ from: d.getTime(), to: e.getTime(), label: U.DIAS_C[i], tip: U.dayLabel(d.getTime()), cur: U.isoDay(d) === U.today() });
    }
  } else if (p === "mes" || p === "30d") {
    const days = p === "mes" ? new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() : 30;
    const s = p === "mes" ? U.startOfMonth(now) : U.startOfDay(now) - 29 * 86400000;
    for (let i = 0; i < days; i++) {
      const d = new Date(s); d.setDate(d.getDate() + i);
      const e = new Date(d); e.setDate(e.getDate() + 1);
      const n = d.getDate();
      b.push({ from: d.getTime(), to: e.getTime(), label: p === "mes" ? (n === 1 || n % 7 === 1 ? String(n) : "") : i % 7 === 0 ? String(n) : "", tip: U.dayLabel(d.getTime()), cur: U.isoDay(d) === U.today() });
    }
  } else {
    for (let i = 11; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const e = new Date(now.getFullYear(), now.getMonth() - i + 1, 1);
      const m = d.toLocaleDateString("es-BO", { month: "short" }).replace(".", "");
      b.push({ from: d.getTime(), to: e.getTime(), label: i % 2 === 0 ? m : "", tip: d.toLocaleDateString("es-BO", { month: "long", year: "numeric" }), cur: i === 0 });
    }
  }
  for (const x of b) x.v = 0;
  for (const v of D.ventas) {
    if (v.anulada) continue;
    const k = b.find((x) => v.t >= x.from && v.t < x.to);
    if (k) k.v += num(v.total);
  }
  return b;
}

function chartHtml(bs) {
  const max = Math.max(...bs.map((b) => b.v), 0);
  if (!max) return `<div class="chart empty"><p class="muted small">${ic("trend")} Sin ventas en este periodo todavía.</p></div>`;
  return `<div class="chart">
    <p class="chart-tip muted small">Toca una barra para ver el detalle</p>
    <div class="bars" style="--n:${bs.length}">${bs.map((b, i) => `<button class="bar ${b.cur ? "cur" : ""}" data-bar="${i}" data-tip="${esc(b.tip)}: ${esc(money(b.v))}" aria-label="${esc(b.tip)}: ${esc(money(b.v))}"><i style="height:${b.v ? Math.max(4, (b.v / max) * 100) : 0}%"></i></button>`).join("")}</div>
    <div class="axis" style="--n:${bs.length}">${bs.map((b) => `<span>${esc(b.label)}</span>`).join("")}</div>
  </div>`;
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-bar]");
  if (!b) return;
  const c = b.closest(".chart");
  c.querySelectorAll(".bar.sel").forEach((x) => x.classList.remove("sel"));
  b.classList.add("sel");
  c.querySelector(".chart-tip").textContent = b.dataset.tip;
});

// ───────────────────────── Vista: Inicio ─────────────────────────
function viewInicio() {
  const t = D.t;
  const st = salesStats(S.homePeriod);
  const empty = !D.prods.length;
  const recent = S.store.all("actividad").sort((a, b) => b.t - a.t).slice(0, 5);
  const subt = S.negocio.nombre ? ` · ${esc(S.negocio.nombre)}` : "";
  return `
  <section class="hero">
    <div class="hero-top">
      <div class="hero-logo">${ic("box")}</div>
      <div class="hero-txt"><small>${U.greeting()}${subt}</small><h1>Inventario</h1></div>
      <button class="icon-btn glass" data-sync aria-label="Estado"></button>
    </div>
    <div class="hero-date">${ic("calendar")} ${U.longDate()}</div>
    <div class="hero-actions">
      <button class="btn white lg" data-act="vender">${ic("cart")} Registrar venta</button>
      <button class="btn glass" data-act="agregar">${ic("plus")} Agregar productos o stock</button>
    </div>
  </section>

  ${empty ? `
  <section class="card empty-card">
    <div class="empty-ico">${ic("box")}</div>
    <h3>Empieza con tu primer producto</h3>
    <p class="muted">Registra nombre, precio, foto, código de barras y el stock con su fecha de vencimiento.</p>
    <button class="btn primary" data-act="nuevo">${ic("plus")} Agregar producto</button>
  </section>` : ""}

  <div class="stats">
    <button class="stat c-teal" data-go="productos:todos">
      <span class="stat-ico teal">${ic("box")}</span>
      <span class="stat-txt"><small>Unidades</small><b>${qty(t.unidades)}</b><em>en ${D.prods.length} producto${D.prods.length === 1 ? "" : "s"}</em></span>
    </button>
    <button class="stat c-amber" data-go="productos:${t.noVendibles ? "retirar" : t.enMargen ? "vencidos" : "vencer"}">
      <span class="stat-ico amber">${ic("clock")}</span>
      <span class="stat-txt"><small>Por vencer</small><b>${t.porVencer}</b><em>${t.noVendibles ? `<i class="red">${t.noVendibles} para retirar</i>` : t.enMargen ? `<i class="coral">${t.enMargen} vencido${t.enMargen > 1 ? "s" : ""} en margen</i>` : `lotes · ${S.negocio.diasAviso} días`}</em></span>
    </button>
    <button class="stat c-red" data-go="productos:reponer">
      <span class="stat-ico red">${ic("alert")}</span>
      <span class="stat-txt"><small>Reponer</small><b>${t.reponer}</b><em>${t.agotados} agotado${t.agotados === 1 ? "" : "s"} · ${t.bajos} bajo${t.bajos === 1 ? "" : "s"}</em></span>
    </button>
    <button class="stat c-green" data-go="ventas">
      <span class="stat-ico green">${ic("wallet")}</span>
      <span class="stat-txt"><small>Valor en stock</small><b class="fit">${money(t.valor)}</b><em>${t.costo > 0 ? `costo ${money(t.costo)}` : "a precio de venta"}</em></span>
    </button>
  </div>

  <section class="card">
    <div class="card-head">
      <div><h3>Ventas</h3><p class="muted small">${periodLabel(S.homePeriod)}</p></div>
    </div>
    ${segHtml("home", [["hoy", "Hoy"], ["semana", "Semana"], ["mes", "Mes"]], S.homePeriod)}
    <div class="big-num">${money(st.total)}</div>
    <p class="muted">${qty(st.unidades)} artículo${st.unidades === 1 ? "" : "s"} · ${st.n} venta${st.n === 1 ? "" : "s"}${st.conCosto ? ` · <b class="green-t">ganancia ${money(st.ganancia)}</b>` : ""}</p>
    ${chartHtml(st.buckets)}
    ${st.top.length ? `<h4 class="sub">Más vendidos</h4>${topHtml(st.top)}` : ""}
    <button class="link-row" data-tab="ventas">Ver todas las ventas ${ic("chev")}</button>
  </section>

  ${D.alerts.length ? `
  <section class="card">
    <div class="card-head"><h3>Necesita atención</h3><span class="pill">${D.alerts.length}</span></div>
    <div class="mini-list">${D.alerts.slice(0, 6).map((a) => `
      <button class="mini" data-open="${a.p.id}">
        ${thumb(a.p, "sm")}
        <span class="mini-txt"><b>${esc(a.p.nombre)}</b><small>${esc(a.p.presentacion || a.p.tipo || "")}</small></span>
        <span class="badge ${a.kind}">${esc(a.text)}</span>
      </button>`).join("")}</div>
    <div class="row card-actions">
      ${D.alerts.length > 6 ? `<button class="link-row" data-go="productos:reponer">Ver todos ${ic("chev")}</button>` : ""}
      ${D.t.reponer ? `<button class="link-row" data-act="pedido">${ic("truck")} Hacer pedido</button>` : ""}
    </div>
  </section>` : ""}

  ${(() => { const st = staleList(); if (!st.length) return ""; const tot = st.reduce((a, x) => a + x.valor, 0);
    return `<button class="card stale-card" data-act="parados">
      <span class="stat-ico slate">${ic("box")}</span>
      <span class="stale-txt"><b>${st.length} producto${st.length > 1 ? "s" : ""} sin ventas en ${staleDays() === 180 ? "6 meses" : staleDays() + " días"}</b><small>${money(tot)} parados en stock</small></span>
      ${ic("chev", "chev")}
    </button>`; })()}

  ${recent.length ? `
  <section class="card">
    <div class="card-head"><h3>Actividad reciente</h3></div>
    <div class="act-list">${recent.map((a) => actRow(a)).join("")}</div>
    <button class="link-row" data-act="actividad">Ver todo el historial ${ic("chev")}</button>
  </section>` : ""}
  <div class="spacer"></div>`;
}

function periodLabel(p) {
  if (p === "hoy") return U.longDate();
  if (p === "semana") return "Desde el lunes " + U.fmtDay(U.isoDay(new Date(U.startOfWeek()))).replace(/ \d{4}$/, "");
  if (p === "mes") return "Desde el 1 de " + new Date().toLocaleDateString("es-BO", { month: "long" });
  if (p === "30d") return "Últimos 30 días";
  return "Últimos 12 meses";
}
function segHtml(name, opts, cur) {
  return `<div class="seg" data-seg="${name}">${opts.map(([v, l]) => `<button data-v="${v}" class="${v === cur ? "on" : ""}">${l}</button>`).join("")}</div>`;
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-seg] [data-v]");
  if (!b) return;
  const name = b.parentElement.dataset.seg;
  if (name === "home") { S.homePeriod = b.dataset.v; render(true); }
  else if (name === "sales") { S.salesPeriod = b.dataset.v; S.salesLimit = 60; render(true); }
});
function topHtml(top) {
  const max = top[0]?.total || 1;
  return `<div class="top-list">${top.map((x, i) => `
    <button class="top" ${D.byId.has(x.id) ? `data-open="${x.id}"` : ""}>
      <span class="top-n">${i + 1}</span>
      <span class="top-main"><b>${esc(x.nombre)}</b><span class="meter"><i style="width:${(x.total / max) * 100}%"></i></span></span>
      <span class="top-v"><b>${money(x.total)}</b><small>${D.byId.has(x.id) ? esc(unitsText(D.byId.get(x.id), x.q)) : qty(x.q) + " u."}</small></span>
    </button>`).join("")}</div>`;
}
function actRow(a, when = U.ago) {
  const pf = S.perfiles.get(a.uid || "") || null;
  return `<div class="act">${avatarHtml(pf || { nombre: a.por || "?" }, "xs")}<p><b>${esc(pf?.nombre || a.por || "Alguien")}</b> ${esc(a.texto)}<small><span class="act-dot inline k-${esc(a.tipo || "")}"></span>${when(a.t)}</small></p></div>`;
}

// ── Fotos ──
// En el producto se guarda solo una miniatura (rápida de descargar). La foto grande
// está en la colección "fotos" y se pide únicamente al abrir el producto o la foto.
const THUMB_PX = 160, INLINE_MAX = 24000; // fotos más pesadas que esto se pasan a "fotos"
const fotoCache = new Map();
const toThumb = async (src) => U.shrinkImage(src instanceof Blob ? src : await (await fetch(src)).blob(), THUMB_PX, 0.72);
function fullFoto(p) {
  if (!p?.foto) return Promise.resolve("");
  if (!p.fotoHD || p.foto.length > INLINE_MAX) return Promise.resolve(p.foto);
  const k = p.id + "|" + (p.fotoV || 0);
  if (!fotoCache.has(k)) {
    fotoCache.set(k, S.store.getFoto(p.id).then((d) => { if (!d) fotoCache.delete(k); return d || p.foto; }));
  }
  return fotoCache.get(k);
}
/** Cambia las miniaturas marcadas con data-hd por la foto grande cuando llega. */
function hydratePhotos(root) {
  root.querySelectorAll("img[data-hd]").forEach((img) => {
    const p = D.byId.get(img.dataset.hd);
    if (!p?.fotoHD) return;
    fullFoto(p).then((src) => { if (src && img.isConnected && img.getAttribute("src") !== src) img.src = src; });
  });
}
let migrando = false;
/** Pasa las fotos pesadas guardadas dentro de los productos a la colección aparte (una sola vez). */
async function migratePhotos() {
  if (migrando || !S.store || !D) return;
  if (S.mode === "cloud" && !navigator.onLine) return;
  const todo = D.prods.filter((p) => p.foto && p.foto.length > INLINE_MAX).map((p) => p.id);
  if (!todo.length) return;
  migrando = true;
  try {
    for (let i = 0; i < todo.length; i += 8) {
      const ops = [];
      for (const pid of todo.slice(i, i + 8)) {
        const p = D.byId.get(pid);
        if (!p?.foto || p.foto.length <= INLINE_MAX) continue;
        try {
          const th = await toThumb(p.foto);
          ops.push({ type: "set", col: "fotos", id: pid, data: { data: p.foto, t: Date.now() } });
          ops.push({ type: "update", col: "productos", id: pid, data: { foto: th, fotoHD: true, fotoV: Date.now() } });
        } catch {}
      }
      if (ops.length) await S.store.apply(ops);
      await new Promise((r) => setTimeout(r, 300));
    }
  } catch (e) { console.error(e); }
  finally { migrando = false; }
}

function thumb(p, size = "") {
  if (p?.foto) return `<span class="thumb ${size}"><img src="${p.foto}" alt="" loading="lazy" decoding="async"></span>`;
  const icon = p?.tipo === "Tienda" ? "store" : "pill";
  return `<span class="thumb ${size} ph ${p?.tipo === "Tienda" ? "t" : "f"}">${ic(icon)}</span>`;
}

// ───────────────────────── Vista: Productos ─────────────────────────
const FILTROS = [
  ["todos", "Todos"], ["Farmacia", "Farmacia"], ["Tienda", "Tienda"],
  ["reponer", "Reponer"], ["vencer", "Por vencer"], ["vencidos", "Vencidos"], ["retirar", "Retirar"], ["sinstock", "Agotados"], ["parados", "Sin ventas"],
];
function viewProductos() {
  return `
  <header class="page-head sticky">
    <div class="ph-row">
      <h1>Productos</h1>
      <button class="icon-btn" data-sync aria-label="Estado"></button>
      <button class="icon-btn solid" data-act="agregar" aria-label="Agregar">${ic("plus")}</button>
    </div>
    <div class="search">
      ${ic("search")}
      <input id="q" type="search" placeholder="Buscar producto, código, uso…" value="${esc(S.q)}" autocomplete="off" enterkeyhint="search">
      <button class="icon-btn sm" data-clear aria-label="Limpiar" ${S.q ? "" : "hidden"}>${ic("x")}</button>
      <button class="icon-btn sm accent" data-scan aria-label="Escanear código">${ic("scan")}</button>
    </div>
    <div class="chips" role="tablist">${FILTROS.map(([v, l]) => `<button data-f="${v}" class="chip ${S.filtro === v ? "on" : ""}">${l}<span data-fc="${v}"></span></button>`).join("")}</div>
  </header>
  <div class="list-tools">
    <span class="row gap-s"><button class="btn ghost sm" data-advf>${ic("filter")} Filtros<b class="fcount" id="fcount" hidden></b></button><span class="muted small" id="pcount"></span><button class="btn ghost sm" data-act="pedido" id="pedidoBtn" hidden>${ic("truck")} Hacer pedido</button></span>
    <label class="sort">${ic("sort")}
      <select id="orden">
        ${[["vendidos", "Más vendidos"], ["menos", "Menos vendidos"], ["nombre", "Nombre A–Z"], ["stock", "Menos stock"], ["vence", "Vence antes"], ["precio", "Mayor precio"], ["reciente", "Recién agregados"]]
          .map(([v, l]) => `<option value="${v}" ${S.orden === v ? "selected" : ""}>${l}</option>`).join("")}
      </select>
    </label>
    <button class="icon-btn sm sort-flip" data-sortflip aria-label="Invertir: más o menos vendidos" title="Más / menos vendidos">${ic("sort")}</button>
  </div>
  <div class="tier-legend">${["top", "mid", "low", "zero"].map((k) => `<span class="tlg tl-${k}"><i></i>${TIERS[k]}</span>`).join("")}<span class="muted">· últimos ${VENTAS_DIAS} días</span></div>
  <div class="advchips" id="advchips"></div>
  <div id="plist" class="plist"></div>
  <div class="spacer"></div>`;
}

function filteredProducts() {
  const q = S.q.trim();
  const staleSet = S.filtro === "parados" ? new Set(staleList().map((x) => x.p.id)) : null;
  let list = D.prods.filter((p) => {
    const i = D.info.get(p.id);
    switch (S.filtro) {
      case "Farmacia": case "Tienda": if (p.tipo !== S.filtro) return false; break;
      case "reponer": if (!i.reponer) return false; break;
      case "vencer": if (!i.porVencer) return false; break;
      case "vencidos": if (!i.vencido) return false; break;
      case "retirar": if (!i.noVendible) return false; break;
      case "parados": if (!staleSet.has(p.id)) return false; break;
      case "sinstock": if (!i.agotado) return false; break;
    }
    if (!matchAdv(p, S.adv)) return false;
    return !q || U.matches(i.hay, q);
  });
  const I = (p) => D.info.get(p.id);
  const byName = (a, b) => U.cmpText(a.nombre, b.nombre);
  const sorters = {
    nombre: byName,
    stock: (a, b) => I(a).stock - I(b).stock || byName(a, b),
    vence: (a, b) => (I(a).near ?? 1e9) - (I(b).near ?? 1e9) || byName(a, b),
    precio: (a, b) => num(b.precio) - num(a.precio) || byName(a, b),
    vendidos: (a, b) => I(b).n90 - I(a).n90 || I(b).rev90 - I(a).rev90 || byName(a, b),
    menos: (a, b) => (I(a).tier === "new") - (I(b).tier === "new") || I(a).n90 - I(b).n90 || I(a).rev90 - I(b).rev90 || byName(a, b),
    reciente: (a, b) => (b.creado || 0) - (a.creado || 0),
  };
  list.sort(sorters[S.orden] || byName);
  // Coincidencia exacta de código de barras arriba.
  if (q) {
    const hit = findByCode(q);
    const exact = hit ? list.findIndex((p) => p.id === hit.p.id) : -1;
    if (exact > 0) list.unshift(list.splice(exact, 1)[0]);
  }
  return list;
}

function paintProductList() {
  const box = $("#plist");
  if (!box) return;
  const list = filteredProducts();
  const cnt = { reponer: D.t.reponer, vencer: D.prods.filter((p) => D.info.get(p.id).porVencer).length, vencidos: D.prods.filter((p) => D.info.get(p.id).vencido).length, retirar: D.prods.filter((p) => D.info.get(p.id).noVendible).length, parados: staleList().length, sinstock: D.t.agotados };
  document.querySelectorAll("[data-fc]").forEach((s) => { const n = cnt[s.dataset.fc]; s.textContent = n ? n : ""; });
  $("#pcount").textContent = `${list.length} producto${list.length === 1 ? "" : "s"}`;
  $("#pedidoBtn").hidden = !(S.filtro === "reponer" && D.t.reponer);
  const nf = advCount(S.adv);
  $("#fcount").hidden = !nf; $("#fcount").textContent = nf;
  $("#advchips").innerHTML = advChipsHtml(S.adv);
  if (!list.length) {
    box.innerHTML = D.prods.length
      ? `<div class="empty-state">${ic("search")}<p>No hay productos que coincidan.</p>${advCount(S.adv) ? `<button class="btn ghost sm" data-advclear>Quitar filtros</button>` : ""}${S.q ? `<button class="btn ghost sm" data-newcode>${ic("plus")} Crear “${esc(S.q)}”</button>` : ""}</div>`
      : `<div class="empty-state">${ic("box")}<p>Todavía no hay productos.</p><button class="btn primary" data-act="nuevo">${ic("plus")} Agregar el primero</button></div>`;
    return;
  }
  const shown = list.slice(0, S.limit);
  box.innerHTML = shown.map(pcard).join("") + (list.length > S.limit ? `<div class="more" id="more">Cargando más…</div>` : "");
  const more = $("#more");
  if (more) {
    const io = new IntersectionObserver((en) => {
      if (en[0].isIntersecting) { io.disconnect(); S.limit += 50; paintProductList(); }
    }, { rootMargin: "400px" });
    io.observe(more);
  }
}

function pcard(p) {
  const i = D.info.get(p.id);
  const badges = [];
  if (i.neg) badges.push(`<span class="badge dead">${ic("alert")}Descuadre −${qty(i.neg)}</span>`);
  if (i.noVendible) badges.push(`<span class="badge dead">${ic("ban")}${i.vd > 1 ? i.vd + " lotes para retirar" : "Retirar vencido"}</span>`);
  if (i.enMargen) badges.push(`<span class="badge grace">${ic("clock")}${i.graceEnd === 0 ? "Vencido · último día" : `Vencido · ${i.graceEnd} d para vender`}</span>`);
  else if (i.porVencer) badges.push(`<span class="badge warn">${U.venceText(i.nearOk)}</span>`);
  if (i.agotado) badges.push(`<span class="badge danger">${i.stock > 0 ? "Sin stock vendible" : "Agotado"}</span>`);
  else if (i.bajo) badges.push(`<span class="badge warn">Stock bajo</span>`);
  if (i.dupCode) badges.unshift(`<span class="badge dead">${ic("barcode")}Código repetido</span>`);
  const unit = baseUnit(p), many = hasPres(p) || unit !== "unidad";
  const tierTxt = i.tier === "new" ? "Nuevo" : i.n90 ? `${i.n90} venta${i.n90 > 1 ? "s" : ""}` : "Sin ventas";
  return `<button class="pcard tier-${i.tier}" data-open="${p.id}" style="--f:${i.fill}%">
    <span class="pfill" aria-hidden="true"></span>
    ${thumb(p)}
    <span class="pmain">
      <b class="pname">${esc(p.nombre)}</b>
      ${keyChips(p)}${p.ubicacion ? `<small class="ploc">${ic("pin")} ${esc(p.ubicacion)}</small>` : ""}
      ${badges.length ? `<span class="badges">${badges.join("")}</span>` : ""}
    </span>
    <span class="pside">
      <b class="price">${num(p.precio) ? money(p.precio) : `<i class="muted">Sin precio</i>`}${many && num(p.precio) ? `<i class="per">/${esc(unit)}</i>` : ""}</b>
      <small class="stock ${i.agotado ? "red" : i.bajo ? "amber" : ""}">${qty(i.vendible)} ${many ? esc(plural(unit, i.vendible)) : "u."}</small>
      <small class="tier-tag" title="${TIERS[i.tier]} · últimos ${VENTAS_DIAS} días">${i.tier === "top" ? ic("trend") : ""}${tierTxt}</small>
    </span>
  </button>`;
}

function bindProductos() {
  const q = $("#q");
  if (!q || q.dataset.bound) return;
  q.dataset.bound = 1;
  const clear = $("[data-clear]");
  const run = U.debounce(() => { S.limit = 50; paintProductList(); }, 120);
  q.addEventListener("input", () => { S.q = q.value; clear.hidden = !S.q; run(); });
  q.addEventListener("keydown", (e) => { if (e.key === "Enter") q.blur(); });
  clear.onclick = () => { q.value = ""; S.q = ""; clear.hidden = true; paintProductList(); };
  $("[data-scan]").onclick = async () => {
    const code = await scanBarcode();
    if (!code) return;
    const hit = findByCode(code);
    if (hit) return openProduct(hit.p.id);
    q.value = S.q = code;
    clear.hidden = false;
    paintProductList();
    const ok = await confirmBox({ title: "Código nuevo", text: `No hay ningún producto con el código ${code}. ¿Quieres crearlo?`, ok: "Crear producto" });
    if (ok) openProductForm(null, { codigo: code });
  };
  document.querySelectorAll("[data-f]").forEach((b) => (b.onclick = () => {
    S.filtro = b.dataset.f; S.limit = 50;
    document.querySelectorAll("[data-f]").forEach((x) => x.classList.toggle("on", x === b));
    b.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
    paintProductList();
  }));
  const setOrden = (v) => { S.orden = v; localStorage.setItem("inv-orden", v); $("#orden").value = v; S.limit = 50; paintProductList(); };
  $("#orden").onchange = (e) => setOrden(e.target.value);
  $("[data-sortflip]").onclick = () => { setOrden(S.orden === "vendidos" ? "menos" : "vendidos"); toast(S.orden === "vendidos" ? "Más vendidos primero" : "Menos vendidos primero", { ms: 1400 }); };
  $("[data-advf]").onclick = () => openFilters(S.adv, () => { S.limit = 50; paintProductList(); }, (adv) => D.prods.filter((p) => matchAdv(p, adv)).length);
  $("#advchips").addEventListener("click", (e) => {
    const b = e.target.closest("[data-advrm]");
    if (b) { S.adv[b.dataset.advrm] = ""; paintProductList(); }
  });
  $("#plist").addEventListener("click", (e) => {
    if (e.target.closest("[data-advclear]")) { S.adv = {}; return paintProductList(); }
    if (e.target.closest("[data-newcode]")) {
      const v = S.q.trim();
      openProductForm(null, /^\d{6,}$/.test(v) ? { codigo: v } : { nombre: v });
    }
  });
}

// ───────────────────────── Vista: Ventas ─────────────────────────
function viewVentas() {
  const st = salesStats(S.salesPeriod);
  const list = st.list.slice(0, S.salesLimit);
  const groups = [];
  for (const v of list) {
    const k = U.isoDay(new Date(v.t));
    let g = groups[groups.length - 1];
    if (!g || g.k !== k) groups.push((g = { k, t: v.t, items: [], total: 0 }));
    g.items.push(v);
    if (!v.anulada) g.total += num(v.total);
  }
  const met = Object.entries(st.metodo).sort((a, b) => b[1] - a[1]);
  return `
  <header class="page-head">
    <div class="ph-row"><h1>Ventas</h1><button class="icon-btn" data-sync aria-label="Estado"></button><button class="icon-btn solid" data-act="vender" aria-label="Nueva venta">${ic("plus")}</button></div>
    ${segHtml("sales", [["hoy", "Hoy"], ["semana", "Semana"], ["mes", "Mes"], ["30d", "30 días"], ["todo", "Año"]], S.salesPeriod)}
    <button class="btn ghost block cierre-btn" data-act="cierre">${ic("wallet")} Cierre de caja del día</button>
  </header>
  <section class="card">
    <p class="muted small">${periodLabel(S.salesPeriod)}</p>
    <div class="big-num">${money(st.total)}</div>
    <div class="kpi-row">
      <div><small>Ventas</small><b>${st.n}</b></div>
      <div><small>Artículos</small><b>${qty(st.unidades)}</b></div>
      <div><small>Promedio</small><b>${money(st.n ? st.total / st.n : 0)}</b></div>
      ${st.conCosto ? `<div><small>Ganancia</small><b class="green-t">${money(st.ganancia)}</b></div>` : ""}
    </div>
    ${chartHtml(st.buckets)}
    ${met.length ? `<div class="met-row">${met.map(([m, v]) => `<span class="met">${ic((METODOS.find((x) => x.id === m) || METODOS[0]).icon)} ${esc(m)} <b>${money(v)}</b></span>`).join("")}</div>` : ""}
  </section>
  ${st.top.length ? `<section class="card"><div class="card-head"><h3>Más vendidos</h3></div>${topHtml(st.top)}</section>` : ""}
  <section class="sales-list">
    ${groups.length ? groups.map((g) => `
      <div class="day-head"><span>${U.dayLabel(g.t)}</span><b>${money(g.total)}</b></div>
      <div class="card flush">${g.items.map(saleRow).join("")}</div>`).join("")
      : `<div class="empty-state">${ic("receipt")}<p>No hay ventas en este periodo.</p><button class="btn primary" data-act="vender">${ic("cart")} Registrar venta</button></div>`}
    ${st.list.length > S.salesLimit ? `<button class="btn ghost block" data-moresales>Ver más ventas</button>` : ""}
  </section>
  <div class="spacer"></div>`;
}
document.addEventListener("click", (e) => {
  if (e.target.closest("[data-moresales]")) { S.salesLimit += 60; render(true); }
});
function saleRow(v) {
  const items = v.items || [];
  const names = items.slice(0, 2).map(itemText).join(", ") + (items.length > 2 ? ` +${items.length - 2}` : "");
  const m = METODOS.find((x) => x.id === v.metodo) || METODOS[0];
  return `<button class="sale ${v.anulada ? "void" : ""}" data-sale="${v.id}">
    <span class="sale-ico">${ic(m.icon)}</span>
    <span class="sale-main"><b>${esc(names)}</b><small>${[U.fmtTime(v.t), esc(v.por || ""), v.anulada ? "Anulada" : ""].filter(Boolean).join(" · ")}</small></span>
    <b class="sale-total">${money(v.total)}</b>
  </button>`;
}

// ───────────────────────── Vista: Más ─────────────────────────
function viewMas() {
  const theme = localStorage.getItem("inv-theme") || "auto";
  const accent = curAccent();
  const isOwner = S.mode === "cloud" && S.negocio.owner === S.user.uid;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) && !navigator.standalone;
  const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  return `
  <header class="page-head"><div class="ph-row"><h1>Más</h1><button class="icon-btn" data-sync aria-label="Estado"></button></div></header>

  ${!standalone && (installEvt || ios) ? `
  <section class="card install">
    <div class="row gap"><span class="stat-ico teal">${ic("download")}</span><div class="grow"><b>Instalar la app</b><p class="muted small">${installEvt ? "Ábrela desde tu pantalla de inicio, a pantalla completa." : "En Safari toca Compartir y luego “Agregar a inicio”."}</p></div>
    ${installEvt ? `<button class="btn primary sm" data-install>Instalar</button>` : ""}</div>
  </section>` : ""}

  <h4 class="sec-title">Negocio</h4>
  <section class="card flush">
    <button class="set" data-set="nombre">${ic("store")}<span><b>Nombre</b><small>${esc(S.negocio.nombre || "Sin nombre")}</small></span>${ic("chev")}</button>
    <button class="set" data-set="dias">${ic("clock")}<span><b>Aviso de vencimiento</b><small>${S.negocio.diasAviso} días antes</small></span>${ic("chev")}</button>
    <button class="set" data-set="margen">${ic("calendar")}<span><b>Venta después de vencer</b><small>${margenMeses() ? `Se puede vender hasta ${margenTexto()} después` : "No se venden productos vencidos"}</small></span>${ic("chev")}</button>
  </section>

  <h4 class="sec-title">Tu perfil</h4>
  <section class="card flush">
    <button class="me-row" data-editme>${avatarHtml(myPerfil(), "lg")}<span><b>${esc(S.user.name || "Sin nombre")}</b><small>${S.mode === "cloud" ? esc(userLabel(S.user.email)) + (isOwner ? " · Dueño" : "") : "Toca para poner tu nombre y avatar"}</small></span><span class="link sm">Editar</span></button>
  </section>

  <h4 class="sec-title">Personas</h4>
  ${S.mode === "cloud" ? `
  <section class="card flush">${S.negocio.members.map((m) => {
    const [puid, pf] = [...S.perfiles.entries()].find(([, x]) => x.email === m) || [null, null];
    const me = m === S.user.email;
    const own = puid && puid === S.negocio.owner;
    return `<div class="member-row">${avatarHtml(pf || { nombre: userLabel(m).replace("@", "") }, "")}
      <span class="grow"><b>${esc(pf?.nombre || userLabel(m))}${me ? ` <i class="tag-mini">Tú</i>` : ""}${own ? ` <i class="tag-mini own">Dueño</i>` : ""}</b><small>${esc(userLabel(m))}</small></span>
      ${isOwner && !me ? `<button class="btn ghost sm owner-btn" data-mkowner="${esc(m)}" data-ouid="${esc(puid || "")}">${ic("crown")} Hacer dueño</button><button class="icon-btn sm" data-rm="${esc(m)}" data-rmuid="${esc(puid || "")}" aria-label="Quitar">${ic("x")}</button>` : ""}
    </div>`;
  }).join("")}</section>
  ${isOwner ? `
  <section class="card invite-card">
    <div class="row gap"><span class="stat-ico teal">${ic("users")}</span><div class="grow"><b>Invitar a alguien</b><p class="muted small">Comparte el enlace por WhatsApp. La persona elige su usuario, contraseña y avatar, y entra directo.</p></div></div>
    ${S.negocio.invite ? `
      <div class="code-box"><small class="muted">Código</small><code>${esc(fmtInvite(S.negocio.invite))}</code><button class="icon-btn sm" data-copycode aria-label="Copiar código">${ic("copy")}</button></div>
      <div class="row gap-s"><button class="btn primary grow" data-shareinv>${ic("share")} Compartir enlace</button><button class="btn ghost grow" data-copyinv>${ic("link")} Copiar enlace</button></div>
      <button class="link sm block-link" data-newinv>Crear un enlace nuevo (el anterior deja de servir)</button>`
    : `<button class="btn primary block" data-newinv>${ic("link")} Crear enlace de invitación</button>`}
  </section>` : `<p class="muted small pad">Solo el dueño puede invitar personas nuevas.</p>`}
  ` : `
  <section class="card">
    <div class="row gap"><span class="stat-ico amber">${ic("phone")}</span><div class="grow"><b>Modo local</b><p class="muted small">Los datos se guardan solo en este teléfono.</p></div></div>
    <p class="muted small mt">Para que otras personas vean y editen el mismo inventario desde su celular, conecta Firebase (gratis). Los pasos están en el archivo <b>README.md</b>.</p>
  </section>`}

  <h4 class="sec-title">Apariencia</h4>
  <section class="card look-card">
    ${segHtml("theme", [["auto", "Automático"], ["light", "Claro"], ["dark", "Oscuro"]], theme).replace('class="seg"', 'class="seg full"')}
    <p class="look-label">Color</p>
    <div class="accents" role="radiogroup" aria-label="Color de la app">${ACCENTS.map(([k, name, sw]) => `
      <button class="accent-opt ${k === accent ? "on" : ""}" data-accent="${k}" style="--sw:${sw}" role="radio" aria-checked="${k === accent}" aria-label="${name}"><i></i><span>${name}</span></button>`).join("")}
    </div>
    <label class="switch look-sound"><input type="checkbox" data-anim ${document.documentElement.classList.contains("anim-on") ? "checked" : ""}><span class="sw"></span><span><b>Animaciones</b><small>Fondo en movimiento, efectos y transiciones. Apágalas si tu celular va lento.</small></span></label>
    <label class="switch"><input type="checkbox" data-sound ${soundOn() ? "checked" : ""}><span class="sw"></span><span><b>Sonidos</b><small>Al escanear y al registrar una venta</small></span></label>
  </section>

  <h4 class="sec-title">Datos</h4>
  <section class="card flush">
    <button class="set" data-act="actividad">${ic("activity")}<span><b>Historial de cambios</b><small>Quién hizo qué y cuándo</small></span>${ic("chev")}</button>
    <button class="set" data-act="parados">${ic("box")}<span><b>Productos sin movimiento</b><small>Lo que no se vende hace tiempo</small></span>${ic("chev")}</button>
    <button class="set" data-labels>${ic("barcode")}<span><b>Códigos y etiquetas</b><small>Crea códigos propios e imprime etiquetas</small></span>${ic("chev")}</button>
    <button class="set" data-backup>${ic("download")}<span><b>Descargar respaldo</b><small>Archivo con productos, lotes y ventas</small></span>${ic("chev")}</button>
    <label class="set">${ic("upload")}<span><b>Restaurar respaldo</b><small>Agrega o actualiza datos desde un archivo</small></span>${ic("chev")}<input type="file" accept="application/json,.json" data-restore hidden></label>
    <button class="set" data-csv>${ic("receipt")}<span><b>Exportar ventas (Excel)</b><small>Archivo CSV de todas las ventas</small></span>${ic("chev")}</button>
  </section>

  ${S.mode === "cloud" ? `<button class="btn ghost block danger-t mt" data-logout>${ic("logout")} Cerrar sesión</button>` : ""}
  <p class="muted small center mt">Inventario v${VERSION} · ${D.prods.length} productos · ${D.ventas.length} ventas</p>
  <div class="spacer"></div>`;
}

function bindMas() {
  const main = $("#main");
  main.querySelector("[data-install]")?.addEventListener("click", async () => {
    installEvt.prompt();
    await installEvt.userChoice.catch(() => {});
    installEvt = null; render(true);
  });
  main.querySelectorAll("[data-seg='theme'] [data-v]").forEach((b) => (b.onclick = () => {
    localStorage.setItem("inv-theme", b.dataset.v); applyTheme(); render(true);
  }));
  main.querySelectorAll("[data-accent]").forEach((b) => (b.onclick = () => {
    localStorage.setItem("inv-accent", b.dataset.accent); applyTheme(); render(true);
  }));
  const anm = main.querySelector("[data-anim]");
  if (anm) anm.onchange = () => {
    localStorage.setItem("inv-anim", anm.checked ? "on" : "off");
    document.documentElement.classList.toggle("anim-on", anm.checked);
    toast(anm.checked ? "Animaciones encendidas ✨" : "Animaciones apagadas", { ms: 1600 });
  };
  const snd = main.querySelector("[data-sound]");
  if (snd) snd.onchange = () => { setSound(snd.checked); if (snd.checked) { unlockAudio(); playSound("scan"); } };
  main.querySelectorAll("[data-set]").forEach((b) => (b.onclick = async () => {
    const k = b.dataset.set;
    if (k === "nombre") {
      const v = await promptBox({ title: "Nombre del negocio", label: "Nombre", value: S.negocio.nombre });
      if (v !== null) saveNegocio({ nombre: v || "Mi negocio" });
    } else if (k === "dias") {
      const v = await promptBox({ title: "Aviso de vencimiento", label: "Avisar cuántos días antes", value: String(S.negocio.diasAviso), inputmode: "numeric" });
      if (v !== null && num(v) > 0) saveNegocio({ diasAviso: Math.round(num(v)) });
    } else if (k === "margen") {
      const opts = [[0, "No vender vencidos"], [1, "1 mes"], [2, "2 meses"], [3, "3 meses"], [4, "4 meses"], [6, "6 meses"]];
      const cur = opts.find(([n]) => n === margenMeses())?.[1] || "";
      const r = await pickOption({ title: "Venta después de vencer", options: opts.map((o) => o[1]), value: cur, other: false, none: false });
      const hit = opts.find(([, l]) => l === r);
      if (hit && hit[0] !== margenMeses()) { saveNegocio({ mesesMargen: hit[0] }); toast(hit[0] ? `Los vencidos se podrán vender ${hit[1]} más` : "Ya no se podrán vender productos vencidos"); }
    }
  }));
  main.querySelector("[data-editme]")?.addEventListener("click", openProfile);
  main.querySelectorAll("[data-mkowner]").forEach((b) => (b.onclick = () => transferOwner(b.dataset.mkowner, b.dataset.ouid)));
  main.querySelectorAll("[data-rm]").forEach((b) => (b.onclick = async () => {
    const email = b.dataset.rm, puid = b.dataset.rmuid;
    const pf = puid ? S.perfiles.get(puid) : null;
    if (!(await confirmBox({ title: "Quitar persona", text: `${pf?.nombre || userLabel(email)} ya no podrá ver ni editar el inventario.`, ok: "Quitar", danger: true }))) return;
    saveNegocio({ members: S.negocio.members.filter((m) => m !== email) });
    if (puid) S.fb.F.deleteDoc(S.fb.F.doc(S.fb.db, "negocios", S.negocio.id, "perfiles", puid)).catch(() => {});
  }));
  const copy = (txt, ok) => (navigator.clipboard?.writeText(txt) || Promise.reject()).then(
    () => toast(ok),
    () => promptBox({ title: "Copia esto", label: "Mantén presionado el texto para copiarlo", value: txt, ok: "Listo" })
  );
  main.querySelector("[data-copycode]")?.addEventListener("click", () => copy(fmtInvite(S.negocio.invite), "Código copiado"));
  main.querySelector("[data-copyinv]")?.addEventListener("click", () => copy(inviteLink(S.negocio.invite), "Enlace copiado"));
  main.querySelector("[data-shareinv]")?.addEventListener("click", async () => {
    const url = inviteLink(S.negocio.invite);
    const text = `Te invito al inventario de "${S.negocio.nombre}". Abre el enlace, elige tu usuario y contraseña, y listo:`;
    if (navigator.share) {
      try { await navigator.share({ title: "Invitación", text, url }); return; }
      catch (e) { if (e.name === "AbortError") return; }
    }
    copy(`${text} ${url}`, "Invitación copiada. Pégala en WhatsApp.");
  });
  main.querySelector("[data-newinv]")?.addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    if (S.negocio.invite && !(await confirmBox({ title: "Enlace nuevo", text: "El enlace y el código anteriores dejarán de funcionar. Las personas que ya entraron no se ven afectadas.", ok: "Crear enlace nuevo" }))) return;
    btn.disabled = true;
    try { await createInvite(); toast("Enlace de invitación listo"); }
    catch (err) {
      console.error(err);
      btn.disabled = false;
      toast(err.code === "permission-denied" ? "Falta actualizar las reglas de Firestore (ver instrucciones)" : "No se pudo crear el enlace: " + err.message, { type: "error", ms: 6000 });
    }
  });
  main.querySelector("[data-logout]")?.addEventListener("click", async () => {
    if (!(await confirmBox({ title: "Cerrar sesión", text: "Tus datos quedan guardados en la nube.", ok: "Cerrar sesión" }))) return;
    localStorage.removeItem("inv-nid:" + S.user.uid);
    S.fb.A.signOut(S.fb.auth);
  });
  main.querySelector("[data-backup]").onclick = exportBackup;
  main.querySelector("[data-labels]").onclick = () => openLabels();
  main.querySelector("[data-csv]").onclick = exportCsv;
  main.querySelector("[data-restore]").onchange = (e) => { const f = e.target.files[0]; e.target.value = ""; if (f) importBackup(f); };
}

/** El dueño pasa el cargo a otra persona del negocio. */
async function transferOwner(email, puid) {
  const pf = puid ? S.perfiles.get(puid) : null;
  const name = pf?.nombre || userLabel(email);
  if (!puid) { toast(`${name} todavía no entró a la app. Pídele que entre una vez y vuelve a intentarlo.`, { type: "error", ms: 4500 }); return; }
  const ok = await confirmBox({
    title: "Pasar el cargo de dueño",
    text: `${name} será el nuevo dueño: podrá invitar y quitar personas, y pasar el cargo a otro. Tú seguirás en el negocio con todos tus datos, pero ya no podrás hacer esas tres cosas.`,
    ok: `Sí, ${name} será dueño`,
  });
  if (!ok) return;
  const { F, db } = S.fb;
  try {
    await F.updateDoc(F.doc(db, "negocios", S.negocio.id), { owner: puid });
  } catch (e) { toast("No se pudo pasar el cargo: " + e.message, { type: "error" }); return; }
  S.negocio.owner = puid;
  commit([logOp("edit", `pasó el cargo de dueño a ${name}`)]);
  derive(); render(true);
  toast(`Ahora ${name} es el dueño`, { type: "ok" });
}

function saveNegocio(changes) {
  Object.assign(S.negocio, changes);
  if (S.mode === "local") {
    localStorage.setItem("inv-negocio", JSON.stringify({ nombre: S.negocio.nombre, diasAviso: S.negocio.diasAviso, mesesMargen: S.negocio.mesesMargen }));
  } else {
    const { F, db } = S.fb;
    F.updateDoc(F.doc(db, "negocios", S.negocio.id), changes).catch((e) => toast("No se pudo guardar: " + e.message, { type: "error" }));
    if (changes.nombre && S.negocio.invite && S.negocio.owner === S.user.uid)
      F.updateDoc(F.doc(db, "invitaciones", S.negocio.invite), { nombre: changes.nombre }).catch(() => {});
  }
  derive(); render(true);
}

function applyTheme() {
  const t = localStorage.getItem("inv-theme") || "auto";
  const dark = t === "dark" || (t === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
  const accent = curAccent();
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.documentElement.dataset.accent = accent;
  const a = ACCENTS.find(([k]) => k === accent);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? a[4] : a[3]);
}
matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", applyTheme);

// ───────────────────────── Escrituras ─────────────────────────
function logOp(tipo, texto, extra = {}) {
  return { type: "set", col: "actividad", id: U.uid(), data: { t: Date.now(), por: S.user.name || "Yo", uid: S.user.uid || "", tipo, texto, ...extra } };
}
async function commit(ops) {
  if (S.mode === "local") {
    const acts = S.store.all("actividad");
    if (acts.length > 600) acts.sort((a, b) => a.t - b.t).slice(0, acts.length - 500).forEach((a) => ops.push({ type: "del", col: "actividad", id: a.id }));
  }
  try {
    const p = S.store.apply(ops);
    if (S.mode === "cloud") p.catch((e) => { console.error(e); toast("No se pudo guardar en la nube: " + (e.code || e.message), { type: "error", ms: 5000 }); });
    else await p;
    return true;
  } catch (e) {
    console.error(e);
    toast("No se pudo guardar: " + e.message, { type: "error" });
    return false;
  }
}
const stamp = () => ({ actualizado: Date.now(), por: S.user.name || "" });

// ───────────────────────── Stock descuadrado ─────────────────────────
/** Cubre los lotes en negativo descontando de los otros lotes del mismo producto (los que se venden primero). */
async function fixNegative(pid) {
  const p = D.byId.get(pid), i = D.info.get(pid);
  if (!p || !i?.neg) return;
  const pos = [...i.lotes].sort((a, b) => (loteEstado(a.vence).st === "dead") - (loteEstado(b.vence).st === "dead") || fefo(a, b));
  const ops = [];
  let falta = 0;
  for (const nl of i.negLotes) {
    let deficit = -num(nl.cantidad);
    ops.push({ type: "inc", col: "lotes", id: nl.id, field: "cantidad", by: deficit });
    for (const l of pos) {
      if (deficit <= 1e-9) break;
      const have = num(l.cantidad) - (l._t || 0);
      const take = Math.min(have, deficit);
      if (take <= 0) continue;
      l._t = (l._t || 0) + take;
      deficit -= take;
    }
    falta += deficit;
  }
  for (const l of pos) if (l._t) { ops.push({ type: "inc", col: "lotes", id: l.id, field: "cantidad", by: -l._t }); delete l._t; }
  const unit = baseUnit(p);
  const text = falta > 1e-9
    ? `Se descontarán ${qty(i.neg - falta)} de los otros lotes y el resto (${qty(falta)}) quedará en 0. Después cuenta cuántas ${plural(unit, 2)} hay de verdad y agrégalas con “+ Stock”.`
    : `Se descontarán ${qty(i.neg)} ${plural(unit, i.neg)} de los otros lotes de ${p.nombre}, empezando por el que se vende primero. El total no cambia; solo se ordena.`;
  if (!(await confirmBox({ title: "Corregir stock", text, ok: "Corregir" }))) return;
  ops.push(logOp("edit", `corrigió el stock descuadrado de ${p.nombre}`, { pid }));
  if (await commit(ops)) toast("Stock corregido", { type: "ok" });
}

// ───────────────────────── Productos sin movimiento ─────────────────────────
const staleDays = () => { const d = +localStorage.getItem("inv-stale"); return [30, 60, 90, 180].includes(d) ? d : 60; };
/** Productos con stock que no se venden hace `days` días (los recién creados no cuentan). */
function staleList(days = staleDays()) {
  const lim = Date.now() - days * 86400000;
  const out = [];
  for (const p of D.prods) {
    const i = D.info.get(p.id);
    if (!i || i.vendible <= 0) continue;
    if (p.creado && p.creado > lim) continue;
    const last = D.lastSaleT.get(p.id);
    if (last && last >= lim) continue;
    const unitCost = num(p.costo) || num(p.precio);
    out.push({ p, i, last, valor: i.vendible * unitCost, aCosto: !!num(p.costo) });
  }
  return out.sort((a, b) => b.valor - a.valor || U.cmpText(a.p.nombre, b.p.nombre));
}
function openStale() {
  let days = staleDays();
  const body = () => {
    const list = staleList(days);
    const total = list.reduce((a, x) => a + x.valor, 0);
    return `
      ${segHtml("stale", [[30, "30 días"], [60, "60 días"], [90, "90 días"], [180, "6 meses"]], days).replace('class="seg"', 'class="seg full"')}
      ${list.length ? `<div class="stale-sum"><b>${list.length} producto${list.length > 1 ? "s" : ""}</b> sin ventas en ${days === 180 ? "6 meses" : days + " días"}<span>${money(total)} parados en stock</span></div>
      <div class="card flush">${list.slice(0, 200).map(({ p, i, last, valor, aCosto }) => `
        <button class="mini stale-row" data-sp="${p.id}">
          ${thumb(p, "sm")}
          <span class="mini-txt"><b>${esc(p.nombre)}</b><small>${last ? `Última venta hace ${Math.floor((Date.now() - last) / 86400000)} días` : "Sin ventas registradas"} · ${esc(breakdown(p, i.vendible))}</small></span>
          <span class="stale-val"><b>${money(valor)}</b><small>${aCosto ? "a costo" : "a precio"}</small></span>
        </button>`).join("")}</div>
      ${list.length > 200 ? `<p class="muted small center mt">Se muestran los 200 de más valor.</p>` : ""}
      <p class="hint mt">Ideas: ponlos más a la vista, haz una oferta o compra menos la próxima vez. El valor se calcula con el costo (o el precio, si no tiene costo).</p>`
      : `<div class="empty-state small">${ic("check")}<p>Todos los productos con stock se vendieron en ${days === 180 ? "los últimos 6 meses" : `los últimos ${days} días`}.</p></div>`}`;
  };
  openSheet({
    title: "Productos sin movimiento",
    cls: "tall",
    body: `<div data-stale>${body()}</div>`,
    refresh(el) { el.querySelector("[data-stale]").innerHTML = body(); },
    mount(el) {
      el.querySelector(".sheet-body").addEventListener("click", (e) => {
        const seg = e.target.closest("[data-seg='stale'] [data-v]");
        if (seg) { days = +seg.dataset.v; localStorage.setItem("inv-stale", days); el.querySelector("[data-stale]").innerHTML = body(); return; }
        const r = e.target.closest("[data-sp]");
        if (r) { e.stopPropagation(); openProduct(r.dataset.sp); }
      });
    },
  });
}

// ───────────────────────── Hoja: Detalle de producto ─────────────────────────
function openProduct(id) {
  const p0 = D.byId.get(id);
  if (!p0) return;
  openSheet({
    title: p0.nombre,
    cls: "tall",
    defer: "detail",
    body: productBody(id),
    refresh(el) {
      const p = D.byId.get(id);
      if (!p) return closeSheet();
      el.querySelector(".sheet-head h2").textContent = p.nombre;
      const b = el.querySelector(".sheet-body");
      const y = b.scrollTop;
      b.innerHTML = productBody(id);
      b.scrollTop = y;
      hydratePhotos(el);
    },
    mount(el) {
      hydratePhotos(el);
      el.querySelector(".sheet-body").addEventListener("click", (e) => {
        const t = e.target.closest("[data-pa]");
        if (!t) return;
        e.stopPropagation();
        const a = t.dataset.pa;
        if (a === "vender") {
          if (S.cartOpen) {
            const p = D.byId.get(id), pres = getPres(p, "");
            const why = canAdd(p, pres);
            if (why) return toast(`${p.nombre}: ${why}`, { type: "error" });
            addToCart(id); closeSheet(); refreshSheets(); toast(`+1 ${p.nombre} en la venta`);
          } else { addToCart(id); openCart(); }
        }
        else if (a === "lote") openLoteForm(id);
        else if (a === "editlote") openLoteForm(id, t.dataset.id);
        else if (a === "editar") openProductForm(id);
        else if (a === "foto") viewPhoto(D.byId.get(id));
        else if (a === "label") openLabels([id]);
        else if (a === "vence") quickExpiry(id, t.dataset.id);
        else if (a === "fixneg") fixNegative(id);
      });
    },
  });
}

function productBody(id) {
  const p = D.byId.get(id);
  const i = D.info.get(id);
  const ps = presList(p);
  const unit = baseUnit(p);
  const precio = num(p.precio), costo = num(p.costo);
  const margen = precio && costo ? ((precio - costo) / precio) * 100 : null;
  const ventasP = D.lastSales.get(id) || [];
  const minPres = ps.find((x) => x.id === p.stockMinPor) || ps[0];
  const rows = [
    [p.tipo === "Tienda" ? "box" : "pill", p.tipo === "Tienda" ? "Envase" : "Forma farmacéutica", p.forma],
    ["tag", "Marca", p.marca],
    ["pill", "Principio activo", p.principio],
    ["store", "Laboratorio", p.laboratorio],
    ["box", "Detalle", p.presentacion],
    ["tag", "Categoría", p.categoria],
    ["truck", "Proveedor", p.proveedor],
    ["pin", "Ubicación", p.ubicacion],
    ["alert", "Avisar cuando queden", num(p.stockMin) ? presQtyText(p, minPres, num(p.stockMin) / minPres.factor) : ""],
  ].filter((r) => r[2]);
  const labelable = ps.filter((x) => x.codigo && toEan13(x.codigo));
  return `
  <div class="pd-top">
    <button class="pd-photo ${p.foto ? "" : "ph " + (p.tipo === "Tienda" ? "t" : "f")}" ${p.foto ? 'data-pa="foto"' : ""} aria-label="Foto">
      ${p.foto ? `<img src="${p.foto}" alt="" decoding="async" data-hd="${p.id}">` : ic(p.tipo === "Tienda" ? "store" : "pill")}
    </button>
    <div class="pd-head">
      <div class="chips-inline">${p.tipo ? `<span class="tag ${p.tipo === "Tienda" ? "t" : "f"}">${esc(p.tipo)}</span>` : ""}${p.forma ? `<span class="tag">${esc(p.forma)}</span>` : ""}${p.receta ? `<span class="tag rx-tag">Receta</span>` : ""}${p.categoria ? `<span class="tag">${esc(p.categoria)}</span>` : ""}</div>
      <div class="pd-price">${precio ? money(precio) : '<span class="muted">Sin precio</span>'}${ps.length > 1 || unit !== "unidad" ? `<small> / ${esc(unit)}</small>` : ""}</div>
      ${costo ? `<small class="muted">Costo ${money(costo)}${margen !== null ? ` · margen ${Math.round(margen)}%` : ""}</small>` : ""}
    </div>
  </div>
  <div class="kpi-row boxed">
    <div><small>${i.qDead ? "Vendible" : "Stock"}</small><b class="${i.agotado ? "red" : i.bajo ? "amber" : ""}">${qty(i.vendible)}</b><small>${i.qDead ? `<span class="red">+${qty(i.qDead)} para retirar</span>` : esc(plural(unit, i.stock))}</small></div>
    <div><small>Vendidos 30 d</small><b>${qty(D.sold30.get(id) || 0)}</b><small>${esc(plural(unit, D.sold30.get(id) || 0))}</small></div>
    ${(() => { const e = i.lotes.map((l) => loteEstado(l.vence)).find((x) => x.st !== "dead" && x.st !== "none");
      return `<div><small>${e?.st === "grace" ? "Vencido" : "Vence"}</small><b class="${e?.st === "grace" ? "coral" : e?.st === "warn" ? "amber" : i.noVendible && !e ? "red" : ""}">${!e ? (i.noVendible ? "Vencido" : "—") : e.st === "grace" ? (e.dl === 0 ? "Hoy" : e.dl + " d") : e.d <= 99 ? e.d + " d" : U.fmtDay(i.lotes.find((l) => l.vence && loteEstado(l.vence).st === e.st)?.vence).replace(/^\d+ /, "")}</b>${e?.st === "grace" ? `<small class="coral">${e.dl === 0 ? "último día para vender" : `para vender · ${U.dayMonth(e.lim)}`}</small>` : ""}</div>`; })()}
  </div>
  ${ps.length > 1 && i.vendible > 0 ? `<p class="stock-break">${ic("box")} ${esc(breakdown(p, i.vendible))}</p>` : ""}
  ${i.neg ? `<div class="exp-note dead neg-note">${ic("alert")}<span><b>Stock descuadrado: se vendieron ${qty(i.neg)} ${esc(plural(unit, i.neg))} más de lo que había en ${i.negLotes.length > 1 ? "unos lotes" : "un lote"}</b><small>Pasa cuando dos celulares venden lo último a la vez sin internet. Corrígelo para que el stock sea el real.</small><button type="button" class="btn sm danger" data-pa="fixneg">${ic("check")} Corregir ahora</button></span></div>` : ""}
  ${i.noVendible ? `<div class="exp-note dead">${ic("ban")}<span><b>Hay ${qty(i.qDead)} ${esc(plural(unit, i.qDead))} vencid${i.qDead === 1 ? "a" : "as"}${margenMeses() ? ` hace más de ${margenTexto()}` : ""}</b><small>Ya no se pueden vender. Retíralas del estante y elimina o corrige el lote.</small></span></div>`
    : i.enMargen ? `<div class="exp-note grace">${ic("clock")}<span><b>${i.graceEnd === 0 ? "Hoy es el último día para vender el lote vencido" : `Lote vencido: se puede vender ${i.graceEnd === 1 ? "hasta mañana" : `${i.graceEnd} días más`}`}</b><small>Al vender se usa primero este lote. Después del margen de ${margenTexto()} ya no se podrá vender.</small></span></div>` : ""}
  <div class="pd-actions">
    <button class="btn primary" data-pa="vender" ${i.vendible > 0 ? "" : "disabled"}>${ic("cart")} Vender</button>
    <button class="btn ghost" data-pa="lote">${ic("plus")} Stock</button>
    <button class="btn ghost" data-pa="editar">${ic("edit")} Editar</button>
  </div>

  ${ps.length > 1 ? `<h4 class="sub">Presentaciones y precios</h4>
  <div class="card flush">${ps.map((x) => `
    <div class="pres-line">
      <span class="pres-name"><b>${esc(x.nombre)}</b><small>${x.factor > 1 ? `${unitsText(p, x.factor)}` : "unidad base"}${x.codigo ? ` · ${esc(x.codigo)}` : ""}</small></span>
      <b class="pres-price">${x.precio ? money(x.precio) : '<i class="muted">Sin precio</i>'}</b>
    </div>`).join("")}</div>` : ""}

  ${labelable.length ? `<button class="label-row" data-pa="label">${ic("printer")}<span><b>Imprimir etiqueta${labelable.length > 1 ? "s" : ""}</b><small>${labelable.map((x) => esc(ps.length > 1 ? x.nombre : x.codigo)).join(" · ")}</small></span>${ic("chev", "chev")}</button>` : ""}

  <h4 class="sub">Lotes y vencimientos</h4>
  ${i.lotes.length || i.negLotes.length ? `<div class="card flush">${i.negLotes.map((l) => `<div class="lote is-neg">
      <button class="lote-btn" data-pa="editlote" data-id="${l.id}">
        <span class="lote-q"><b>${qty(num(l.cantidad))}</b><small>${esc(plural(unit, 2).slice(0, 9))}</small></span>
        <span class="lote-main"><b>${l.vence ? expiryLabel(l.vence) : "Sin vencimiento"}</b><small>Vendido de más · toca para poner la cantidad real</small></span>
      </button>
      <button class="lote-date danger" data-pa="fixneg">${ic("alert")}<span>Corregir</span></button>
    </div>`).join("")}${i.lotes.map((l) => {
    const e = loteEstado(l.vence), d = e.d;
    const cls = { none: "", ok: "ok", warn: "warn", grace: "grace", dead: "danger" }[e.st];
    return `<div class="lote ${e.st === "dead" ? "is-dead" : ""}">
      <button class="lote-btn" data-pa="editlote" data-id="${l.id}">
        <span class="lote-q"><b>${qty(l.cantidad)}</b><small>${esc(plural(unit, l.cantidad).slice(0, 9))}</small></span>
        <span class="lote-main"><b>${l.vence ? expiryLabel(l.vence) : "Sin vencimiento"}</b><small>${[ps.length > 1 ? breakdown(p, num(l.cantidad)) : "", l.lote ? "Lote " + esc(l.lote) : "", esc(l.nota || "")].filter(Boolean).join(" · ") || "Toca para editar"}</small></span>
      </button>
      <button class="lote-date ${cls}" data-pa="vence" data-id="${l.id}" aria-label="Cambiar vencimiento">${ic(e.st === "dead" ? "ban" : e.st === "grace" ? "clock" : "calendar")}<span>${d === null ? "Poner fecha" : e.st === "grace" ? `Vencido<small>hasta ${U.dayMonth(e.lim)}</small>` : e.st === "dead" ? "Ya no<small>se vende</small>" : U.venceText(d).replace("Vence ", "")}</span></button>
    </div>`;
  }).join("")}</div>`
  : `<div class="empty-inline">${ic("box")}<span>Sin stock. Toca <b>Stock</b> para agregar.</span></div>`}

  ${p.tipo === "Farmacia" ? `<h4 class="sub">Ficha del medicamento</h4>${fichaHtml(p)}` : ""}

  ${rows.length || (p.descripcion && p.tipo !== "Farmacia") || p.notas ? `<h4 class="sub">Información</h4>
  <div class="card flush info">
    ${rows.map(([icn, l, v]) => `<div class="info-row">${ic(icn)}<span><small>${l}</small><b>${esc(v)}</b></span></div>`).join("")}
    ${p.descripcion && p.tipo !== "Farmacia" ? `<div class="info-row">${ic("info")}<span><small>Uso o descripción</small><p>${esc(p.descripcion)}</p></span></div>` : ""}
    ${p.notas ? `<div class="info-row">${ic("edit")}<span><small>Notas</small><p>${esc(p.notas)}</p></span></div>` : ""}
  </div>` : ""}

  ${ventasP.length ? `<h4 class="sub">Últimas ventas</h4><div class="card flush">${ventasP.map((v) => {
    const it = v.items.filter((x) => x.productoId === id);
    const tot = it.reduce((a, x) => a + num(x.cantidad) * num(x.precio), 0);
    return `<button class="sale" data-sale="${v.id}"><span class="sale-main"><b>${esc(it.map((x) => `${qty(x.cantidad)} ${x.presentacion && num(x.factor) > 1 ? plural(x.presentacion, x.cantidad) : plural(unit, x.cantidad)}`).join(" + "))} · ${money(tot)}</b><small>${U.fmtDateTime(v.t)} · ${esc(v.por || "")}</small></span>${ic("chev", "chev")}</button>`;
  }).join("")}</div>` : ""}
  ${p.actualizado ? `<p class="muted small center mt">Actualizado ${U.ago(p.actualizado)}${p.por ? " por " + esc(p.por) : ""}</p>` : ""}`;
}

function viewPhoto(p) {
  if (!p?.foto) return;
  openSheet({ title: p.nombre, cls: "photo", body: `<img class="full-photo" src="${p.foto}" alt="" data-hd="${p.id}">`, mount: hydratePhotos });
}

// ───────────────────────── Hoja: Formulario de producto ─────────────────────────
// Formas farmacéuticas frecuentes → unidad sugerida para contar el stock.
const FORMAS = [
  ["Tableta", "tableta"], ["Cápsula", "cápsula"], ["Comprimido", "comprimido"], ["Gragea", "gragea"],
  ["Jarabe", "frasco"], ["Suspensión", "frasco"], ["Gotas", "frasco"], ["Solución", "frasco"],
  ["Ampolla", "ampolla"], ["Inyectable", "ampolla"], ["Crema", "tubo"], ["Gel", "tubo"], ["Pomada", "tubo"],
  ["Óvulo", "óvulo"], ["Supositorio", "supositorio"], ["Sublingual (SL)", "tableta"], ["Pastilla", "pastilla"],
  ["Polvo / sobre", "sobre"], ["Spray", "frasco"], ["Colirio", "frasco"], ["Parche", "parche"], ["Inhalador", "inhalador"],
];
// Envases / formas de venta de tienda → unidad sugerida.
const ENVASES = [
  ["Unidad", "unidad"], ["Botella", "botella"], ["Lata", "lata"], ["Bolsa", "bolsa"], ["Caja", "caja"],
  ["Paquete", "paquete"], ["Sachet", "sachet"], ["Frasco", "frasco"], ["Tetra pack", "unidad"], ["Barra", "barra"],
  ["Pieza", "pieza"], ["Por kilo", "kg"], ["Por litro", "litro"], ["Por metro", "metro"],
];
const formasDe = (tipo) => (tipo === "Tienda" ? ENVASES : FORMAS);
const UNIDADES_SUG = new Set(["unidad", ...FORMAS.map(([, u]) => u), ...ENVASES.map(([, u]) => u)]);
const PRES_POR_TIPO = {
  Farmacia: [["tira", 10], ["blíster", 10], ["caja", 20], ["caja", 100], ["frasco", 30], ["sobre", 10], ["ampolla", 5], ["paquete", 10], ["docena", 12], ["display", 12], ["bolsa", 100]],
  Tienda: [["pack", 6], ["media docena", 6], ["docena", 12], ["paquete", 12], ["caja", 24], ["fardo", 6], ["display", 20], ["bolsa", 10], ["tira", 10], ["cajón", 12], ["arroba", 25]],
};
const UNIDADES_FARMA = ["unidad", "tableta", "cápsula", "comprimido", "frasco", "ampolla", "sobre", "tubo", "óvulo"];
const UNIDADES_TIENDA = ["unidad", "botella", "lata", "bolsa", "paquete", "kg", "litro", "pieza", "metro"];
function formaChipsHtml(tipo, value) {
  const list = formasDe(tipo);
  const known = list.some(([n]) => n === value);
  return list.map(([n]) => `<button type="button" class="chip sm ${value === n ? "on" : ""}" data-forma="${esc(n)}">${esc(n)}</button>`).join("")
    + `<button type="button" class="chip sm ${value && !known ? "on" : ""}" data-forma="__otra">Otro…</button>`;
}
const presAddHtml = (tipo) => (PRES_POR_TIPO[tipo] || PRES_POR_TIPO.Farmacia)
  .map(([n, f]) => `<button type="button" class="chip sm" data-padd="${n}" data-pf="${f}">${ic("plus")} ${n} <i>×${f}</i></button>`).join("")
  + `<button type="button" class="chip sm" data-padd="" data-pf="">${ic("plus")} Otra…</button>`;

/** Foto: tomar con la cámara o elegir de la galería. Devuelve un File, "remove" o null. */
function pickPhoto(hasPhoto) {
  return new Promise((resolve) => {
    let result = null;
    openSheet({
      title: "Foto del producto",
      cls: "dialog",
      body: `<div class="photo-actions-list">
        <label class="act-btn">${ic("camera")}<span><b>Tomar foto</b><small>Abre la cámara</small></span><input type="file" accept="image/*" capture="environment" hidden></label>
        <label class="act-btn">${ic("image")}<span><b>Elegir de la galería</b><small>Una foto que ya tienes</small></span><input type="file" accept="image/*" hidden></label>
        ${hasPhoto ? `<button type="button" class="act-btn danger" data-rmphoto>${ic("trash")}<span><b>Quitar foto</b></span></button>` : ""}
      </div>`,
      mount(el) {
        el.querySelectorAll("input[type=file]").forEach((inp) => (inp.onchange = () => {
          const f = inp.files?.[0];
          if (f) { result = f; closeSheet(); }
        }));
        el.querySelector("[data-rmphoto]")?.addEventListener("click", () => { result = "remove"; closeSheet(); });
      },
      onClose: () => resolve(result),
    });
  });
}

/** Hoja para elegir una opción de una lista (con "Otra…" opcional). Devuelve el texto, "" para ninguna o null si se cancela. */
function pickOption({ title, options, value = "", other = true, none = true }) {
  return new Promise((resolve) => {
    let result = null;
    const known = options.includes(value);
    openSheet({
      title,
      cls: "dialog pick",
      body: `<div class="pick-grid">${options.map((o) => `<button type="button" class="pick-opt ${o === value ? "on" : ""}" data-o="${esc(o)}">${esc(o)}</button>`).join("")}</div>
        ${other ? `<label class="field mt"><span>¿No está? Escríbelo</span><div class="affix btn-in"><input data-other value="${known ? "" : esc(value)}" placeholder="Ej.: Jalea"><button type="button" class="btn primary sm" data-useother>Usar</button></div></label>` : ""}`,
      footer: none ? `<button class="btn ghost block" data-none>Sin especificar</button>` : undefined,
      mount(el) {
        el.querySelector(".pick-grid").addEventListener("click", (e) => {
          const b = e.target.closest("[data-o]");
          if (b) { result = b.dataset.o; closeSheet(); }
        });
        const use = () => { const v = el.querySelector("[data-other]").value.trim(); if (v) { result = v; closeSheet(); } };
        el.querySelector("[data-useother]")?.addEventListener("click", use);
        el.querySelector("[data-other]")?.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); use(); } });
        const nb = el.querySelector("[data-none]");
        if (nb) nb.onclick = () => { result = ""; closeSheet(); };
      },
      onClose: () => resolve(result),
    });
  });
}

/** Sugerencias debajo de un campo con lo que ya se escribió antes en otros productos. */
function bindSuggest(input, values) {
  if (!values.length) return;
  const box = document.createElement("div");
  box.className = "sugg";
  box.hidden = true;
  input.closest(".field").append(box);
  const paint = () => {
    const q = U.norm(input.value.trim());
    const list = values.filter((v) => U.norm(v) !== q && (!q || U.norm(v).includes(q))).slice(0, 8);
    box.innerHTML = list.map((v) => `<button type="button" class="chip sm" data-sv="${esc(v)}">${esc(v)}</button>`).join("");
    box.hidden = !list.length;
  };
  input.addEventListener("focus", paint);
  input.addEventListener("input", paint);
  input.addEventListener("blur", () => setTimeout(() => (box.hidden = true), 180));
  box.addEventListener("pointerdown", (e) => e.preventDefault()); // no perder el foco al tocar
  box.addEventListener("click", (e) => {
    const b = e.target.closest("[data-sv]");
    if (!b) return;
    input.value = b.dataset.sv;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    box.hidden = true;
  });
}

const FICHA = [
  ["dosis", "Dosis recomendada", "Ej.: Adultos 1 tableta cada 8 h. Niños según peso…", "pill"],
  ["contraindicaciones", "Contraindicaciones", "¿Quién no debe tomarlo?", "alert"],
  ["efectos", "Efectos secundarios", "Posibles reacciones…", "activity"],
  ["advertencias", "Advertencias y precauciones", "Embarazo, lactancia, alcohol, interacciones…", "info"],
  ["conservacion", "Conservación", "Ej.: Lugar fresco, menor a 30 °C", "box"],
];
const hasFicha = (p) => p && p.tipo === "Farmacia" && !!(p.descripcion || FICHA.some(([k]) => p[k]));

function fichaHtml(p) {
  const items = [["descripcion", "Para qué sirve", "", "check"], ...FICHA].filter(([k]) => p[k]);
  if (!items.length) return `<div class="empty-inline">${ic("info")}<span>Aún no hay ficha. Toca <b>Editar</b> para agregarla.</span></div>`;
  return `<div class="card flush ficha">${items.map(([k, l, , icn]) => `
    <div class="info-row ${k === "contraindicaciones" || k === "advertencias" ? "warn-row" : ""}">${ic(icn)}<span><small>${l}</small><p>${esc(p[k])}</p></span></div>`).join("")}</div>
    <p class="hint mt">Información cargada por la farmacia. Ante dudas, consulta el prospecto o a un profesional de salud.</p>`;
}
function openFicha(pid) {
  const p = D.byId.get(pid);
  if (!p) return;
  openSheet({
    title: p.nombre,
    cls: "tall",
    body: `<div class="chips-inline mb">${p.forma ? `<span class="tag f">${esc(p.forma)}</span>` : ""}${p.principio ? `<span class="tag">${esc(p.principio)}</span>` : ""}${p.presentacion ? `<span class="tag">${esc(p.presentacion)}</span>` : ""}${p.receta ? `<span class="tag rx-tag">Receta</span>` : ""}</div>${fichaHtml(p)}`,
    refresh(el) { const q = D.byId.get(pid); if (q) el.querySelector(".sheet-body").innerHTML = `${fichaHtml(q)}`; },
  });
}


function presRowHtml(x, unit) {
  return `<div class="pres-row" data-prow="${esc(x.id)}">
    <div class="pres-top">
      <label class="field grow"><span>Nombre</span><input data-pn value="${esc(x.nombre || "")}" placeholder="tira, caja, paquete…" autocapitalize="off"></label>
      <label class="field pres-f"><span>Trae</span><div class="affix"><input data-pf inputmode="numeric" value="${esc(U.fieldNum(x.factor))}" placeholder="10"><em data-unitp>${esc(plural(unit, 2))}</em></div></label>
      <button type="button" class="icon-btn sm" data-prm aria-label="Quitar presentación">${ic("trash")}</button>
    </div>
    <label class="field"><span>Precio de venta <i data-psug></i></span><div class="affix"><em>Bs.</em><input data-pp inputmode="decimal" value="${esc(U.fieldNum(x.precio))}" placeholder="0,00"></div></label>
    <label class="field"><span>Código de barras <i>(opcional)</i></span>
      <div class="affix btn-in"><input data-pc value="${esc(x.codigo || "")}" inputmode="numeric" placeholder="Escanea o escribe"><button type="button" class="icon-btn sm" data-pgen aria-label="Generar código propio">${ic("barcode")}</button><button type="button" class="icon-btn sm accent" data-pscan aria-label="Escanear">${ic("scan")}</button></div>
    </label>
    <p class="hint warn-t" data-pdup hidden></p>
  </div>`;
}

function openProductForm(id = null, preset = {}) {
  const p = id ? { ...D.byId.get(id) } : { tipo: "Farmacia", ...preset };
  let foto = p.foto || "";
  let fotoNueva = null, fotoQuitada = false; // foto grande elegida ahora / se quitó la foto
  const isNew = !id;
  const unit0 = baseUnit(p);
  const pres0 = presList(p).slice(1);
  const presOf = (pid) => pres0.find((x) => x.id === pid);
  // Costo y aviso se muestran en la presentación en que se escribieron.
  const costoPres = presOf(p.costoPor) || null;
  const minPres = presOf(p.stockMinPor) || null;
  const costoShown = p.costo ? num(p.costo) * (costoPres?.factor || 1) : "";
  const minShown = p.stockMin ? num(p.stockMin) / (minPres?.factor || 1) : "";
  // Para avisar si se cierra con cambios sin guardar.
  let saved = false, snap = null, formEl = null;
  const formState = () => { const f = formEl?.querySelector("form"); return f ? JSON.stringify([...new FormData(f)]) + "|" + f.querySelectorAll("[data-prow]").length : ""; };
  const dirty = () => !!(fotoNueva || fotoQuitada || (snap !== null && formState() !== snap));
  openSheet({
    title: isNew ? "Nuevo producto" : "Editar producto",
    cls: "tall form",
    defer: "form",
    body: `
    <form class="pform" novalidate autocomplete="off">
      <div class="photo-name">
        <button type="button" class="photo-box ${foto ? "has" : ""}" data-photo aria-label="Foto del producto">
          <span class="photo-img">${foto ? `<img src="${foto}" alt="" decoding="async">` : `${ic("camera")}<small>Foto</small>`}</span>
          <span class="photo-edit" ${foto ? "" : "hidden"}>${ic("edit")}</span>
        </button>
        <label class="field grow"><span>Nombre del producto</span><input name="nombre" value="${esc(p.nombre)}" placeholder="Ej.: Paracetamol 500 mg" autocapitalize="sentences" required></label>
      </div>
      ${isNew ? `<div class="dupname" data-dupname hidden></div>` : ""}

      <div class="seg full" data-tipo>${["Farmacia", "Tienda"].map((t) => `<button type="button" data-v="${t}" class="${p.tipo === t ? "on" : ""}">${ic(t === "Farmacia" ? "pill" : "store")} ${t}</button>`).join("")}</div>

      <div class="fgroup">
        <p class="fgroup-t">${ic("barcode")} Código de barras</p>
        <div class="affix btn-in"><input name="codigo" value="${esc(p.codigo)}" inputmode="numeric" placeholder="Escanea o escribe el código"><button type="button" class="icon-btn sm accent" data-scanfield aria-label="Escanear">${ic("scan")}</button></div>
        <p class="hint warn-t" data-dup hidden></p>
        <button type="button" class="link sm" data-gencode>No tiene código: crear uno propio</button>
      </div>

      <div class="fgroup">
        <p class="fgroup-t">${ic("wallet")} Precio</p>
        <div class="field"><span>Se vende y se cuenta por</span>
          <div class="unit-chips" data-unitchips></div>
          <input name="unidad" value="${esc(unit0)}" placeholder="Escribe la unidad (ej.: rollo)" autocapitalize="off" data-unitotra hidden>
        </div>
        <label class="field"><span>Precio de venta por <b data-unitn>${esc(unit0)}</b></span><div class="affix big-price"><em>Bs.</em><input name="precio" inputmode="decimal" value="${esc(U.fieldNum(p.precio))}" placeholder="0,00"></div></label>
      </div>

      ${isNew ? `
      <div class="fgroup stock-box">
        <p class="fgroup-t">${ic("box")} Stock</p>
        <div class="field"><span>¿Cuántas tienes ahora?</span>
          <div class="qty-line"><input name="cantidad" inputmode="decimal" placeholder="0" class="qty-in"><select name="cantidadPor" data-psel class="unit-sel"></select></div>
          <p class="hint" data-cantconv></p>
        </div>
        ${expiryFieldHtml("vence", "", "¿Cuándo vence?")}
      </div>` : ""}

      <div class="fgroup">
        <p class="fgroup-t">${ic("tag")} <span data-grouptitle>Datos principales</span></p>
        <div class="grid2">
          <div class="field"><span data-formalabel>Forma farmacéutica</span>
            <button type="button" class="pick-btn" data-formapick><span data-formatext></span>${ic("chev", "chev")}</button>
            <input type="hidden" name="forma" value="${esc(p.forma || "")}">
          </div>
          <label class="field"><span>Detalle</span><input name="presentacion" value="${esc(p.presentacion)}" placeholder="${p.tipo === "Tienda" ? "2 L, 500 g…" : "500 mg, 120 ml…"}"></label>
        </div>
        <div class="field"><span>Avísame cuando queden</span>
          <div class="qty-line"><input name="stockMin" inputmode="decimal" value="${esc(U.fieldNum(minShown))}" placeholder="Ej.: 5" class="qty-in"><select name="stockMinPor" data-psel class="unit-sel"></select></div>
        </div>
        <label class="field"><span>Ubicación</span><input name="ubicacion" value="${esc(p.ubicacion)}" placeholder="Estante A-2" data-suggest="ubics"></label>
      </div>

      <p class="more-t">Más opciones <small>(si las necesitas)</small></p>
      <div class="secs">
        <details class="sec" ${pres0.length ? "open" : ""}>
          <summary><span class="sec-ic c1">${ic("box")}</span><span><b>Presentaciones</b><small data-secsub="pres"></small></span>${ic("down", "sec-chev")}</summary>
          <div class="sec-body">
            <p class="hint" data-preshelp></p>
            <div data-prows>${pres0.map((x) => presRowHtml(x, unit0)).join("")}</div>
            <div class="pres-add">${presAddHtml(p.tipo)}</div>
          </div>
        </details>

        <details class="sec" ${p.costo ? "open" : ""}>
          <summary><span class="sec-ic c2">${ic("wallet")}</span><span><b>Costo y ganancia</b><small data-secsub="costo"></small></span>${ic("down", "sec-chev")}</summary>
          <div class="sec-body">
            <div class="field"><span>¿Cuánto te cuesta?</span>
              <div class="qty-line"><div class="affix grow"><em>Bs.</em><input name="costo" inputmode="decimal" value="${esc(U.fieldNum(costoShown))}" placeholder="0,00"></div><select name="costoPor" data-psel class="unit-sel"></select></div>
              <p class="hint" data-margin></p>
            </div>
          </div>
        </details>

        <details class="sec" ${p.principio || p.laboratorio || p.receta || p.marca ? "open" : ""}>
          <summary><span class="sec-ic c3">${ic("tag")}</span><span><b data-sectitle="det">Datos del medicamento</b><small data-secsub="det"></small></span>${ic("down", "sec-chev")}</summary>
          <div class="sec-body">
            <label class="field" data-farma><span>Principio activo</span><input name="principio" value="${esc(p.principio)}" placeholder="Ej.: ibuprofeno" data-suggest="principios"></label>
            <label class="field" data-farma><span>Laboratorio</span><input name="laboratorio" value="${esc(p.laboratorio)}" placeholder="Ej.: Bagó, Inti, Ifarbo" data-suggest="labs"></label>
            <label class="field" data-tienda><span>Marca</span><input name="marca" value="${esc(p.marca || "")}" placeholder="Ej.: PIL, Coca-Cola, Arcor" data-suggest="marcas"></label>
            <label class="switch" data-farma><input type="checkbox" name="receta" ${p.receta ? "checked" : ""}><span class="sw"></span><span><b>Requiere receta</b><small>Te lo recordará al venderlo</small></span></label>
          </div>
        </details>

        <details class="sec" data-farma ${hasFicha(p) ? "open" : ""}>
          <summary><span class="sec-ic c4">${ic("info")}</span><span><b>Para qué sirve y dosis</b><small data-secsub="ficha"></small></span>${ic("down", "sec-chev")}</summary>
          <div class="sec-body">
            <div data-fichaslot></div>
            ${FICHA.map(([k, l, ph]) => `<label class="field"><span>${l}</span><textarea name="${k}" rows="2" placeholder="${esc(ph)}">${esc(p[k] || "")}</textarea></label>`).join("")}
          </div>
        </details>

        <details class="sec" ${p.categoria || p.proveedor || p.notas || (p.descripcion && p.tipo !== "Farmacia") ? "open" : ""}>
          <summary><span class="sec-ic c5">${ic("list")}</span><span><b>Más datos</b><small data-secsub="mas"></small></span>${ic("down", "sec-chev")}</summary>
          <div class="sec-body">
            <label class="field"><span>Categoría</span><input name="categoria" value="${esc(p.categoria)}" placeholder="Analgésicos, bebidas…" data-suggest="cats"></label>
            <label class="field"><span>Proveedor</span><input name="proveedor" value="${esc(p.proveedor)}" placeholder="Nombre del proveedor" data-suggest="provs"></label>
            ${isNew ? `<label class="field"><span>N.º de lote</span><input name="lote" placeholder="Ej.: L2311"></label>` : ""}
            <label class="field" data-descfield><span data-desclabel>Uso o descripción</span><textarea name="descripcion" rows="3" placeholder="¿Para qué sirve? Detalles útiles…">${esc(p.descripcion)}</textarea></label>
            <label class="field"><span>Notas</span><textarea name="notas" rows="2" placeholder="Opcional">${esc(p.notas)}</textarea></label>
          </div>
        </details>
      </div>
      ${!isNew ? `<button type="button" class="btn ghost block danger-t mt" data-del>${ic("trash")} Eliminar producto</button>` : ""}
    </form>`,
    footer: isNew
      ? `<div class="row gap-s"><button class="btn ghost lg save-again" data-saveagain>${ic("plus")} Guardar y otro</button><button class="btn primary lg grow" data-save>${ic("check")} Guardar</button></div>`
      : `<button class="btn primary block lg" data-save>${ic("check")} Guardar cambios</button>`,
    guard: () => !saved && dirty(),
    mount(el) {
      const f = el.querySelector("form");
      formEl = el;
      let tipo = p.tipo || "Farmacia";
      const descField = el.querySelector("[data-descfield]");
      const descHome = descField.parentElement, descNext = descField.nextElementSibling;
      const unitChipsFor = (t) => (t === "Tienda" ? UNIDADES_TIENDA : UNIDADES_FARMA);
      const paintUnitChips = () => {
        const list = unitChipsFor(tipo), cur = f.unidad.value.trim() || "unidad";
        const known = list.includes(cur.toLowerCase());
        el.querySelector("[data-unitchips]").innerHTML = list.map((u) => `<button type="button" class="chip sm ${u === cur.toLowerCase() ? "on" : ""}" data-unit="${esc(u)}">${esc(u)}</button>`).join("")
          + `<button type="button" class="chip sm ${known ? "" : "on"}" data-unit="__otra">${known ? "Otra…" : esc(cur)}</button>`;
        if (known) el.querySelector("[data-unitotra]").hidden = true;
      };
      el.querySelector("[data-unitchips]").addEventListener("click", (e) => {
        const b = e.target.closest("[data-unit]");
        if (!b) return;
        const otra = el.querySelector("[data-unitotra]");
        if (b.dataset.unit === "__otra") { otra.hidden = false; if (unitChipsFor(tipo).includes(f.unidad.value.trim())) f.unidad.value = ""; otra.focus(); }
        else { otra.hidden = true; f.unidad.value = b.dataset.unit; }
        f.unidad.dispatchEvent(new Event("input"));
        el.querySelectorAll("[data-unit]").forEach((x) => x.classList.toggle("on", x === b));
      });
      const paintForma = () => {
        const v = f.forma.value;
        el.querySelector("[data-formatext]").innerHTML = v ? `<b>${esc(v)}</b>` : `<span class="muted">Elegir…</span>`;
      };
      el.querySelector("[data-formapick]").onclick = async () => {
        const r = await pickOption({
          title: tipo === "Tienda" ? "Envase o forma de venta" : "Forma farmacéutica",
          options: formasDe(tipo).map(([n]) => n), value: f.forma.value, other: true,
        });
        if (r === null) return;
        f.forma.value = r;
        paintForma();
        const sug = formasDe(tipo).find(([n]) => n === r)?.[1];
        const cur = f.unidad.value.trim().toLowerCase();
        if (sug && (!cur || UNIDADES_SUG.has(cur))) { f.unidad.value = sug; f.unidad.dispatchEvent(new Event("input")); paintUnitChips(); }
        updateSecs();
      };
      const farma = () => {
        el.querySelectorAll("[data-farma]").forEach((x) => (x.hidden = tipo !== "Farmacia"));
        el.querySelectorAll("[data-tienda]").forEach((x) => (x.hidden = tipo !== "Tienda"));
        if (el.dataset.tipoPintado !== tipo) {
          el.dataset.tipoPintado = tipo;
          const known = formasDe(tipo).some(([n]) => n === f.forma.value);
          if (!known && FORMAS.concat(ENVASES).some(([n]) => n === f.forma.value)) f.forma.value = "";
          el.querySelector("[data-formalabel]").textContent = tipo === "Tienda" ? "Envase" : "Forma farmacéutica";
          el.querySelector('[data-sectitle="det"]').textContent = tipo === "Tienda" ? "Marca" : "Datos del medicamento";
          el.querySelector(".pres-add").innerHTML = presAddHtml(tipo);
          f.presentacion.placeholder = tipo === "Tienda" ? "2 L, 500 g…" : "500 mg, 120 ml…";
          paintForma();
          paintUnitChips();
        }
        // En farmacia, "para qué sirve" va junto a la dosis.
        if (tipo === "Farmacia") { el.querySelector("[data-fichaslot]").append(descField); el.querySelector("[data-desclabel]").textContent = "Para qué sirve"; }
        else { descHome.insertBefore(descField, descNext); el.querySelector("[data-desclabel]").textContent = "Uso o descripción"; }
        updateSecs();
      };
      // Resumen de cada sección cerrada, para ver qué hay sin abrirla.
      function updateSecs() {
        const set = (k, t) => { const s = el.querySelector(`[data-secsub="${k}"]`); if (s) s.textContent = t; };
        const pr = [...el.querySelectorAll("[data-prow]")].map((r) => {
          const n = r.querySelector("[data-pn]").value.trim(), fa = num(r.querySelector("[data-pf]").value);
          return n ? `${n}${fa > 1 ? " ×" + qty(fa) : ""}` : "";
        }).filter(Boolean);
        set("pres", pr.length ? pr.join(" · ") : "¿También lo vendes por tira, caja o paquete?");
        const det = tipo === "Tienda" ? [f.marca.value.trim()] : [f.principio.value.trim(), f.laboratorio.value.trim(), f.receta.checked ? "con receta" : ""];
        set("det", det.filter(Boolean).join(" · ") || (tipo === "Tienda" ? "Marca del producto" : "Principio activo, laboratorio, receta"));
        const fi = FICHA.filter(([k]) => f[k].value.trim()).length + (f.descripcion.value.trim() ? 1 : 0);
        set("ficha", fi ? `${fi} dato${fi > 1 ? "s" : ""} cargado${fi > 1 ? "s" : ""}` : "Indicaciones, dosis, contraindicaciones…");
        set("costo", num(f.costo.value) ? `Costo ${money(num(f.costo.value))}` : "Para ver cuánto ganas");
        const m = [f.categoria.value.trim(), f.proveedor.value.trim()].filter(Boolean);
        set("mas", m.join(" · ") || "Categoría, proveedor, descripción, notas");
      }
      f.addEventListener("input", updateSecs);
      // ¿Ya existe? Evita registrar el mismo producto dos veces.
      if (isNew) {
        const box = el.querySelector("[data-dupname]");
        const check = U.debounce(() => {
          const words = U.norm(f.nombre.value).split(/\s+/).filter((w) => w.length >= 3);
          const sim = words.length ? D.prods.filter((x) => { const n = U.norm(x.nombre); return words.every((w) => n.includes(w)); }).slice(0, 4) : [];
          box.hidden = !sim.length;
          box.innerHTML = sim.length ? `<p>${ic("info")} <b>¿Ya lo tienes registrado?</b> Si llegó más, súmale stock en vez de crearlo otra vez.</p>
            ${sim.map((x) => `<div class="dup-item">${thumb(x, "sm")}<span class="mini-txt"><b>${esc(x.nombre)}</b>${keyChips(x)}</span><button type="button" class="btn ghost sm" data-addto="${x.id}">${ic("plus")} Sumar stock</button></div>`).join("")}` : "";
        }, 220);
        f.nombre.addEventListener("input", check);
        box.addEventListener("click", async (e) => {
          const b = e.target.closest("[data-addto]");
          if (!b) return;
          saved = true;
          await closeSheet();
          openLoteForm(b.dataset.addto, null, { again: true });
        });
        if (f.nombre.value) check();
      }
      f.addEventListener("change", updateSecs);
      // Sugerencias de lo que ya escribiste antes (solo aparecen si hay algo que sugerir).
      el.querySelectorAll("[data-suggest]").forEach((inp) => bindSuggest(inp, D[inp.dataset.suggest] || []));
      el.querySelectorAll("[data-tipo] [data-v]").forEach((b) => (b.onclick = () => {
        tipo = b.dataset.v;
        el.querySelectorAll("[data-tipo] [data-v]").forEach((x) => x.classList.toggle("on", x === b));
        farma();
      }));
      farma();
      const setFoto = (src) => {
        foto = src;
        el.querySelector(".photo-img").innerHTML = src ? `<img src="${src}" alt="">` : `${ic("camera")}<small>Foto</small>`;
        el.querySelector(".photo-box").classList.toggle("has", !!src);
        el.querySelector(".photo-edit").hidden = !src;
      };
      el.querySelector("[data-photo]").onclick = async () => {
        const r = await pickPhoto(!!foto);
        if (!r) return;
        if (r === "remove") { fotoNueva = null; fotoQuitada = true; return setFoto(""); }
        el.querySelector(".photo-box").classList.add("busy");
        try { const full = await U.shrinkImage(r); fotoNueva = full; fotoQuitada = false; setFoto(full); } catch { toast("No se pudo leer la foto", { type: "error" }); }
        el.querySelector(".photo-box").classList.remove("busy");
      };
      paintUnitChips();

      // ── Presentaciones ──
      const unit = () => f.unidad.value.trim() || "unidad";
      const rows = () => [...el.querySelectorAll("[data-prow]")];
      const readPres = () => rows().map((r) => ({
        id: r.dataset.prow,
        nombre: r.querySelector("[data-pn]").value.trim(),
        factor: num(r.querySelector("[data-pf]").value),
        precio: num(r.querySelector("[data-pp]").value),
        codigo: r.querySelector("[data-pc]").value.trim(),
      }));
      const allPres = () => [{ id: "", nombre: unit(), factor: 1 }, ...readPres().filter((x) => x.factor > 1).map((x) => ({ ...x, nombre: x.nombre || "presentación" }))];
      const selInit = { costoPor: costoPres?.id || "", stockMinPor: minPres?.id || "", cantidadPor: "" };
      const refreshSelects = () => {
        const list = allPres();
        el.querySelectorAll("select[data-psel]").forEach((s) => {
          const cur = s.dataset.init === undefined ? selInit[s.name] ?? "" : s.value;
          s.dataset.init = "1";
          s.innerHTML = presOptions(list, list.some((x) => x.id === cur) ? cur : "");
        });
        el.querySelectorAll("[data-unitn]").forEach((b) => (b.textContent = unit()));
        el.querySelectorAll("[data-unitp]").forEach((b) => (b.textContent = plural(unit(), 2)));
        el.querySelector("[data-preshelp]").textContent = `Ejemplo: si una tira trae 10 ${plural(unit(), 2)}, agrega "tira" y pon 10. El stock se sigue contando en ${plural(unit(), 2)}.`;
        const pu = num(f.precio.value);
        rows().forEach((r) => {
          const fa = num(r.querySelector("[data-pf]").value);
          r.querySelector("[data-psug]").textContent = pu && fa > 1 ? `(${fa} × ${money(pu)} = ${money(pu * fa)})` : "";
        });
        margin(); cantConv();
      };
      el.querySelector("[data-prows]").addEventListener("input", refreshSelects);
      f.unidad.addEventListener("input", refreshSelects);
      f.precio.addEventListener("input", refreshSelects);
      const addPres = (nombre = "", factor = "") => {
        const x = { id: U.uid().slice(-8), nombre, factor, precio: "", codigo: "" };
        el.querySelector("[data-prows]").insertAdjacentHTML("beforeend", presRowHtml(x, unit()));
        refreshSelects();
        const r = rows().at(-1);
        r.scrollIntoView({ block: "nearest", behavior: "smooth" });
        r.querySelector(nombre ? "[data-pf]" : "[data-pn]").focus();
      };
      el.querySelector(".pres-add").addEventListener("click", (e) => {
        const b = e.target.closest("[data-padd]");
        if (b) addPres(b.dataset.padd, b.dataset.pf);
      });
      el.querySelector("[data-prows]").addEventListener("click", async (e) => {
        const r = e.target.closest("[data-prow]");
        if (!r) return;
        if (e.target.closest("[data-prm]")) { r.remove(); refreshSelects(); dupAll(); return; }
        if (e.target.closest("[data-pgen]")) { r.querySelector("[data-pc]").value = generateCode(new Set([...usedCodes(), ...formCodes()])); dupAll(); return; }
        if (e.target.closest("[data-pscan]")) { const c = await scanBarcode(); if (c) { r.querySelector("[data-pc]").value = c; dupAll(); } }
      });

      // ── Costo, margen y conversiones ──
      const factorOf = (sel) => allPres().find((x) => x.id === sel.value)?.factor || 1;
      function margin() {
        const pu = num(f.precio.value);
        const cu = num(f.costo.value) / factorOf(f.costoPor);
        const h = el.querySelector("[data-margin]");
        h.textContent = pu && cu ? `Costo por ${unit()} ${money(cu)} · ganas ${money(pu - cu)} por ${unit()} (margen ${Math.round(((pu - cu) / pu) * 100)}%)` : "";
        h.classList.toggle("red", !!(pu && cu && cu > pu));
      }
      function cantConv() {
        const h = el.querySelector("[data-cantconv]");
        if (!h) return;
        const n = num(f.cantidad.value), fa = factorOf(f.cantidadPor);
        h.textContent = n && fa > 1 ? `= ${qty(n * fa)} ${plural(unit(), n * fa)}` : "";
      }
      f.costo.oninput = margin;
      f.costoPor.onchange = margin;
      if (f.cantidad) { f.cantidad.oninput = cantConv; f.cantidadPor.onchange = cantConv; }
      if (isNew) bindExpiryField(el.querySelector('[data-expbtn="vence"]'), f.vence);

      // ── Códigos: únicos en todo el inventario ──
      const formCodes = () => [f.codigo.value.trim(), ...readPres().map((x) => x.codigo)].filter(Boolean);
      const checkCode = (c, selfIdx) => {
        if (!c) return "";
        const other = findByCode(c, id);
        if (other) return `Este código ya es de “${other.p.nombre}${other.pres.factor > 1 ? " (" + other.pres.nombre + ")" : ""}”.`;
        const mine = formCodes();
        const k = codeKey(c);
        if (mine.filter((x, i) => codeKey(x) === k).length > 1) return "Este código está repetido en este producto.";
        return "";
      };
      function dupAll() {
        let bad = "";
        const m1 = checkCode(f.codigo.value.trim());
        const h = el.querySelector("[data-dup]");
        h.hidden = !m1; h.textContent = m1;
        f.codigo.closest(".affix").classList.toggle("err", !!m1);
        el.querySelector("[data-gencode]").hidden = !!f.codigo.value.trim();
        bad = bad || m1;
        rows().forEach((r) => {
          const c = r.querySelector("[data-pc]").value.trim();
          const m = checkCode(c);
          const ph = r.querySelector("[data-pdup]");
          ph.hidden = !m; ph.textContent = m;
          r.querySelector("[data-pc]").closest(".field").classList.toggle("err", !!m);
          r.querySelector("[data-pgen]").hidden = !!c;
          bad = bad || m;
        });
        return bad;
      }
      f.codigo.oninput = dupAll;
      el.querySelector("[data-prows]").addEventListener("input", (e) => { if (e.target.matches("[data-pc]")) dupAll(); });
      el.querySelector("[data-scanfield]").onclick = async () => {
        const c = await scanBarcode();
        if (c) { f.codigo.value = c; dupAll(); }
      };
      el.querySelector("[data-gencode]").onclick = () => {
        f.codigo.value = generateCode(new Set([...usedCodes(), ...formCodes()]));
        dupAll();
        toast("Código propio creado. Al guardar podrás imprimir su etiqueta.");
      };
      refreshSelects();
      dupAll();

      el.querySelector("[data-del]")?.addEventListener("click", async () => {
        const n = D.info.get(id)?.lotes.length || 0;
        const ok = await confirmBox({ title: "Eliminar producto", text: `Se eliminará “${p.nombre}”${n ? ` y sus ${n} lote${n > 1 ? "s" : ""}` : ""}. Las ventas registradas se conservan.`, ok: "Eliminar", danger: true });
        if (!ok) return;
        saved = true;
        const ops = [{ type: "del", col: "productos", id }];
        if (p.fotoHD) ops.push({ type: "del", col: "fotos", id });
        for (const l of S.store.all("lotes")) if (l.productoId === id) ops.push({ type: "del", col: "lotes", id: l.id });
        ops.push(logOp("del", `eliminó ${p.nombre}`));
        await commit(ops);
        closeSheet(2);
        toast("Producto eliminado");
      });

      requestAnimationFrame(() => { snap = formState(); });
      let saving = false;
      const trySave = async (again) => {
        if (saving) return; // evita guardar dos veces si se toca rápido
        saving = true;
        el.querySelectorAll("[data-save],[data-saveagain]").forEach((b) => (b.disabled = true));
        try { await doSave(again); }
        finally { saving = false; el.querySelectorAll("[data-save],[data-saveagain]").forEach((b) => (b.disabled = false)); }
      };
      el.querySelector("[data-save]").onclick = () => trySave(false);
      const sa = el.querySelector("[data-saveagain]");
      if (sa) sa.onclick = () => trySave(true);
      const doSave = async (again) => {
        const nombre = f.nombre.value.trim();
        if (!nombre) { f.nombre.focus(); f.nombre.closest(".field").classList.add("err"); toast("Escribe el nombre del producto", { type: "error" }); return; }
        const pres = readPres();
        for (const [i, x] of pres.entries()) {
          const r = rows()[i];
          if (!x.nombre) { r.querySelector("[data-pn]").focus(); toast("Ponle nombre a la presentación (tira, caja…)", { type: "error" }); return; }
          if (!(x.factor > 1)) { r.querySelector("[data-pf]").focus(); toast(`Indica cuántas ${plural(unit(), 2)} trae la ${x.nombre} (más de 1)`, { type: "error" }); return; }
        }
        const names = pres.map((x) => U.norm(x.nombre));
        if (new Set(names).size !== names.length || names.includes(U.norm(unit()))) { toast("Hay presentaciones con el mismo nombre", { type: "error" }); return; }
        const bad = dupAll();
        if (bad) { el.querySelector(".err input")?.focus(); toast(bad, { type: "error" }); return; }
        const cf = factorOf(f.costoPor), mf = factorOf(f.stockMinPor);
        let pid = id || U.uid();
        // Foto: miniatura en el producto, foto grande aparte.
        let fotoData = { foto: p.foto || "", fotoHD: !!p.fotoHD, fotoV: p.fotoV || 0 };
        const fotoOps = [];
        if (fotoNueva) {
          let th;
          try { th = await toThumb(fotoNueva); } catch { toast("No se pudo preparar la foto", { type: "error" }); return; }
          fotoData = { foto: th, fotoHD: true, fotoV: Date.now() };
          fotoOps.push({ type: "set", col: "fotos", id: pid, data: { data: fotoNueva, t: Date.now() } });
        } else if (fotoQuitada) {
          fotoData = { foto: "", fotoHD: false, fotoV: Date.now() };
          if (p.fotoHD) fotoOps.push({ type: "del", col: "fotos", id: pid });
        }
        const data = {
          nombre, tipo, ...fotoData,
          unidad: unit(),
          precio: num(f.precio.value),
          codigo: f.codigo.value.trim(),
          presentaciones: pres.map((x) => ({ id: x.id, nombre: x.nombre, factor: x.factor, precio: x.precio, codigo: x.codigo })),
          costo: num(f.costo.value) / cf, costoPor: f.costoPor.value,
          stockMin: num(f.stockMin.value) * mf, stockMinPor: f.stockMinPor.value,
          principio: tipo === "Farmacia" ? f.principio.value.trim() : "",
          laboratorio: tipo === "Farmacia" ? f.laboratorio.value.trim() : "",
          receta: tipo === "Farmacia" && f.receta.checked,
          presentacion: f.presentacion.value.trim(), categoria: f.categoria.value.trim(),
          ubicacion: f.ubicacion.value.trim(), proveedor: f.proveedor.value.trim(),
          descripcion: f.descripcion.value.trim(), notas: f.notas.value.trim(),
          forma: f.forma.value.trim(),
          marca: tipo === "Tienda" ? f.marca.value.trim() : "",
          ...Object.fromEntries(FICHA.map(([k]) => [k, tipo === "Farmacia" ? f[k].value.trim() : ""])),
          ...stamp(),
        };
        const ops = [...fotoOps];
        if (isNew) {
          ops.push({ type: "set", col: "productos", id: pid, data: { ...data, creado: Date.now() } });
          const cant = num(f.cantidad.value) * factorOf(f.cantidadPor);
          let txt = `creó ${nombre}`;
          if (cant > 0) {
            ops.push({ type: "set", col: "lotes", id: U.uid(), data: { productoId: pid, cantidad: cant, vence: f.vence.value || "", lote: f.lote.value.trim(), nota: "", creado: Date.now(), ...stamp() } });
            txt += ` con ${unitsText(data, cant)}`;
          }
          ops.push(logOp("new", txt, { pid }));
        } else {
          ops.push({ type: "update", col: "productos", id, data });
          const changed = [];
          if (num(p.precio) !== data.precio) changed.push(`precio ${money(p.precio)} → ${money(data.precio)}`);
          ops.push(logOp("edit", `editó ${nombre}${changed.length ? " (" + changed.join(", ") + ")" : ""}`, { pid }));
          // Si cambió la unidad o se quitaron presentaciones, se quitan del carrito las que ya no existen.
          for (const [k, it] of cart.items) if (it.pid === id && it.pres && !pres.some((x) => x.id === it.pres)) cart.items.delete(k);
        }
        if (await commit(ops)) {
          saved = true;
          closeSheet();
          toast(isNew ? (again ? `“${nombre}” guardado. Ahora el siguiente.` : "Producto guardado") : "Cambios guardados", isNew ? { type: "ok" } : {});
          if (isNew) setTimeout(() => (again ? openProductForm(null, { tipo }) : openProduct(pid)), 280);
        }
      };
    },
  });
}

// ───────────────────────── Hoja: Lote ─────────────────────────
function openLoteForm(pid, loteId = null, opts = {}) {
  const p = D.byId.get(pid);
  const l = loteId ? S.store.get("lotes", loteId) : null;
  const list = presList(p);
  const big = list.at(-1);
  openSheet({
    title: l ? "Editar lote" : "Agregar stock",
    cls: "form",
    body: `
    <p class="muted small">${esc(p.nombre)}</p>
    <form novalidate autocomplete="off">
      <div class="field"><span>${l ? "Cantidad que queda en este lote" : "¿Cuánto llegó?"}</span>
        <div class="qty-line">
          <div class="stepper big">
            <button type="button" data-st="-1" aria-label="Menos">${ic("minus")}</button>
            <input name="cantidad" inputmode="decimal" value="${l ? esc(U.fieldNum(l.cantidad)) : ""}" placeholder="0">
            <button type="button" data-st="1" aria-label="Más">${ic("plus")}</button>
          </div>
          ${list.length > 1 ? `<select name="por" class="unit-sel">${presOptions(list, l ? "" : list.some((x) => x.id === opts.presId) ? opts.presId : big.id)}</select>` : `<span class="unit-tag">${esc(plural(baseUnit(p), 2))}</span>`}
        </div>
      </div>
      <p class="hint" data-conv></p>
      ${expiryFieldHtml("vence", l?.vence || "", "Fecha de vencimiento")}
      <div class="grid2">
        <label class="field"><span>N.º de lote</span><input name="lote" value="${esc(l?.lote || "")}" placeholder="Opcional"></label>
        <label class="field"><span>Nota</span><input name="nota" value="${esc(l?.nota || "")}" placeholder="Opcional"></label>
      </div>
      ${l ? `<button type="button" class="btn ghost block danger-t" data-del>${ic("trash")} Eliminar lote</button>` : `<p class="hint">Cada compra con distinta fecha de vencimiento es un lote. Al vender, se descuenta primero el que vence antes.</p>`}
    </form>`,
    footer: `<button class="btn primary block lg" data-save>${ic("check")} ${l ? "Guardar lote" : "Agregar stock"}</button>`,
    mount(el) {
      const f = el.querySelector("form");
      const factor = () => (f.por ? list.find((x) => x.id === f.por.value)?.factor || 1 : 1);
      const conv = () => {
        const n = num(f.cantidad.value), fa = factor();
        el.querySelector("[data-conv]").textContent = n && fa > 1 ? `= ${unitsText(p, n * fa)}` : "";
      };
      f.cantidad.oninput = conv;
      if (f.por) {
        let prevF = factor();
        f.por.onchange = () => {
          // Al cambiar de presentación se convierte la cantidad escrita.
          const n = num(f.cantidad.value), nf = factor();
          if (n) f.cantidad.value = U.fieldNum(Math.round(((n * prevF) / nf) * 1000) / 1000) || "0";
          prevF = nf; conv();
        };
      }
      el.querySelectorAll("[data-st]").forEach((b) => (b.onclick = () => {
        f.cantidad.value = String(Math.max(0, num(f.cantidad.value) + +b.dataset.st)).replace(".", ",");
        conv();
      }));
      bindExpiryField(el.querySelector('[data-expbtn="vence"]'), f.vence);
      conv();
      if (!l) setTimeout(() => f.cantidad.focus(), 280);
      el.querySelector("[data-del]")?.addEventListener("click", async () => {
        if (!(await confirmBox({ title: "Eliminar lote", text: `Se quitarán ${unitsText(p, l.cantidad)} del stock.`, ok: "Eliminar", danger: true }))) return;
        await commit([{ type: "del", col: "lotes", id: l.id }, logOp("lote", `eliminó un lote de ${p.nombre} (${unitsText(p, l.cantidad)})`, { pid })]);
        closeSheet();
      });
      el.querySelector("[data-save]").onclick = async () => {
        const cantidad = Math.round(num(f.cantidad.value) * factor() * 1000) / 1000;
        if (cantidad <= 0 && !l) { f.cantidad.focus(); toast("Escribe la cantidad", { type: "error" }); return; }
        const data = { cantidad, vence: f.vence.value || "", lote: f.lote.value.trim(), nota: f.nota.value.trim(), ...stamp() };
        const ops = [];
        if (l) {
          ops.push({ type: "update", col: "lotes", id: l.id, data });
          const parts = [];
          if (num(l.cantidad) !== cantidad) parts.push(`${qty(l.cantidad)} → ${unitsText(p, cantidad)}`);
          if ((l.vence || "") !== data.vence) parts.push(`vence ${data.vence ? U.fmtDay(data.vence) : "sin fecha"}`);
          ops.push(logOp("lote", `ajustó un lote de ${p.nombre}${parts.length ? ": " + parts.join(", ") : ""}`, { pid }));
        } else {
          ops.push({ type: "set", col: "lotes", id: U.uid(), data: { ...data, productoId: pid, creado: Date.now() } });
          const shown = f.por && factor() > 1 ? `${qty(num(f.cantidad.value))} ${plural(list.find((x) => x.id === f.por.value).nombre, num(f.cantidad.value))} (${unitsText(p, cantidad)})` : unitsText(p, cantidad);
          ops.push(logOp("lote", `agregó ${shown} a ${p.nombre}${data.vence ? " (vence " + U.fmtDay(data.vence) + ")" : ""}`, { pid }));
        }
        if (await commit(ops)) { closeSheet(); toast(l ? "Lote actualizado" : `+${unitsText(p, cantidad)}`); }
      };
    },
  });
}

/** Cambiar solo la fecha de un lote, directo desde el detalle. */
async function quickExpiry(pid, loteId) {
  const p = D.byId.get(pid), l = S.store.get("lotes", loteId);
  if (!p || !l) return;
  const r = await pickExpiry(l.vence || "");
  if (r === null || r === (l.vence || "")) return;
  await commit([
    { type: "update", col: "lotes", id: l.id, data: { vence: r, ...stamp() } },
    logOp("lote", `cambió el vencimiento de ${p.nombre} a ${r ? U.fmtDay(r) : "sin fecha"}`, { pid }),
  ]);
  toast("Vencimiento actualizado");
}

// ───────────────────────── Hoja: Venta (carrito) ─────────────────────────
// Cada línea del carrito es un producto en una presentación: clave "idProducto|idPresentación".
const cartKey = (pid, presId = "") => `${pid}|${presId || ""}`;
/** Unidades base de un producto que ya están en el carrito (todas sus presentaciones). */
function cartBase(pid, exceptKey = null) {
  let n = 0;
  for (const [k, it] of cart.items) if (it.pid === pid && k !== exceptKey) n += it.qty * getPres(D.byId.get(pid), it.pres).factor;
  return n;
}
/** ¿Se puede sumar `n` de esa presentación? Devuelve "" o el motivo. */
function canAdd(p, pres, n = 1) {
  const i = D.info.get(p.id);
  if (i.vendible <= 0) return i.stock > 0 ? `Solo queda stock vencido${margenMeses() ? ` hace más de ${margenTexto()}` : ""} (ya no se vende)` : "Sin stock";
  const need = cartBase(p.id) + n * pres.factor;
  if (need > i.vendible + 1e-9) return `Solo hay ${breakdown(p, i.vendible)}${cartBase(p.id) ? " (contando lo que ya está en la venta)" : ""}`;
  return "";
}
function addToCart(pid, n = 1, presId = "") {
  const p = D.byId.get(pid);
  if (!p) return;
  const pres = getPres(p, presId);
  const k = cartKey(pid, pres.id);
  const cur = cart.items.get(k);
  if (cur) cur.qty += n;
  else cart.items.set(k, { pid, pres: pres.id, qty: n, price: pres.precio });
  paintCartBadge();
}
const itemLabel = (p, pres) => (pres.factor > 1 || hasPres(p) ? `${p.nombre} · ${pres.nombre}` : p.nombre);

function openCart() {
  unlockAudio();
  openSheet({
    title: "Registrar venta",
    cls: "tall cart",
    onClose: () => { S.cartOpen = false; },
    headExtra: `<button class="link sm" data-empty>Vaciar</button>`,
    body: `
      <div class="search in-sheet">
        ${ic("search")}
        <input data-cq type="search" placeholder="Buscar producto o escribir código" autocomplete="off" enterkeyhint="search">
        <button class="icon-btn sm" data-cclear aria-label="Limpiar" hidden>${ic("x")}</button>
        <button class="icon-btn sm accent" data-cscan aria-label="Escanear">${ic("scan")}</button>
      </div>
      <div class="cfilters" data-cfilters></div>
      <div class="results" data-results hidden></div>
      <div data-items></div>
      <div class="cart-extra" data-extra>
        <div class="field"><span>Forma de pago</span>
          <div class="seg full" data-met>${METODOS.map((m) => `<button type="button" data-v="${m.id}" class="${cart.metodo === m.id ? "on" : ""}">${ic(m.icon)} ${m.id}</button>`).join("")}</div>
        </div>
        <div class="grid2" data-cashrow>
          <label class="field"><span>Paga con</span><div class="affix"><em>Bs.</em><input data-paga inputmode="decimal" placeholder="0,00" value="${esc(cart.paga)}"></div></label>
          <div class="field"><span>Cambio</span><div class="change" data-change>—</div></div>
        </div>
        <label class="field"><span>Nota <i>(opcional)</i></span><input data-nota value="${esc(cart.nota)}" placeholder="Cliente, receta, etc."></label>
        <div class="field"><span>Fecha y hora</span>
          <div class="row gap-s"><button type="button" class="chip ${cart.fecha ? "" : "on"}" data-now>Ahora</button><input type="datetime-local" data-fecha value="${cart.fecha ? U.toLocalInput(cart.fecha) : ""}" class="${cart.fecha ? "" : "dim"}"></div>
        </div>
      </div>`,
    footer: `<div class="cart-foot"><div class="cart-total"><small data-tsub></small><b data-total></b></div><button class="btn primary lg" data-pay>${ic("check")} Cobrar</button></div>`,
    refresh(el) {
      // Si alguien está escribiendo una cantidad o precio, no se repinta la lista (no se pierde el teclado).
      if (document.activeElement?.closest?.("[data-items]") && [...cart.items.values()].every((it) => D.byId.has(it.pid))) { paintAllRows(el); paintTotals(el); }
      else paintItems(el);
      if (!el.querySelector("[data-results]").hidden) el._showResults?.();
    },
    mount(el) {
      S.cartOpen = true;
      const q = el.querySelector("[data-cq]");
      const res = el.querySelector("[data-results]");
      const cadv = {};
      // Filtros rápidos por forma (jarabe, gotas, tableta…) y "Más filtros".
      const paintCFilters = () => {
        const formas = advOptions("forma").slice(0, 14);
        const n = advCount(cadv);
        el.querySelector("[data-cfilters]").innerHTML = formas.length || n
          ? `<div class="chips in-sheet-chips">${formas.map(([v]) => `<button type="button" class="chip sm ${cadv.forma === v ? "on" : ""}" data-cf="${esc(v)}">${esc(v)}</button>`).join("")}<button type="button" class="chip sm ${n && !(n === 1 && cadv.forma) ? "on" : ""}" data-cmore>${ic("filter")} Filtros${n ? ` · ${n}` : ""}</button></div>`
          : "";
      };
      const resRow = (p) => {
        const i = D.info.get(p.id);
        const ps = presList(p);
        const avail = i.vendible > 0 ? `${breakdown(p, i.vendible)}` : i.stock > 0 ? "vencido, ya no se vende" : "agotado";
        const near = i.lotes.find((l) => l.vence && U.daysUntil(l.vence) >= 0);
        return `<div class="res tier-${i.tier} ${i.vendible > 0 ? "" : "off"}">
          <div class="res-top">
            <button class="res-main" data-add="${p.id}" data-pres="" ${i.vendible > 0 ? "" : "disabled"}>${thumb(p, "sm")}
              <span class="mini-txt"><b>${esc(p.nombre)}${p.receta ? ` <i class="rx">Receta</i>` : ""}</b>${keyChips(p)}
                <small class="res-meta"><span class="${i.vendible > 0 ? (i.bajo ? "amber" : "") : "red"}">${ic("box")} ${esc(avail)}</span>${p.ubicacion ? `<span>${ic("pin")} ${esc(p.ubicacion)}</span>` : ""}${expMetaHtml(i)}</small></span>
              <b class="res-price">${money(ps[0].precio)}${ps.length > 1 ? `<small>/${esc(ps[0].nombre)}</small>` : ""}</b>
            </button>
            <button class="res-info" data-info="${p.id}" aria-label="Ver información">${ic("info")}</button>
          </div>
          ${ps.length > 1 && i.vendible > 0 ? `<div class="res-pres">${ps.map((x) => `<button class="chip sm" data-add="${p.id}" data-pres="${x.id}" ${x.factor > i.vendible ? "disabled" : ""}>${esc(x.nombre)} <b>${money(x.precio)}</b></button>`).join("")}</div>` : ""}
        </div>`;
      };
      const showResults = () => {
        const v = q.value.trim();
        const browsing = advCount(cadv) > 0;
        el.querySelector("[data-cclear]").hidden = !v && !browsing;
        res.hidden = !v && !browsing;
        if (res.hidden) return;
        const hit = v ? findByCode(v) : null;
        const list = D.prods.filter((p) => matchAdv(p, cadv) && (!v || U.matches(D.info.get(p.id).hay, v) || hit?.p.id === p.id))
          .sort((a, b) => (hit?.p.id === a.id ? -1 : hit?.p.id === b.id ? 1 : (D.info.get(b.id).vendible > 0) - (D.info.get(a.id).vendible > 0) || D.info.get(b.id).n90 - D.info.get(a.id).n90 || U.cmpText(a.nombre, b.nombre))).slice(0, 40);
        res.innerHTML = list.length ? list.map(resRow).join("") : `<p class="muted small pad">Sin resultados${v ? ` para “${esc(v)}”` : ""}${browsing ? " con este filtro" : ""}.</p>`;
      };
      el.querySelector("[data-cfilters]").addEventListener("click", (e) => {
        const f = e.target.closest("[data-cf]");
        if (f) { cadv.forma = cadv.forma === f.dataset.cf ? "" : f.dataset.cf; paintCFilters(); showResults(); return; }
        if (e.target.closest("[data-cmore]")) openFilters(cadv, () => { paintCFilters(); showResults(); }, (adv) => D.prods.filter((p) => matchAdv(p, adv)).length);
      });
      el.querySelector("[data-cclear]").onclick = () => { q.value = ""; for (const k in cadv) cadv[k] = ""; paintCFilters(); showResults(); q.focus(); };
      paintCFilters();
      el._showResults = showResults;
      q.addEventListener("input", U.debounce(showResults, 100));
      const tryAdd = (p, pres) => {
        const why = canAdd(p, pres);
        if (why) { toast(`${itemLabel(p, pres)}: ${why}`, { type: "error" }); return false; }
        addToCart(p.id, 1, pres.id);
        paintItems(el);
        navigator.vibrate?.(15);
        return true;
      };
      q.addEventListener("keydown", (e) => {
        if (e.key !== "Enter") return;
        e.preventDefault();
        // Lector de códigos Bluetooth/USB: escribe el código y presiona Enter.
        const hit = findByCode(q.value);
        if (hit) { q.value = ""; res.hidden = true; tryAdd(hit.p, hit.pres); return; }
        const first = res.querySelector("[data-add]:not([disabled])");
        if (first) first.click();
      });
      res.addEventListener("click", (e) => {
        const inf = e.target.closest("[data-info]");
        if (inf) return openQuickInfo(inf.dataset.info, { onAdd: (p, pres) => { const ok = tryAdd(p, pres); if (ok) { q.value = ""; showResults(); } return ok; } });
        const b = e.target.closest("[data-add]");
        if (!b || b.disabled) return;
        const p = D.byId.get(b.dataset.add);
        if (tryAdd(p, getPres(p, b.dataset.pres))) { q.value = ""; showResults(); }
      });
      const quickScan = () => {
        q.value = ""; res.hidden = true;
        scanContinuous({
          title: "Escanear productos",
          onCode: (code) => {
            const hit = findByCode(code);
            if (!hit) return { ok: false, msg: "Código no registrado", sub: `${code} · agrégalo en Productos` };
            const { p, pres } = hit;
            const why = canAdd(p, pres);
            if (why) return { ok: false, msg: itemLabel(p, pres), sub: why };
            addToCart(p.id, 1, pres.id);
            paintItems(el);
            const it = cart.items.get(cartKey(p.id, pres.id));
            const g = graceUse(D.info.get(p.id), cartBase(p.id));
            return { ok: true, msg: `+1 ${itemLabel(p, pres)}`, sub: `${qty(it.qty)} en la venta · ${money(it.price)} c/u${p.receta ? " · requiere receta" : ""}${g ? " · " + g.toLowerCase() : ""}` };
          },
          summary: () => { const { t, u } = cartTotal(); return { count: u, countText: qty(u), totalText: money(t) }; },
        }).then(() => paintItems(el));
      };
      el.querySelector("[data-cscan]").onclick = quickScan;
      el.querySelector("[data-empty]").onclick = () => { cart.items.clear(); paintItems(el); paintCartBadge(); };
      el.querySelectorAll("[data-met] [data-v]").forEach((b) => (b.onclick = () => {
        cart.metodo = b.dataset.v;
        el.querySelectorAll("[data-met] [data-v]").forEach((x) => x.classList.toggle("on", x === b));
        paintTotals(el);
      }));
      el.querySelector("[data-paga]").oninput = (e) => { cart.paga = e.target.value; paintTotals(el); };
      el.querySelector("[data-nota]").oninput = (e) => { cart.nota = e.target.value; };
      const fecha = el.querySelector("[data-fecha]"), now = el.querySelector("[data-now]");
      now.onclick = () => { cart.fecha = null; fecha.value = ""; fecha.classList.add("dim"); now.classList.add("on"); };
      fecha.onchange = () => {
        const t = fecha.value ? new Date(fecha.value).getTime() : null;
        cart.fecha = t; fecha.classList.toggle("dim", !t); now.classList.toggle("on", !t);
      };
      const items = el.querySelector("[data-items]");
      items.addEventListener("click", (e) => {
        if (e.target.closest("[data-cscan2]")) return quickScan();
        const fb = e.target.closest("[data-qinfo]");
        if (fb) return openQuickInfo(fb.dataset.qinfo);
        const b = e.target.closest("[data-step],[data-rmitem],[data-setpres]");
        if (!b) return;
        const k = b.closest("[data-item]").dataset.item;
        const it = cart.items.get(k);
        if (!it) return;
        if (b.dataset.rmitem !== undefined) { cart.items.delete(k); paintCartBadge(); return paintItems(el); }
        if (b.dataset.setpres !== undefined) {
          // Cambiar de presentación (p. ej. de tableta a tira): se une si ya estaba.
          const p = D.byId.get(it.pid), pres = getPres(p, b.dataset.setpres);
          if (pres.id === it.pres) return;
          const nk = cartKey(it.pid, pres.id);
          const ex = cart.items.get(nk);
          if (ex) { ex.qty += it.qty; cart.items.delete(k); }
          else {
            // Se reemplaza en el mismo lugar para que la línea no salte al final.
            const entries = [...cart.items.entries()];
            cart.items.clear();
            for (const [kk, vv] of entries) cart.items.set(kk === k ? nk : kk, kk === k ? { pid: it.pid, pres: pres.id, qty: it.qty, price: pres.precio } : vv);
          }
          paintCartBadge();
          return paintItems(el);
        }
        it.qty = Math.max(1, it.qty + +b.dataset.step);
        b.closest("[data-item]").querySelector("[data-qty]").value = U.fieldNum(it.qty) || "1";
        paintAllRows(el); paintTotals(el);
      });
      items.addEventListener("input", (e) => {
        const row = e.target.closest("[data-item]");
        if (!row) return;
        const it = cart.items.get(row.dataset.item);
        if (e.target.matches("[data-qty]")) it.qty = num(e.target.value);
        if (e.target.matches("[data-price]")) it.price = num(e.target.value);
        paintAllRows(el); paintTotals(el);
      });
      el.querySelector("[data-pay]").onclick = () => checkout(el);
      paintItems(el);
      if (!cart.items.size) setTimeout(() => q.focus(), 300);
    },
  });
}

function paintItems(el) {
  const box = el.querySelector("[data-items]");
  for (const [k, it] of [...cart.items]) if (!D.byId.has(it.pid)) cart.items.delete(k);
  if (!cart.items.size) {
    box.innerHTML = `<div class="empty-state small">${ic("cart")}<p>Busca arriba por nombre, o escanea los códigos uno tras otro.</p><button class="btn primary" data-cscan2>${ic("scan")} Escanear productos</button></div>`;
  } else {
    box.innerHTML = `<div class="cart-items">${[...cart.items.entries()].map(([k, it]) => {
      const p = D.byId.get(it.pid);
      const ps = presList(p);
      return `<div class="citem" data-item="${esc(k)}">
        ${thumb(p, "sm")}
        <div class="citem-main">
          <div class="row"><b class="grow citem-name" data-qinfo="${p.id}">${esc(p.nombre)}${p.receta ? ` <i class="rx">Receta</i>` : ""}</b><button class="ficha-btn" data-qinfo="${p.id}" aria-label="Información">${ic("info")}</button><button class="icon-btn xs" data-rmitem aria-label="Quitar">${ic("x")}</button></div>
          ${keyChips(p)}
          ${ps.length > 1 ? `<div class="pres-chips">${ps.map((x) => `<button type="button" class="chip sm ${x.id === it.pres ? "on" : ""}" data-setpres="${x.id}">${esc(x.nombre)}${x.factor > 1 ? ` <i>×${qty(x.factor)}</i>` : ""}</button>`).join("")}</div>` : ""}
          <div class="citem-ctrl">
            <div class="stepper">
              <button type="button" data-step="-1" aria-label="Menos">${ic("minus")}</button>
              <input data-qty inputmode="decimal" value="${esc(U.fieldNum(it.qty) || "")}" aria-label="Cantidad">
              <button type="button" data-step="1" aria-label="Más">${ic("plus")}</button>
            </div>
            <div class="affix price-in"><em>Bs.</em><input data-price inputmode="decimal" value="${esc(U.fieldNum(it.price))}" placeholder="0,00" aria-label="Precio"></div>
          </div>
          <small class="citem-sub" data-sub></small>
        </div>
      </div>`;
    }).join("")}</div>`;
    paintAllRows(el);
  }
  el.querySelector("[data-extra]").hidden = !cart.items.size;
  el.querySelector("[data-empty]").hidden = !cart.items.size;
  paintTotals(el);
}
/** Revisa el stock de todas las líneas (varias líneas pueden ser del mismo producto). */
function paintAllRows(el) {
  for (const [k, it] of cart.items) {
    const row = el.querySelector(`[data-item="${CSS.escape(k)}"]`);
    const p = D.byId.get(it.pid), i = D.info.get(it.pid);
    if (!row || !p || !i) continue;
    const pres = getPres(p, it.pres);
    const used = cartBase(it.pid);
    const over = used > i.vendible + 1e-9;
    const sub = row.querySelector("[data-sub]");
    const unitNote = pres.factor > 1 ? ` · ${unitsText(p, it.qty * pres.factor)}` : "";
    const g = graceUse(i, used);
    sub.innerHTML = over
      ? `<span class="red">Solo hay ${esc(breakdown(p, i.vendible))}${used !== it.qty * pres.factor ? " entre todas sus líneas" : ""}</span>`
      : `Subtotal <b>${money(it.qty * it.price)}</b>${unitNote}${!it.price ? ' · <span class="amber">sin precio</span>' : ""}${g ? `<span class="citem-exp">${ic("clock")} ${esc(g)}</span>` : ""}`;
    row.classList.toggle("over", over);
  }
}
function cartTotal() {
  let t = 0, u = 0;
  for (const it of cart.items.values()) { t += it.qty * it.price; u += it.qty; }
  return { t: Math.round(t * 100) / 100, u };
}
function paintTotals(el) {
  const { t, u } = cartTotal();
  el.querySelector("[data-total]").textContent = money(t);
  el.querySelector("[data-tsub]").textContent = cart.items.size ? `Total · ${qty(u)} artículo${u === 1 ? "" : "s"}` : "Total";
  el.querySelector("[data-pay]").disabled = !cart.items.size;
  const cash = cart.metodo === "Efectivo";
  el.querySelector("[data-cashrow]").hidden = !cash;
  const paga = num(cart.paga);
  const ch = el.querySelector("[data-change]");
  ch.textContent = cash && paga ? money(paga - t) : "—";
  ch.classList.toggle("red", cash && paga > 0 && paga < t);
}

async function checkout(el) {
  const items = [];
  const ops = [];
  // Primero se revisa el stock por producto (sumando todas sus presentaciones).
  const needBy = new Map();
  for (const it of cart.items.values()) {
    const p = D.byId.get(it.pid);
    if (!(it.qty > 0)) return toast(`Revisa la cantidad de ${p.nombre}`, { type: "error" });
    needBy.set(it.pid, (needBy.get(it.pid) || 0) + it.qty * getPres(p, it.pres).factor);
  }
  for (const [pid, need] of needBy) {
    const p = D.byId.get(pid), i = D.info.get(pid);
    if (need > i.vendible + 1e-9) return toast(`No hay suficiente ${p.nombre}: hay ${breakdown(p, i.vendible)}`, { type: "error" });
  }
  // Descuenta primero del lote que vence antes (los vencidos en margen salen primero; los que pasaron el margen no se usan).
  const left = new Map(); // loteId → cantidad que va quedando
  for (const it of cart.items.values()) {
    const p = D.byId.get(it.pid), i = D.info.get(it.pid);
    const pres = getPres(p, it.pres);
    let need = Math.round(it.qty * pres.factor * 1000) / 1000;
    const alloc = [];
    for (const l of i.lotes) {
      if (need <= 1e-9) break;
      if (!vendibleLote(l)) continue;
      const have = left.has(l.id) ? left.get(l.id) : num(l.cantidad);
      const take = Math.min(need, have);
      if (take <= 0) continue;
      left.set(l.id, have - take);
      alloc.push({ loteId: l.id, cantidad: take, vence: l.vence || "", lote: l.lote || "" });
      need -= take;
    }
    items.push({
      productoId: p.id, nombre: p.nombre,
      presId: pres.id, presentacion: pres.factor > 1 || hasPres(p) ? pres.nombre : "", factor: pres.factor,
      cantidad: it.qty, unidades: it.qty * pres.factor,
      precio: it.price, costo: num(p.costo) * pres.factor, lotes: alloc,
    });
  }
  for (const [loteId, rest] of left) {
    const l = S.store.get("lotes", loteId);
    ops.push({ type: "inc", col: "lotes", id: loteId, field: "cantidad", by: -(num(l.cantidad) - rest) });
  }
  const noPrice = items.filter((x) => !x.precio);
  if (noPrice.length && !(await confirmBox({ title: "Productos sin precio", text: `${noPrice.map((x) => x.nombre).join(", ")} ${noPrice.length > 1 ? "van" : "va"} a Bs. 0,00. ¿Continuar?`, ok: "Sí, continuar" }))) return;
  const rx = [...new Set(items.filter((x) => D.byId.get(x.productoId)?.receta).map((x) => x.nombre))];
  if (rx.length && !(await confirmBox({ title: "Requiere receta", text: `${rx.join(", ")} ${rx.length > 1 ? "requieren" : "requiere"} receta médica. ¿El cliente la presentó?`, ok: "Sí, vender", cancel: "Volver" }))) return;
  const { t, u } = cartTotal();
  const vid = U.uid();
  const venta = { t: cart.fecha || Date.now(), items, total: t, unidades: u, metodo: cart.metodo, nota: cart.nota.trim(), por: S.user.name || "", uid: S.user.uid || "", anulada: false };
  if (cart.metodo === "Efectivo" && num(cart.paga)) venta.paga = num(cart.paga);
  ops.push({ type: "set", col: "ventas", id: vid, data: venta });
  const desc = items.length === 1 ? itemText(items[0]) : `${items.length} productos`;
  ops.push(logOp("sale", `vendió ${desc} · ${money(t)}`, { vid }));
  el.querySelector("[data-pay]").disabled = true;
  if (!(await commit(ops))) { el.querySelector("[data-pay]").disabled = false; return; }
  cart.items.clear(); cart.paga = ""; cart.nota = ""; cart.fecha = null;
  paintCartBadge();
  navigator.vibrate?.([20, 40, 20]);
  playSound("sale");
  closeSheet();
  toast(`Venta registrada · ${money(t)}`, { type: "ok", action: "Ver", onAction: () => openSale(vid) });
}
/** "2× Paracetamol (tira)" */
function itemText(it) { return `${qty(it.cantidad)}× ${it.nombre}${it.presentacion && num(it.factor) > 1 ? ` (${it.presentacion})` : ""}`; }
/** Unidades base vendidas en una línea (ventas antiguas no tenían presentaciones). */
function itemUnits(it) { return it.unidades != null ? num(it.unidades) : num(it.cantidad); }

// ───────────────────────── Hoja: Detalle de venta ─────────────────────────
function openSale(id) {
  const body = () => {
    const v = S.store.get("ventas", id);
    if (!v) return `<p class="muted">Esta venta ya no existe.</p>`;
    const gan = (v.items || []).reduce((a, it) => a + (num(it.costo) ? (num(it.precio) - num(it.costo)) * num(it.cantidad) : 0), 0);
    return `
    ${v.anulada ? `<p class="notice danger">${ic("undo")} Venta anulada${v.anuladaPor ? " por " + esc(v.anuladaPor) : ""}${v.anuladaT ? " · " + U.fmtDateTime(v.anuladaT) : ""}. El stock fue devuelto.</p>` : ""}
    <div class="sale-hero ${v.anulada ? "void" : ""}"><small class="muted">${U.dayLabel(v.t)} · ${U.fmtTime(v.t)}</small><div class="big-num">${money(v.total)}</div>
      <p class="muted small">${esc(v.metodo || "Efectivo")}${v.paga ? ` · pagó ${money(v.paga)} · cambio ${money(v.paga - v.total)}` : ""}${v.por ? " · " + esc(v.por) : ""}</p></div>
    <div class="card flush">${(v.items || []).map((it) => `
      <button class="sale" ${D.byId.has(it.productoId) ? `data-open="${it.productoId}"` : ""}>
        ${thumb(D.byId.get(it.productoId) || { tipo: "" }, "sm")}
        <span class="sale-main"><b>${esc(it.nombre)}${it.presentacion && num(it.factor) > 1 ? ` · ${esc(it.presentacion)}` : ""}</b><small>${qty(it.cantidad)} × ${money(it.precio)}${num(it.factor) > 1 ? ` (${qty(itemUnits(it))} u.)` : ""}${(it.lotes || []).filter((l) => l.lote || l.vence).length ? " · " + it.lotes.map((l) => l.lote ? "lote " + esc(l.lote) : U.fmtDay(l.vence)).join(", ") : ""}</small></span>
        <b class="sale-total">${money(num(it.cantidad) * num(it.precio))}</b>
      </button>`).join("")}</div>
    ${gan ? `<p class="muted small mt">Ganancia estimada <b class="green-t">${money(gan)}</b></p>` : ""}
    ${v.nota ? `<p class="mt"><small class="muted">Nota</small><br>${esc(v.nota)}</p>` : ""}
    ${!v.anulada ? `<button class="btn ghost block danger-t mt" data-anular>${ic("undo")} Anular venta</button>` : ""}`;
  };
  openSheet({
    title: "Detalle de venta",
    body: body(),
    refresh(el) { el.querySelector(".sheet-body").innerHTML = body(); },
    mount(el) {
      el.querySelector(".sheet-body").addEventListener("click", async (e) => {
        if (!e.target.closest("[data-anular]")) return;
        const v = S.store.get("ventas", id);
        if (!(await confirmBox({ title: "Anular venta", text: `Se devolverán las unidades al stock y la venta de ${money(v.total)} no contará en los totales.`, ok: "Anular", danger: true }))) return;
        const ops = [];
        for (const it of v.items || []) {
          for (const a of it.lotes || []) {
            if (S.store.get("lotes", a.loteId)) ops.push({ type: "inc", col: "lotes", id: a.loteId, field: "cantidad", by: num(a.cantidad) });
            else if (D.byId.has(it.productoId)) ops.push({ type: "set", col: "lotes", id: a.loteId, data: { productoId: it.productoId, cantidad: num(a.cantidad), vence: a.vence || "", lote: a.lote || "", nota: "Devuelto por venta anulada", creado: Date.now(), ...stamp() } });
          }
        }
        ops.push({ type: "update", col: "ventas", id, data: { anulada: true, anuladaPor: S.user.name || "", anuladaT: Date.now() } });
        ops.push(logOp("void", `anuló una venta de ${money(v.total)}`, { vid: id }));
        if (await commit(ops)) toast("Venta anulada · stock devuelto");
      });
    },
  });
}

// ───────────────────────── Hoja: Historial ─────────────────────────
function openActivity() {
  const body = () => {
    const list = S.store.all("actividad").sort((a, b) => b.t - a.t);
    if (!list.length) return `<div class="empty-state small">${ic("activity")}<p>Aún no hay movimientos.</p></div>`;
    let last = "";
    return list.map((a) => {
      const k = U.isoDay(new Date(a.t));
      const h = k !== last ? `<div class="day-head"><span>${U.dayLabel(a.t)}</span></div>` : "";
      last = k;
      return h + actRow(a, U.fmtTime);
    }).join("");
  };
  openSheet({ title: "Historial de cambios", cls: "tall", body: `<div class="act-list">${body()}</div>`, refresh(el) { el.querySelector(".act-list").innerHTML = body(); } });
}

// ───────────────────────── Respaldo ─────────────────────────
async function exportBackup() {
  toast("Preparando respaldo…", { ms: 8000 });
  let fotos = [];
  try { fotos = await S.store.allFotos(); } catch { toast("No se pudieron incluir las fotos grandes (¿sin internet?). Se guardan las miniaturas.", { type: "error", ms: 5000 }); }
  const data = {
    app: "inventario-farmacia-tienda", version: 1, exportado: new Date().toISOString(),
    negocio: { nombre: S.negocio.nombre, diasAviso: S.negocio.diasAviso, mesesMargen: S.negocio.mesesMargen },
    productos: S.store.all("productos"), lotes: S.store.all("lotes"), ventas: S.store.all("ventas"), fotos,
  };
  U.download(`inventario-respaldo-${U.today()}.json`, JSON.stringify(data));
  toast("Respaldo descargado");
}
async function importBackup(file) {
  let data;
  try { data = JSON.parse(await file.text()); } catch { return toast("El archivo no es un respaldo válido", { type: "error" }); }
  if (!Array.isArray(data.productos)) return toast("El archivo no es un respaldo de esta app", { type: "error" });
  const n = data.productos.length, l = (data.lotes || []).length, v = (data.ventas || []).length;
  if (!(await confirmBox({ title: "Restaurar respaldo", text: `Se agregarán o actualizarán ${n} productos, ${l} lotes y ${v} ventas. Los datos que no estén en el archivo se conservan.`, ok: "Restaurar" }))) return;
  const ops = [];
  for (const col of ["productos", "lotes", "ventas", "fotos"])
    for (const d of data[col] || []) if (d && d.id) { const { id, ...rest } = d; ops.push({ type: "set", col, id: String(id), data: rest }); }
  ops.push(logOp("edit", `restauró un respaldo (${n} productos)`));
  if (await commit(ops)) { toast("Respaldo restaurado"); setTimeout(() => migratePhotos(), 1500); }
}
function exportCsv() {
  const rows = [["Fecha", "Hora", "Producto", "Presentación", "Cantidad", "Unidades", "Precio unitario", "Subtotal", "Costo unitario", "Forma de pago", "Vendedor", "Estado", "Nota"]];
  const ventas = S.store.all("ventas").sort((a, b) => a.t - b.t);
  for (const v of ventas) for (const it of v.items || [])
    rows.push([U.isoDay(new Date(v.t)), U.fmtTime(v.t), it.nombre, it.presentacion || "", String(it.cantidad).replace(".", ","), String(itemUnits(it)).replace(".", ","), String(it.precio).replace(".", ","), String(Math.round(num(it.cantidad) * num(it.precio) * 100) / 100).replace(".", ","), String(it.costo || "").replace(".", ","), v.metodo || "", v.por || "", v.anulada ? "Anulada" : "Válida", v.nota || ""]);
  const csv = "﻿" + rows.map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(";")).join("\r\n");
  U.download(`ventas-${U.today()}.csv`, csv, "text/csv;charset=utf-8");
  toast("Ventas exportadas");
}

// ───────────────────────── Códigos propios y etiquetas ─────────────────────────
const PER_PAGE = 40; // 4 columnas × 10 filas en A4

/** Cada código imprimible: un producto en una presentación. */
function labelEntries() {
  const out = [];
  for (const p of D.prods) for (const pres of presList(p)) if (pres.codigo && toEan13(pres.codigo)) out.push({ key: `${p.id}|${pres.id}`, p, pres });
  return out.sort((a, b) => U.cmpText(a.p.nombre, b.p.nombre) || a.pres.factor - b.pres.factor);
}

function openLabels(preselect = null) {
  const sel = new Map(); // key → copias
  const entries0 = labelEntries();
  if (preselect) entries0.filter((e) => preselect.includes(e.p.id)).forEach((e) => sel.set(e.key, 1));
  else entries0.filter((e) => isOwnCode(e.pres.codigo)).forEach((e) => sel.set(e.key, 1));
  let q = "";
  let only = preselect ? "todos" : "propios";
  const body = () => {
    const all = labelEntries();
    for (const k of [...sel.keys()]) if (!all.some((e) => e.key === k)) sel.delete(k);
    const sin = D.prods.filter((p) => !p.codigo);
    const list = all.filter((e) => (only === "todos" || isOwnCode(e.pres.codigo)) && (!q || U.matches(D.info.get(e.p.id).hay, q)));
    const n = total();
    return `
    ${sin.length ? `<div class="notice info">${ic("barcode")}<span><b>${sin.length} producto${sin.length > 1 ? "s" : ""} sin código.</b> Puedes crearles un código propio a todos de una vez.</span></div>
      <button class="btn ghost block" data-genall>${ic("barcode")} Crear códigos para ${sin.length} producto${sin.length > 1 ? "s" : ""}</button>` : ""}
    <div class="seg full mt" data-lonly>${[["propios", "Códigos propios"], ["todos", "Todos los códigos"]].map(([v, l]) => `<button type="button" data-v="${v}" class="${only === v ? "on" : ""}">${l}</button>`).join("")}</div>
    <div class="search in-sheet mt">${ic("search")}<input data-lq type="search" placeholder="Buscar producto" value="${esc(q)}" autocomplete="off"></div>
    <div class="row lbl-tools"><span class="muted small">${n} etiqueta${n === 1 ? "" : "s"} · ${Math.max(1, Math.ceil(n / PER_PAGE))} hoja${Math.ceil(n / PER_PAGE) > 1 ? "s" : ""} (entran ${PER_PAGE} por hoja)</span><span class="grow"></span>
      <button class="link sm" data-lall>Todos</button><button class="link sm" data-lnone>Ninguno</button></div>
    ${list.length ? `<div class="card flush">${list.map((e) => {
      const on = sel.has(e.key);
      return `<div class="lbl-item ${on ? "on" : ""}" data-lid="${esc(e.key)}">
        <button class="lbl-check" data-ltoggle aria-label="Elegir">${on ? ic("check") : ""}</button>
        <span data-ltoggle>${thumb(e.p, "sm")}</span>
        <span class="mini-txt" data-ltoggle><b>${esc(e.p.nombre)}${hasPres(e.p) ? ` · ${esc(e.pres.nombre)}` : ""}</b><small>${esc(e.pres.codigo)}${isOwnCode(e.pres.codigo) ? " · propio" : ""}</small></span>
        ${on ? `<div class="stepper sm"><button data-lc="-1" aria-label="Menos">${ic("minus")}</button><span>${sel.get(e.key)}</span><button data-lc="1" aria-label="Más">${ic("plus")}</button></div>` : ""}
      </div>`;
    }).join("")}</div>` : `<div class="empty-state small">${ic("barcode")}<p>${all.length ? (only === "propios" ? "No hay códigos propios todavía. Créalos arriba o elige “Todos los códigos”." : "Ningún producto coincide.") : "Aún no hay productos con código."}</p></div>`}
    <p class="hint mt">Consejo: imprime en hojas de etiquetas adhesivas, o en papel normal y recorta por las líneas.</p>`;
  };
  function total() { return [...sel.values()].reduce((a, b) => a + b, 0); }
  openSheet({
    title: "Códigos y etiquetas",
    cls: "tall",
    body: body(),
    footer: `<button class="btn primary block lg" data-print>${ic("printer")} Imprimir etiquetas</button>`,
    refresh(el) { repaint(el); },
    mount(el) {
      const b = el.querySelector(".sheet-body");
      b.addEventListener("input", (e) => { if (e.target.matches("[data-lq]")) { q = e.target.value; repaint(el, true); } });
      b.addEventListener("click", async (e) => {
        const t = e.target;
        const seg = t.closest("[data-lonly] [data-v]");
        if (seg) { only = seg.dataset.v; return repaint(el); }
        if (t.closest("[data-genall]")) {
          const sin = D.prods.filter((p) => !p.codigo);
          if (!(await confirmBox({ title: "Crear códigos", text: `Se creará un código propio y único para ${sin.length} producto${sin.length > 1 ? "s" : ""}. Después podrás imprimir sus etiquetas.`, ok: "Crear códigos" }))) return;
          const used = usedCodes();
          const ops = [];
          for (const p of sin) {
            const c = generateCode(used);
            used.add(c);
            ops.push({ type: "update", col: "productos", id: p.id, data: { codigo: c, ...stamp() } });
            sel.set(`${p.id}|`, 1);
          }
          ops.push(logOp("edit", `creó códigos propios para ${sin.length} producto${sin.length > 1 ? "s" : ""}`));
          if (await commit(ops)) toast("Códigos creados");
          return;
        }
        if (t.closest("[data-lall]")) {
          labelEntries().filter((x) => (only === "todos" || isOwnCode(x.pres.codigo)) && (!q || U.matches(D.info.get(x.p.id).hay, q))).forEach((x) => sel.has(x.key) || sel.set(x.key, 1));
          return repaint(el);
        }
        if (t.closest("[data-lnone]")) { sel.clear(); return repaint(el); }
        const row = t.closest("[data-lid]");
        if (!row) return;
        const k = row.dataset.lid;
        if (t.closest("[data-lc]")) {
          sel.set(k, Math.max(1, Math.min(PER_PAGE, sel.get(k) + +t.closest("[data-lc]").dataset.lc)));
          return repaint(el);
        }
        if (t.closest("[data-ltoggle]")) { sel.has(k) ? sel.delete(k) : sel.set(k, 1); repaint(el); }
      });
      el.querySelector("[data-print]").onclick = () => {
        const byKey = new Map(labelEntries().map((x) => [x.key, x]));
        const items = [];
        for (const [k, n] of sel) { const x = byKey.get(k); if (x) for (let i = 0; i < n; i++) items.push(x); }
        if (!items.length) return toast("Elige al menos una etiqueta", { type: "error" });
        printLabels(items);
      };
      repaint(el);
    },
  });
  function repaint(el, keepFocus = false) {
    const b = el.querySelector(".sheet-body");
    const y = b.scrollTop;
    const focused = keepFocus && document.activeElement?.matches("[data-lq]");
    const pos = focused ? document.activeElement.selectionStart : 0;
    b.innerHTML = body();
    b.scrollTop = y;
    if (focused) { const i = b.querySelector("[data-lq]"); i.focus(); i.setSelectionRange(pos, pos); }
    const n = total();
    const btn = el.querySelector("[data-print]");
    btn.disabled = !n;
    btn.innerHTML = `${ic("printer")} Imprimir ${n || ""} etiqueta${n === 1 ? "" : "s"}`;
  }
}

function printLabels(items) {
  document.getElementById("print-area")?.remove();
  const area = document.createElement("div");
  area.id = "print-area";
  const pic = (p) => p.foto
    ? `<img class="label-pic" src="${p.foto}" alt="">`
    : `<span class="label-pic ph ${p.tipo === "Tienda" ? "t" : "f"}">${ic(p.tipo === "Tienda" ? "store" : "pill")}</span>`;
  area.innerHTML = `<div class="labels">${items.map(({ p, pres }) => `
    <div class="label">
      <div class="label-head">${pic(p)}<div class="label-txt"><div class="label-name">${esc(p.nombre)}</div>
        <div class="label-sub">${hasPres(p) ? `<b>${esc(pres.nombre)}</b>${pres.factor > 1 ? ` · ${esc(unitsText(p, pres.factor))}` : ""}` : esc(p.presentacion || "")}${pres.precio ? ` <span class="label-price">${money(pres.precio)}</span>` : ""}</div></div></div>
      ${ean13Svg(pres.codigo)}
    </div>`).join("")}</div>`;
  document.body.append(area);
  // Solo se ve al imprimir (o al guardar como PDF). Se quita después.
  window.addEventListener("afterprint", () => area.remove(), { once: true });
  const imgs = [...area.querySelectorAll("img")];
  Promise.all(imgs.map((im) => (im.complete ? 0 : new Promise((r) => { im.onload = im.onerror = r; })))).then(() => setTimeout(() => window.print(), 60));
}

// ───────────────────────── Teclado (computadora) ─────────────────────────
document.addEventListener("keydown", (e) => {
  if (!S.store) return;
  const typing = e.target.closest?.("input, textarea, select, [contenteditable]");
  if (e.key === "Escape") {
    if (layerCount()) { e.preventDefault(); popLayers(1); }
    else if (typing) e.target.blur();
    return;
  }
  if (typing || e.ctrlKey || e.metaKey || e.altKey || layerCount()) return;
  if (e.key === "/") { e.preventDefault(); if (S.view !== "productos") go("productos"); setTimeout(() => $("#q")?.focus(), 30); }
  else if (e.key.toLowerCase() === "v") { e.preventDefault(); openCart(); }
  else if (e.key.toLowerCase() === "n") { e.preventDefault(); openProductForm(); }
});

// ───────────────────────── Perfil e invitaciones ─────────────────────────
function myPerfil() {
  return S.perfiles.get(S.user.uid || "") || { nombre: S.user.name, avatar: defaultAvatar(S.user.uid || S.user.name) };
}

function openProfile() {
  const cur = myPerfil();
  const av = { ...(cur.avatar?.c ? cur.avatar : defaultAvatar(S.user.uid || S.user.name)) };
  openSheet({
    title: "Tu perfil",
    cls: "form",
    body: `<form novalidate autocomplete="off">
      ${avatarPickerHtml(av, S.user.name)}
      <label class="field"><span>Tu nombre</span><input name="name" value="${esc(S.user.name)}" placeholder="Ej.: Ana" autocomplete="name"></label>
      ${S.mode === "cloud" ? `<p class="hint">Entras con <b>${esc(userLabel(S.user.email))}</b>.</p>` : `<p class="hint">Tu nombre aparece en el historial de cambios y en las ventas.</p>`}
    </form>`,
    footer: `<button class="btn primary block lg" data-save>${ic("check")} Guardar</button>`,
    mount(el) {
      const f = el.querySelector("form");
      const repaint = bindAvatarPicker(el.querySelector(".av-picker"), av, () => f.name.value.trim());
      f.name.oninput = repaint;
      el.querySelector("[data-save]").onclick = async () => {
        const nombre = f.name.value.trim();
        if (!nombre) { f.name.focus(); return toast("Escribe tu nombre", { type: "error" }); }
        S.user.name = nombre;
        if (S.mode === "local") {
          localStorage.setItem("inv-user", nombre);
          localStorage.setItem("inv-perfil", JSON.stringify({ avatar: av }));
          S.perfiles.set("", { nombre, avatar: { ...av } });
        } else {
          const { F, db, A, auth } = S.fb;
          S.perfiles.set(S.user.uid, { ...(S.perfiles.get(S.user.uid) || {}), nombre, avatar: { ...av } });
          F.setDoc(F.doc(db, "negocios", S.negocio.id, "perfiles", S.user.uid), {
            nombre, avatar: { ...av }, email: S.user.email,
            usuario: isUserEmail(S.user.email) ? S.user.email.split("@")[0] : "", actualizado: Date.now(),
          }, { merge: true }).catch((e) => toast("No se pudo guardar: " + e.message, { type: "error" }));
          if (auth.currentUser) A.updateProfile(auth.currentUser, { displayName: nombre }).catch(() => {});
        }
        closeSheet();
        render(true);
        toast("Perfil guardado");
      };
    },
  });
}

async function createInvite() {
  const { F, db } = S.fb;
  const code = newInviteCode();
  const b = F.writeBatch(db);
  b.set(F.doc(db, "invitaciones", code), { nid: S.negocio.id, nombre: S.negocio.nombre, owner: S.user.uid, creado: Date.now() });
  b.update(F.doc(db, "negocios", S.negocio.id), { invite: code });
  if (S.negocio.invite) b.delete(F.doc(db, "invitaciones", S.negocio.invite));
  await b.commit();
  S.negocio.invite = code;
  render(true);
  return code;
}

// ───────────────────────── Compartir texto ─────────────────────────
async function shareText(text, okMsg = "Copiado. Pégalo en WhatsApp.") {
  if (navigator.share) {
    try { await navigator.share({ text }); return; } catch (e) { if (e.name === "AbortError") return; }
  }
  try { await navigator.clipboard.writeText(text); toast(okMsg); }
  catch { promptBox({ title: "Copia este texto", label: "Mantén presionado para copiarlo", value: text, ok: "Listo" }); }
}
const personName = (v) => S.perfiles.get(v.uid || "")?.nombre || v.por || "Sin nombre";

// ───────────────────────── Cierre de caja ─────────────────────────
function cierreData(day) {
  const from = U.parseDay(day).getTime();
  const to = new Date(U.parseDay(day).getFullYear(), U.parseDay(day).getMonth(), U.parseDay(day).getDate() + 1).getTime();
  const vs = D.ventas.filter((v) => v.t >= from && v.t < to);
  const ok = vs.filter((v) => !v.anulada);
  const r = { day, n: ok.length, anuladas: vs.length - ok.length, anuladoTotal: 0, total: 0, art: 0, gan: 0, conCosto: false, met: {}, per: new Map(), prod: new Map() };
  for (const v of vs) if (v.anulada) r.anuladoTotal += num(v.total);
  for (const v of ok) {
    const t = num(v.total);
    r.total += t;
    const m = v.metodo || "Efectivo";
    r.met[m] = (r.met[m] || 0) + t;
    const k = v.uid || v.por || "?";
    const pe = r.per.get(k) || { name: personName(v), uid: v.uid, n: 0, total: 0 };
    pe.n++; pe.total += t; r.per.set(k, pe);
    for (const it of v.items || []) {
      const q = num(it.cantidad);
      r.art += q;
      if (num(it.costo) > 0) { r.conCosto = true; r.gan += (num(it.precio) - num(it.costo)) * q; }
      const pk = it.productoId + "|" + (it.presId || "");
      const pr = r.prod.get(pk) || { name: it.nombre + (it.presentacion && num(it.factor) > 1 ? ` (${it.presentacion})` : ""), unit: it.presentacion && num(it.factor) > 1 ? it.presentacion : "", q: 0, total: 0 };
      pr.q += q; pr.total += q * num(it.precio); r.prod.set(pk, pr);
    }
  }
  r.prods = [...r.prod.values()].sort((a, b) => b.total - a.total);
  r.pers = [...r.per.values()].sort((a, b) => b.total - a.total);
  return r;
}

function openCierre() {
  let day = U.today();
  const shift = (n) => { const d = U.parseDay(day); d.setDate(d.getDate() + n); day = U.isoDay(d); };
  const body = () => {
    const r = cierreData(day);
    const isToday = day === U.today();
    const metRows = METODOS.filter((m) => r.met[m.id]).map((m) => {
      const v = r.met[m.id];
      return `<div class="cz-row">${ic(m.icon)}<span class="grow"><b>${m.id}</b><span class="meter"><i style="width:${r.total ? (v / r.total) * 100 : 0}%"></i></span></span><b>${money(v)}</b></div>`;
    }).join("");
    return `
    <div class="cz-nav">
      <button class="icon-btn" data-czd="-1" aria-label="Día anterior">${ic("chev", "flip-x")}</button>
      <div class="cz-day"><b>${U.dayLabel(U.parseDay(day).getTime())}</b><small>${U.longDate(U.parseDay(day))}</small></div>
      <button class="icon-btn" data-czd="1" aria-label="Día siguiente" ${isToday ? "disabled" : ""}>${ic("chev")}</button>
    </div>
    ${r.n ? `
    <div class="cz-total"><small>Total vendido</small><div class="big-num">${money(r.total)}</div></div>
    <div class="kpi-row boxed">
      <div><small>Ventas</small><b>${r.n}</b></div>
      <div><small>Artículos</small><b>${qty(r.art)}</b></div>
      <div><small>Promedio</small><b>${money(r.total / r.n)}</b></div>
      ${r.conCosto ? `<div><small>Ganancia</small><b class="green-t">${money(r.gan)}</b></div>` : ""}
    </div>
    <h4 class="sub">Cómo pagaron</h4>
    <div class="card flush cz-list">${metRows}</div>
    ${r.met.Efectivo ? `<p class="hint mt">${ic("cash")} En caja debería haber <b>${money(r.met.Efectivo)}</b> en efectivo por las ventas del día.</p>` : ""}
    ${r.pers.length > 1 || S.mode === "cloud" ? `<h4 class="sub">Quién vendió</h4>
    <div class="card flush cz-list">${r.pers.map((x) => `<div class="cz-row">${avatarHtml(S.perfiles.get(x.uid || "") || { nombre: x.name }, "sm")}<span class="grow"><b>${esc(x.name)}</b><small>${x.n} venta${x.n === 1 ? "" : "s"}</small></span><b>${money(x.total)}</b></div>`).join("")}</div>` : ""}
    <h4 class="sub">Productos vendidos</h4>
    <div class="card flush cz-list">${r.prods.map((x) => `<div class="cz-row"><span class="cz-q">${qty(x.q)}</span><span class="grow"><b>${esc(x.name)}</b></span><b>${money(x.total)}</b></div>`).join("")}</div>
    ${r.anuladas ? `<p class="hint mt">${r.anuladas} venta${r.anuladas > 1 ? "s" : ""} anulada${r.anuladas > 1 ? "s" : ""} (${money(r.anuladoTotal)}), no se cuenta${r.anuladas > 1 ? "n" : ""} en el total.</p>` : ""}`
    : `<div class="empty-state">${ic("receipt")}<p>No hubo ventas este día.</p></div>`}`;
  };
  const text = () => {
    const r = cierreData(day);
    const L = [`*Cierre de caja — ${S.negocio.nombre || "Mi negocio"}*`, U.longDate(U.parseDay(day)), ""];
    if (!r.n) L.push("Sin ventas.");
    else {
      L.push(`Total: *${money(r.total)}* (${r.n} venta${r.n === 1 ? "" : "s"}, ${qty(r.art)} artículos)`);
      for (const m of METODOS) if (r.met[m.id]) L.push(`• ${m.id}: ${money(r.met[m.id])}`);
      if (r.conCosto) L.push(`Ganancia estimada: ${money(r.gan)}`);
      if (r.pers.length > 1 || S.mode === "cloud") { L.push("", "Por persona:"); for (const x of r.pers) L.push(`• ${x.name}: ${money(x.total)} (${x.n})`); }
      if (r.anuladas) L.push("", `Anuladas: ${r.anuladas} (${money(r.anuladoTotal)})`);
    }
    return L.join("\n");
  };
  openSheet({
    title: "Cierre de caja",
    cls: "tall",
    body: body(),
    footer: `<button class="btn primary block lg" data-czshare>${ic("share")} Compartir resumen</button>`,
    refresh(el) { el.querySelector(".sheet-body").innerHTML = body(); },
    mount(el) {
      el.querySelector(".sheet-body").addEventListener("click", (e) => {
        const b = e.target.closest("[data-czd]");
        if (!b || b.disabled) return;
        shift(+b.dataset.czd);
        el.querySelector(".sheet-body").innerHTML = body();
      });
      el.querySelector("[data-czshare]").onclick = () => shareText(text(), "Resumen copiado. Pégalo en WhatsApp.");
    },
  });
}

// ───────────────────────── Pedido para reponer ─────────────────────────
function suggestOrder(p) {
  const i = D.info.get(p.id);
  const min = num(p.stockMin);
  const target = Math.max(min * 2, D.sold30.get(p.id) || 0, min + 1, 1);
  const need = Math.max(Math.ceil(target - i.vendible), 1);
  const list = presList(p);
  const pres = list.slice().reverse().find((x) => x.factor <= need) || list[0];
  return { presId: pres.id, qty: Math.max(1, Math.ceil(need / pres.factor)) };
}

function openPedido() {
  const items = new Map(); // pid → { on, qty, presId }
  for (const p of D.prods) if (D.info.get(p.id).reponer) items.set(p.id, { on: true, ...suggestOrder(p) });
  const groups = () => {
    const g = new Map();
    for (const [pid] of items) {
      const p = D.byId.get(pid);
      if (!p) continue;
      const k = p.proveedor || "Sin proveedor";
      if (!g.has(k)) g.set(k, []);
      g.get(k).push(p);
    }
    return [...g.entries()].sort((a, b) => (a[0] === "Sin proveedor") - (b[0] === "Sin proveedor") || U.cmpText(a[0], b[0]));
  };
  const lineText = (p) => {
    const it = items.get(p.id), pres = getPres(p, it.presId);
    return `• ${p.nombre}${p.presentacion ? " " + p.presentacion : ""} — ${qty(it.qty)} ${plural(pres.nombre, it.qty)}`;
  };
  const body = () => {
    if (!items.size) return `<div class="empty-state">${ic("check")}<p>No hay productos para reponer. ¡Todo en orden!</p></div>`;
    return `<p class="hint">Cantidades sugeridas según lo que vendiste en 30 días y tu aviso de stock bajo. Puedes cambiarlas.</p>` + groups().map(([prov, ps]) => `
      <div class="ped-group">
        <div class="ped-head"><b>${ic("truck")} ${esc(prov)}</b><button class="link sm" data-pshare="${esc(prov)}">${ic("share")} Enviar</button></div>
        <div class="card flush">${ps.map((p) => {
          const it = items.get(p.id), i = D.info.get(p.id), list = presList(p);
          return `<div class="ped-row ${it.on ? "" : "off"}" data-pid="${p.id}">
            <button class="lbl-check" data-ptoggle aria-label="Incluir">${it.on ? ic("check") : ""}</button>
            <span class="grow ped-main"><b>${esc(p.nombre)}</b><small class="${i.agotado ? "red" : "amber"}">${i.agotado ? (i.stock > 0 ? "Sin stock vendible" : "Agotado") : "Quedan " + esc(breakdown(p, i.vendible))}</small></span>
            <span class="ped-ctrl">
              <span class="stepper sm"><button data-pq="-1" aria-label="Menos">${ic("minus")}</button><span>${qty(it.qty)}</span><button data-pq="1" aria-label="Más">${ic("plus")}</button></span>
              ${list.length > 1 ? `<select data-ppres class="ped-sel">${list.map((x) => `<option value="${x.id}" ${x.id === it.presId ? "selected" : ""}>${esc(plural(x.nombre, 2))}</option>`).join("")}</select>` : `<small class="muted">${esc(plural(list[0].nombre, it.qty))}</small>`}
            </span>
          </div>`;
        }).join("")}</div>
      </div>`).join("");
  };
  const text = (onlyProv = null) => {
    const L = [`*Pedido — ${S.negocio.nombre || "Mi negocio"}*`, U.longDate(), ""];
    for (const [prov, ps] of groups()) {
      if (onlyProv && prov !== onlyProv) continue;
      const lines = ps.filter((p) => items.get(p.id).on).map(lineText);
      if (!lines.length) continue;
      if (!onlyProv) L.push(`_${prov}_`);
      L.push(...lines, "");
    }
    return L.join("\n").trim();
  };
  openSheet({
    title: "Pedido para reponer",
    cls: "tall",
    body: body(),
    footer: `<button class="btn primary block lg" data-pedshare ${items.size ? "" : "disabled"}>${ic("share")} Compartir pedido</button>`,
    mount(el) {
      const b = el.querySelector(".sheet-body");
      const repaint = () => { const y = b.scrollTop; b.innerHTML = body(); b.scrollTop = y; };
      b.addEventListener("click", (e) => {
        const sh = e.target.closest("[data-pshare]");
        if (sh) return shareText(text(sh.dataset.pshare), "Pedido copiado. Pégalo en WhatsApp.");
        const row = e.target.closest("[data-pid]");
        if (!row) return;
        const it = items.get(row.dataset.pid);
        if (e.target.closest("[data-ptoggle]")) { it.on = !it.on; return repaint(); }
        const q = e.target.closest("[data-pq]");
        if (q) { it.qty = Math.max(1, it.qty + +q.dataset.pq); repaint(); }
      });
      b.addEventListener("change", (e) => {
        if (!e.target.matches("[data-ppres]")) return;
        items.get(e.target.closest("[data-pid]").dataset.pid).presId = e.target.value;
        repaint();
      });
      el.querySelector("[data-pedshare]").onclick = () => {
        const t = text();
        if (!t.includes("•")) return toast("Elige al menos un producto", { type: "error" });
        shareText(t, "Pedido copiado. Pégalo en WhatsApp.");
      };
    },
  });
}

// ───────────────────────── Información clave y filtros ─────────────────────────
/** Lo que distingue a un producto de otro parecido: forma, detalle, principio, laboratorio o marca. */
function keyInfo(p) {
  const out = [];
  if (p.forma) out.push(p.forma);
  if (p.presentacion) out.push(p.presentacion);
  if (p.principio && U.norm(p.principio) !== U.norm(p.nombre)) out.push(p.principio);
  if (p.laboratorio || p.marca) out.push(p.laboratorio || p.marca);
  return out;
}
const keyChips = (p) => {
  const k = keyInfo(p);
  if (!k.length) return "";
  const first = p.forma ? `<b>${esc(k[0])}</b>` : esc(k[0]);
  return `<span class="kline">${[first, ...k.slice(1).map(esc)].join(" · ")}</span>`;
};

// Filtros avanzados: forma, categoría, laboratorio/marca, proveedor, ubicación.
const ADV = [
  ["forma", "Forma o envase", (p) => p.forma],
  ["categoria", "Categoría", (p) => p.categoria],
  ["lab", "Laboratorio o marca", (p) => p.laboratorio || p.marca],
  ["proveedor", "Proveedor", (p) => p.proveedor],
  ["ubicacion", "Ubicación", (p) => p.ubicacion],
];
const advCount = (adv) => ADV.filter(([k]) => adv[k]).length;
const matchAdv = (p, adv) => ADV.every(([k, , get]) => !adv[k] || (get(p) || "") === adv[k]);
function advOptions(key, base = D.prods) {
  const get = ADV.find(([k]) => k === key)[2];
  const m = new Map();
  for (const p of base) { const v = (get(p) || "").trim(); if (v) m.set(v, (m.get(v) || 0) + 1); }
  return [...m.entries()].sort((a, b) => b[1] - a[1] || U.cmpText(a[0], b[0]));
}
const advChipsHtml = (adv) => ADV.filter(([k]) => adv[k]).map(([k, l]) => `<button class="chip sm on" data-advrm="${k}" title="${esc(l)}">${esc(adv[k])} ${ic("x")}</button>`).join("");

/** Hoja de filtros. adv se modifica en el lugar; onChange se llama al aplicar. */
function openFilters(adv, onChange, countFn) {
  const draft = { ...adv };
  const body = () => {
    const groups = ADV.map(([k, l]) => {
      const opts = advOptions(k);
      if (!opts.length) return "";
      return `<div class="fgroup"><h4 class="sub">${l}</h4><div class="fchips">${opts.map(([v, n]) => `<button type="button" class="chip sm ${draft[k] === v ? "on" : ""}" data-fk="${k}" data-fv="${esc(v)}">${esc(v)} <i>${n}</i></button>`).join("")}</div></div>`;
    }).join("");
    return groups || `<div class="empty-state small">${ic("filter")}<p>Cuando tus productos tengan forma, categoría, laboratorio, proveedor o ubicación, podrás filtrarlos aquí.</p></div>`;
  };
  openSheet({
    title: "Filtrar productos",
    cls: "tall",
    body: body(),
    footer: `<div class="row gap"><button class="btn ghost" data-fclear>Limpiar</button><button class="btn primary grow" data-fapply></button></div>`,
    mount(el) {
      const paintBtn = () => { const n = countFn(draft); el.querySelector("[data-fapply]").textContent = `Ver ${n} producto${n === 1 ? "" : "s"}`; };
      el.querySelector(".sheet-body").addEventListener("click", (e) => {
        const b = e.target.closest("[data-fk]");
        if (!b) return;
        draft[b.dataset.fk] = draft[b.dataset.fk] === b.dataset.fv ? "" : b.dataset.fv;
        el.querySelectorAll(`[data-fk="${b.dataset.fk}"]`).forEach((x) => x.classList.toggle("on", draft[b.dataset.fk] === x.dataset.fv));
        paintBtn();
      });
      el.querySelector("[data-fclear]").onclick = () => { for (const [k] of ADV) draft[k] = ""; el.querySelectorAll("[data-fk]").forEach((x) => x.classList.remove("on")); paintBtn(); };
      el.querySelector("[data-fapply]").onclick = () => { Object.assign(adv, draft); onChange(); closeSheet(); };
      paintBtn();
    },
  });
}

// ───────────────────────── Vista rápida (desde la venta o la búsqueda) ─────────────────────────
function openQuickInfo(pid, opts = {}) {
  const body = () => {
    const p = D.byId.get(pid);
    if (!p) return `<p class="muted">Este producto ya no existe.</p>`;
    const i = D.info.get(pid), ps = presList(p);
    const ne = i.lotes.map((l) => ({ l, e: loteEstado(l.vence) })).find((x) => x.e.st !== "dead" && x.e.st !== "none");
    return `
    <div class="qi-top">
      ${p.foto ? `<img class="qi-photo" src="${p.foto}" alt="">` : `<span class="qi-photo ph ${p.tipo === "Tienda" ? "t" : "f"}">${ic(p.tipo === "Tienda" ? "store" : "pill")}</span>`}
      <div class="qi-head"><b>${esc(p.nombre)}</b>${keyChips(p)}${p.receta ? `<span class="tag rx-tag">Requiere receta</span>` : ""}</div>
    </div>
    <div class="qi-facts">
      <div class="${i.agotado ? "red" : i.bajo ? "amber" : ""}">${ic("box")}<span><small>Disponible</small><b>${i.vendible > 0 ? esc(breakdown(p, i.vendible)) : i.stock > 0 ? "Vencido, no se vende" : "Agotado"}</b></span></div>
      <div>${ic("pin")}<span><small>Ubicación</small><b>${esc(p.ubicacion || "—")}</b></span></div>
      <div class="${ne?.e.st === "grace" ? "coral" : ne?.e.st === "warn" ? "amber" : !ne && i.noVendible ? "red" : ""}">${ic("calendar")}<span><small>${ne?.e.st === "grace" ? "Vencido · se vende hasta" : "Próximo a vencer"}</small><b>${ne ? (ne.e.st === "grace" ? U.shortDay(ne.e.lim) : expiryLabel(ne.l.vence)) : i.noVendible ? "Solo vencidos" : "—"}</b></span></div>
    </div>
    <h4 class="sub">Precios</h4>
    <div class="card flush">${ps.map((x) => {
      const why = opts.onAdd ? canAdd(p, x) : "";
      return `<div class="pres-line"><span class="pres-name"><b>${esc(x.nombre)}</b><small>${x.factor > 1 ? unitsText(p, x.factor) : "precio por " + esc(x.nombre)}</small></span><b class="pres-price">${money(x.precio)}</b>
        ${opts.onAdd ? `<button class="btn ${why ? "ghost" : "primary"} sm" data-qadd="${x.id}" ${why ? "disabled" : ""}>${ic("plus")} Agregar</button>` : ""}</div>`;
    }).join("")}</div>
    ${p.tipo === "Farmacia" ? `<h4 class="sub">Para qué sirve y dosis</h4>${fichaHtml(p)}` : p.descripcion ? `<h4 class="sub">Uso o descripción</h4><div class="card info-row"><p>${esc(p.descripcion)}</p></div>` : ""}
    ${p.notas ? `<h4 class="sub">Notas</h4><div class="card"><p class="pre">${esc(p.notas)}</p></div>` : ""}`;
  };
  openSheet({
    title: "Información",
    cls: "tall",
    body: body(),
    footer: `<button class="btn ghost block" data-qfull>${ic("edit")} Ver producto completo</button>`,
    refresh(el) { el.querySelector(".sheet-body").innerHTML = body(); },
    mount(el) {
      el.querySelector(".sheet-body").addEventListener("click", (e) => {
        const b = e.target.closest("[data-qadd]");
        if (!b || b.disabled) return;
        const p = D.byId.get(pid);
        if (opts.onAdd(p, getPres(p, b.dataset.qadd))) closeSheet();
      });
      el.querySelector("[data-qfull]").onclick = () => openProduct(pid);
    },
  });
}

// ───────────────────────── Agregar: producto nuevo o mercadería ─────────────────────────
function openAddChooser() {
  if (!D.prods.length) return openProductForm();
  openSheet({
    title: "¿Qué quieres agregar?",
    cls: "dialog",
    body: `<div class="photo-actions-list">
      <button type="button" class="act-btn" data-ch="restock">${ic("truck")}<span><b>Llegó mercadería</b><small>Sumar stock a un producto que ya tienes</small></span></button>
      <button type="button" class="act-btn" data-ch="new">${ic("plus")}<span><b>Producto nuevo</b><small>Registrar un producto por primera vez</small></span></button>
      <button type="button" class="act-btn" data-ch="scan">${ic("scan")}<span><b>Escanear código</b><small>Si ya existe, sumas stock; si no, lo creas</small></span></button>
    </div>`,
    mount(el) {
      el.querySelector(".photo-actions-list").addEventListener("click", async (e) => {
        const b = e.target.closest("[data-ch]");
        if (!b) return;
        const ch = b.dataset.ch;
        await closeSheet();
        if (ch === "new") openProductForm();
        else if (ch === "restock") openRestock();
        else {
          const code = await scanBarcode();
          if (!code) return;
          const hit = findByCode(code);
          if (hit) openLoteForm(hit.p.id, null, { presId: hit.pres.id, again: true });
          else openProductForm(null, { codigo: code });
        }
      });
    },
  });
}

/** Elegir un producto existente para sumarle stock. */
function openRestock() {
  let q = "";
  const list = () => {
    const v = q.trim();
    const hit = v ? findByCode(v) : null;
    const ps = D.prods.filter((p) => !v || U.matches(D.info.get(p.id).hay, v) || hit?.p.id === p.id)
      .sort((a, b) => {
        const ra = D.info.get(a.id).reponer, rb = D.info.get(b.id).reponer;
        return (rb - ra) || D.info.get(b.id).n90 - D.info.get(a.id).n90 || U.cmpText(a.nombre, b.nombre);
      }).slice(0, 60);
    if (!ps.length) return `<div class="empty-state small">${ic("search")}<p>No se encontró “${esc(v)}”.</p><button class="btn ghost sm" data-rnew>${ic("plus")} Crearlo como producto nuevo</button></div>`;
    return `${!v && D.t.reponer ? `<p class="hint">Primero los que necesitan reponerse.</p>` : ""}<div class="card flush">${ps.map((p) => {
      const i = D.info.get(p.id);
      return `<button class="mini rs-row" data-rp="${p.id}">${thumb(p, "sm")}<span class="mini-txt"><b>${esc(p.nombre)}</b>${keyChips(p)}</span><span class="rs-stock ${i.agotado ? "red" : i.bajo ? "amber" : ""}">${qty(i.vendible)}<small>${esc(plural(baseUnit(p), i.vendible))}</small></span></button>`;
    }).join("")}</div>`;
  };
  openSheet({
    title: "Llegó mercadería",
    cls: "tall",
    body: `<div class="search in-sheet">${ic("search")}<input data-rq type="search" placeholder="¿Qué producto llegó?" autocomplete="off"><button class="icon-btn sm accent" data-rscan aria-label="Escanear">${ic("scan")}</button></div><div data-rlist>${list()}</div>`,
    refresh(el) { el.querySelector("[data-rlist]").innerHTML = list(); },
    mount(el) {
      const inp = el.querySelector("[data-rq]");
      inp.addEventListener("input", U.debounce(() => { q = inp.value; el.querySelector("[data-rlist]").innerHTML = list(); }, 100));
      inp.addEventListener("keydown", (e) => {
        if (e.key !== "Enter") return;
        e.preventDefault();
        const hit = findByCode(inp.value);
        if (hit) openLoteForm(hit.p.id, null, { presId: hit.pres.id, again: true });
      });
      el.querySelector("[data-rscan]").onclick = async () => {
        const code = await scanBarcode();
        if (!code) return;
        const hit = findByCode(code);
        if (hit) openLoteForm(hit.p.id, null, { presId: hit.pres.id, again: true });
        else if (await confirmBox({ title: "Código nuevo", text: `Ningún producto tiene el código ${code}. ¿Crearlo como producto nuevo?`, ok: "Crear producto" })) openProductForm(null, { codigo: code });
      };
      el.querySelector("[data-rlist]").addEventListener("click", (e) => {
        if (e.target.closest("[data-rnew]")) return openProductForm(null, /^\d{6,}$/.test(q.trim()) ? { codigo: q.trim() } : { nombre: q.trim() });
        const b = e.target.closest("[data-rp]");
        if (b) openLoteForm(b.dataset.rp, null, { again: true });
      });
      setTimeout(() => inp.focus(), 280);
    },
  });
}
