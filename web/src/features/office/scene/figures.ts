// Фигурки сцены «Офис»: воксельные человечки из кубиков (пропорции 1:2,5, руки и ноги отдельно), как в варианте A.
import { MODEL_COLOR, type ModelId } from "./model";
import { ZS, box, hash, plane, shade, type BoxOpt, type Ctx, type Layout } from "./draw";

export interface FigureState {
  id: string; gx: number; gy: number;            // центр клетки (мир, клетки)
  dir: 0 | 1 | 2 | 3;                            // 0:+x 1:+y 2:-x 3:-y (лицо видно при 0 и 1)
  model?: ModelId; human?: boolean; vacancy?: boolean; script?: boolean; long?: boolean;
  sit: boolean; walkPh: number | null;           // фаза шага (рад.) или null
  type: number;                                  // кадр печати 0..2, -1 — нет
  sip: number;                                   // 0..1 поднятая чашка, -1 — нет
  blink: boolean; yaw: number; breathe: number;  // моргание, поворот головы -1..1, дыхание -1..1
  sleeping: boolean; carry: boolean; clock: number; // clock — секунды (покачивание кубика)
}

const SHIRTS = ["#f3f1ea", "#f6e9f3", "#eaf3ec", "#e9eef8", "#f8efdc", "#efe6f8", "#e3f1f1", "#f5e6e0"];
const HAIRS = ["#2e2118", "#4a2a22", "#1c1c24", "#5a3a22", "#6b4a2a", "#222a3a"];
const SKINS = ["#e8b48c", "#f0c3a0", "#d9a07a", "#c98f68", "#f3cdb0"];
export const LONG_HAIR = new Set(["kira", "kamila", "malika", "c-lola", "c-zarina", "v-nilufar", "v-gulnora", "fable"]);
const PANTS = "#39425a";

interface P { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number; col: string; o: BoxOpt }
const FD: [number, number][] = [[1, 0], [0, 1], [-1, 0], [0, -1]];

/** высота верхушки фигурки над полом в zu (для пузырей и табличек) */
export const FS = 1.3; // фигурки крупнее клетки в 1,3 раза
export const figureTop = (sit: boolean) => (sit ? 1.11 : 1.22) * ZS * FS;

export function drawFigure(c: Ctx, L: Layout, s: FigureState, dark: boolean) {
  const h = hash(s.id), parts: P[] = [], [fx, fy] = FD[s.dir], sxv = -fy, syv = fx;
  const skin = SKINS[h % SKINS.length], hair = s.human ? "#b8bcc4" : HAIRS[(h >>> 3) % HAIRS.length], shirt = s.human ? "#f4f4f6" : SHIRTS[(h >>> 5) % SHIRTS.length];
  const long = s.long ?? LONG_HAIR.has(s.id), glasses = !s.human && (h >>> 7) % 4 === 0;
  const vest = s.human ? "#2f3542" : s.model ? MODEL_COLOR[s.model] : shirt, hat = s.model && !s.human ? MODEL_COLOR[s.model] : null;
  const pants = s.human ? "#262b36" : PANTS;
  // lb: f — вперёд, sd — вбок (центры), z0/hh — в ед. прототипа
  const lb = (f: number, sd: number, z0: number, wf: number, ws: number, hh: number, col: string, o: BoxOpt = {}) => {
    const cx = s.gx + (fx * f + sxv * sd) * FS, cy = s.gy + (fy * f + syv * sd) * FS, ax = (Math.abs(fx) * wf + Math.abs(sxv) * ws) * FS, ay = (Math.abs(fy) * wf + Math.abs(syv) * ws) * FS;
    parts.push({ x0: cx - ax / 2, y0: cy - ay / 2, x1: cx + ax / 2, y1: cy + ay / 2, z0: z0 * ZS * FS, z1: (z0 + hh) * ZS * FS, col, o });
  };
  const sit = s.sit, bob = s.walkPh !== null ? Math.abs(Math.cos(s.walkPh)) * 0.025 : 0;
  const ty = (sit ? 0.29 : 0.40) + bob, th = 0.38 + s.breathe * 0.012;
  const ph = s.walkPh ?? 0, legA = s.walkPh !== null ? Math.sin(ph) * 0.9 : 0;
  // ноги
  for (const side of [-1, 1]) {
    const a = side < 0 ? legA : -legA;
    if (sit) { lb(0.17, side * 0.095, 0.27, 0.34, 0.1, 0.1, pants); lb(0.34, side * 0.095, 0, 0.1, 0.1, 0.28, pants); lb(0.36, side * 0.095, 0, 0.15, 0.12, 0.05, "#222"); }
    else { const sw = a * 0.13, lift = Math.max(0, a) * 0.04; lb(sw * 0.5, side * 0.095, 0.2 + bob, 0.1, 0.1, 0.2, pants); lb(sw, side * 0.095, 0.05 + lift, 0.1, 0.1, 0.17, pants); lb(sw + 0.025, side * 0.095, lift, 0.15, 0.12, 0.05, "#222"); }
  }
  // торс, жилет/пиджак, бейдж, воротник
  lb(0, 0, ty, 0.2, 0.32, th, shirt);
  lb(0.012, 0, ty + 0.01, 0.2, 0.325, th * 0.9, vest);
  if (s.human) { lb(0.105, 0, ty + 0.14, 0.02, 0.07, th * 0.62, "#f5b301", { noline: true }); lb(0.105, 0, ty + th * 0.74, 0.02, 0.14, th * 0.16, "#ffffff", { noline: true }); }
  else { lb(0.105, 0, ty + 0.02, 0.02, 0.32, th * 0.85, vest, { noline: true }); if (s.model) { lb(0.115, -0.09, ty + 0.2, 0.012, 0.08, 0.1, "#ffffff"); lb(0.125, -0.09, ty + 0.26, 0.01, 0.07, 0.025, "#333", { noline: true }); } }
  lb(0, 0, ty + th - 0.02, 0.2, 0.12, 0.04, shirt);
  // руки
  const sleeve = s.human ? "#2f3542" : s.model ? shade(vest, 0.95) : shirt;
  for (const side of [-1, 1]) {
    const sy_ = side * 0.2, a = side < 0 ? -legA : legA;
    if (s.carry) { lb(0, sy_, ty + 0.14, 0.09, 0.09, 0.22, sleeve); lb(0.13, sy_ * 0.8, ty + 0.1, 0.26, 0.09, 0.08, sleeve); lb(0.27, sy_ * 0.7, ty + 0.1, 0.08, 0.09, 0.06, skin); }
    else if (s.type >= 0) {
      const k = (side < 0 ? [0.03, 0.015, 0][s.type] : [0, 0.015, 0.03][s.type]);
      lb(0, sy_, ty + 0.12, 0.09, 0.09, 0.24, sleeve); lb(0.14, sy_, ty + 0.12 - k, 0.28, 0.09, 0.08, sleeve); lb(0.32, sy_, ty + 0.1 - k, 0.08, 0.09, 0.06, skin);
    } else if (sit) {
      if (side > 0 && s.sip >= 0) { const m = s.sip; lb(0, sy_, ty + 0.1, 0.09, 0.09, 0.24, sleeve); lb(0.12, sy_, ty + 0.12 + m * 0.14, 0.2, 0.09, 0.09, sleeve); lb(0.24, sy_, ty + 0.14 + m * 0.18, 0.08, 0.09, 0.07, skin); lb(0.28, sy_, ty + 0.17 + m * 0.18, 0.1, 0.1, 0.13, "#ffffff"); }
      else { lb(0, sy_, ty + 0.12, 0.09, 0.09, 0.24, sleeve); lb(0.14, sy_, ty + 0.1, 0.26, 0.09, 0.08, sleeve); lb(0.3, sy_, ty + 0.1, 0.08, 0.09, 0.06, skin); }
    } else if (side > 0 && s.sip >= 0) {
      const m = s.sip; lb(0, sy_, ty + 0.12, 0.09, 0.09, 0.22, sleeve); lb(0.1, sy_, ty + 0.14 + m * 0.12, 0.18, 0.09, 0.09, sleeve); lb(0.2, sy_, ty + 0.16 + m * 0.18, 0.08, 0.09, 0.07, skin); lb(0.24, sy_, ty + 0.19 + m * 0.18, 0.1, 0.1, 0.13, "#ffffff");
    } else { const sw = a * 0.12; lb(sw * 0.4, sy_, ty + 0.16, 0.09, 0.09, 0.17, sleeve); lb(sw * 0.8, sy_, ty + 0.02, 0.09, 0.09, 0.16, sleeve); lb(sw, sy_, ty - 0.03, 0.09, 0.09, 0.06, skin); }
  }
  // кубик-задача в руках: покачивается
  if (s.carry) { const sw = Math.sin(s.clock * 5) * 0.018, up = Math.abs(Math.sin(s.clock * 3)) * 0.02; lb(0.31, sw, ty + 0.02 + up, 0.17, 0.17, 0.17, "#f7c23a", { glow: 0.18 }); }
  // шея и голова
  const hz = ty + th + s.breathe * 0.007 - (s.sleeping ? 0.03 : 0), hs = 0.27, hy = hz + 0.04;
  lb(0, 0, hz - 0.01, 0.1, 0.1, 0.05, skin);
  lb(s.sleeping ? 0.03 : 0, 0, hy, hs, hs, hs, skin, { after: s.dir <= 1 && !s.vacancy ? (c2, L2, x0, y0, x1, y1, z0, z1) => face(c2, L2, s, x0, y0, x1, y1, z0, z1, glasses) : undefined });
  // волосы
  const hf = s.sleeping ? 0.03 : 0;
  lb(hf - 0.07, 0, hy + 0.02, 0.12, hs + 0.01, hs * 0.8, hair);
  if (long) { lb(hf - 0.1, 0, hy - 0.1, 0.08, 0.3, 0.2, hair); lb(hf - 0.1, 0.14, hy - 0.14, 0.08, 0.04, 0.1, hair); lb(hf - 0.1, -0.14, hy - 0.14, 0.08, 0.04, 0.1, hair); }
  else if (h % 3 === 1) lb(hf + 0.0, 0.14, hy + 0.1, 0.2, 0.03, 0.14, hair);
  lb(hf + 0.05, 0, hy + hs - 0.04, 0.24, 0.26, 0.05, hair);
  // каска: купол, гребень, козырёк, блик
  if (hat) {
    const top = hy + hs;
    lb(hf, 0, top, 0.3, 0.3, 0.08, hat); lb(hf, 0, top + 0.08, 0.2, 0.2, 0.05, hat);
    lb(hf, 0, top + 0.075, 0.05, 0.3, 0.055, shade(hat, 1.15), { noline: true });
    lb(hf + 0.17, 0, top, 0.1, 0.3, 0.025, shade(hat, 0.8), { noline: true });
    lb(hf, -0.08, top + 0.13, 0.12, 0.05, 0.01, "#ffffff", { noline: true, top: "rgba(255,255,255,.85)" });
  }
  // порядок «художника»: дальше от камеры (меньше x+y) — раньше; при равенстве — ниже раньше; иначе порядок добавления
  const dep = (p: P) => (p.x0 + p.x1 + p.y0 + p.y1) / 2;
  parts.sort((a, b) => { const d = dep(a) - dep(b); if (Math.abs(d) > 0.002) return d; const z = a.z0 - b.z0; return Math.abs(z) > 0.002 ? z : 0; });
  for (const p of parts) box(c, L, p.x0, p.y0, p.x1 - p.x0, p.y1 - p.y0, p.z0, p.z1, s.vacancy ? "#9aa1ad" : p.col, p.o);
}

// лицо на грани головы, обращённой к камере: глаза, брови, румянец, рот; моргание и поворот головы
function face(c: Ctx, L: Layout, s: FigureState, x0: number, y0: number, x1: number, y1: number, z0: number, z1: number, glasses: boolean) {
  c.save();
  if (s.dir === 0) plane(c, L, [x1, y0, z1], [0, y1 - y0, 0], [0, 0, -(z1 - z0)]);
  else plane(c, L, [x1, y1, z1], [-(x1 - x0), 0, 0], [0, 0, -(z1 - z0)]);
  const k = s.blink || s.sleeping ? 0.12 : 1, sh = s.yaw * 0.06;
  c.fillStyle = "#ffffff"; c.fillRect(0.17 + sh, 0.45, 0.2, 0.2 * k); c.fillRect(0.63 + sh, 0.45, 0.2, 0.2 * k);
  c.fillStyle = "#2a2330"; c.fillRect(0.25 + sh + s.yaw * 0.03, 0.47, 0.12, 0.2 * k); c.fillRect(0.7 + sh + s.yaw * 0.03, 0.47, 0.12, 0.2 * k);
  c.fillStyle = "rgba(60,40,30,.75)"; c.fillRect(0.15 + sh, 0.33, 0.24, 0.05); c.fillRect(0.61 + sh, 0.33, 0.24, 0.05); // брови
  c.fillStyle = "rgba(255,120,120,.35)"; c.fillRect(0.08 + sh, 0.72, 0.14, 0.1); c.fillRect(0.78 + sh, 0.72, 0.14, 0.1);
  c.fillStyle = "#8c3d3d"; c.fillRect(0.4 + sh, 0.8, 0.2, 0.05);
  if (glasses) { c.strokeStyle = "#222"; c.lineWidth = 0.04; c.strokeRect(0.12 + sh, 0.4, 0.3, 0.3); c.strokeRect(0.58 + sh, 0.4, 0.3, 0.3); c.beginPath(); c.moveTo(0.42 + sh, 0.52); c.lineTo(0.58 + sh, 0.52); c.stroke(); }
  c.restore();
}
