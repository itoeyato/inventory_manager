// Escáner de códigos de barras con la cámara (BarcodeDetector del navegador).
//   scanBarcode()            → lee un código y se cierra.
//   scanContinuous({...})    → venta rápida: la cámara sigue abierta y cada
//                              código se envía a onCode() con sonido y vibración.
// Funciona con la cámara trasera o la frontal (se recuerda la elección).
// Si el navegador no puede leer códigos, se ofrece escribirlos a mano
// (también sirve con lectores de códigos Bluetooth/USB).

import { ic } from "./icons.js";
import { pushLayer, popLayers } from "./layers.js";

const FORMATS = ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "code_93", "itf", "codabar", "qr_code", "data_matrix"];
const SAME_CODE_MS = 1400; // el mismo código no se vuelve a contar antes de este tiempo
const ANY_CODE_MS = 450;   // pausa mínima entre dos lecturas

export const canScan = () => "BarcodeDetector" in window && !!navigator.mediaDevices?.getUserMedia;

export const scanBarcode = () => run({ continuous: false });
/** opts: { onCode(code) → {ok, msg, sub}, summary() → {count, total}, title } */
export const scanContinuous = (opts) => run({ continuous: true, ...opts });

// ── Sonidos cortos (sin archivos) ──
let actx = null;
function beep(ok = true) {
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === "suspended") actx.resume();
    const tones = ok ? [[1760, 0, 0.07]] : [[330, 0, 0.12], [250, 0.14, 0.14]];
    for (const [f, start, dur] of tones) {
      const o = actx.createOscillator(), g = actx.createGain();
      o.type = ok ? "sine" : "square";
      o.frequency.value = f;
      const t0 = actx.currentTime + start;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(ok ? 0.25 : 0.12, t0 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g).connect(actx.destination);
      o.start(t0);
      o.stop(t0 + dur + 0.02);
    }
  } catch {}
}

function run(opts) {
  return new Promise((resolve) => {
    const cont = !!opts.continuous;
    const el = document.createElement("div");
    el.className = "scanner" + (cont ? " continuous" : "");
    el.innerHTML = `
      <video playsinline muted autoplay></video>
      <div class="scan-frame"><span></span></div>
      <div class="scan-top">
        <button class="icon-btn glass" data-close aria-label="Cerrar">${ic("x")}</button>
        <span class="scan-title">${cont ? opts.title || "Venta rápida" : "Apunta al código de barras"}</span>
        <button class="icon-btn glass" data-torch aria-label="Linterna" hidden>${ic("flash")}</button>
        <button class="icon-btn glass" data-flip aria-label="Cambiar cámara" hidden>${ic("flip")}</button>
      </div>
      <p class="scan-msg" hidden></p>
      <div class="scan-panel">
        ${cont ? `
        <div class="scan-last" data-last><span class="scan-hint">Apunta a un código. Cada lectura suma 1 unidad.</span></div>
        <div class="scan-sum"><span data-count></span><b data-total></b></div>` : ""}
        <form class="scan-manual" autocomplete="off">
          <input name="code" inputmode="numeric" placeholder="O escribe el código" enterkeyhint="done" aria-label="Código">
          <button class="btn ghost sm" type="submit">${cont ? "Agregar" : "Usar"}</button>
        </form>
        ${cont ? `<button class="btn primary block lg" data-done>${ic("check")} Listo</button>` : ""}
      </div>`;
    document.body.append(el);
    requestAnimationFrame(() => el.classList.add("open"));

    const video = el.querySelector("video");
    const flipBtn = el.querySelector("[data-flip]");
    const torchBtn = el.querySelector("[data-torch]");
    let facing = localStorage.getItem("inv-cam") === "user" ? "user" : "environment";
    let stream = null, timer = null, done = false, det = null, starting = false, gen = 0;
    let lastCode = "", lastCodeT = 0, lastAnyT = 0;

    const stopCam = () => {
      gen++;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
      stream = null;
      video.srcObject = null;
    };
    const finish = (code) => {
      if (done) return;
      done = true;
      stopCam();
      document.removeEventListener("visibilitychange", onVis);
      el.classList.remove("open");
      setTimeout(() => el.remove(), 200);
      const value = cont ? null : code || null;
      // Esperar a que el historial termine de retroceder antes de seguir,
      // para que una ventana que se abra después no se cierre sola.
      if (code !== undefined) popLayers(1).then(() => resolve(value));
      else setTimeout(() => resolve(value), 0);
    };
    pushLayer(() => finish());

    el.querySelector("[data-close]").onclick = () => popLayers(1);
    el.querySelector("[data-done]")?.addEventListener("click", () => popLayers(1));

    const msg = (t) => { const p = el.querySelector(".scan-msg"); p.textContent = t; p.hidden = !t; };

    // ── Resumen y resultado (modo continuo) ──
    const paintSummary = () => {
      if (!cont || !opts.summary) return;
      const s = opts.summary();
      el.querySelector("[data-count]").textContent = `${s.countText ?? s.count} ${s.count === 1 ? "unidad" : "unidades"} en la venta`;
      el.querySelector("[data-total]").textContent = s.totalText || "";
    };
    let flashT;
    const showResult = (r) => {
      const box = el.querySelector("[data-last]");
      box.className = "scan-last " + (r.ok ? "ok" : "bad");
      box.innerHTML = `<span class="scan-ico">${ic(r.ok ? "check" : "alert")}</span><span><b></b><small></small></span>`;
      box.querySelector("b").textContent = r.msg || "";
      box.querySelector("small").textContent = r.sub || "";
      el.classList.remove("flash-ok", "flash-bad");
      void el.offsetWidth;
      el.classList.add(r.ok ? "flash-ok" : "flash-bad");
      clearTimeout(flashT);
      flashT = setTimeout(() => el.classList.remove("flash-ok", "flash-bad"), 450);
      paintSummary();
    };

    const handle = (raw, fromCamera) => {
      const code = String(raw || "").trim();
      if (!code || done) return;
      const now = Date.now();
      if (fromCamera) {
        if (now - lastAnyT < ANY_CODE_MS) return;
        if (code === lastCode && now - lastCodeT < SAME_CODE_MS) { lastCodeT = now; return; }
      }
      lastCode = code; lastCodeT = now; lastAnyT = now;
      if (!cont) { navigator.vibrate?.(50); beep(true); return finish(code); }
      let r;
      try { r = opts.onCode(code) || { ok: false, msg: "Error" }; } catch (e) { r = { ok: false, msg: e.message }; }
      beep(r.ok);
      navigator.vibrate?.(r.ok ? 40 : [60, 60, 60]);
      showResult(r);
    };

    el.querySelector(".scan-manual").onsubmit = (e) => {
      e.preventDefault();
      const inp = e.target.code;
      const v = inp.value.trim();
      inp.value = "";
      if (v) handle(v, false);
      if (cont) inp.focus();
    };
    paintSummary();

    if (!canScan()) {
      msg("Este navegador no puede leer códigos con la cámara. Escribe el código abajo.");
      el.classList.add("no-cam");
      setTimeout(() => el.querySelector(".scan-manual input").focus(), 250);
      return;
    }

    async function startCam() {
      if (done || starting) return;
      starting = true;
      stopCam();
      const my = gen;
      msg("");
      try {
        let s;
        try {
          s = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false,
          });
        } catch (e) {
          if (e.name === "NotAllowedError") throw e;
          s = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        }
        if (done || my !== gen) { s.getTracks().forEach((t) => t.stop()); return; }
        stream = s;
        video.srcObject = s;
        await video.play().catch(() => {});
        const track = s.getVideoTracks()[0];
        const settings = track.getSettings?.() || {};
        const isFront = (settings.facingMode || facing) === "user";
        el.classList.toggle("front", isFront);
        // ¿Hay más de una cámara? Entonces mostrar el botón para cambiar.
        try {
          const cams = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput");
          flipBtn.hidden = cams.length < 2;
        } catch { flipBtn.hidden = false; }
        const caps = track.getCapabilities?.() || {};
        torchBtn.hidden = !caps.torch;
        torchBtn.classList.remove("on");
        if (caps.focusMode?.includes?.("continuous")) track.applyConstraints({ advanced: [{ focusMode: "continuous" }] }).catch(() => {});
        if (!det) {
          let formats = FORMATS;
          try { const sup = await BarcodeDetector.getSupportedFormats(); formats = FORMATS.filter((f) => sup.includes(f)); } catch {}
          det = new BarcodeDetector(formats.length ? { formats } : undefined);
        }
        const loop = async () => {
          if (done || my !== gen) return;
          try {
            if (video.readyState >= 2 && video.videoWidth) {
              const r = await det.detect(video);
              if (my !== gen) return;
              const hit = r.find((x) => x.rawValue);
              if (hit) handle(hit.rawValue, true);
            }
          } catch {}
          if (!done && my === gen) timer = setTimeout(loop, 110);
        };
        loop();
      } catch (e) {
        msg(e.name === "NotAllowedError"
          ? "No hay permiso para usar la cámara. Actívalo en los ajustes del navegador o escribe el código abajo."
          : "No se pudo abrir la cámara. Escribe el código abajo.");
        el.classList.add("no-cam");
      } finally {
        starting = false;
      }
    }

    flipBtn.onclick = () => {
      facing = facing === "user" ? "environment" : "user";
      localStorage.setItem("inv-cam", facing);
      startCam();
    };
    torchBtn.onclick = () => {
      const track = stream?.getVideoTracks()[0];
      if (!track) return;
      const on = !torchBtn.classList.contains("on");
      track.applyConstraints({ advanced: [{ torch: on }] }).then(() => torchBtn.classList.toggle("on", on)).catch(() => {});
    };
    // Si la app pasa a segundo plano, se apaga la cámara y vuelve al regresar.
    const onVis = () => { if (document.hidden) stopCam(); else if (!done) startCam(); };
    document.addEventListener("visibilitychange", onVis);
    startCam();
  });
}
