// Рисование сцены «Офис»: изометрия кубиков, статичные слои в offscreen canvas, персонажи, фишки, пузыри.
import { H, ITEMS, ROOMS, W, idx, inb, isWindow, roomAt, tiles, ROOM_BY_ID, type Item, type Room } from "./map";
import { MODEL_COLOR, type ModelId, type RoomId, type SceneBoard, type SceneHit } from "./model";

export interface Layout { hw: number; hh: number; zu: number; u: number; ox: number; oy: number; W: number; H: number; dpr: number; pad: number }
export const MIN_HW = 7; // полуширина тайла: ширина клетки не меньше 14 px

export function computeLayout(availW: number, dpr: number, availH = Infinity): Layout {
  const pad = 8;
  // масштаб: вписать по ширине и (если задана высота) по высоте; высота сцены = (W+H)*hw/2 + 3.4*hw + 2*pad
  const hw = Math.max(MIN_HW, Math.min((availW - 2 * pad) / (W + H), (availH - 2 * pad) / ((W + H) / 2 + 3.4)));
  const hh = hw / 2;
  return { hw, hh, zu: hw * 1.1, u: hw / 14, ox: pad + H * hw, oy: hw * 2.2, W: Math.ceil((W + H) * hw + 2 * pad), H: Math.ceil((W + H) * hh + hw * 3.4), dpr: Math.min(2, Math.max(1, Math.ceil(dpr))), pad };
}
export const sx = (L: Layout, gx: number, gy: number) => L.ox + (gx - gy) * L.hw;
export const sy = (L: Layout, gx: number, gy: number, z = 0) => L.oy + (gx + gy) * L.hh - z * L.zu;
export const isDark = () => typeof document !== "undefined" && document.documentElement.classList.contains("dark");

// ---- цвета ----
const h2r = (x: string) => { const n = parseInt(x.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
const r2h = (r: number[]) => "#" + r.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("");
export const shade = (x: string, f: number) => r2h(h2r(x).map(v => v * f));
export const mix = (x: string, y: string, t: number) => { const a = h2r(x), b = h2r(y); return r2h(a.map((v, i) => v + (b[i] - v) * t)); };

type Ctx = CanvasRenderingContext2D;
const poly = (c: Ctx, pts: number[], col: string) => { c.fillStyle = col; c.beginPath(); c.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]); c.closePath(); c.fill(); };

// кубик/плита: клетки gx..gx+gw, gy..gy+gh, высоты z0..z1 (в единицах zu)
export function box(c: Ctx, L: Layout, gx: number, gy: number, gw: number, gh: number, z0: number, z1: number, col: string) {
  const X = (a: number, b: number) => sx(L, a, b), Y = (a: number, b: number, z: number) => sy(L, a, b, z);
  const x1 = gx + gw, y1 = gy + gh;
  if (z1 > z0) {
    poly(c, [X(gx, y1), Y(gx, y1, z1), X(x1, y1), Y(x1, y1, z1), X(x1, y1), Y(x1, y1, z0), X(gx, y1), Y(gx, y1, z0)], shade(col, 0.74));
    poly(c, [X(x1, y1), Y(x1, y1, z1), X(x1, gy), Y(x1, gy, z1), X(x1, gy), Y(x1, gy, z0), X(x1, y1), Y(x1, y1, z0)], shade(col, 0.56));
  }
  poly(c, [X(gx, gy), Y(gx, gy, z1), X(x1, gy), Y(x1, gy, z1), X(x1, y1), Y(x1, y1, z1), X(gx, y1), Y(gx, y1, z1)], col);
}
function tile(c: Ctx, L: Layout, gx: number, gy: number, col: string) {
  poly(c, [sx(L, gx, gy), sy(L, gx, gy), sx(L, gx + 1, gy), sy(L, gx + 1, gy), sx(L, gx + 1, gy + 1), sy(L, gx + 1, gy + 1), sx(L, gx, gy + 1), sy(L, gx, gy + 1)], col);
}
const WALL_H = 0.9;

function drawItem(c: Ctx, L: Layout, it: Item, dark: boolean) {
  const col = dark ? shade(it.color, 0.8) : it.color;
  const { x, y, w, h } = it;
  if (it.kind === "chair") { box(c, L, x + 0.2, y + 0.2, 0.6, 0.6, 0, 0.28, col); box(c, L, x + 0.2, y + 0.2, 0.6, 0.12, 0.28, 0.75, shade(col, 0.9)); return; }
  if (it.kind === "plant") { box(c, L, x + 0.25, y + 0.25, 0.5, 0.5, 0, 0.3, dark ? "#5a4636" : "#8a6a46"); box(c, L, x + 0.15, y + 0.15, 0.7, 0.7, 0.3, it.z, col); return; }
  if (it.kind === "desk") {
    box(c, L, x, y, w, h, 0, it.z, col);
    box(c, L, x + w / 2 - 0.3, y + 0.15, 0.6, 0.12, it.z, it.z + 0.5, dark ? "#2a2f3a" : "#3a404c");
    return;
  }
  if (it.kind === "board") { box(c, L, x, y, w, h * 0.4, 0.3, it.z, col); return; }
  if (it.kind === "sofa") { box(c, L, x, y, w, h, 0, 0.35, col); box(c, L, x, y + h - 0.25, w, 0.25, 0.35, 0.8, shade(col, 0.85)); return; }
  box(c, L, x, y, w, h, 0, it.z, col);
}

// ---- статичный слой ----
export function buildStatic(L: Layout, dark: boolean): HTMLCanvasElement {
  const cv = document.createElement("canvas");
  cv.width = Math.ceil(L.W * L.dpr); cv.height = Math.ceil(L.H * L.dpr);
  const c = cv.getContext("2d")!;
  c.setTransform(L.dpr, 0, 0, L.dpr, 0, 0);
  const corrA = dark ? "#2c2f37" : "#d8d0bf", corrB = dark ? "#2a2d34" : "#d1c9b7";
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const t = tiles[idx(x, y)], rm = roomAt[idx(x, y)];
    if (t === "wall") continue;
    let col = (x + y) & 1 ? corrA : corrB;
    if (rm) { const base = dark ? shade(ROOM_BY_ID[rm].color, 0.55) : mix(ROOM_BY_ID[rm].color, "#ffffff", 0.35); col = (x + y) & 1 ? base : shade(base, 0.94); }
    if (t === "door") col = dark ? "#6a4a2a" : "#b98a56";
    tile(c, L, x, y, col);
  }
  // стены и мебель — по глубине
  type D = { depth: number; z: number; fn: () => void };
  const list: D[] = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (tiles[idx(x, y)] !== "wall") continue;
    const rm = roomAt[idx(x, y)] as RoomId, room = ROOM_BY_ID[rm];
    const win = isWindow(x, y);
    const glass = room.glass && y === room.rect.y + room.rect.h - 1;
    const base = dark ? mix(shade(room.color, 0.5), "#1a1d24", 0.5) : mix(room.color, "#ffffff", 0.62);
    // южные и восточные стены (ближние к зрителю) низкие, чтобы не закрывать комнату
    const front = y === room.rect.y + room.rect.h - 1 || x === room.rect.x + room.rect.w - 1;
    const wh = front ? 0.22 : WALL_H;
    list.push({ depth: x + y + 1, z: 0, fn: () => {
      if (win) { box(c, L, x, y, 1, 1, 0, wh, dark ? "#2a3a52" : "#a8d4f0"); return; }
      if (glass) { c.globalAlpha = dark ? 0.55 : 0.5; box(c, L, x, y, 1, 1, 0, wh, dark ? "#3a5a7a" : "#bfe3f6"); c.globalAlpha = 1; return; }
      box(c, L, x, y, 1, 1, 0, wh, base);
    } });
  }
  for (const it of ITEMS) list.push({ depth: it.x + it.w + it.y + it.h, z: it.z, fn: () => drawItem(c, L, it, dark) });
  list.sort((a, b) => a.depth - b.depth || a.z - b.z);
  list.forEach(d => d.fn());
  // «?» вопрос на круглом столе совета
  const f = Math.max(8, L.hw * 0.7);
  c.font = `700 ${f}px ui-monospace,Menlo,Consolas,monospace`; c.textAlign = "center"; c.textBaseline = "middle"; c.fillStyle = dark ? "#fff" : "#3a2f4a";
  c.fillText("?", sx(L, 22.5, 3.5), sy(L, 22.5, 3.5, 0.6));
  return cv;
}

// ---- персонажи ----
const SHIRTS = ["#3d8f5a", "#7a3d3d", "#3d6fa8", "#6b5aa8", "#a8793d", "#b5503c", "#4a9d6a", "#3b6fd0", "#8a5ac8", "#c8793d", "#3d7a8c", "#8c6a3d"];
const hash = (s: string) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; };
export const shirtOf = (id: string) => id === "fable" ? "#e9c46a" : id === "guard" ? "#555d6b" : id === "owner" ? "#444b57" : SHIRTS[hash(id) % SHIRTS.length];

export interface DrawPerson {
  id: string; name: string; gx: number; gy: number; vacancy?: boolean; human?: boolean; model?: ModelId;
  working: boolean; walking: boolean; face: boolean; frame: number; bubble?: string; hilite?: boolean; carrying?: boolean; plate: boolean; sleeping?: boolean; stale?: boolean;
}
export interface DrawToken { id: string; gx: number; gy: number; z: number; label: string; waiting: boolean; selected?: boolean; text?: string }
export interface Frame {
  persons: DrawPerson[]; tokens: DrawToken[]; activeRooms: Map<RoomId, "work" | "wait">; blink: boolean; board?: SceneBoard; verdict?: string; plates: boolean; selectedRoom?: RoomId | null;
}

function px(c: Ctx, x: number, y: number, w: number, h: number, col: string) { c.fillStyle = col; c.fillRect(x, y, w, h); }

function drawPerson(c: Ctx, L: Layout, p: DrawPerson, dark: boolean) {
  const X = sx(L, p.gx, p.gy), Y = sy(L, p.gx, p.gy);
  c.save(); c.translate(X, Y); c.scale(L.u, L.u);
  if (p.stale) c.globalAlpha = 0.45;
  const skin = "#e0ac86", pants = "#2e3f6a", shirt = shirtOf(p.id), step = p.walking ? (p.frame & 1 ? 1 : -1) : 0;
  if (p.vacancy) {
    c.globalAlpha = dark ? 0.3 : 0.4;
    px(c, -4, -26, 8, 8, "#9aa1ad"); px(c, -4, -18, 8, 10, "#9aa1ad"); px(c, -4, -8, 8, 8, "#9aa1ad");
    c.globalAlpha = 1; c.restore(); return;
  }
  const armUp = p.working && p.frame === 1;
  px(c, -4, -8 + (step > 0 ? -1 : 0), 4, 8, pants); px(c, 0, -8 + (step < 0 ? -1 : 0), 4, 8, shade(pants, 1.15));
  px(c, -4, -18, 8, 10, shirt);
  const swing = p.walking ? step : 0;
  px(c, -7, -18 + (armUp ? 2 : swing), 3, 9, shade(shirt, 0.85)); px(c, 4, -18 + (armUp ? 0 : 2 - swing), 3, 9, shade(shirt, 0.85));
  px(c, -7, -10 + (armUp ? 2 : swing), 3, 2, skin); px(c, 4, -10 + (armUp ? 0 : 2 - swing), 3, 2, skin);
  const hy = p.sleeping ? -24 : -26;
  px(c, -4, hy, 8, 8, skin);
  if (p.face) {
    if (p.sleeping) { px(c, -3, hy + 4, 2, 1, "#2a2a2a"); px(c, 1, hy + 4, 2, 1, "#2a2a2a"); }
    else { px(c, -3, hy + 3, 2, 2, "#1d1d1d"); px(c, 1, hy + 3, 2, 2, "#1d1d1d"); px(c, -1, hy + 6, 2, 1, "#8a4a3a"); }
  } else px(c, -4, hy, 8, 3, "#4a3a2e"); // затылок
  if (p.human) { px(c, -4, hy - 3, 8, 3, "#f5b301"); px(c, -4, hy - 5, 2, 2, "#f5b301"); px(c, -1, hy - 5, 2, 2, "#f5b301"); px(c, 2, hy - 5, 2, 2, "#f5b301"); }
  else if (p.model) { const hc = MODEL_COLOR[p.model]; px(c, -5, hy - 3, 10, 4, hc); px(c, -5, hy - 3, 10, 1, shade(hc, 1.2)); px(c, -5, hy + 1, 10, 1, shade(hc, 0.7)); }
  c.restore();
}

function bubble(c: Ctx, X: number, Y: number, s: string, fg: string, bg: string, fs: number) {
  c.save(); c.font = `700 ${fs}px ui-monospace,Menlo,Consolas,monospace`; c.textAlign = "center"; c.textBaseline = "middle";
  const w = Math.max(fs * 1.8, Math.ceil(c.measureText(s).width) + 8), h = fs + 6, bx = Math.round(X - w / 2), by = Math.round(Y - h);
  c.fillStyle = bg; c.fillRect(bx, by, w, h); c.fillRect(Math.round(X) - 2, by + h, 4, 3);
  c.fillStyle = fg; c.fillText(s, Math.round(X), by + h / 2 + 0.5); c.restore();
}
function plate(c: Ctx, X: number, Y: number, s: string, fs: number, hi: boolean) {
  c.save(); c.font = `700 ${fs}px ui-monospace,Menlo,Consolas,monospace`; c.textAlign = "center"; c.textBaseline = "middle";
  const w = Math.ceil(c.measureText(s).width) + 6, h = fs + 4;
  c.fillStyle = hi ? "rgba(245,179,1,.95)" : "rgba(20,22,28,.82)"; c.fillRect(Math.round(X - w / 2), Math.round(Y), w, h);
  c.fillStyle = hi ? "#3a2a00" : "#fff"; c.fillText(s, Math.round(X), Math.round(Y + h / 2 + 0.5)); c.restore();
}

function outline(c: Ctx, L: Layout, r: Room, col: string, w: number) {
  const { x, y, w: rw, h } = r.rect;
  c.strokeStyle = col; c.lineWidth = w; c.lineJoin = "round"; c.beginPath();
  c.moveTo(sx(L, x, y), sy(L, x, y, WALL_H)); c.lineTo(sx(L, x + rw, y), sy(L, x + rw, y, WALL_H)); c.lineTo(sx(L, x + rw, y + h), sy(L, x + rw, y + h)); c.lineTo(sx(L, x, y + h), sy(L, x, y + h)); c.closePath(); c.stroke();
}

function lamp(c: Ctx, L: Layout, gx: number, gy: number, z: number, on: boolean, col: string) {
  box(c, L, gx, gy, 0.5, 0.2, z, z + 0.22, on ? col : "#59606b");
}

function drawBoards(c: Ctx, L: Layout, f: Frame, dark: boolean) {
  const fs = Math.max(7, L.hw * 0.5);
  const text = (gx: number, gy: number, z: number, s: string, col: string) => {
    c.save(); c.font = `700 ${fs}px ui-monospace,Menlo,Consolas,monospace`; c.textAlign = "center"; c.textBaseline = "middle"; c.fillStyle = col; c.fillText(s, sx(L, gx, gy), sy(L, gx, gy, z)); c.restore();
  };
  // стенд сборки: 5 ламп
  (["tsc", "build", "parity", "checks", "shots"] as const).forEach((n, i) => {
    const v = f.board?.lamps?.[n];
    lamp(c, L, 23.3 + i * 0.95, 11.7, 1.3, true, v === "ok" ? "#3ddc84" : v === "fail" ? "#ff4d4f" : "#59606b");
  });
  // табло коммита у Выхода и очередь у Ресепшна
  const sha = f.board?.commit;
  text(36.5, 11.5, 1.0, sha ? sha.slice(0, 7) : "нет коммита", sha ? "#7ee787" : "#8b949e");
  if (f.board?.pages) text(36.5, 11.5, 0.6, "сайт: " + (f.board.pages === "ok" ? "ок" : f.board.pages === "fail" ? "сбой" : "…"), f.board.pages === "fail" ? "#ff7b72" : "#a5d6ff");
  text(6, 11.5, 1.0, "очередь: " + (f.board?.queue ?? 0), "#ffd166");
  text(7, 1.5, 1.0, "план", "#3a2a00");
  if (f.verdict) text(22.5, 3.5, 1.5, f.verdict.slice(0, 18), dark ? "#fff" : "#3a2f4a");
}

export function drawFrame(ctx: Ctx, L: Layout, stat: HTMLCanvasElement, dark: boolean, f: Frame) {
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, stat.width, stat.height);
  ctx.drawImage(stat, 0, 0);
  ctx.setTransform(L.dpr, 0, 0, L.dpr, 0, 0);
  // подсветка активных комнат
  f.activeRooms.forEach((kind, id) => {
    if (kind === "wait" && !f.blink) return;
    outline(ctx, L, ROOM_BY_ID[id], kind === "wait" ? "#f5b301" : "#4aa3ff", Math.max(2, L.hw * 0.18));
  });
  if (f.selectedRoom) outline(ctx, L, ROOM_BY_ID[f.selectedRoom], dark ? "#fff" : "#111", 2);
  drawBoards(ctx, L, f, dark);
  // персонажи и «передние» предметы по глубине
  type D = { depth: number; fn: () => void };
  const list: D[] = [];
  for (const p of f.persons) list.push({ depth: p.gx + p.gy + 0.6, fn: () => drawPerson(ctx, L, p, dark) });
  for (const it of ITEMS) if (it.front) list.push({ depth: it.x + it.y + it.w + it.h - 0.9 + (it.kind === "sofa" ? 0.4 : 0), fn: () => drawItem(ctx, L, it, dark) });
  list.sort((a, b) => a.depth - b.depth);
  list.forEach(d => d.fn());
  // фишки
  const tf = Math.max(7, L.hw * 0.62);
  for (const t of f.tokens) {
    const gx = t.gx - 0.2, gy = t.gy - 0.2;
    if (t.selected) { ctx.strokeStyle = dark ? "#fff" : "#111"; ctx.lineWidth = 2; ctx.strokeRect(sx(L, gx + 0.2, gy + 0.2) - L.hw * 0.5, sy(L, gx + 0.2, gy + 0.2, t.z + 0.4) - L.hw * 0.5, L.hw, L.hw); }
    box(ctx, L, gx, gy, 0.4, 0.4, t.z, t.z + 0.4, t.waiting ? "#ffd166" : "#f5b301");
    ctx.save(); ctx.font = `700 ${tf}px ui-monospace,Menlo,Consolas,monospace`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillStyle = "#3a2a00";
    ctx.fillText(t.label, sx(L, gx + 0.2, gy + 0.2), sy(L, gx + 0.2, gy + 0.2, t.z + 0.4)); ctx.restore();
    if (t.text) bubble(ctx, sx(L, gx + 0.2, gy + 0.2), sy(L, gx + 0.2, gy + 0.2, t.z + 0.9), t.text, "#3a2a00", "#ffd666", Math.max(8, L.hw * 0.6));
  }
  // таблички и пузыри
  const bf = Math.max(8, L.hw * 0.58), pf = Math.max(8, L.hw * 0.55);
  for (const p of f.persons) {
    const X = sx(L, p.gx, p.gy), Y = sy(L, p.gx, p.gy), top = Y - 29 * L.u;
    if (p.carrying) box(ctx, L, p.gx - 0.2, p.gy - 0.2, 0.4, 0.4, 1.7, 2.1, "#f5b301");
    if (p.hilite) { ctx.strokeStyle = "#f5b301"; ctx.lineWidth = 2; ctx.strokeRect(X - 7 * L.u, top - 4 * L.u, 14 * L.u, 33 * L.u); }
    if (p.plate && f.plates && !p.vacancy) plate(ctx, X, Y + 2, p.name, pf, p.working);
    else if (p.plate && f.plates && p.vacancy) plate(ctx, X, Y + 2, p.name + "?", pf, false);
    if (p.bubble !== undefined) bubble(ctx, X, top - 4, p.bubble, "#fff", "#25324d", bf);
  }
  drawRoomLabels(ctx, L, dark);
}

// названия комнат над северной стеной — отдельным проходом поверх пузырей, на плашке
function drawRoomLabels(c: Ctx, L: Layout, dark: boolean) {
  const fs = Math.max(8, Math.min(13, L.hw * 0.62));
  c.save(); c.font = `700 ${fs}px ui-sans-serif,system-ui,sans-serif`; c.textAlign = "center"; c.textBaseline = "middle";
  for (const r of ROOMS) {
    const cx = r.rect.x + r.rect.w / 2, ty = sy(L, cx, r.rect.y, WALL_H) - 3 - fs / 2, lx = sx(L, cx, r.rect.y);
    const w = Math.ceil(c.measureText(r.name).width) + 8, h = fs + 4;
    c.fillStyle = dark ? "rgba(16,18,24,.88)" : "rgba(255,255,255,.92)"; c.fillRect(Math.round(lx - w / 2), Math.round(ty - h / 2), w, h);
    c.fillStyle = dark ? "#e6e8ee" : "#2a2d34"; c.fillText(r.name, Math.round(lx), Math.round(ty + 0.5));
  }
  c.restore();
}

// ---- попадание клика (координаты в CSS-пикселях сцены) ----
export function hitTest(L: Layout, x: number, y: number, f: Frame): SceneHit | null {
  const persons = f.persons.slice().sort((a, b) => (b.gx + b.gy) - (a.gx + a.gy));
  for (const p of persons) {
    const X = sx(L, p.gx, p.gy), Y = sy(L, p.gx, p.gy);
    if (Math.abs(x - X) <= 7 * L.u + 2 && y <= Y + 4 && y >= Y - 32 * L.u) return { kind: "person", id: p.id };
  }
  for (const t of f.tokens) {
    const X = sx(L, t.gx, t.gy), Y = sy(L, t.gx, t.gy, t.z + 0.2);
    if (Math.abs(x - X) <= L.hw * 0.6 && Math.abs(y - Y) <= L.hw * 0.6) return { kind: "token", id: t.id };
  }
  const px_ = (x - L.ox) / L.hw, py_ = (y - L.oy) / L.hh, gx = Math.floor((px_ + py_) / 2), gy = Math.floor((py_ - px_) / 2);
  if (inb(gx, gy)) { const r = roomAt[idx(gx, gy)]; if (r) return { kind: "room", id: r }; }
  // стены рисуются выше пола: пробуем клетку чуть ниже
  const gy2 = Math.floor((py_ + WALL_H * 2.2 - px_) / 2), gx2 = Math.floor((px_ + py_ + WALL_H * 2.2) / 2);
  if (inb(gx2, gy2)) { const r = roomAt[idx(gx2, gy2)]; if (r) return { kind: "room", id: r }; }
  return null;
}
