// Sonidos de la app, generados con Web Audio (sin archivos, funcionan sin internet).
//   play("scan")  → lectura correcta: "pop" suave + campanita de dos notas.
//   play("error") → lectura rechazada: dos tonos graves y suaves.
//   play("sale")  → venta registrada: arpegio brillante ascendente.
// Se pueden apagar en Más → Apariencia (se guarda en "inv-sound").

let ctx = null, out = null, wet = null;

export const soundOn = () => localStorage.getItem("inv-sound") !== "off";
export const setSound = (on) => localStorage.setItem("inv-sound", on ? "on" : "off");

function setup() {
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  // Compresor suave: todo suena parejo y nunca satura.
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -18; comp.knee.value = 12; comp.ratio.value = 4;
  comp.attack.value = 0.002; comp.release.value = 0.12;
  comp.connect(ctx.destination);
  out = ctx.createGain(); out.gain.value = 0.9; out.connect(comp);
  // Pequeña reverberación (cola de ruido que se apaga) para dar "brillo" y cuerpo.
  try {
    const len = Math.floor(ctx.sampleRate * 0.7);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
    }
    const conv = ctx.createConvolver(); conv.buffer = ir;
    wet = ctx.createGain(); wet.gain.value = 0.22;
    wet.connect(conv).connect(comp);
  } catch { wet = null; }
  return ctx;
}

/** Llamar dentro de un toque del usuario (iOS solo deja sonar después de uno). */
export function unlockAudio() {
  if (!soundOn()) return;
  try {
    const c = setup();
    if (c && c.state === "suspended") c.resume();
  } catch {}
}

// Una nota tipo campanita: fundamental + armónicos que se apagan rápido.
function bell(f, t0, { dur = 0.32, vol = 0.22, bright = 1 } = {}) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  g.connect(out);
  if (wet) g.connect(wet);
  const partials = [[1, 1], [2, 0.28 * bright], [3.01, 0.09 * bright], [4.2, 0.035 * bright]];
  for (const [mult, amp] of partials) {
    const o = ctx.createOscillator(), pg = ctx.createGain();
    o.type = "sine";
    // Un mínimo deslizamiento de afinación al inicio le da "pulsación" de tecla.
    o.frequency.setValueAtTime(f * mult * 0.985, t0);
    o.frequency.exponentialRampToValueAtTime(f * mult, t0 + 0.018);
    // Los armónicos altos se apagan antes que la fundamental (como una campana real).
    pg.gain.setValueAtTime(amp, t0);
    pg.gain.exponentialRampToValueAtTime(Math.max(amp * 0.02, 0.0001), t0 + dur / (mult > 1 ? mult * 0.9 : 1));
    o.connect(pg).connect(g);
    o.start(t0);
    o.stop(t0 + dur + 0.05);
  }
}

// "Click" táctil: un soplo de ruido muy corto y filtrado.
function tick(t0, { freq = 3800, vol = 0.18, dur = 0.018 } = {}) {
  const n = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const src = ctx.createBufferSource(); src.buffer = buf;
  const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = freq; bp.Q.value = 1.4;
  const g = ctx.createGain(); g.gain.value = vol;
  src.connect(bp).connect(g).connect(out);
  src.start(t0);
}

// Tono grave y redondo (para errores): triángulo filtrado.
function thud(f, t0, dur = 0.16, vol = 0.2) {
  const o = ctx.createOscillator(), lp = ctx.createBiquadFilter(), g = ctx.createGain();
  o.type = "triangle";
  o.frequency.setValueAtTime(f * 1.04, t0);
  o.frequency.exponentialRampToValueAtTime(f, t0 + 0.05);
  lp.type = "lowpass"; lp.frequency.value = 1100;
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(lp).connect(g).connect(out);
  o.start(t0);
  o.stop(t0 + dur + 0.03);
}

export function play(kind = "scan") {
  if (!soundOn()) return;
  try {
    const c = setup();
    if (!c) return;
    if (c.state === "suspended") c.resume();
    const t = c.currentTime + 0.01;
    if (kind === "scan") {
      tick(t);
      bell(1318.5, t, { dur: 0.16, vol: 0.16 });            // Mi
      bell(1975.5, t + 0.06, { dur: 0.42, vol: 0.2 });      // Si (quinta arriba): "ding-ding"
    } else if (kind === "error") {
      thud(392, t, 0.13, 0.22);
      thud(294, t + 0.13, 0.2, 0.22);
    } else if (kind === "sale") {
      tick(t, { freq: 3000, vol: 0.12 });
      [1046.5, 1318.5, 1568, 2093].forEach((f, i) => bell(f, t + i * 0.075, { dur: i === 3 ? 0.9 : 0.35, vol: i === 3 ? 0.2 : 0.15 }));
      bell(3136, t + 0.3, { dur: 0.6, vol: 0.05, bright: 0.4 }); // destello final
    }
  } catch {}
}
