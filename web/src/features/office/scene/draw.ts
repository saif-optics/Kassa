// Общие примитивы сцены «Офис»: раскладка (мир в пикселях при масштабе камеры 1), проекция, цвета, кубики.
import { H, W } from "./map";

export interface Layout { hw: number; hh: number; zu: number; u: number; ox: number; oy: number; W: number; H: number; pad: number }
export const BASE_HW = 22;               // полуширина клетки при масштабе 1 (было ~15 при «вписать всё» — клетка крупнее в 1,5 раза)
export const WALL_H = 1.3, LOW_H = 0.3;  // высоты дальних и ближних стен (в zu)
export const ZS = 1.54;                  // высота фигурок: прототип A (ед.) → zu сцены

export function baseLayout(): Layout {
  const hw = BASE_HW, hh = hw / 2, pad = 10;
  return { hw, hh, zu: hw * 1.1, u: hw / 14, ox: pad + H * hw, oy: hw * 2.8, W: Math.ceil((W + H) * hw + 2 * pad), H: Math.ceil((W + H) * hh + hw * 4.2), pad };
}
export const sx = (L: Layout, gx: number, gy: number) => L.ox + (gx - gy) * L.hw;
export const sy = (L: Layout, gx: number, gy: number, z = 0) => L.oy + (gx + gy) * L.hh - z * L.zu;
export const isDark = () => typeof document !== "undefined" && document.documentElement.classList.contains("dark");

// ---- цвета ----
const h2r = (x: string) => { if (x.length === 4) x = "#" + x[1] + x[1] + x[2] + x[2] + x[3] + x[3]; const n = parseInt(x.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
const r2h = (r: number[]) => "#" + r.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("");
const shC = new Map<string, string>();
export const shade = (x: string, f: number) => { const k = x + f; let v = shC.get(k); if (!v) { v = r2h(h2r(x).map(c => c * f)); shC.set(k, v); } return v; };
export const mix = (x: string, y: string, t: number) => { const a = h2r(x), b = h2r(y); return r2h(a.map((v, i) => v + (b[i] - v) * t)); };
export const rgba = (x: string, a: number) => { const [r, g, b] = h2r(x); return `rgba(${r},${g},${b},${a})`; };
export const hash = (s: string) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; };
export const noise = (a: number, b: number) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };

export type Ctx = CanvasRenderingContext2D;
let TONE = 1; // общее затемнение граней ночью
export const setTone = (v: number) => { TONE = v; };
export const poly = (c: Ctx, pts: number[], col: string | CanvasGradient, line = false) => {
  c.fillStyle = col; c.beginPath(); c.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]); c.closePath(); c.fill();
  if (line) { c.strokeStyle = "rgba(0,0,0,.10)"; c.lineWidth = 0.7; c.stroke(); }
};

export interface BoxOpt { noline?: boolean; top?: string; glow?: number; after?: (c: Ctx, L: Layout, x0: number, y0: number, x1: number, y1: number, z0: number, z1: number) => void }
// кубик/плита: клетки gx..gx+gw, gy..gy+gh, высоты z0..z1 (в единицах zu). Грани: верх, +y (слева-снизу), +x (справа-снизу)
export function box(c: Ctx, L: Layout, gx: number, gy: number, gw: number, gh: number, z0: number, z1: number, col: string, o: BoxOpt = {}) {
  const X = (a: number, b: number) => sx(L, a, b), Y = (a: number, b: number, z: number) => sy(L, a, b, z);
  const x1 = gx + gw, y1 = gy + gh, ln = !o.noline;
  if (z1 > z0) {
    poly(c, [X(gx, y1), Y(gx, y1, z1), X(x1, y1), Y(x1, y1, z1), X(x1, y1), Y(x1, y1, z0), X(gx, y1), Y(gx, y1, z0)], shade(col, 0.86 * TONE), ln);
    poly(c, [X(x1, y1), Y(x1, y1, z1), X(x1, gy), Y(x1, gy, z1), X(x1, gy), Y(x1, gy, z0), X(x1, y1), Y(x1, y1, z0)], shade(col, 0.68 * TONE), ln);
    if (o.glow) { c.save(); c.globalAlpha = o.glow; poly(c, [X(gx, y1), Y(gx, y1, z1), X(x1, y1), Y(x1, y1, z1), X(x1, y1), Y(x1, y1, z0), X(gx, y1), Y(gx, y1, z0)], "#fff"); c.restore(); }
  }
  poly(c, [X(gx, gy), Y(gx, gy, z1), X(x1, gy), Y(x1, gy, z1), X(x1, y1), Y(x1, y1, z1), X(gx, y1), Y(gx, y1, z1)], o.top ?? shade(col, 1.07 * TONE), ln);
  o.after?.(c, L, gx, gy, x1, y1, z0, z1);
}
// плоскость в мировых клетках → афинное преобразование: u,v — векторы (клетки; z — в zu)
export function plane(c: Ctx, L: Layout, o: [number, number, number], u: [number, number, number], v: [number, number, number]) {
  const p = (a: number[]) => [sx(L, a[0], a[1]), sy(L, a[0], a[1], a[2])];
  const p0 = p(o), pu = p([o[0] + u[0], o[1] + u[1], o[2] + u[2]]), pv = p([o[0] + v[0], o[1] + v[1], o[2] + v[2]]);
  c.transform(pu[0] - p0[0], pu[1] - p0[1], pv[0] - p0[0], pv[1] - p0[1], p0[0], p0[1]);
}
export function roundR(c: Ctx, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}
// мягкая тень-эллипс на полу
export function softShadow(c: Ctx, L: Layout, gx: number, gy: number, rx: number, ry: number, a: number, dark: boolean) {
  c.save(); plane(c, L, [gx, gy, 0], [1, 0, 0], [0, 1, 0]);
  const g = c.createRadialGradient(0, 0, 0, 0, 0, 1); const base = dark ? "0,0,10" : "60,40,20";
  g.addColorStop(0, `rgba(${base},${a})`); g.addColorStop(1, `rgba(${base},0)`);
  c.scale(rx, ry); c.fillStyle = g; c.beginPath(); c.arc(0, 0, 1, 0, 7); c.fill(); c.restore();
}
