// Capas (hojas, escáner) conectadas al botón "atrás" del teléfono.
const stack = [];

export function pushLayer(onClose) {
  stack.push(onClose);
  history.pushState({ layer: stack.length }, "");
}
/** Cierra las n capas superiores (vía historial, para que "atrás" quede coherente). */
export function popLayers(n = 1) {
  n = Math.min(n, stack.length);
  if (n <= 0) return Promise.resolve();
  return new Promise((res) => {
    const t = setTimeout(res, 600); // por si el navegador no avisa
    window.addEventListener("popstate", () => { clearTimeout(t); setTimeout(res, 0); }, { once: true });
    history.go(-n);
  });
}
export const layerCount = () => stack.length;

window.addEventListener("popstate", (e) => {
  const depth = e.state?.layer || 0;
  while (stack.length > depth) stack.pop()();
});
