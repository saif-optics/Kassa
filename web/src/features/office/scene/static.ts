// Статичный слой сцены «Офис»: пол (доски/плитка с шумом), пастельные стены с градиентом, окна и свет на полу, мебель, мягкие тени, стена файлов, картины.
import { BIG_WINDOWS, FLOOR_KIND, H, ITEMS, PICTURES, PLACES, ROOMS, ROOM_BY_ID, W, idx, isWindow, roomAt, tiles, type Item, type Room } from "./map";
import { LOW_H, WALL_H, box, mix, noise, plane, poly, roundR, setTone, shade, softShadow, sx, sy, type Ctx, type Layout } from "./draw";

export interface Stat { cv: HTMLCanvasElement; k: number; dark: boolean }
export const BOARD_TOP = 1.12, BOARD_H = 0.62;

// плоскость на внутренней грани дальней стены: начало — левый верхний угол (по взгляду зрителя), u вдоль стены в клетках, v вниз в zu
export function wallPlane(c: Ctx, L: Layout, r: Room, side: "n" | "w", at: number, len: number, zTop: number) {
  if (side === "n") plane(c, L, [at, r.rect.y + 1, zTop], [1, 0, 0], [0, 0, -1]);
  else plane(c, L, [r.rect.x + 1, at + len, zTop], [0, -1, 0], [0, 0, -1]);
}
const wallSide = (it: Item, r: Room): "n" | "w" => (it.y === r.rect.y + 1 ? "n" : "w");

const wallBase = (room: Room, dark: boolean) => dark ? mix(shade(room.color, 0.5), "#1c2038", 0.55) : mix(room.color, "#ffffff", 0.6);
const SKY = { light: ["#9fd4ff", "#e8f6ff"], dark: ["#0d1230", "#2a3566"] };

function floorTile(c: Ctx, L: Layout, x: number, y: number, rm: Room | null, door: boolean, dark: boolean) {
  const kind = rm ? FLOOR_KIND[rm.id] : "tile";
  let base: string;
  if (!rm) base = dark ? "#2c2f3a" : "#e2dccf";
  else if (kind === "wood") base = dark ? shade(mix(rm.color, "#5a4a60", 0.6), 0.7) : mix(rm.color, "#dcbf94", 0.72);
  else base = dark ? shade(mix(rm.color, "#3a4258", 0.6), 0.7) : mix(rm.color, "#ffffff", 0.62);
  if (door) base = dark ? "#6a4a2a" : "#b98a56";
  const n = noise(x, y), col = mix(base, shade(base, 0.9), ((x + y) & 1 ? 0.55 : 0.1) + n * 0.15);
  poly(c, [sx(L, x, y), sy(L, x, y), sx(L, x + 1, y), sy(L, x + 1, y), sx(L, x + 1, y + 1), sy(L, x + 1, y + 1), sx(L, x, y + 1), sy(L, x, y + 1)], col);
  c.save(); plane(c, L, [x, y, 0], [1, 0, 0], [0, 1, 0]);
  if (!rm || door) { c.fillStyle = "rgba(0,0,0,.05)"; c.fillRect(0, 0, 1, 0.02); }
  else if (kind === "wood") {
    for (let k = 0; k < 3; k++) { c.fillStyle = `rgba(${dark ? "0,0,0" : "255,255,255"},${0.03 + noise(x * 3 + k, y) * 0.06})`; c.fillRect(0, k / 3, 1, 1 / 3); c.fillStyle = "rgba(0,0,0,.07)"; c.fillRect(0, k / 3, 1, 0.014); }
    c.fillStyle = `rgba(0,0,0,${n * 0.07})`; c.fillRect(noise(y, x), 0, 0.012, 1);
  } else {
    c.strokeStyle = "rgba(0,0,0,.09)"; c.lineWidth = 0.035; c.strokeRect(0, 0, 1, 1);
    c.fillStyle = `rgba(${dark ? "255,255,255" : "0,0,0"},${0.02 + n * 0.035})`; c.fillRect(0.06, 0.06, 0.88, 0.88);
    for (let i = 0; i < 3; i++) { c.fillStyle = `rgba(0,0,0,${0.05 + noise(x + i, y * 2) * 0.05})`; c.fillRect(noise(x * 5 + i, y) * 0.9, noise(y * 5 + i, x) * 0.9, 0.03, 0.03); }
  }
  c.restore();
}

function wallTile(c: Ctx, L: Layout, x: number, y: number, room: Room, dark: boolean, front: boolean) {
  const base = wallBase(room, dark);
  if (front) { box(c, L, x, y, 1, 1, 0, LOW_H, base); return; }
  const X = (a: number, b: number) => sx(L, a, b), Y = (a: number, b: number, z: number) => sy(L, a, b, z), top = WALL_H;
  const x1 = x + 1, y1 = y + 1;
  const A = dark ? ["#3a3f63", "#2a2f4d"] : [mix(base, "#fff4e6", 0.5), mix(shade(base, 0.93), "#f1d6c2", 0.35)];
  const B = dark ? ["#2b3558", "#1f2745"] : [mix(base, "#eef4fb", 0.55), mix(shade(base, 0.92), "#cfdff0", 0.35)];
  const grad = (cols: string[], yy: number, ya: number) => { const g = c.createLinearGradient(0, ya, 0, yy); g.addColorStop(0, cols[0]); g.addColorStop(1, cols[1]); return g; };
  const ya = Y(x, y1, top), yb = Y(x, y1, 0);
  poly(c, [X(x, y1), Y(x, y1, top), X(x1, y1), Y(x1, y1, top), X(x1, y1), Y(x1, y1, 0), X(x, y1), Y(x, y1, 0)], grad(A, yb, ya));
  const ya2 = Y(x1, y1, top), yb2 = Y(x1, y1, 0);
  poly(c, [X(x1, y1), Y(x1, y1, top), X(x1, y), Y(x1, y, top), X(x1, y), Y(x1, y, 0), X(x1, y1), Y(x1, y1, 0)], grad(B, yb2, ya2));
  // плинтусы
  poly(c, [X(x, y1), Y(x, y1, 0.14), X(x1, y1), Y(x1, y1, 0.14), X(x1, y1), Y(x1, y1, 0), X(x, y1), Y(x, y1, 0)], dark ? "#2b2a40" : "#fff7ee");
  poly(c, [X(x1, y1), Y(x1, y1, 0.14), X(x1, y), Y(x1, y, 0.14), X(x1, y), Y(x1, y, 0), X(x1, y1), Y(x1, y1, 0)], dark ? "#27304e" : "#f4f8fd");
  poly(c, [X(x, y), Y(x, y, top), X(x1, y), Y(x1, y, top), X(x1, y1), Y(x1, y1, top), X(x, y1), Y(x, y1, top)], dark ? "#4a5170" : shade(mix(base, "#fff", 0.4), 1.02));
}

function skyRect(c: Ctx, w: number, h: number, dark: boolean, seed: number) {
  const sg = c.createLinearGradient(0, h, 0, 0), s = dark ? SKY.dark : SKY.light; sg.addColorStop(0, s[0]); sg.addColorStop(1, s[1]);
  // v вниз: верх окна — y=0
  const g2 = c.createLinearGradient(0, 0, 0, h); g2.addColorStop(0, s[0]); g2.addColorStop(1, s[1]); void sg;
  c.fillStyle = g2; c.fillRect(0, 0, w, h);
  if (dark) { for (let i = 0; i < 14; i++) { c.fillStyle = `rgba(255,255,255,${0.4 + 0.5 * noise(i, seed)})`; c.fillRect(noise(i, 1 + seed) * w, noise(i, 2 + seed) * h * 0.8, 0.03, 0.03 * 1.1); } c.fillStyle = "#f3efc8"; c.beginPath(); c.arc(w * 0.78, h * 0.28, h * 0.12, 0, 7); c.fill(); }
  else { c.fillStyle = "rgba(255,255,255,.85)"; const cx = w * (0.25 + noise(seed, 5) * 0.3); c.beginPath(); c.ellipse(cx, h * 0.3, w * 0.09, h * 0.09, 0, 0, 7); c.ellipse(cx + w * 0.06, h * 0.26, w * 0.06, h * 0.07, 0, 0, 7); c.fill(); c.fillStyle = "#ffe58a"; c.beginPath(); c.arc(w * 0.82, h * 0.25, h * 0.1, 0, 7); c.fill(); }
}

function drawWindow(c: Ctx, L: Layout, r: Room, bw: { side: "n" | "w"; at: number; len: number }, dark: boolean) {
  c.save(); wallPlane(c, L, r, bw.side, bw.at, bw.len, BOARD_TOP + 0.02);
  const w = bw.len, h = 0.72, m = 0.08;
  c.fillStyle = dark ? "#2a3052" : "#ffffff"; c.fillRect(-0.04, -0.04, w + 0.08, h + 0.08);
  c.save(); c.translate(m, m); skyRect(c, w - 2 * m, h - 2 * m, dark, Math.floor(bw.at)); c.restore();
  c.strokeStyle = dark ? "#4a5380" : "#fff"; c.lineWidth = 0.05; c.strokeRect(m, m, w - 2 * m, h - 2 * m);
  c.beginPath(); c.moveTo(w / 2, m); c.lineTo(w / 2, h - m); c.moveTo(m, h / 2); c.lineTo(w - m, h / 2); c.stroke();
  c.restore();
}

// свет из окна на полу: полоса внутрь комнаты, обрезана по полу комнаты
function drawBeam(c: Ctx, L: Layout, r: Room, bw: { side: "n" | "w"; at: number; len: number }, dark: boolean) {
  const { x, y, w, h } = r.rect, x0 = x + 1, y0 = y + 1, x1 = x + w - 1, y1 = y + h - 1;
  c.save();
  c.beginPath(); [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].forEach(([a, b], i) => i ? c.lineTo(sx(L, a, b), sy(L, a, b)) : c.moveTo(sx(L, a, b), sy(L, a, b))); c.closePath(); c.clip();
  const d = Math.min(bw.len * 1.5, 5), sk = 1.4;
  const P: [number, number][] = bw.side === "n"
    ? [[bw.at, y0], [bw.at + bw.len, y0], [bw.at + bw.len + sk, y0 + d], [bw.at + sk, y0 + d]]
    : [[x0, bw.at], [x0, bw.at + bw.len], [x0 + d, bw.at + bw.len + sk], [x0 + d, bw.at + sk]];
  const g = c.createLinearGradient(sx(L, P[0][0], P[0][1]), sy(L, P[0][0], P[0][1]), sx(L, P[3][0], P[3][1]), sy(L, P[3][0], P[3][1]));
  const col = dark ? "150,180,255" : "255,236,170"; g.addColorStop(0, `rgba(${col},${dark ? 0.2 : 0.42})`); g.addColorStop(1, `rgba(${col},0)`);
  poly(c, P.flatMap(([a, b]) => [sx(L, a, b), sy(L, a, b)]), g);
  c.restore();
}

function drawPanel(c: Ctx, L: Layout, it: Item, r: Room, dark: boolean) {
  const side = wallSide(it, r), len = it.w;
  c.save(); wallPlane(c, L, r, side, side === "n" ? it.x : it.y, len, BOARD_TOP);
  const isFiles = it.room === "workshop" && it.kind === "board", lamp = it.kind === "stand";
  const bg = isFiles ? (dark ? "#1b2038" : "#fffaf2") : lamp ? "#2a2f3a" : it.color;
  roundR(c, -0.06, -0.06, len + 0.12, BOARD_H + 0.12, 0.08); c.fillStyle = dark && !isFiles ? shade(bg, 0.8) : bg; c.fill();
  c.strokeStyle = dark ? "#4d5788" : "rgba(0,0,0,.18)"; c.lineWidth = 0.03; c.stroke();
  if (isFiles) {
    const cols = ["#6ea8ff", "#ffb454", "#7be0a4", "#c09bff", "#ff8fa3"], n = Math.round(len * 1.25), cw = (len - 0.1) / n - 0.06;
    for (let j = 0; j < 2; j++) for (let i = 0; i < n; i++) {
      const on = noise(i, j + 3) > 0.22, X = 0.06 + i * (cw + 0.06), Y = 0.06 + j * 0.3, col = cols[(i + j) % 5];
      c.save(); if (on) { c.shadowColor = col; c.shadowBlur = (dark ? 14 : 6) * 0.02 * L.hw; }
      c.fillStyle = on ? col : (dark ? "#2b3150" : "#e7dccc"); roundR(c, X, Y, cw, 0.24, 0.04); c.fill(); c.restore();
      c.fillStyle = "rgba(255,255,255,.7)"; c.fillRect(X + 0.05, Y + 0.07, cw * 0.55, 0.025); c.fillRect(X + 0.05, Y + 0.14, cw * 0.35, 0.025);
    }
  }
  c.restore();
}
function drawPicture(c: Ctx, L: Layout, p: (typeof PICTURES)[number], dark: boolean) {
  const r = ROOM_BY_ID[p.room]; c.save(); wallPlane(c, L, r, p.side, p.at, p.len, 1.05);
  const w = p.len, h = 0.58;
  c.fillStyle = dark ? "#3f4a78" : "#ffffff"; roundR(c, 0, 0, w, h, 0.04); c.fill();
  c.fillStyle = [dark ? "#6e5cc4" : "#ffd29a", dark ? "#3c6a8a" : "#bfe3f6", dark ? "#7a4a6a" : "#f8c8d0"][p.art]; c.fillRect(0.06, 0.06, w - 0.12, h - 0.12);
  c.fillStyle = dark ? "#4ea1c7" : "#8fd0a8"; c.beginPath(); c.moveTo(0.06, h - 0.06); c.lineTo(w * 0.4, 0.16); c.lineTo(w * 0.75, h - 0.06); c.fill();
  c.restore();
}

// ---- мебель ----
const placeAt = new Map(PLACES.map(p => [`${p.cell.x},${p.cell.y}`, p]));
export function drawItem(c: Ctx, L: Layout, it: Item, dark: boolean) {
  const col = it.color, { x, y, w, h } = it;
  if (it.kind === "chair") {
    const f = placeAt.get(`${x},${y}`)?.facing ?? "n";
    box(c, L, x + 0.2, y + 0.2, 0.6, 0.6, 0, it.z * 0.9, col);
    // спинка — со стороны, противоположной взгляду
    const bk = f === "n" ? [x + 0.2, y + 0.72, 0.6, 0.1] : f === "s" ? [x + 0.2, y + 0.18, 0.6, 0.1] : f === "e" ? [x + 0.18, y + 0.2, 0.1, 0.6] : [x + 0.72, y + 0.2, 0.1, 0.6];
    box(c, L, bk[0], bk[1], bk[2], bk[3], it.z * 0.9, it.z * 2.1, shade(col, 0.92));
    return;
  }
  if (it.kind === "plant") {
    box(c, L, x + 0.25, y + 0.25, 0.5, 0.5, 0, 0.3, "#c46b4e");
    for (let i = 0; i < 5; i++) { const a = i * 1.3; box(c, L, x + 0.4 + Math.cos(a) * 0.12, y + 0.4 + Math.sin(a) * 0.12, 0.2, 0.2, 0.3 + i * 0.1, 0.55 + i * 0.12, i % 2 ? "#4fae6b" : "#3f9a5a"); }
    box(c, L, x + 0.32, y + 0.32, 0.36, 0.36, 1.0, 1.3, "#59c07a"); return;
  }
  if (it.kind === "desk") {
    const z = it.z, th = 0.07;
    for (const [dx, dy] of [[0.04, 0.06], [0.04, h - 0.14], [w - 0.12, 0.06], [w - 0.12, h - 0.14]]) box(c, L, x + dx, y + dy, 0.08, 0.08, 0, z - th, shade(col, 0.7));
    box(c, L, x, y, w, h, z - th, z, col);
    const mx = x + w / 2 - 0.35;
    box(c, L, mx, y + 0.3, 0.7, 0.1, z, z + 0.62, "#2f3340", { after: it.front ? (c2, L2, ax0, ay0, ax1, ay1, az0, az1) => { // экран к зрителю
      c2.save(); plane(c2, L2, [ax0, ay1, az1 - 0.03], [ax1 - ax0, 0, 0], [0, 0, -(az1 - az0 - 0.06)]); const g = c2.createLinearGradient(0, 0, 0, 1); g.addColorStop(0, dark ? "#9be7ff" : "#7fd0ff"); g.addColorStop(1, dark ? "#4a7fd0" : "#4aa0e8"); c2.fillStyle = g; c2.fillRect(0.06, 0.06, 0.88, 0.88); c2.restore(); } : undefined });
    box(c, L, mx + 0.1, y + 0.3, 0.5, 0.08, z, z + 0.12, "#555b6c", { noline: true });
    box(c, L, x + w / 2 - 0.25, y + (it.front ? 0.55 : 0.1), 0.5, 0.22, z, z + 0.03, "#e9e9ef", { noline: true });
    if (w >= 2) box(c, L, x + w - 0.4, y + 0.5, 0.12, 0.12, z, z + 0.16, "#fff", { noline: true });
    return;
  }
  if (it.kind === "board" || it.kind === "stand") return; // настенные панели — в слое стен
  if (it.kind === "sofa") {
    box(c, L, x, y, w, h, 0, 0.5, col); box(c, L, x, y + h - 0.28, w, 0.28, 0.5, 1.15, shade(col, 0.88));
    box(c, L, x, y, 0.2, h, 0.5, 0.85, shade(col, 0.8)); box(c, L, x + w - 0.2, y, 0.2, h, 0.5, 0.85, shade(col, 0.8)); return;
  }
  if (it.kind === "table") {
    box(c, L, x + w / 2 - 0.2, y + h / 2 - 0.2, 0.4, 0.4, 0, it.z - 0.08, shade(col, 0.7)); box(c, L, x, y, w, h, it.z - 0.08, it.z, col); return;
  }
  if (it.kind === "coffee") { box(c, L, x + 0.15, y + 0.15, 0.7, 0.7, 0, it.z, col); box(c, L, x + 0.25, y + 0.55, 0.5, 0.05, 0.5, 0.85, "#e8eef5"); box(c, L, x + 0.4, y + 0.3, 0.2, 0.2, it.z, it.z + 0.2, "#fff"); return; }
  if (it.kind === "cabinet") { box(c, L, x, y, w, h, 0, it.z, col, { after: (c2, L2, ax0, ay0, ax1, ay1, az0, az1) => { c2.save(); plane(c2, L2, [ax0, ay1, az1], [ax1 - ax0, 0, 0], [0, 0, -(az1 - az0)]); c2.strokeStyle = "rgba(0,0,0,.25)"; c2.lineWidth = 0.02; const n = Math.max(2, Math.round(w * 2)); for (let i = 1; i < n; i++) { c2.beginPath(); c2.moveTo(i / n, 0.04); c2.lineTo(i / n, 0.96); c2.stroke(); } c2.restore(); } }); return; }
  box(c, L, x, y, w, h, 0, it.z, col);
}

export function buildStatic(L: Layout, dark: boolean, k: number): Stat {
  const cv = document.createElement("canvas");
  cv.width = Math.ceil(L.W * k); cv.height = Math.ceil(L.H * k);
  const c = cv.getContext("2d")!; c.setTransform(k, 0, 0, k, 0, 0); setTone(dark ? 0.82 : 1);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const t = tiles[idx(x, y)], rm = roomAt[idx(x, y)];
    if (t === "wall") continue;
    floorTile(c, L, x, y, rm ? ROOM_BY_ID[rm] : null, t === "door", dark);
  }
  for (const bw of BIG_WINDOWS) drawBeam(c, L, ROOM_BY_ID[bw.room], bw, dark);
  type D = { depth: number; z: number; fn: () => void };
  const list: D[] = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (tiles[idx(x, y)] !== "wall") continue;
    const room = ROOM_BY_ID[roomAt[idx(x, y)]!];
    const front = y === room.rect.y + room.rect.h - 1 || x === room.rect.x + room.rect.w - 1;
    const win = isWindow(x, y), glass = room.glass && y === room.rect.y + room.rect.h - 1;
    list.push({ depth: x + y + 1, z: 0, fn: () => {
      if (win) { box(c, L, x, y, 1, 1, 0, LOW_H, dark ? "#2a3a52" : "#a8d4f0"); return; }
      if (glass) { c.globalAlpha = dark ? 0.55 : 0.5; box(c, L, x, y, 1, 1, 0, LOW_H, dark ? "#3a5a7a" : "#bfe3f6"); c.globalAlpha = 1; return; }
      wallTile(c, L, x, y, room, dark, front);
    } });
  }
  for (const bw of BIG_WINDOWS) { const r = ROOM_BY_ID[bw.room]; list.push({ depth: (bw.side === "n" ? bw.at + bw.len + r.rect.y + 1 : r.rect.x + 1 + bw.at + bw.len) + 0.02, z: 0.1, fn: () => drawWindow(c, L, r, bw, dark) }); }
  for (const it of ITEMS) if (it.kind === "board" || it.kind === "stand") { const r = ROOM_BY_ID[it.room]; list.push({ depth: (wallSide(it, r) === "n" ? it.x + it.w + it.y : it.x + it.y + it.h) + 0.02, z: 0.1, fn: () => drawPanel(c, L, it, r, dark) }); }
  for (const p of PICTURES) { const r = ROOM_BY_ID[p.room]; list.push({ depth: (p.side === "n" ? p.at + p.len + r.rect.y + 1 : r.rect.x + 1 + p.at + p.len) + 0.02, z: 0.1, fn: () => drawPicture(c, L, p, dark) }); }
  for (const it of ITEMS) {
    if (it.kind === "board" || it.kind === "stand") continue;
    list.push({ depth: it.x + it.w + it.y + it.h, z: it.z, fn: () => {
      if (it.blocks || it.kind === "chair") softShadow(c, L, it.x + it.w / 2, it.y + it.h / 2, it.w / 2 + 0.3, it.h / 2 + 0.3, dark ? 0.35 : 0.2, dark);
      if (!it.front) drawItem(c, L, it, dark);
    } });
  }
  list.sort((a, b) => a.depth - b.depth || a.z - b.z);
  list.forEach(d => d.fn());
  return { cv, k, dark };
}

