// Angoli continui come in Figma («corner smoothing»): il raggio resta quello (48), ma la curva parte prima
// e arriva al lato senza scalino, come le icone di iOS. Con smussatura 1 (100%) l'arco di cerchio sparisce:
// tutto l'angolo è fatto di due curve di Bézier. Il CSS non lo sa fare ovunque (corner-shape c'è solo in
// Chrome), quindi il contorno si calcola qui e si applica con clip-path: path(), che anche Safari conosce.
//
// La geometria è quella descritta da Figma («Desperately seeking squircles», 2018): per ogni angolo
// p = (1 + smussatura) · raggio è quanto lato prende la curva; se il lato è corto (metà del lato più corto)
// la curva si accorcia ma tiene la smussatura, come fa Figma.

const rad = (deg) => (deg * Math.PI) / 180;
const r2 = (n) => Math.round(n * 100) / 100;

/** Le misure di un angolo: a, b, c, d (le maniglie), p (quanto lato prende), l'arco e il raggio. */
export function cornerParams(radius, smoothing, budget) {
  const R = Math.max(0, Math.min(radius, budget));
  const s = Math.max(0, Math.min(1, smoothing));
  let p = (1 + s) * R;
  const arcMeasure = 90 * (1 - s);
  const arc = Math.sin(rad(arcMeasure / 2)) * R * Math.SQRT2;
  const alpha = (90 - arcMeasure) / 2;
  const p3p4 = R * Math.tan(rad(alpha / 2));
  const beta = 45 * s;
  const c = p3p4 * Math.cos(rad(beta));
  const d = c * Math.tan(rad(beta));
  let b = (p - arc - c - d) / 3;
  let a = 2 * b;
  if (p > budget) { // lato corto: la curva si accorcia, la smussatura resta
    const room = budget - d - arc - c;
    const minA = room / 6;
    b = Math.min(b, room - minA);
    a = room - b;
    p = budget;
  }
  return { a, b, c, d, p, arc, R };
}

/**
 * Il contorno di un rettangolo w × h con angoli di raggio `radius` e smussatura `smoothing` (0…1),
 * come stringa per un path SVG (e per clip-path: path()). Parte dal lato in alto, gira in senso orario.
 */
export function squirclePath(w, h, radius = 48, smoothing = 1) {
  w = Math.max(0, Number(w) || 0); h = Math.max(0, Number(h) || 0);
  if (!w || !h) return '';
  const k = cornerParams(radius, smoothing, Math.min(w, h) / 2);
  if (!k.R) return `M0 0H${r2(w)}V${r2(h)}H0Z`;
  const { a, b, c, d, p, arc, R } = k;
  const n = (...v) => v.map(r2).join(' ');
  return [
    `M${n(w - p, 0)}`,
    `c${n(a, 0, a + b, 0, a + b + c, d)}`, `a${n(R, R)} 0 0 1 ${n(arc, arc)}`, `c${n(d, c, d, b + c, d, a + b + c)}`,
    `L${n(w, h - p)}`,
    `c${n(0, a, 0, a + b, -d, a + b + c)}`, `a${n(R, R)} 0 0 1 ${n(-arc, arc)}`, `c${n(-c, d, -(b + c), d, -(a + b + c), d)}`,
    `L${n(p, h)}`,
    `c${n(-a, 0, -(a + b), 0, -(a + b + c), -d)}`, `a${n(R, R)} 0 0 1 ${n(-arc, -arc)}`, `c${n(-d, -c, -d, -(b + c), -d, -(a + b + c))}`,
    `L${n(0, p)}`,
    `c${n(0, -a, 0, -(a + b), d, -(a + b + c))}`, `a${n(R, R)} 0 0 1 ${n(arc, -arc)}`, `c${n(c, -d, b + c, -d, a + b + c, -d)}`,
    'Z',
  ].join(' ');
}

/** Il raggio di un elemento: data-sq="48" o, se manca, 48. */
const radiusOf = (el) => { const v = Number(el.dataset?.sq); return Number.isFinite(v) && v > 0 ? v : 48; };

/**
 * Tiene il contorno «squircle» sugli elementi che lo chiedono (selettore), anche quando cambiano misura
 * o ne arrivano di nuovi. Senza ResizeObserver o clip-path: path() resta il border-radius del CSS.
 */
export function watchSquircles(root, selector, { smoothing = 1 } = {}) {
  if (typeof ResizeObserver === 'undefined' || typeof CSS === 'undefined' || !CSS.supports?.('clip-path', 'path("M0 0H1V1Z")')) return () => {};
  const last = new WeakMap();
  const paint = (el, w, h) => {
    w = Math.round(w * 2) / 2; h = Math.round(h * 2) / 2;
    const key = `${w}x${h}`;
    if (last.get(el) === key) return;
    last.set(el, key);
    const d = squirclePath(w, h, radiusOf(el), smoothing);
    el.style.clipPath = d ? `path("${d}")` : '';
    el.classList.toggle('sq', !!d);
  };
  const ro = new ResizeObserver((entries) => {
    for (const e of entries) {
      const box = e.borderBoxSize?.[0];
      paint(e.target, box ? box.inlineSize : e.target.offsetWidth, box ? box.blockSize : e.target.offsetHeight);
    }
  });
  const seen = new Set();
  const scan = () => {
    for (const el of seen) if (!el.isConnected) { ro.unobserve(el); seen.delete(el); } // la lavagna si ridisegna spesso
    for (const el of root.querySelectorAll(selector)) {
      if (seen.has(el)) continue;
      seen.add(el);
      ro.observe(el, { box: 'border-box' });
      if (el.offsetWidth) paint(el, el.offsetWidth, el.offsetHeight); // subito, senza aspettare il prossimo giro
    }
  };
  scan();
  const mo = new MutationObserver(scan);
  mo.observe(root, { childList: true, subtree: true });
  return () => { ro.disconnect(); mo.disconnect(); };
}
