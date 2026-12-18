// Поведение персонажей и фишек + публичный API сцены: createScene(canvas, container).
import { uiZ } from "../../../lib/useMedia";
import { DUR } from "@/lib/motion";
import { PLACE_BY_ID, PLACES, ROOM_BY_ID, TALK_PAIRS, TOKEN_CELLS, findPath, floorCells, idx, nearestWalkable, type Cell, type Facing } from "./map";
import { HELPER_STALE_MS, STAGE_ROOM, plateLines, type RoomId, type SceneHelper, type SceneHit, type SceneRun, type ScenePerson, type SceneState } from "./model";
import { baseLayout, buildStatic, drawFrame, hitTest, isDark, type Cam, type DrawPerson, type DrawToken, type Frame, type Layout, type Stat } from "./render";

const MAX_FIGURES = 30;
const WALK_MS = Math.round(DUR.base * 1000);        // шаг по клетке
const CARRY_TOTAL_MS = 1500;                       // перенос фишки между комнатами: 1–2 с
const REST_MIN = 14000, REST_SPAN = 26000;         // как часто в зоне отдыха меняется занятие

interface Seg { fx: number; fy: number; tx: number; ty: number; t0: number; ms: number }
interface Actor {
  p: ScenePerson; cell: Cell; target: Cell; targetDir: Dir; path: Cell[]; seg?: Seg; replan: boolean;
  working: boolean; stale?: boolean; model?: SceneHelper["model"]; bubble?: { text: string; until: number }; nextRestAt: number; claims: number[];
  talk: boolean; carry?: string; dir: Dir; sleeping: boolean; placed: boolean;
  nextBlink: number; blinkUntil: number; nextYaw: number; yawUntil: number; yaw: number; ph: number;
}
type Dir = 0 | 1 | 2 | 3; // 0:+x 1:+y 2:-x 3:-y (лицо видно при 0 и 1)
const DIR_OF: Record<Facing, Dir> = { e: 0, s: 1, w: 2, n: 3 };
const dirBetween = (a: Cell, b: Cell): Dir => { const dx = b.x - a.x, dy = b.y - a.y; return Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 0 : 2) : (dy >= 0 ? 1 : 3); };
// сидит ли человек на этой клетке (стол, кресло, диван; пост Стража — стоя)
const SIT_AT = new Map(PLACES.filter(p => (p.kind === "desk" || p.kind === "chair" || p.kind === "sofa") && p.id !== "guard-post").map(p => [p.cell.x + "," + p.cell.y, true]));
const COFFEE_AT = new Set(PLACES.filter(p => p.kind === "coffee").map(p => p.cell.x + "," + p.cell.y));
interface Token { room: RoomId; slot: number; cell: Cell; x: number; y: number; z: number; path: Cell[]; seg?: Seg; carrier?: string; label: string; dest: Cell; destZ: number; ms: number }

export interface SceneApi { update(state: SceneState): void; destroy(): void; onClick(handler: (hit: SceneHit) => void): void; fit(): void; focus(room: RoomId, zoom: number): void; setView(cx: number, cy: number, zoom: number): void }
const ZMIN = 0.4, ZMAX = 3;

const fmtDur = (ms: number) => { const m = Math.max(0, Math.floor(ms / 60000)); return m >= 60 ? `${Math.floor(m / 60)}ч ${String(m % 60).padStart(2, "0")}м` : `${m}м`; };
const rnd = (a: number) => Math.floor(Math.random() * a);

export function createScene(canvas: HTMLCanvasElement, container: HTMLElement): SceneApi {
  const ctx = canvas.getContext("2d")!;
  let st: SceneState | null = null, stPerf = 0;
  const L: Layout = baseLayout();
  const dpr = () => Math.min(2, Math.max(1, window.devicePixelRatio || 1));
  const cam: Cam = { x: 0, y: 0, z: 1 };
  let vw = 0, vh = 0, fitMode = true, started = false;
  let stat: Stat | null = null, statBuiltAt = 0, zoomingUntil = 0, settle = 0;
  const actors = new Map<string, Actor>();
  const tokens = new Map<string, Token>();
  const claims = new Map<number, string>();
  let handler: ((h: SceneHit) => void) | null = null, focusId: string | null = null;
  let raf = 0, wake = 0, dead = false, lastFrame: Frame | null = null;
  const reduced = () => !!st?.reduced;

  // ---------- камера ----------
  const fitZ = () => Math.min((vw - 24) / L.W, (vh - 24) / L.H);
  const minZ = () => Math.min(ZMIN, fitZ());
  function clampCam() {
    const w = L.W * cam.z, h = L.H * cam.z, m = 0.2;
    cam.x = Math.min(vw * (1 - m), Math.max(vw * m - w, cam.x)); cam.y = Math.min(vh * (1 - m), Math.max(vh * m - h, cam.y));
  }
  function centerOn(wx: number, wy: number, z: number) { cam.z = z; cam.x = vw / 2 - wx * z; cam.y = vh / 2 - wy * z; clampCam(); }
  function fit() { fitMode = true; centerOn(L.W / 2, L.H / 2, Math.max(0.05, fitZ())); kick(); }
  function startView() {
    if (vw >= 1000) { const r = ROOM_BY_ID.workshop.rect, cx = r.x + r.w / 2, cy = r.y + r.h / 2; centerOn(L.ox + (cx - cy) * L.hw, L.oy + (cx + cy) * L.hh - 0.5 * L.zu, Math.max(fitZ(), 1.0)); fitMode = false; kick(); return; } // «вписать всё», но на широком холсте не мельче 0,8: комнаты крупнее, остальное — панорамой
    const z = fitZ(); centerOn(L.W / 2, L.H / 2, vw >= 700 ? Math.max(z, 0.8) : z); fitMode = false; kick();
  }
  function zoomAt(px: number, py: number, k: number) {
    const z = Math.max(minZ(), Math.min(ZMAX, cam.z * k)), r = z / cam.z;
    cam.x = px - (px - cam.x) * r; cam.y = py - (py - cam.y) * r; cam.z = z; fitMode = false; clampCam();
    zoomingUntil = performance.now() + 160; clearTimeout(settle); settle = window.setTimeout(() => { zoomingUntil = 0; kick(); }, 170); kick();
  }
  function resize() {
    const w = container.clientWidth, h = container.clientHeight || Math.round(Math.min(window.innerHeight * 0.55, 420));
    if (!w || !h) return;
    const d = dpr(), ow = vw, oh = vh; vw = w; vh = h;
    canvas.width = Math.round(w * d); canvas.height = Math.round(h * d); canvas.style.width = w + "px"; canvas.style.height = h + "px"; canvas.style.display = "block";
    if (!started) { started = true; startView(); return; }
    if (fitMode) fit(); else { cam.x += (w - ow) / 2; cam.y += (h - oh) / 2; clampCam(); kick(); }
  }
  const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => resize()) : null;
  ro?.observe(container);
  const mo = new MutationObserver(() => { stat = null; kick(); });
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  container.style.overflow = "hidden"; container.removeAttribute("data-scroll-ok");
  resize();

  // ---------- люди ----------
  const key = (c: Cell) => idx(c.x, c.y);
  function release(a: Actor) { a.claims.forEach(k => { if (claims.get(k) === a.p.id) claims.delete(k); }); a.claims = []; }
  function claim(a: Actor, cells: Cell[]) { release(a); cells.forEach(c => { claims.set(key(c), a.p.id); a.claims.push(key(c)); }); }
  const isFree = (c: Cell, me: string) => { const o = claims.get(key(c)); return !o || o === me; };

  function teleport(a: Actor, c: Cell, now: number) {
    const moved = a.cell.x !== c.x || a.cell.y !== c.y;
    a.cell = c; a.path = []; a.seg = undefined; a.replan = false;
    if (moved && a.placed && st?.reduced) a.bubble = { text: "→ " + (PLACES.find(p => p.cell.x === c.x && p.cell.y === c.y)?.roomId ? ROOM_BY_ID[PLACES.find(p => p.cell.x === c.x && p.cell.y === c.y)!.roomId].name : "…"), until: now + 1800 };
  }
  function setTarget(a: Actor, c: Cell, dir: Dir, now: number) {
    if (a.target.x === c.x && a.target.y === c.y && a.placed && !a.replan) { a.targetDir = dir; return; }
    a.target = c; a.targetDir = dir;
    if (!a.placed || reduced()) { teleport(a, c, now); a.placed = true; a.dir = dir; return; }
    if (a.seg) a.replan = true; else planFrom(a);
  }
  function planFrom(a: Actor) {
    const p = findPath(a.cell, a.target);
    if (!p) { a.cell = a.target; a.path = []; return; }
    a.path = p.slice(1);
  }
  function pickRest(a: Actor, now: number) {
    const me = a.p.id;
    a.talk = false; a.sleeping = false;
    a.nextRestAt = now + REST_MIN + Math.random() * REST_SPAN;
    const opts: { w: number; run: () => void }[] = [];
    const seats = PLACES.filter(p => p.roomId === "rest" && isFree(p.cell, me));
    for (const kind of ["sofa", "coffee", "window"] as const) {
      const ps = seats.filter(p => p.kind === kind);
      if (ps.length) opts.push({ w: kind === "sofa" ? 3 : 2, run: () => { const p = ps[rnd(ps.length)]; claim(a, [p.cell]); a.sleeping = kind === "sofa" && Math.random() < 0.4; setTarget(a, p.cell, DIR_OF[p.facing], now); } });
    }
    const partners = [...actors.values()].filter(o => o !== a && !o.working && !o.p.fixed && !o.carry && !o.seg && o.placed);
    const pairs = TALK_PAIRS.filter(([c1, c2]) => isFree(c1, me) && isFree(c2, me) && !claims.has(key(c1)) && !claims.has(key(c2)));
    if (partners.length && pairs.length) opts.push({ w: 2, run: () => {
      const [c1, c2] = pairs[rnd(pairs.length)], b = partners[rnd(partners.length)];
      claim(a, [c1]); claim(b, [c2]); a.talk = b.talk = true; b.sleeping = false;
      b.nextRestAt = a.nextRestAt; setTarget(a, c1, dirBetween(c1, c2), now); setTarget(b, c2, dirBetween(c2, c1), now);
    } });
    const fl = floorCells("rest").filter(c => isFree(c, me));
    opts.push({ w: 1, run: () => { const c = fl[rnd(fl.length)]; if (c) { claim(a, [c]); setTarget(a, c, 1, now); } } });
    const tot = opts.reduce((s, o) => s + o.w, 0); let r = Math.random() * tot;
    for (const o of opts) { r -= o.w; if (r <= 0) { o.run(); return; } }
    opts[0].run();
  }

  const agentOf = (p: ScenePerson) => p.agent;
  const isStale = (h: SceneHelper, s: SceneState) => !!h.stale || s.now - h.startedAt >= HELPER_STALE_MS;
  function activeHelpers(s: SceneState, stale = false): Map<string, SceneHelper> {
    const m = new Map<string, SceneHelper>();
    const live = s.helpers.filter(h => h.status === "work" && isStale(h, s) === stale).sort((a, b) => a.startedAt - b.startedAt);
    for (const h of live) {
      let pid = h.personId && s.people.some(p => p.id === h.personId) ? h.personId : undefined;
      if (!pid) pid = s.people.find(p => agentOf(p) === h.agent && !m.has(p.id))?.id;
      if (pid && !m.has(pid)) m.set(pid, h);
    }
    return m;
  }

  function syncPeople(s: SceneState, now: number) {
    const people = s.people.slice(0, MAX_FIGURES), ids = new Set(people.map(p => p.id));
    for (const [id, a] of actors) if (!ids.has(id)) { release(a); actors.delete(id); }
    const hp = activeHelpers(s), hs = activeHelpers(s, true);
    for (const p of people) {
      const home = PLACE_BY_ID[p.home]; if (!home) continue;
      let a = actors.get(p.id);
      if (!a) { a = { p, cell: home.cell, target: home.cell, targetDir: DIR_OF[home.facing], path: [], replan: false, working: false, nextRestAt: now + 3000 + Math.random() * 8000, claims: [], talk: false, dir: DIR_OF[home.facing], sleeping: false, placed: false, nextBlink: now + 1000 + Math.random() * 4000, blinkUntil: 0, nextYaw: now + 2000 + Math.random() * 6000, yawUntil: 0, yaw: 0, ph: Math.random() * 6.28 }; actors.set(p.id, a); }
      a.p = p;
      const h = hp.get(p.id), was = a.working;
      a.working = !!h && !p.vacancy; a.model = h?.model; a.stale = !h && hs.has(p.id) && !p.vacancy;
      if (a.carry) continue;
      const homeFace = DIR_OF[home.facing];
      if (a.working || a.stale || p.fixed || p.vacancy || p.human) {
        if (!a.working && was) a.bubble = { text: "готово", until: now + 2500 };
        release(a); a.talk = false; a.sleeping = false;
        setTarget(a, home.cell, homeFace, now);
      } else if (was || !a.placed) {
        if (was) a.bubble = { text: "готово", until: now + 2500 };
        pickRest(a, now);
      }
    }
  }

  // ---------- фишки ----------
  const roomOfRun = (r: SceneRun): RoomId => r.status === "waiting_owner" || r.stage === "owner" ? "director" : STAGE_ROOM[r.stage];
  function syncTokens(s: SceneState, now: number) {
    const act = s.runs.filter(r => r.status === "active" || r.status === "waiting_owner").sort((a, b) => a.id < b.id ? -1 : 1);
    const ids = new Set(act.map(r => r.id)), per = new Map<RoomId, number>();
    for (const [id, t] of tokens) if (!ids.has(id)) { if (t.carrier) endCarry(t, now); tokens.delete(id); }
    for (const r of act) {
      const room = roomOfRun(r), slot = per.get(room) ?? 0; per.set(room, slot + 1);
      const cells = TOKEN_CELLS[room], tc = cells[slot % cells.length], label = (r.title.trim()[0] || "#").toUpperCase();
      let t = tokens.get(r.id);
      if (!t) { t = { room, slot, cell: tc, x: tc.x, y: tc.y, z: tc.z ?? 0, path: [], label, dest: tc, destZ: tc.z ?? 0, ms: WALK_MS }; tokens.set(r.id, t); continue; }
      t.label = label;
      if (t.room === room && t.slot === slot && !t.carrier) continue;
      if (t.room === room && !t.carrier) { t.slot = slot; t.dest = tc; t.destZ = tc.z ?? 0; startMove(t, r, false, now); continue; }
      const changed = t.room !== room;
      t.room = room; t.slot = slot; t.dest = tc; t.destZ = tc.z ?? 0;
      startMove(t, r, changed, now);
    }
  }
  function startMove(t: Token, r: SceneRun, withCarrier: boolean, now: number) {
    if (t.carrier) endCarry(t, now);
    const from = nearestWalkable({ x: Math.round(t.x), y: Math.round(t.y) }), to = nearestWalkable(t.dest);
    const p = reduced() ? null : findPath(from, to);
    if (!p || p.length < 2) { t.x = t.dest.x; t.y = t.dest.y; t.z = t.destZ; t.path = []; t.seg = undefined; return; }
    t.path = p.slice(1); t.seg = undefined;
    t.ms = Math.max(40, Math.min(WALK_MS, CARRY_TOTAL_MS / (p.length - 1)));
    if (withCarrier) {
      const hp = s2helpers();
      const prefer = [...actors.values()].find(a => !a.carry && hp.get(a.p.id)?.runId === r.id);
      const fable = [...actors.values()].find(a => !a.carry && a.p.model === "fable" && !a.p.council && !a.p.human);
      const c = prefer ?? fable;
      if (c) { t.carrier = c.p.id; c.carry = r.id; release(c); c.seg = undefined; c.path = []; c.talk = false; c.sleeping = false; c.placed = true; }
    }
  }
  const s2helpers = () => (st ? activeHelpers(st) : new Map<string, SceneHelper>());
  function endCarry(t: Token, now: number) {
    const a = t.carrier ? actors.get(t.carrier) : undefined; t.carrier = undefined;
    if (!a) return;
    a.carry = undefined; a.cell = nearestWalkable({ x: Math.round(t.x), y: Math.round(t.y) }); a.seg = undefined; a.path = []; a.replan = false;
    a.target = { x: -1, y: -1 }; // заставит пересчитать путь к цели
    const home = PLACE_BY_ID[a.p.home];
    if (a.working || a.stale || a.p.fixed) setTarget(a, home.cell, DIR_OF[home.facing], now); else pickRest(a, now);
  }

  // голова поворачивается к ближайшему соседу: +1 — вправо на экране, -1 — влево, 0 — соседей рядом нет
  function neighbourSide(a: Actor): number {
    let best = 0, bd = 36;
    for (const o of actors.values()) {
      if (o === a || o.p.vacancy) continue;
      const dx = o.cell.x - a.cell.x, dy = o.cell.y - a.cell.y, d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = dx - dy >= 0 ? 1 : -1; }
    }
    return best;
  }
  // ---------- шаг симуляции ----------
  function tick(now: number) {
    for (const a of actors.values()) {
      if (a.carry) continue;
      if (a.seg) {
        if (now - a.seg.t0 >= a.seg.ms) { a.cell = { x: a.seg.tx, y: a.seg.ty }; a.seg = undefined; if (a.replan) { a.replan = false; planFrom(a); } }
      }
      if (!a.seg && a.path.length) {
        const n = a.path.shift()!;
        a.seg = { fx: a.cell.x, fy: a.cell.y, tx: n.x, ty: n.y, t0: now, ms: WALK_MS };
        a.dir = dirBetween(a.cell, n);
      } else if (!a.seg && !a.path.length) a.dir = a.targetDir;
      if (now >= a.nextBlink) { a.blinkUntil = now + DUR.fast * 500; a.nextBlink = now + 3000 + Math.random() * 3000; }   // моргание раз в 3–6 с
      if (now >= a.nextYaw) { a.nextYaw = now + 6000 + Math.random() * 6000; a.yawUntil = now + DUR.land * 1500; a.yaw = neighbourSide(a); }
      if (a.yawUntil < now) a.yaw = 0;
      if (a.bubble && a.bubble.until < now) a.bubble = undefined;
      if (!a.working && !a.stale && !a.p.fixed && !a.seg && !a.path.length && now >= a.nextRestAt && a.placed) pickRest(a, now);
    }
    for (const t of tokens.values()) {
      if (t.seg && now - t.seg.t0 >= t.seg.ms) { t.x = t.seg.tx; t.y = t.seg.ty; t.seg = undefined; }
      if (!t.seg && t.path.length) {
        const n = t.path.shift()!;
        t.seg = { fx: t.x, fy: t.y, tx: n.x, ty: n.y, t0: now, ms: t.ms };
      } else if (!t.seg && !t.path.length && (t.x !== t.dest.x || t.y !== t.dest.y || t.carrier)) {
        t.x = t.dest.x; t.y = t.dest.y; t.z = t.destZ;
        if (t.carrier) endCarry(t, now);
      }
    }
  }
  const lerp = (s: Seg, now: number) => { const k = Math.min(1, Math.max(0, (now - s.t0) / s.ms)); return { x: s.fx + (s.tx - s.fx) * k, y: s.fy + (s.ty - s.fy) * k }; };

  // ---------- кадр ----------
  function waitingText(runId: string, now: number): string | undefined {
    const w = st?.waiting.find(x => x.runId === runId); if (!st || !w) return undefined;
    const real = st.now + (now - stPerf), since = w.sinceMs > 1e11 ? w.sinceMs : real - w.sinceMs;
    return "ждёт " + fmtDur(real - since);
  }
  function buildFrame(now: number): Frame {
    const s = st!, rd = reduced(), clock = rd ? 0 : now / 1000;
    const activeRooms = new Map<RoomId, "work" | "wait">();
    const toks: DrawToken[] = [];
    let verdict: string | undefined, councilActive = false;
    for (const [id, t] of tokens) {
      const run = s.runs.find(r => r.id === id); if (!run) continue;
      let gx = t.x, gy = t.y, z = t.z;
      if (t.seg) { const p = lerp(t.seg, now); gx = p.x; gy = p.y; z = t.z + Math.sin(Math.PI * Math.min(1, (now - t.seg.t0) / t.seg.ms)) * 0.3; }
      const wait = run.status === "waiting_owner";
      if (!t.carrier) {
        if (wait) activeRooms.set("director", "wait"); else if (!activeRooms.has(t.room)) activeRooms.set(t.room, "work");
        if (t.room === "council") { councilActive = true; verdict = run.verdict ?? verdict; }
      }
      if (!t.carrier) toks.push({ id, gx: gx + 0.5, gy: gy + 0.5, z, label: t.label, waiting: wait, text: wait ? waitingText(id, now) : undefined });
    }
    const persons: DrawPerson[] = [];
    const council = [...actors.values()].filter(a => a.p.council);
    const hi = councilActive && !rd ? council[Math.floor(now / 1500) % Math.max(1, council.length)]?.p.id : undefined;
    const typeMs = DUR.fast * 1000, sipP = DUR.land * 5 * 1000, breathP = DUR.land * 4 * 1000;
    for (const a of actors.values()) {
      let gx = a.cell.x, gy = a.cell.y, walking = false, dir: Dir = a.dir;
      if (a.carry) { const t = tokens.get(a.carry); if (t) { if (t.seg) { const p = lerp(t.seg, now); gx = p.x; gy = p.y; dir = dirBetween({ x: t.seg.fx, y: t.seg.fy }, { x: t.seg.tx, y: t.seg.ty }); } else { gx = t.x; gy = t.y; } walking = true; } }
      else if (a.seg) { const p = lerp(a.seg, now); gx = p.x; gy = p.y; walking = true; }
      const idle = !walking && !a.seg && !a.path.length, key2 = a.cell.x + "," + a.cell.y;
      const sit = idle && !a.carry && SIT_AT.has(key2), working = a.working && !walking;
      let bub = a.bubble?.text;
      if (bub === undefined && a.talk && idle && Math.floor(now / 1400 + (a.p.id.length % 3)) % 2 === 0) bub = "…";
      if (bub === undefined && hi === a.p.id) bub = "…";
      if (bub === undefined && a.stale && idle) bub = "завис";
      if (bub === undefined && a.p.human && s.waiting.length) bub = "! ждём вас";
      const cyc = ((now + a.ph * 1000) % sipP) / sipP;
      const sip = rd || !idle || !COFFEE_AT.has(key2) ? -1 : cyc > 0.55 && cyc < 0.8 ? Math.sin((cyc - 0.55) / 0.25 * Math.PI) : 0;
      const model = a.working && a.model ? a.model : a.p.model;
      persons.push({
        id: a.p.id, name: a.p.name, gx: gx + 0.5, gy: gy + 0.5, dir, vacancy: a.p.vacancy, human: a.p.human, script: a.p.script, model: a.p.vacancy ? undefined : model,
        lines: plateLines(a.p, model), plate: true, working, walking, sit,
        walkPh: walking && !rd ? now / 1000 * Math.PI / DUR.base : null,
        type: working && sit ? (rd ? 0 : Math.floor(now / typeMs) % 3) : -1, sip,
        blink: !rd && now < a.blinkUntil, yaw: rd ? 0 : a.yaw, breathe: rd ? 0 : Math.sin(now / breathP * 6.283 + a.ph),
        sleeping: a.sleeping && idle, carry: !!a.carry,
        bubble: bub, hilite: hi === a.p.id, stale: a.stale,
      });
      if (a.working && !walking && !activeRooms.has(PLACE_BY_ID[a.p.home].roomId)) activeRooms.set(PLACE_BY_ID[a.p.home].roomId, "work");
    }
    return { persons, tokens: toks, activeRooms, blink: rd ? true : Math.floor(now / 300) % 2 === 0, board: s.board, verdict, clock, focusId };
  }
  // ---------- статичный слой: в offscreen, разрешение под масштаб; при зуме пересборка не чаще раза в 100 мс ----------
  const kMax = Math.min(4, Math.sqrt(16e6 / (L.W * L.H)));
  function ensureStatic(now: number, dark: boolean) {
    const want = Math.max(0.35, Math.min(kMax, cam.z * dpr()));
    const bad = !stat || stat.dark !== dark || want > stat.k * 1.12 || want < stat.k * 0.6;
    if (!bad) return;
    if (stat && stat.dark === dark && zoomingUntil > now && now - statBuiltAt < 100) return; // во время зума — с троттлингом
    stat = buildStatic(L, dark, want); statBuiltAt = now;
  }
  function draw(now: number) {
    if (!st || !vw) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height); return; }
    const dark = isDark();
    ensureStatic(now, dark);
    const f = buildFrame(now); lastFrame = f;
    drawFrame(ctx, L, cam, { w: vw, h: vh, dpr: dpr() }, stat!, dark, f);
  }
  // rAF — пока что-то движется (ходьба, перенос фишки, зум); редкие анимации (дыхание, моргание, печать) — таймером 250 мс
  function needAnim(): boolean {
    if (reduced() || !st) return false;
    if (zoomingUntil > performance.now()) return true;
    for (const a of actors.values()) if (a.seg || a.path.length || a.carry) return true;
    for (const t of tokens.values()) if (t.seg || t.path.length) return true;
    return false;
  }
  const SLOW_MS = 250;
  function loop(now: number) {
    raf = 0; if (dead) return;
    tick(now); draw(now);
    if (document.visibilityState === "visible" && needAnim()) raf = requestAnimationFrame(loop); else scheduleWake();
  }
  function scheduleWake() {
    if (wake || dead || !st || document.visibilityState !== "visible") return;
    let next = Infinity; const now = performance.now();
    for (const a of actors.values()) if (!a.working && !a.p.fixed) next = Math.min(next, a.nextRestAt);
    if (!reduced()) next = Math.min(next, now + SLOW_MS);
    else if (st.waiting.length) next = Math.min(next, now + 1000);
    if (!isFinite(next)) return;
    wake = window.setTimeout(() => { wake = 0; kick(); }, Math.min(60000, Math.max(SLOW_MS, next - now)));
  }
  function kick() {
    if (dead || raf) return;
    if (document.visibilityState !== "visible") { return; }
    raf = requestAnimationFrame(loop);
  }
  const onVis = () => { if (document.visibilityState === "visible") kick(); };
  document.addEventListener("visibilitychange", onVis);

  // ---------- ввод: перетаскивание, колесо, щипок, двойной клик/тап, клик по объектам ----------
  const pts = new Map<number, [number, number]>();
  let pinch0 = 0, moved = false, down0: [number, number] = [0, 0], lastTap = 0, lastTapAt: [number, number] = [0, 0], multi = false;
  // координаты в CSS-пикселях холста с учётом body zoom размера текста (--ui-z), как в FlowPill
  const local = (e: { clientX: number; clientY: number }): [number, number] => { const r = canvas.getBoundingClientRect(), z = uiZ(); return [(e.clientX - r.left) / z, (e.clientY - r.top) / z]; };
  const onDown = (e: PointerEvent) => {
    canvas.setPointerCapture(e.pointerId); pts.set(e.pointerId, local(e)); canvas.style.cursor = "grabbing";
    if (pts.size === 1) { moved = false; multi = false; down0 = local(e); }
    if (pts.size === 2) { multi = true; const [a, b] = [...pts.values()]; pinch0 = Math.hypot(a[0] - b[0], a[1] - b[1]); }
  };
  const onMove = (e: PointerEvent) => {
    const o = pts.get(e.pointerId);
    if (!o) { // наведение: третья строка таблички
      if (e.pointerType === "mouse" && lastFrame) { const [x, y] = local(e), h = hitTest(L, (x - cam.x) / cam.z, (y - cam.y) / cam.z, lastFrame), id = h?.kind === "person" ? h.id : null; if (id !== focusId) { focusId = id; kick(); } }
      return;
    }
    const p = local(e);
    if (pts.size === 1) {
      if (!moved && Math.hypot(p[0] - down0[0], p[1] - down0[1]) > 5) moved = true;
      if (moved) { cam.x += p[0] - o[0]; cam.y += p[1] - o[1]; fitMode = false; clampCam(); kick(); }
      pts.set(e.pointerId, p);
    } else if (pts.size === 2) {
      pts.set(e.pointerId, p);
      const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pinch0 > 0) zoomAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, d / pinch0);
      pinch0 = d; moved = true;
    }
  };
  const onUp = (e: PointerEvent) => {
    const had = pts.has(e.pointerId); pts.delete(e.pointerId); if (!pts.size) canvas.style.cursor = "grab";
    if (!had || e.type === "pointercancel" || moved || multi || pts.size) return;
    const [x, y] = local(e), now = performance.now();
    if (now - lastTap < 320 && Math.hypot(x - lastTapAt[0], y - lastTapAt[1]) < 30) { lastTap = 0; fit(); return; }
    lastTap = now; lastTapAt = [x, y];
    if (!handler || !lastFrame) return;
    const h = hitTest(L, (x - cam.x) / cam.z, (y - cam.y) / cam.z, lastFrame);
    if (h) { focusId = h.kind === "person" ? h.id : null; handler(h); kick(); }
  };
  const onWheel = (e: WheelEvent) => { e.preventDefault(); const [x, y] = local(e); zoomAt(x, y, Math.exp(-e.deltaY * 0.0015)); };
  canvas.addEventListener("pointerdown", onDown); canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerup", onUp); canvas.addEventListener("pointercancel", onUp);
  canvas.addEventListener("wheel", onWheel, { passive: false });
  canvas.style.cursor = "grab"; canvas.style.touchAction = "none";

  return {
    update(s) {
      const now = performance.now();
      st = s; stPerf = now;
      syncPeople(s, now); syncTokens(s, now); kick();
      if (document.visibilityState !== "visible") draw(now); // скрытая вкладка: один кадр, без цикла
    },
    destroy() {
      dead = true; cancelAnimationFrame(raf); clearTimeout(wake); clearTimeout(settle); ro?.disconnect(); mo.disconnect(); document.removeEventListener("visibilitychange", onVis);
      canvas.removeEventListener("pointerdown", onDown); canvas.removeEventListener("pointermove", onMove); canvas.removeEventListener("pointerup", onUp); canvas.removeEventListener("pointercancel", onUp); canvas.removeEventListener("wheel", onWheel);
      actors.clear(); tokens.clear();
    },
    onClick(h) { handler = h; },
    fit,
    focus(room, z) { const r = ROOM_BY_ID[room].rect, cx = r.x + r.w / 2, cy = r.y + r.h / 2; fitMode = false; centerOn(sxw(cx, cy), syw(cx, cy), Math.max(minZ(), Math.min(ZMAX, z))); kick(); },
    setView(cx, cy, z) { fitMode = false; centerOn(cx, cy, Math.max(minZ(), Math.min(ZMAX, z))); kick(); },
  };
  function sxw(gx: number, gy: number) { return L.ox + (gx - gy) * L.hw; }
  function syw(gx: number, gy: number) { return L.oy + (gx + gy) * L.hh - 0.5 * L.zu; }
}
