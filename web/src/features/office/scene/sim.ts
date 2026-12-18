// Поведение персонажей и фишек + публичный API сцены: createScene(canvas, container).
import { DUR } from "@/lib/motion";
import { PLACE_BY_ID, PLACES, ROOM_BY_ID, TALK_PAIRS, TOKEN_CELLS, findPath, floorCells, idx, nearestWalkable, type Cell } from "./map";
import { HELPER_STALE_MS, STAGE_ROOM, type RoomId, type SceneHelper, type SceneHit, type SceneRun, type ScenePerson, type SceneState } from "./model";
import { buildStatic, computeLayout, drawFrame, hitTest, isDark, type DrawPerson, type DrawToken, type Frame, type Layout } from "./render";

const MAX_FIGURES = 30;
const WALK_MS = Math.round(DUR.base * 1000);        // шаг по клетке
const CARRY_TOTAL_MS = 1500;                       // перенос фишки между комнатами: 1–2 с
const REST_MIN = 14000, REST_SPAN = 26000;         // как часто в зоне отдыха меняется занятие

interface Seg { fx: number; fy: number; tx: number; ty: number; t0: number; ms: number }
interface Actor {
  p: ScenePerson; cell: Cell; target: Cell; targetFace: boolean; path: Cell[]; seg?: Seg; replan: boolean;
  working: boolean; stale?: boolean; model?: SceneHelper["model"]; bubble?: { text: string; until: number }; nextRestAt: number; claims: number[];
  talk: boolean; carry?: string; face: boolean; sleeping: boolean; placed: boolean;
}
interface Token { room: RoomId; slot: number; cell: Cell; x: number; y: number; z: number; path: Cell[]; seg?: Seg; carrier?: string; label: string; dest: Cell; destZ: number; ms: number }

export interface SceneApi { update(state: SceneState): void; destroy(): void; onClick(handler: (hit: SceneHit) => void): void }

const fmtDur = (ms: number) => { const m = Math.max(0, Math.floor(ms / 60000)); return m >= 60 ? `${Math.floor(m / 60)}ч ${String(m % 60).padStart(2, "0")}м` : `${m}м`; };
const rnd = (a: number) => Math.floor(Math.random() * a);

export function createScene(canvas: HTMLCanvasElement, container: HTMLElement): SceneApi {
  const ctx = canvas.getContext("2d")!;
  let st: SceneState | null = null, stPerf = 0;
  const fitH = () => (container.hasAttribute("data-fit-h") && container.clientHeight > 100 ? container.clientHeight : Infinity);
  const fit = () => computeLayout(container.clientWidth || 800, window.devicePixelRatio || 1, fitH());
  let L: Layout = computeLayout(Math.max(320, container.clientWidth || 800), window.devicePixelRatio || 1, fitH());
  let stat: HTMLCanvasElement | null = null, statDark = false;
  const actors = new Map<string, Actor>();
  const tokens = new Map<string, Token>();
  const claims = new Map<number, string>();
  let handler: ((h: SceneHit) => void) | null = null;
  let raf = 0, wake = 0, dead = false, lastFrame: Frame | null = null;
  const reduced = () => !!st?.reduced;

  // ---------- раскладка и статика ----------
  function relayout() {
    const aw = container.clientWidth || L.W;
    L = fit();
    canvas.width = Math.ceil(L.W * L.dpr); canvas.height = Math.ceil(L.H * L.dpr);
    canvas.style.width = L.W + "px"; canvas.style.height = L.H + "px"; canvas.style.display = "block"; canvas.style.margin = "0 auto";
    container.style.overflowX = "auto"; container.style.overflowY = "hidden";
    if (L.W > aw + 1) container.setAttribute("data-scroll-ok", ""); else container.removeAttribute("data-scroll-ok");
    stat = null; kick();
  }
  const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => { const w = container.clientWidth; if (w) { const n = fit(); if (Math.abs(n.W - L.W) > 0.5 || Math.abs(n.H - L.H) > 0.5) relayout(); } }) : null;
  ro?.observe(container);
  const mo = new MutationObserver(() => { stat = null; kick(); });
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  relayout();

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
  function setTarget(a: Actor, c: Cell, face: boolean, now: number) {
    if (a.target.x === c.x && a.target.y === c.y && a.placed && !a.replan) { a.targetFace = face; return; }
    a.target = c; a.targetFace = face;
    if (!a.placed || reduced()) { teleport(a, c, now); a.placed = true; a.face = face; return; }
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
      if (ps.length) opts.push({ w: kind === "sofa" ? 3 : 2, run: () => { const p = ps[rnd(ps.length)]; claim(a, [p.cell]); a.sleeping = kind === "sofa" && Math.random() < 0.4; setTarget(a, p.cell, p.facing === "s" || p.facing === "e", now); } });
    }
    const partners = [...actors.values()].filter(o => o !== a && !o.working && !o.p.fixed && !o.carry && !o.seg && o.placed);
    const pairs = TALK_PAIRS.filter(([c1, c2]) => isFree(c1, me) && isFree(c2, me) && !claims.has(key(c1)) && !claims.has(key(c2)));
    if (partners.length && pairs.length) opts.push({ w: 2, run: () => {
      const [c1, c2] = pairs[rnd(pairs.length)], b = partners[rnd(partners.length)];
      claim(a, [c1]); claim(b, [c2]); a.talk = b.talk = true; b.sleeping = false;
      b.nextRestAt = a.nextRestAt; setTarget(a, c1, true, now); setTarget(b, c2, false, now);
    } });
    const fl = floorCells("rest").filter(c => isFree(c, me));
    opts.push({ w: 1, run: () => { const c = fl[rnd(fl.length)]; if (c) { claim(a, [c]); setTarget(a, c, true, now); } } });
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
      if (!a) { a = { p, cell: home.cell, target: home.cell, targetFace: false, path: [], replan: false, working: false, nextRestAt: now + 3000 + Math.random() * 8000, claims: [], talk: false, face: home.facing === "s" || home.facing === "e", sleeping: false, placed: false }; actors.set(p.id, a); }
      a.p = p;
      const h = hp.get(p.id), was = a.working;
      a.working = !!h && !p.vacancy; a.model = h?.model; a.stale = !h && hs.has(p.id) && !p.vacancy;
      if (a.carry) continue;
      const homeFace = home.facing === "s" || home.facing === "e";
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
    if (a.working || a.stale || a.p.fixed) setTarget(a, home.cell, home.facing === "s" || home.facing === "e", now); else pickRest(a, now);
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
        a.face = n.x - a.cell.x + n.y - a.cell.y > 0;
      } else if (!a.seg && !a.path.length) a.face = a.targetFace;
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
    const s = st!, fr = reduced() ? 0 : Math.floor(now / 300) & 1, wf = Math.floor(now / 180) & 1;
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
    const hi = councilActive && !reduced() ? council[Math.floor(now / 1500) % Math.max(1, council.length)]?.p.id : undefined;
    for (const a of actors.values()) {
      let gx = a.cell.x, gy = a.cell.y, walking = false;
      if (a.carry) { const t = tokens.get(a.carry); if (t) { if (t.seg) { const p = lerp(t.seg, now); gx = p.x; gy = p.y; } else { gx = t.x; gy = t.y; } walking = true; } }
      else if (a.seg) { const p = lerp(a.seg, now); gx = p.x; gy = p.y; walking = true; }
      const face = a.carry ? true : a.face;
      let bub = a.bubble?.text;
      if (bub === undefined && a.talk && !a.seg && !a.path.length && Math.floor(now / 1400 + (a.p.id.length % 3)) % 2 === 0) bub = "…";
      if (bub === undefined && hi === a.p.id) bub = "…";
      if (bub === undefined && a.stale && !a.seg && !a.path.length) bub = "завис";
      if (bub === undefined && a.p.human && s.waiting.length) bub = "! ждём вас";
      persons.push({
        id: a.p.id, name: a.p.name, gx: gx + 0.5, gy: gy + 0.5, vacancy: a.p.vacancy, human: a.p.human, model: a.working && a.model ? a.model : a.p.model,
        working: a.working && !walking, walking, face, frame: walking ? wf : fr, bubble: bub, hilite: hi === a.p.id, carrying: !!a.carry, plate: true, sleeping: a.sleeping && !a.seg && !a.path.length, stale: a.stale,
      });
      if (a.working && !walking && !activeRooms.has(PLACE_BY_ID[a.p.home].roomId)) activeRooms.set(PLACE_BY_ID[a.p.home].roomId, "work");
    }
    return { persons, tokens: toks, activeRooms, blink: reduced() ? true : fr === 0, board: s.board, verdict, plates: L.hw >= 10 };
  }
  function draw(now: number) {
    if (!st) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height); return; }
    const dark = isDark();
    if (!stat || statDark !== dark) { stat = buildStatic(L, dark); statDark = dark; }
    // фишки, которые несут, рисуем над головой носителя — через carrying в DrawPerson
    const f = buildFrame(now); lastFrame = f;
    drawFrame(ctx, L, stat, dark, f);
  }
  // rAF — только пока что-то движется (ходьба, перенос фишки); остальное (печать, мигание, подсветка совета, пузыри) — таймером ~2 раза в секунду
  function needAnim(): boolean {
    if (reduced() || !st) return false;
    for (const a of actors.values()) if (a.seg || a.path.length || a.carry) return true;
    for (const t of tokens.values()) if (t.seg || t.path.length) return true;
    return false;
  }
  function needSlow(): boolean {
    if (reduced() || !st) return false;
    for (const a of actors.values()) if (a.working || a.talk || a.bubble || a.stale) return true;
    if (st.waiting.length) return true;
    for (const t of tokens.values()) if (t.room === "council") return true;
    return false;
  }
  function loop(now: number) {
    raf = 0; if (dead) return;
    tick(now); draw(now);
    if (document.visibilityState === "visible" && needAnim()) raf = requestAnimationFrame(loop); else scheduleWake();
  }
  function scheduleWake() {
    if (wake || dead || !st) return;
    let next = Infinity; const now = performance.now();
    for (const a of actors.values()) if (!a.working && !a.p.fixed) next = Math.min(next, a.nextRestAt);
    if (needSlow()) next = Math.min(next, now + 500);
    if (!isFinite(next)) return;
    wake = window.setTimeout(() => { wake = 0; kick(); }, Math.min(60000, Math.max(300, next - now)));
  }
  function kick() {
    if (dead || raf) return;
    if (document.visibilityState !== "visible") { return; }
    raf = requestAnimationFrame(loop);
  }
  const onVis = () => { if (document.visibilityState === "visible") kick(); };
  document.addEventListener("visibilitychange", onVis);

  // ---------- клики ----------
  const onUp = (e: PointerEvent) => {
    if (!handler || !lastFrame) return;
    const r = canvas.getBoundingClientRect(); if (!r.width) return;
    const x = (e.clientX - r.left) * (L.W / r.width), y = (e.clientY - r.top) * (L.H / r.height);
    const hit = hitTest(L, x, y, lastFrame);
    if (hit) handler(hit);
  };
  canvas.addEventListener("pointerup", onUp);
  canvas.style.cursor = "pointer";

  return {
    update(s) {
      const now = performance.now();
      st = s; stPerf = now;
      syncPeople(s, now); syncTokens(s, now); kick();
      if (document.visibilityState !== "visible") draw(now); // скрытая вкладка: один кадр, без цикла
    },
    destroy() { dead = true; cancelAnimationFrame(raf); clearTimeout(wake); ro?.disconnect(); mo.disconnect(); document.removeEventListener("visibilitychange", onVis); canvas.removeEventListener("pointerup", onUp); actors.clear(); tokens.clear(); },
    onClick(h) { handler = h; },
  };
}
