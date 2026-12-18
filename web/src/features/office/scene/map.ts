// Планировка офиса 40×24: тайлы, комнаты, мебель, места, проходимость и пути (BFS с кэшем).
import type { RoomId } from "./model";

export const W = 40, H = 24;
export type Tile = "corr" | "floor" | "wall" | "door";
export type Facing = "n" | "s" | "e" | "w";
export type PlaceKind = "desk" | "chair" | "sofa" | "coffee" | "window" | "door";
export interface Cell { x: number; y: number }
export interface Room { id: RoomId; name: string; rect: { x: number; y: number; w: number; h: number }; doorCells: Cell[]; color: string; glass?: boolean }
export interface Place { id: string; cell: Cell; facing: Facing; roomId: RoomId; kind: PlaceKind }
export type ItemKind = "desk" | "table" | "sofa" | "coffee" | "plant" | "cabinet" | "stand" | "board" | "chair" | "post";
export interface Item { kind: ItemKind; x: number; y: number; w: number; h: number; z: number; color: string; blocks: boolean; front?: boolean; room: RoomId }
export interface TokenCell { x: number; y: number; z?: number }

const R = (id: RoomId, name: string, x: number, y: number, w: number, h: number, color: string, doors: [number, number][], glass = false): Room =>
  ({ id, name, rect: { x, y, w, h }, doorCells: doors.map(([dx, dy]) => ({ x: dx, y: dy })), color, glass });

export const ROOMS: Room[] = [
  R("director", "Кабинет директора", 0, 0, 10, 8, "#c8a46a", [[4, 7]]),
  R("fable", "Кабинет Fable", 9, 0, 9, 8, "#e0b84a", [[13, 7]], true),
  R("council", "Зал совета", 17, 0, 12, 8, "#9b7bd1", [[22, 7]]),
  R("qc", "Контроль качества", 28, 0, 12, 8, "#d17b7b", [[33, 7]]),
  R("reception", "Ресепшн", 0, 10, 9, 7, "#7bb8c8", [[4, 10]]),
  R("workshop", "Мастерская", 11, 10, 12, 7, "#6aa3c8", [[17, 10]]),
  R("lab", "Лаборатория сборки", 22, 10, 10, 4, "#8fa0b8", [[30, 10]]),
  R("polygon", "Полигон", 22, 13, 10, 4, "#c8c06a", [[27, 16]]),
  R("exit", "Выход", 31, 10, 9, 7, "#a89078", [[33, 10]]),
  R("archive", "Архив", 0, 19, 15, 5, "#b87bc8", [[7, 19]]),
  R("rest", "Зона отдыха", 14, 19, 26, 5, "#7bc88f", [[20, 19], [32, 19]]),
];
export const ROOM_BY_ID = Object.fromEntries(ROOMS.map(r => [r.id, r])) as Record<RoomId, Room>;
export const DECOR_DOORS: Cell[] = [{ x: 39, y: 13 }]; // дверь «main» в стене Выхода (наружу не ведёт)
export const WINDOWS: Cell[] = [{ x: 34, y: 23 }, { x: 36, y: 23 }, { x: 25, y: 23 }];
// большие окна на дальних (высоких) стенах: свет ложится на пол полосой в глубь комнаты
export interface BigWindow { room: RoomId; side: "n" | "w"; at: number; len: number }
export const BIG_WINDOWS: BigWindow[] = [
  { room: "director", side: "w", at: 2, len: 3 },    // стена x=0, клетки y 2..4
  { room: "workshop", side: "n", at: 13, len: 3 },   // стена y=10, клетки x 13..15
  { room: "rest", side: "n", at: 25, len: 4 },       // стена y=19, клетки x 25..28
];
// покрытие пола: доски или плитка
export const FLOOR_KIND: Record<RoomId, "wood" | "tile"> = {
  director: "wood", fable: "wood", council: "wood", qc: "tile", reception: "wood", workshop: "tile", lab: "tile", polygon: "tile", exit: "tile", archive: "wood", rest: "wood",
};

export const ZF = 1.45; // высоты мебели относительно прежней сцены: фигурки стали выше, стол — на уровне пояса
const I = (room: RoomId, kind: ItemKind, x: number, y: number, w: number, h: number, z: number, color: string, blocks = true, front = false): Item => ({ room, kind, x, y, w, h, z: z * ZF, color, blocks, front });
const desk = (room: RoomId, x: number, y: number, w = 2, front = false, color = "#a47148") => I(room, "desk", x, y, w, 1, 0.55, color, true, front);
const chair = (room: RoomId, x: number, y: number, color = "#5a5f6a") => I(room, "chair", x, y, 1, 1, 0.3, color, false);

export const ITEMS: Item[] = [
  // директор
  desk("director", 3, 2, 3, false, "#7a4a2a"), chair("director", 4, 3, "#3a2a1a"), I("director", "board", 6, 1, 2, 1, 1.3, "#e8c85a"),
  // Fable
  desk("fable", 11, 2, 2, false, "#c9a24a"), chair("fable", 11, 3, "#8a6a1a"), I("fable", "board", 14, 1, 2, 1, 1.2, "#2a2f3a"), I("fable", "plant", 16, 1, 1, 1, 0.9, "#3f9a52"),
  // совет
  I("council", "table", 21, 2, 3, 3, 0.55, "#c9b28a"),
  chair("council", 22, 1, "#6a4a9a"), chair("council", 20, 3, "#6a4a9a"), chair("council", 24, 3, "#6a4a9a"), chair("council", 21, 5, "#6a4a9a"), chair("council", 23, 5, "#6a4a9a"),
  I("council", "plant", 18, 1, 1, 1, 0.9, "#3f9a52"), I("council", "plant", 27, 1, 1, 1, 0.9, "#3f9a52"),
  // контроль качества
  desk("qc", 30, 2, 2, false, "#a0605a"), chair("qc", 30, 3, "#6a3a3a"), desk("qc", 34, 2, 2, false, "#a0605a"), chair("qc", 34, 3, "#6a3a3a"),
  I("qc", "cabinet", 37, 1, 1, 2, 1.4, "#8a7a52"),
  // ресепшн
  desk("reception", 1, 12, 3, true, "#3d7a8c"), chair("reception", 2, 13, "#2a4a56"), I("reception", "board", 5, 11, 2, 1, 1.3, "#2a2f3a"), I("reception", "plant", 7, 12, 1, 1, 0.9, "#3f9a52"),
  // мастерская
  desk("workshop", 13, 12, 2, false, "#5f86c9"), chair("workshop", 13, 13), desk("workshop", 16, 12, 2, false, "#5f86c9"), chair("workshop", 16, 13),
  desk("workshop", 19, 12, 2, false, "#9a78c4"), chair("workshop", 19, 13),
  desk("workshop", 13, 15, 2, true, "#5a8a6a"), chair("workshop", 13, 14), desk("workshop", 16, 15, 2, true, "#3d8c8c"), chair("workshop", 16, 14),
  desk("workshop", 19, 15, 2, true, "#8a8f98"), chair("workshop", 19, 14),
  I("workshop", "board", 18, 11, 4, 1, 1.2, "#ffe066"),
  // лаборатория (стенд с лампами)
  I("lab", "stand", 23, 11, 5, 1, 1.3, "#8b94a3"), chair("lab", 25, 12),
  // полигон
  desk("polygon", 24, 15, 2, true, "#c47a5a"), chair("polygon", 24, 14), I("polygon", "plant", 29, 14, 1, 1, 0.9, "#3f9a52"),
  // выход
  I("exit", "board", 35, 11, 3, 1, 1.3, "#1c2128"), I("exit", "post", 35, 14, 3, 1, 0.55, "#7a8494", true, true), I("exit", "plant", 38, 15, 1, 1, 0.9, "#3f9a52"),
  // архив
  I("archive", "cabinet", 2, 20, 3, 1, 1.5, "#a0784a"), I("archive", "cabinet", 10, 20, 3, 1, 1.5, "#a0784a"), I("archive", "board", 8, 20, 2, 1, 1.2, "#e8e2c8"),
  desk("archive", 5, 22, 2, true, "#6a9aa8"), chair("archive", 5, 21, "#3a5a66"), desk("archive", 10, 22, 2, true, "#8a8f98"), chair("archive", 10, 21),
  // зона отдыха
  I("rest", "sofa", 17, 22, 3, 1, 0.5, "#c47a7a", false, true), I("rest", "sofa", 27, 22, 3, 1, 0.5, "#7a9ac4", false, true),
  I("rest", "coffee", 24, 20, 1, 1, 1.0, "#4a3a32"), I("rest", "plant", 15, 20, 1, 1, 0.9, "#3f9a52"), I("rest", "plant", 38, 20, 1, 1, 0.9, "#3f9a52"), I("rest", "plant", 30, 20, 1, 1, 0.9, "#3f9a52"),
];

const PL = (id: string, x: number, y: number, facing: Facing, roomId: RoomId, kind: PlaceKind): Place => ({ id, cell: { x, y }, facing, roomId, kind });
export const PLACES: Place[] = [
  PL("dir-chair", 4, 3, "n", "director", "chair"), PL("dir-door", 4, 8, "n", "director", "door"),
  PL("fable-desk", 11, 3, "n", "fable", "desk"),
  PL("council-1", 22, 1, "s", "council", "chair"), PL("council-2", 20, 3, "e", "council", "chair"), PL("council-3", 24, 3, "w", "council", "chair"),
  PL("council-4", 21, 5, "n", "council", "chair"), PL("council-5", 23, 5, "n", "council", "chair"),
  PL("qc-critic", 30, 3, "n", "qc", "desk"), PL("qc-review", 34, 3, "n", "qc", "desk"),
  PL("recept-desk", 2, 13, "n", "reception", "desk"),
  PL("ws-dev1", 13, 13, "n", "workshop", "desk"), PL("ws-dev2", 16, 13, "n", "workshop", "desk"), PL("ws-analyst", 19, 13, "n", "workshop", "desk"),
  PL("ws-scout", 13, 14, "s", "workshop", "desk"), PL("ws-sql", 16, 14, "s", "workshop", "desk"), PL("ws-vac", 19, 14, "s", "workshop", "desk"),
  PL("lab-build", 25, 12, "n", "lab", "desk"), PL("poly-vac", 24, 14, "s", "polygon", "desk"),
  PL("guard-post", 36, 13, "s", "exit", "desk"),
  PL("scribe-desk", 5, 21, "s", "archive", "desk"), PL("arch-vac", 10, 21, "s", "archive", "desk"),
  // зона отдыха
  PL("sofa-1", 17, 22, "n", "rest", "sofa"), PL("sofa-2", 18, 22, "n", "rest", "sofa"), PL("sofa-3", 19, 22, "n", "rest", "sofa"),
  PL("sofa-4", 27, 22, "n", "rest", "sofa"), PL("sofa-5", 28, 22, "n", "rest", "sofa"), PL("sofa-6", 29, 22, "n", "rest", "sofa"),
  PL("coffee", 24, 21, "n", "rest", "coffee"),
  PL("window-1", 34, 22, "s", "rest", "window"), PL("window-2", 36, 22, "s", "rest", "window"), PL("window-3", 25, 22, "s", "rest", "window"),
];
export const PLACE_BY_ID = Object.fromEntries(PLACES.map(p => [p.id, p])) as Record<string, Place>;
// пары для разговора (обе клетки свободны одновременно)
export const TALK_PAIRS: [Cell, Cell][] = [
  [{ x: 22, y: 21 }, { x: 23, y: 21 }], [{ x: 30, y: 21 }, { x: 31, y: 21 }], [{ x: 35, y: 20 }, { x: 36, y: 20 }], [{ x: 17, y: 20 }, { x: 18, y: 20 }],
];

// клетки фишек по комнатам (z — высота над полом, если фишка лежит на мебели)
export const TOKEN_CELLS: Record<RoomId, TokenCell[]> = {
  director: [{ x: 4, y: 8 }, { x: 5, y: 8 }, { x: 3, y: 8 }, { x: 6, y: 8 }],
  fable: [{ x: 14, y: 3 }, { x: 15, y: 3 }, { x: 14, y: 5 }, { x: 15, y: 5 }, { x: 12, y: 5 }],
  council: [{ x: 22, y: 3, z: 0.8 }, { x: 21, y: 3, z: 0.8 }, { x: 23, y: 3, z: 0.8 }, { x: 22, y: 2, z: 0.8 }],
  qc: [{ x: 32, y: 4 }, { x: 36, y: 4 }, { x: 37, y: 5 }, { x: 31, y: 5 }],
  reception: [{ x: 6, y: 13 }, { x: 6, y: 14 }, { x: 4, y: 14 }],
  workshop: [{ x: 15, y: 13 }, { x: 18, y: 13 }, { x: 21, y: 13 }, { x: 21, y: 14 }, { x: 18, y: 14 }],
  lab: [{ x: 29, y: 12 }, { x: 30, y: 12 }, { x: 28, y: 12 }],
  polygon: [{ x: 28, y: 14 }, { x: 29, y: 14 }, { x: 30, y: 14 }, { x: 28, y: 15 }],
  exit: [{ x: 33, y: 12 }, { x: 33, y: 13 }, { x: 38, y: 12 }, { x: 38, y: 13 }],
  archive: [{ x: 8, y: 21 }, { x: 12, y: 21 }, { x: 3, y: 21 }, { x: 13, y: 22 }],
  rest: [{ x: 21, y: 21 }],
};

// ---- сетка ----
export const idx = (x: number, y: number) => y * W + x;
export const inb = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H;
export const tiles: Tile[] = new Array(W * H).fill("corr");
export const roomAt: (RoomId | null)[] = new Array(W * H).fill(null);
const blocked: boolean[] = new Array(W * H).fill(false);

for (const r of ROOMS) {
  const { x, y, w, h } = r.rect;
  for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) {
    if (xx === x || yy === y || xx === x + w - 1 || yy === y + h - 1) { tiles[idx(xx, yy)] = "wall"; roomAt[idx(xx, yy)] = r.id; }
  }
}
for (const r of ROOMS) {
  const { x, y, w, h } = r.rect;
  for (let yy = y + 1; yy < y + h - 1; yy++) for (let xx = x + 1; xx < x + w - 1; xx++) { tiles[idx(xx, yy)] = "floor"; roomAt[idx(xx, yy)] = r.id; }
}
for (const r of ROOMS) for (const d of r.doorCells) { tiles[idx(d.x, d.y)] = "door"; roomAt[idx(d.x, d.y)] = r.id; }
for (const d of DECOR_DOORS) { tiles[idx(d.x, d.y)] = "door"; roomAt[idx(d.x, d.y)] = "exit"; blocked[idx(d.x, d.y)] = true; }
for (const w of WINDOWS) { /* окно — стена со стеклом, тип остаётся wall */ void w; }
for (const it of ITEMS) if (it.blocks) for (let yy = it.y; yy < it.y + it.h; yy++) for (let xx = it.x; xx < it.x + it.w; xx++) blocked[idx(xx, yy)] = true;

export const isWindow = (x: number, y: number) => WINDOWS.some(w => w.x === x && w.y === y);
export const walkable = (x: number, y: number) => inb(x, y) && tiles[idx(x, y)] !== "wall" && !blocked[idx(x, y)];

const DIRS: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const cache = new Map<number, number[] | null>();
// путь из клетки в клетку (включая обе); null — нет пути. Кэшируется.
export function findPath(from: Cell, to: Cell): Cell[] | null {
  const a = idx(from.x, from.y), b = idx(to.x, to.y), key = a * W * H + b;
  let hit = cache.get(key);
  if (hit === undefined) {
    hit = null;
    if (walkable(from.x, from.y) && walkable(to.x, to.y)) {
      if (a === b) hit = [a];
      else {
        const prev = new Int32Array(W * H).fill(-1); prev[a] = a;
        const q = [a]; let qi = 0;
        while (qi < q.length && prev[b] < 0) {
          const c = q[qi++], cx = c % W, cy = (c / W) | 0;
          for (const [dx, dy] of DIRS) {
            const nx = cx + dx, ny = cy + dy;
            if (!walkable(nx, ny)) continue;
            const n = idx(nx, ny);
            if (prev[n] >= 0) continue;
            prev[n] = c; q.push(n);
          }
        }
        if (prev[b] >= 0) { const p = [b]; let c = b; while (c !== a) { c = prev[c]; p.push(c); } hit = p.reverse(); }
      }
    }
    cache.set(key, hit);
  }
  return hit ? hit.map(i => ({ x: i % W, y: (i / W) | 0 })) : null;
}
// ближайшая проходимая клетка (для фишек на мебели)
export function nearestWalkable(c: Cell): Cell {
  if (walkable(c.x, c.y)) return c;
  const seen = new Set([idx(c.x, c.y)]), q: Cell[] = [c];
  for (let qi = 0; qi < q.length; qi++) {
    const p = q[qi];
    for (const [dx, dy] of DIRS) {
      const n = { x: p.x + dx, y: p.y + dy };
      if (!inb(n.x, n.y) || seen.has(idx(n.x, n.y))) continue;
      seen.add(idx(n.x, n.y));
      if (walkable(n.x, n.y)) return n;
      q.push(n);
    }
  }
  return c;
}
// все проходимые клетки пола комнаты (для «побродить»)
export function floorCells(room: RoomId): Cell[] {
  const out: Cell[] = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (roomAt[idx(x, y)] === room && tiles[idx(x, y)] === "floor" && walkable(x, y)) out.push({ x, y });
  return out;
}
export const roomOfCell = (x: number, y: number): RoomId | null => (inb(x, y) ? roomAt[idx(x, y)] : null);

// картины на дальних стенах (side: n — стена вдоль x, w — вдоль y; at — начало, len — ширина в клетках)
export interface Picture { room: RoomId; side: "n" | "w"; at: number; len: number; art: 0 | 1 | 2 }
export const PICTURES: Picture[] = [
  { room: "council", side: "n", at: 24.2, len: 1.6, art: 0 }, { room: "qc", side: "n", at: 31.5, len: 1.6, art: 1 },
  { room: "archive", side: "w", at: 21, len: 1.6, art: 2 }, { room: "rest", side: "n", at: 16.2, len: 1.6, art: 0 },
  { room: "reception", side: "w", at: 13.5, len: 1.4, art: 1 }, { room: "lab", side: "n", at: 29, len: 1.6, art: 2 },
  { room: "fable", side: "w", at: 3.2, len: 1.4, art: 1 },
];
