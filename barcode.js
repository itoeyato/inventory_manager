// Códigos de barras propios (EAN-13) y etiquetas para imprimir.
// Los códigos propios empiezan con "20": ese rango está reservado para uso
// interno de las tiendas y nunca coincide con un producto de fábrica.

const L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
const R = L.map((p) => [...p].map((b) => (b === "1" ? "0" : "1")).join(""));
const G = R.map((p) => [...p].reverse().join(""));
const PARITY = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];

export function eanCheck(d12) {
  let s = 0;
  for (let i = 0; i < 12; i++) s += +d12[i] * (i % 2 ? 3 : 1);
  return String((10 - (s % 10)) % 10);
}

/** Devuelve un EAN-13 válido a partir de 13, 12 (UPC-A) dígitos; si no, null. */
export function toEan13(code) {
  const c = String(code || "").trim();
  if (/^\d{12}$/.test(c)) return "0" + c; // UPC-A
  if (/^\d{13}$/.test(c) && eanCheck(c.slice(0, 12)) === c[12]) return c;
  return null;
}

export const isOwnCode = (code) => /^2\d{12}$/.test(String(code || "")) && !!toEan13(code);

/** Genera un código propio que no exista en `used` (Set de códigos). */
export function generateCode(used) {
  for (let i = 0; i < 1000; i++) {
    let d = "20";
    const rnd = crypto.getRandomValues(new Uint32Array(2));
    d += String(rnd[0] % 100000).padStart(5, "0") + String(rnd[1] % 100000).padStart(5, "0");
    const code = d + eanCheck(d);
    if (!used.has(code)) return code;
  }
  throw new Error("No se pudo generar un código único");
}

/** SVG de un EAN-13 (con números debajo). */
export function ean13Svg(code) {
  const c = toEan13(code);
  if (!c) return "";
  const first = +c[0];
  let bits = "101";
  for (let i = 1; i <= 6; i++) bits += (PARITY[first][i - 1] === "L" ? L : G)[+c[i]];
  bits += "01010";
  for (let i = 7; i <= 12; i++) bits += R[+c[i]];
  bits += "101";
  const guard = new Set([0, 1, 2, 45, 46, 47, 48, 49, 92, 93, 94]);
  const q = 11; // zona blanca izquierda
  const W = q + 95 + 7, H = 62, barH = 50, guardH = 56;
  let rects = "";
  let i = 0;
  while (i < 95) {
    if (bits[i] === "1") {
      let j = i;
      while (j < 95 && bits[j] === "1" && guard.has(j) === guard.has(i)) j++;
      rects += `<rect x="${q + i}" y="0" width="${j - i}" height="${guard.has(i) ? guardH : barH}"/>`;
      i = j;
    } else i++;
  }
  const t = (x, s) => `<text x="${x}" y="${H - 0.5}" text-anchor="middle">${s}</text>`;
  return `<svg class="ean" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" shape-rendering="crispEdges" role="img" aria-label="${c}">
    <rect width="${W}" height="${H}" fill="#fff"/>
    <g fill="#000">${rects}</g>
    <g fill="#000" font-family="Menlo,Consolas,monospace" font-size="9">${t(q - 5, c[0])}${t(q + 3 + 21, c.slice(1, 7))}${t(q + 50 + 21, c.slice(7))}</g>
  </svg>`;
}
