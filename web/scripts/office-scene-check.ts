// Проверка планировки сцены «Офис» без DOM: места, двери, пути, этапы.
import { DECOR_DOORS, ITEMS, PLACES, PLACE_BY_ID, ROOMS, TALK_PAIRS, TOKEN_CELLS, W, H, findPath, floorCells, idx, tiles, walkable, type Cell } from "../src/features/office/scene/map";
import { DEFAULT_PEOPLE, MODEL_LABEL, STAGES, STAGE_ROOM, plateLines } from "../src/features/office/scene/model";

let bad = 0;
const fail = (m: string) => { bad++; console.log("ОШИБКА: " + m); };
const ok = (c: boolean, m: string) => { if (!c) fail(m); };
const cs = (c: Cell) => `(${c.x},${c.y})`;

// коридор — любая достижимая клетка вне комнат: берём (4,8)
const corridor: Cell = { x: 4, y: 8 };
ok(walkable(corridor.x, corridor.y) && tiles[idx(4, 8)] === "corr", "точка коридора (4,8) должна быть проходимой клеткой коридора");

for (const p of PLACES) {
  ok(tiles[idx(p.cell.x, p.cell.y)] !== "wall", `место ${p.id} ${cs(p.cell)} стоит на стене`);
  ok(walkable(p.cell.x, p.cell.y), `место ${p.id} ${cs(p.cell)} непроходимо`);
  ok(!!findPath(corridor, p.cell), `место ${p.id} недостижимо из коридора`);
}
ok(new Set(PLACES.map(p => p.id)).size === PLACES.length, "id мест повторяются");
for (const r of ROOMS) {
  const { x, y, w, h } = r.rect;
  ok(r.doorCells.length > 0, `у комнаты ${r.id} нет двери`);
  for (const d of r.doorCells) {
    const onWall = d.x === x || d.y === y || d.x === x + w - 1 || d.y === y + h - 1;
    ok(onWall, `дверь ${r.id} ${cs(d)} не на стене`);
    ok(tiles[idx(d.x, d.y)] === "door", `клетка двери ${r.id} ${cs(d)} не помечена дверью`);
    ok(findPath(corridor, d) !== null, `дверь ${r.id} ${cs(d)} недостижима`);
  }
}
for (const d of DECOR_DOORS) ok(tiles[idx(d.x, d.y)] === "door", `декоративная дверь ${cs(d)} не на двери`);
for (const it of ITEMS) {
  ok(it.x >= 0 && it.y >= 0 && it.x + it.w <= W && it.y + it.h <= H, `предмет ${it.kind} ${it.x},${it.y} вне карты`);
  for (let yy = it.y; yy < it.y + it.h; yy++) for (let xx = it.x; xx < it.x + it.w; xx++) ok(tiles[idx(xx, yy)] !== "wall", `предмет ${it.kind} на стене ${xx},${yy}`);
}
// предметы не накладываются друг на друга (кроме кресел под столом нет таких)
const occ = new Map<number, string>();
for (const it of ITEMS) for (let yy = it.y; yy < it.y + it.h; yy++) for (let xx = it.x; xx < it.x + it.w; xx++) {
  const k = idx(xx, yy), o = occ.get(k);
  if (o && (it.blocks || o !== "free")) fail(`предметы накладываются в ${xx},${yy}: ${o} и ${it.kind}`);
  occ.set(k, it.blocks ? "blocks" : "free");
}
// люди: дома существуют и разные
const homes = new Set<string>();
for (const p of DEFAULT_PEOPLE) { ok(!!PLACE_BY_ID[p.home], `у ${p.name} нет места ${p.home}`); ok(!homes.has(p.home), `место ${p.home} занято двумя`); homes.add(p.home); }
ok(DEFAULT_PEOPLE.length <= 30, "фигурок больше 30");
// таблички: у каждого есть должность и модель, либо признак «скрипт»/«вакансия»/«человек»
for (const p of DEFAULT_PEOPLE) {
  ok(!!p.role && p.role.trim().length > 0, `у ${p.name} нет должности для таблички`);
  ok(!!p.model || !!p.script || !!p.vacancy || !!p.human, `у ${p.name} нет модели и признака «скрипт/вакансия/человек»`);
  if (p.model) ok(!!MODEL_LABEL[p.model], `у ${p.name} нет подписи модели`);
  const l = plateLines(p, p.model);
  ok(l.every(x => x.length > 0), `табличка ${p.name} содержит пустую строку`);
  if (p.vacancy) ok(l[1] === "вакансия" && l[2] === "—", `табличка вакансии ${p.name}: ${l.join(" · ")}`);
  if (p.script) ok(l[2] === "скрипт", `табличка ${p.name} должна показывать «скрипт»`);
}
// пути «место ↔ зона отдыха»
const rest: Cell[] = [...PLACES.filter(p => p.roomId === "rest").map(p => p.cell), ...TALK_PAIRS.flat(), ...floorCells("rest")];
let paths = 0;
for (const p of PLACES.filter(q => q.roomId !== "rest")) for (const r of rest) {
  const a = findPath(p.cell, r), b = findPath(r, p.cell); paths += 2;
  ok(!!a && !!b, `нет пути ${p.id} ↔ ${cs(r)}`);
  if (a && b) ok(a.length === b.length, `пути ${p.id} ↔ ${cs(r)} разной длины`);
}
// этапы
ok(STAGES.length === 14, "ожидалось 14 этапов (13 + owner)");
for (const s of STAGES) ok(!!STAGE_ROOM[s] && ROOMS.some(r => r.id === STAGE_ROOM[s]), `этап ${s} не привязан к комнате`);
// клетки фишек
for (const r of ROOMS) {
  const cells = TOKEN_CELLS[r.id]; ok(!!cells && cells.length > 0, `нет клеток фишек в ${r.id}`);
  for (const c of cells ?? []) ok(tiles[idx(c.x, c.y)] !== "wall", `клетка фишки ${r.id} ${cs(c)} на стене`);
}
console.log(bad ? `office-scene-check: ошибок ${bad}` : `office-scene-check: чисто (мест ${PLACES.length}, комнат ${ROOMS.length}, путей ${paths}, этапов ${STAGES.length})`);
if (bad) process.exit(1);
