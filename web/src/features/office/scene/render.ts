// Рисование кадра сцены «Офис»: камера, фигурки, фишки, подсветка комнат, табло, таблички и пузыри (экранный слой), попадание клика.
import { ITEMS, ROOMS, ROOM_BY_ID, idx, inb, roomAt, type Room } from "./map";
import { WALL_H, box, plane, roundR, softShadow, sx, sy, type Ctx, type Layout } from "./draw";
import { figureTop, drawFigure, type FigureState } from "./figures";
import { MODEL_COLOR, type ModelId, type RoomId, type SceneBoard, type SceneHit } from "./model";
import { BOARD_TOP, BOARD_H, drawItem, wallPlane, type Stat } from "./static";

export { baseLayout, isDark, type Layout } from "./draw";
export { buildStatic, type Stat } from "./static";
export interface Cam { x: number; y: number; z: number } // экран = мир * z + (x, y), CSS-пиксели

export interface DrawPerson extends Omit<FigureState, "gx" | "gy" | "clock"> {
  name: string; gx: number; gy: number; lines: [string, string, string]; plate: boolean;
  working: boolean; walking: boolean; bubble?: string; hilite?: boolean; stale?: boolean;
}
export interface DrawToken { id: string; gx: number; gy: number; z: number; label: string; waiting: boolean; selected?: boolean; text?: string }
export interface Frame {
  persons: DrawPerson[]; tokens: DrawToken[]; activeRooms: Map<RoomId, "work" | "wait">; blink: boolean; board?: SceneBoard; verdict?: string; selectedRoom?: RoomId | null; clock: number; focusId?: string | null;
}
export interface View { w: number; h: number; dpr: number }

const MONO = "ui-monospace,Menlo,Consolas,monospace", SANS = "system-ui,'Segoe UI',Roboto,sans-serif";
const toScreen = (cam: Cam, X: number, Y: number): [number, number] => [X * cam.z + cam.x, Y * cam.z + cam.y];

function outline(c: Ctx, L: Layout, r: Room, col: string, w: number) {
  const { x, y, w: rw, h } = r.rect;
  c.strokeStyle = col; c.lineWidth = w; c.lineJoin = "round"; c.beginPath();
  c.moveTo(sx(L, x, y), sy(L, x, y, WALL_H)); c.lineTo(sx(L, x + rw, y), sy(L, x + rw, y, WALL_H)); c.lineTo(sx(L, x + rw, y + h), sy(L, x + rw, y + h)); c.lineTo(sx(L, x, y + h), sy(L, x, y + h)); c.closePath(); c.stroke();
}

// текст на настенной панели (в плоскости стены): fs — высота строки в долях zu
function wallText(c: Ctx, L: Layout, r: Room, it: { x: number; y: number; w: number }, lines: { s: string; col: string; fs: number; y: number }[]) {
  const side = it.y === r.rect.y + 1 ? "n" : "w";
  c.save(); wallPlane(c, L, r, side, side === "n" ? it.x : it.y, it.w, BOARD_TOP); c.scale(0.01, 0.01);
  c.textAlign = "center"; c.textBaseline = "middle";
  for (const l of lines) { c.font = `700 ${l.fs * 100}px ${MONO}`; c.fillStyle = l.col; c.fillText(l.s, it.w * 50, l.y * 100); }
  c.restore();
}
function drawBoards(c: Ctx, L: Layout, f: Frame, dark: boolean) {
  const find = (room: RoomId, kind: string) => ITEMS.find(i => i.room === room && i.kind === kind)!;
  const stand = find("lab", "stand"), exit = find("exit", "board"), recep = find("reception", "board"), dir = find("director", "board");
  // стенд сборки: 5 ламп-светодиодов
  c.save(); wallPlane(c, L, ROOM_BY_ID.lab, "n", stand.x, stand.w, BOARD_TOP);
  (["tsc", "build", "parity", "checks", "shots"] as const).forEach((n, i) => {
    const v = f.board?.lamps?.[n], col = v === "ok" ? "#3ddc84" : v === "fail" ? "#ff4d4f" : "#59606b", X = 0.5 + i * (stand.w - 1) / 4;
    c.save(); if (v) { c.shadowColor = col; c.shadowBlur = 8; } c.fillStyle = col; c.beginPath(); c.arc(X, BOARD_H * 0.5, 0.13, 0, 7); c.fill(); c.restore();
  });
  c.restore();
  const sha = f.board?.commit, pg = f.board?.pages;
  wallText(c, L, ROOM_BY_ID.exit, exit, [{ s: sha ? sha.slice(0, 7) : "нет коммита", col: sha ? "#7ee787" : "#8b949e", fs: 0.2, y: 0.22 }, ...(pg ? [{ s: "сайт: " + (pg === "ok" ? "ок" : pg === "fail" ? "сбой" : "…"), col: pg === "fail" ? "#ff7b72" : "#a5d6ff", fs: 0.16, y: 0.46 }] : [])]);
  wallText(c, L, ROOM_BY_ID.reception, recep, [{ s: "очередь: " + (f.board?.queue ?? 0), col: "#ffd166", fs: 0.2, y: BOARD_H * 0.5 }]);
  wallText(c, L, ROOM_BY_ID.director, dir, [{ s: "план", col: "#3a2a00", fs: 0.22, y: BOARD_H * 0.5 }]);
  // «?» и вердикт на столе совета (плоско на столешнице)
  const tb = ITEMS.find(i => i.kind === "table")!;
  c.save(); plane(c, L, [tb.x, tb.y, tb.z], [1, 0, 0], [0, 1, 0]); c.scale(0.01, 0.01); c.textAlign = "center"; c.textBaseline = "middle";
  c.font = `700 ${f.verdict ? 28 : 120}px ${MONO}`; c.fillStyle = dark ? "#fff" : "#3a2f4a"; c.fillText(f.verdict ? f.verdict.slice(0, 18) : "?", 150, 150); c.restore();
}

function drawToken(c: Ctx, L: Layout, t: DrawToken, dark: boolean) {
  const gx = t.gx - 0.2, gy = t.gy - 0.2, z = t.z;
  if (t.selected) { c.strokeStyle = dark ? "#fff" : "#111"; c.lineWidth = 2; c.strokeRect(sx(L, gx + 0.2, gy + 0.2) - L.hw * 0.5, sy(L, gx + 0.2, gy + 0.2, z + 0.4) - L.hw * 0.5, L.hw, L.hw); }
  box(c, L, gx, gy, 0.4, 0.4, z, z + 0.4, t.waiting ? "#ffd166" : "#f5b301", { glow: 0.1 });
  c.save(); c.font = `700 ${L.hw * 0.62}px ${MONO}`; c.textAlign = "center"; c.textBaseline = "middle"; c.fillStyle = "#3a2a00";
  c.fillText(t.label, sx(L, gx + 0.2, gy + 0.2), sy(L, gx + 0.2, gy + 0.2, z + 0.4)); c.restore();
}

const measureCache = new Map<string, number>();
function tw(c: Ctx, s: string) { const k = c.font + "|" + s; let v = measureCache.get(k); if (v === undefined) { v = c.measureText(s).width; if (measureCache.size > 600) measureCache.clear(); measureCache.set(k, v); } return v; }
interface R { x: number; y: number; w: number; h: number }
const hit = (a: R, b: R) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

function bubble(c: Ctx, X: number, Y: number, s: string, fg: string, bg: string, fs: number) {
  c.save(); c.font = `700 ${fs}px ${MONO}`; c.textAlign = "center"; c.textBaseline = "middle";
  const w = Math.max(fs * 1.8, Math.ceil(tw(c, s)) + 10), h = fs + 8, bx = Math.round(X - w / 2), by = Math.round(Y - h);
  c.fillStyle = bg; roundR(c, bx, by, w, h, 6); c.fill(); c.beginPath(); c.moveTo(X - 4, by + h); c.lineTo(X + 4, by + h); c.lineTo(X, by + h + 5); c.fill();
  c.fillStyle = fg; c.fillText(s, Math.round(X), by + h / 2 + 0.5); c.restore();
}

export function platePadding(z: number) { return Math.max(0.8, Math.min(1.35, Math.sqrt(z))); }

// экранный слой: таблички (имя / имя+должность / три строки), пузыри, подписи комнат — самым верхним слоем
function drawOverlay(c: Ctx, L: Layout, cam: Cam, view: View, f: Frame, dark: boolean) {
  const z = cam.z, S = platePadding(z), P = S * 0.8, occupied: R[] = [], screen: R = { x: 0, y: 0, w: view.w, h: view.h };
  // подписи комнат: считаем места заранее (таблички их обходят), рисуем после всего
  const lf = Math.max(11, 12.5 * S) + 1;
  c.font = `700 ${lf}px ${SANS}`; c.textAlign = "center"; c.textBaseline = "middle";
  const labels: { r: Room; rc: R }[] = [];
  for (const r of ROOMS) {
    const cx = r.rect.x + r.rect.w / 2, [X, Y] = toScreen(cam, sx(L, cx, r.rect.y), sy(L, cx, r.rect.y, WALL_H));
    const w = Math.ceil(tw(c, r.name)) + 16, h = lf + 8, rc = { x: Math.round(X - w / 2), y: Math.round(Y - h - 3), w, h };
    for (let n = 0; n < 6 && labels.some(l => hit(l.rc, rc)); n++) rc.y -= h + 2;
    if (!hit(rc, screen)) continue;
    labels.push({ r, rc }); occupied.push(rc);
  }
  const fs = 12 * P, placed: R[] = [];
  if (z >= 0.45) {
    const items = f.persons.filter(p => p.plate).map(p => {
      const [X, Y] = toScreen(cam, sx(L, p.gx, p.gy), sy(L, p.gx, p.gy)), top = Y - figureTop(p.sit) * L.zu * z;
      return { p, X, Y, top };
    }).sort((a, b) => b.Y - a.Y || a.X - b.X);
    // мебель как препятствие (экранные прямоугольники)
    const furn: R[] = ITEMS.filter(i => i.kind !== "chair" && i.kind !== "plant" && i.kind !== "board" && i.kind !== "stand").map(i => {
      const x0 = sx(L, i.x, i.y + i.h), x1 = sx(L, i.x + i.w, i.y), y0 = sy(L, i.x, i.y, i.z), y1 = sy(L, i.x + i.w, i.y + i.h);
      const [a, b] = toScreen(cam, x0, y0), [c2, d] = toScreen(cam, x1, y1); return { x: a, y: b, w: c2 - a, h: d - b };
    });
    for (const { p, X, Y, top } of items) {
      const lines = p.lines, rows = z < 0.7 ? 1 : z < 1.0 && f.focusId !== p.id ? 2 : 3;
      c.font = `700 ${fs + 1}px ${SANS}`; const wn = tw(c, lines[0]);
      c.font = `500 ${fs - 1}px ${SANS}`; const wr = tw(c, lines[1]);
      c.font = `600 ${fs - 1}px ${SANS}`; const wm = tw(c, lines[2]) + 12 * P;
      const w = Math.ceil(rows === 1 ? wn : Math.max(wn, wr, rows === 3 ? wm : 0)) + 22 * P, h = (rows === 3 ? 52 : rows === 2 ? 38 : 22) * P;
      const bw = 0.65 * L.hw * z, gx = 6 + 0.55 * L.hw * z;
      const cands: [number, number][] = [[X + gx, Y - h * 0.15], [X - w - gx, Y - h * 0.15], [X - w / 2, Y + 10 * P], [X + gx, Y - h * 0.85], [X - w - gx, Y - h * 0.85], [X + gx, Y + 6], [X - w - gx, Y + 6], [X - w / 2, top - h - 24 * P]];
      const bodies = items.filter(o => o.p !== p).map(o => ({ x: o.X - bw / 2, y: o.top, w: bw, h: o.Y - o.top }));
      const ownBody = { x: X - bw / 2, y: top, w: bw, h: Y - top };
      const base = (t: R) => ![...placed, ...occupied].some(o => hit(o, t)) && !bodies.some(o => hit(o, t)) && !hit(ownBody, t);
      let rc: R | null = null;
      for (const [x, y] of cands) { const t = { x, y, w, h }; if (base(t) && !furn.some(o => hit(o, t))) { rc = t; break; } }
      if (!rc) for (const [x, y] of cands) { const t = { x, y, w, h }; if (base(t)) { rc = t; break; } }
      if (!rc) {
        let y = Y + 10 * P, t = { x: X - w / 2, y, w, h }, n2 = 0;
        while ([...placed, ...occupied].some(o => hit(o, t)) && n2++ < 8) { const o = [...placed, ...occupied].find(o2 => hit(o2, t))!; y = o.y + o.h + 3; t = { x: X - w / 2, y, w, h }; }
        rc = t;
      }
      placed.push(rc);
      if (!hit(rc, screen)) continue;
      const col = p.human ? "#f5b301" : p.model ? MODEL_COLOR[p.model] : "#9aa1ad", al = p.vacancy ? 0.7 : 0.85;
      c.save();
      c.fillStyle = dark ? `rgba(22,28,54,${al})` : `rgba(255,255,255,${al})`; c.shadowColor = "rgba(0,0,0,.2)"; c.shadowBlur = 6; roundR(c, rc.x, rc.y, rc.w, rc.h, 8 * P); c.fill(); c.shadowBlur = 0;
      c.fillStyle = col; roundR(c, rc.x, rc.y, 4 * P, rc.h, 3 * P); c.fill();
      const tx = rc.x + 11 * P; c.textAlign = "left"; c.textBaseline = "alphabetic";
      const txt = dark ? "#e9ecf8" : "#2b2a33";
      c.fillStyle = txt; c.font = `700 ${fs + 1}px ${SANS}`; c.fillText(lines[0], tx, rc.y + (rows === 1 ? 15 : 15) * P);
      if (rows >= 2) { c.font = `500 ${fs - 1}px ${SANS}`; c.globalAlpha = 0.75; c.fillText(lines[1], tx, rc.y + 29 * P); c.globalAlpha = 1; }
      if (rows === 3) { c.fillStyle = col; c.beginPath(); c.arc(tx + 3.5 * P, rc.y + 41 * P, 3.2 * P, 0, 7); c.fill(); c.fillStyle = txt; c.font = `600 ${fs - 1}px ${SANS}`; c.fillText(lines[2], tx + 11 * P, rc.y + 44.5 * P); }
      c.restore();
    }
  }
  // пузыри над головой
  const bf = Math.max(10, 11 * S);
  for (const p of f.persons) {
    if (p.bubble === undefined) continue;
    const [X, Y] = toScreen(cam, sx(L, p.gx, p.gy), sy(L, p.gx, p.gy)), top = Y - figureTop(p.sit) * L.zu * z;
    if (X < -50 || X > view.w + 50 || top < -40 || top > view.h + 40) continue;
    bubble(c, X, top - 6 * S, p.bubble, "#fff", "#25324d", bf);
  }
  for (const t of f.tokens) if (t.text) {
    const [X, Y] = toScreen(cam, sx(L, t.gx, t.gy), sy(L, t.gx, t.gy, t.z + 0.9));
    bubble(c, X, Y, t.text, "#3a2a00", "#ffd666", bf);
  }
  // подписи комнат — поверх всего
  c.font = `700 ${lf}px ${SANS}`; c.textAlign = "center"; c.textBaseline = "middle";
  for (const { r, rc } of labels) {
    c.save(); c.shadowColor = "rgba(0,0,0,.2)"; c.shadowBlur = 6; c.fillStyle = dark ? "rgba(22,28,54,.96)" : "rgba(255,255,255,.97)"; roundR(c, rc.x, rc.y, rc.w, rc.h, rc.h / 2); c.fill(); c.restore();
    c.fillStyle = r.color; c.beginPath(); c.arc(rc.x + 9, rc.y + rc.h / 2, 3.2, 0, 7); c.fill();
    c.fillStyle = dark ? "#e9ecf8" : "#2b2a33"; c.fillText(r.name, rc.x + rc.w / 2 + 3, rc.y + rc.h / 2 + 0.5);
  }
}

export function drawFrame(ctx: Ctx, L: Layout, cam: Cam, view: View, stat: Stat, dark: boolean, f: Frame) {
  const d = view.dpr;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.setTransform(d, 0, 0, d, 0, 0);
  const bg = ctx.createLinearGradient(0, 0, 0, view.h); bg.addColorStop(0, dark ? "#0f1328" : "#f4efe8"); bg.addColorStop(1, dark ? "#1a1f3a" : "#e6dccf"); ctx.fillStyle = bg; ctx.fillRect(0, 0, view.w, view.h);
  ctx.setTransform(d * cam.z, 0, 0, d * cam.z, d * cam.x, d * cam.y);
  ctx.drawImage(stat.cv, 0, 0, L.W, L.H);
  f.activeRooms.forEach((kind, id) => {
    if (kind === "wait" && !f.blink) return;
    outline(ctx, L, ROOM_BY_ID[id], kind === "wait" ? "#f5b301" : "#4aa3ff", Math.max(2, L.hw * 0.16));
  });
  if (f.selectedRoom) outline(ctx, L, ROOM_BY_ID[f.selectedRoom], dark ? "#fff" : "#111", 2);
  drawBoards(ctx, L, f, dark);
  type D = { depth: number; fn: () => void };
  const list: D[] = [];
  for (const p of f.persons) list.push({ depth: p.gx + p.gy + 0.6, fn: () => {
    if (p.stale) ctx.globalAlpha = 0.5; else if (p.vacancy) ctx.globalAlpha = dark ? 0.35 : 0.45;
    softShadow(ctx, L, p.gx, p.gy, 0.52, 0.42, p.vacancy ? 0.15 : dark ? 0.45 : 0.32, dark);
    drawFigure(ctx, L, { ...p, clock: f.clock }, dark);
    ctx.globalAlpha = 1;
    if (p.hilite) { const X = sx(L, p.gx, p.gy), Y = sy(L, p.gx, p.gy); ctx.strokeStyle = "#f5b301"; ctx.lineWidth = 2; ctx.strokeRect(X - 0.6 * L.hw, Y - figureTop(p.sit) * L.zu - 4, 1.2 * L.hw, figureTop(p.sit) * L.zu + 10); }
  } });
  for (const it of ITEMS) if (it.front) list.push({ depth: it.x + it.y + it.w + it.h - 0.9 + (it.kind === "sofa" ? 0.4 : 0), fn: () => drawItem(ctx, L, it, dark) });
  list.sort((a, b) => a.depth - b.depth);
  list.forEach(x => x.fn());
  for (const t of f.tokens) drawToken(ctx, L, t, dark);
  ctx.setTransform(d, 0, 0, d, 0, 0);
  drawOverlay(ctx, L, cam, view, f, dark);
}

// ---- попадание клика: x, y — координаты мира (экран → мир уже учтён камерой) ----
export function hitTest(L: Layout, x: number, y: number, f: Frame): SceneHit | null {
  const persons = f.persons.slice().sort((a, b) => (b.gx + b.gy) - (a.gx + a.gy));
  for (const p of persons) {
    const X = sx(L, p.gx, p.gy), Y = sy(L, p.gx, p.gy);
    if (Math.abs(x - X) <= 0.75 * L.hw && y <= Y + 4 && y >= Y - figureTop(p.sit) * L.zu - 4) return { kind: "person", id: p.id };
  }
  for (const t of f.tokens) {
    const X = sx(L, t.gx, t.gy), Y = sy(L, t.gx, t.gy, t.z + 0.2);
    if (Math.abs(x - X) <= L.hw * 0.6 && Math.abs(y - Y) <= L.hw * 0.6) return { kind: "token", id: t.id };
  }
  // комната: пол, затем стена (поднимаем точку на половину высоты стены)
  for (const z of [0, WALL_H * 0.5]) {
    const px_ = (x - L.ox) / L.hw, py_ = (y + z * L.zu - L.oy) / L.hh, gx = Math.floor((px_ + py_) / 2), gy = Math.floor((py_ - px_) / 2);
    if (inb(gx, gy)) { const r = roomAt[idx(gx, gy)]; if (r) return { kind: "room", id: r }; }
  }
  return null;
}
