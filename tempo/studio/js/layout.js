// Dove sta ogni carta sulla board: la prima al centro, le altre intorno. Più una cosa è vicina al centro, prima ti serve.

/**
 * side: 'up' = solo sopra (già fatto), 'down' = solo sotto (viene dopo). Senza, dove è più vicino.
 * only: 'mid' = solo nella colonna centrale, 'side' = solo ai lati: sul telefono la giornata si legge dall'alto in basso, il resto sta intorno.
 * items: [{ id, h, side, only }] in ordine di importanza. Colonne larghe `w`, distanza `gap`; `ky` > 1 fa riempire prima i lati.
 * → { pos: Map id → { x, y } (angolo in alto a sinistra, il centro della board è 0,0), box: { l, r, t, b } }
 */
export function place(items, { cols = 3, w = 300, gap = 12, ky = 1 } = {}) {
  const mid = (cols - 1) / 2;
  const col = Array.from({ length: cols }, (_, i) => ({ x: (i - mid) * (w + gap), top: null, bot: null, shift: i % 2 === mid % 2 ? 0 : (i < mid ? -36 : 48) }));
  const pos = new Map();
  const box = { l: 0, r: 0, t: 0, b: 0 };
  items.forEach((it, n) => {
    let best = null;
    for (const c of col) {
      if (it.only && cols > 1 && (it.only === 'mid') !== (c.x === 0)) continue;
      // colonna vuota: si parte all'altezza del centro, un po' sfalsati. Altrimenti sopra o sotto quello che c'è
      const tries = c.top == null ? [it.side === 'up' ? -it.h - 60 : c.shift - it.h / 2] : [c.bot + gap, c.top - gap - it.h];
      tries.forEach((y, up) => {
        if (c.top != null && it.side === (up ? 'down' : 'up')) return;
        const cy = y + it.h / 2;
        const d = n ? Math.hypot(c.x, cy * ky) * (up ? 1.18 : 1) : Math.abs(c.x);
        if (!best || d < best.d - 0.01) best = { d, c, y };
      });
    }
    const { c, y } = best;
    c.top = c.top == null ? y : Math.min(c.top, y);
    c.bot = c.bot == null ? y + it.h : Math.max(c.bot, y + it.h);
    pos.set(it.id, { x: c.x - w / 2, y });
    box.l = Math.min(box.l, c.x - w / 2); box.r = Math.max(box.r, c.x + w / 2);
    box.t = Math.min(box.t, y); box.b = Math.max(box.b, y + it.h);
  });
  return { pos, box };
}
