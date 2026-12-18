// «Офис»: форматирование и «кто где» для панелей (без react).
import { PLACE_BY_ID, ROOM_BY_ID } from "./scene/map";
import { STAGE_ROOM, type RoomId, type ScenePerson, type Stage } from "./scene/model";
import type { OfficeData } from "./types";

const fT = new Intl.DateTimeFormat("ru-RU", { timeZone: "Asia/Tashkent", hour: "2-digit", minute: "2-digit", hour12: false });
const fD = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent" });
export const hm = (t: number) => fT.format(t);
export const dayOf = (t: number) => fD.format(t);
export const dur = (ms: number) => { const m = Math.max(0, Math.floor(ms / 60000)); return m >= 60 ? `${Math.floor(m / 60)} ч ${String(m % 60).padStart(2, "0")} мин` : `${m} мин`; };
export const roomName = (id: RoomId | undefined) => (id ? ROOM_BY_ID[id].name : "—");
export const stageRoom = (stage: string): RoomId | undefined => STAGE_ROOM[stage as Stage];

export interface WhoRow { id: string; name: string; role: string; room: string; doing: string; vacancy?: boolean }
/** кто где: помощник в работе — в комнате этапа задачи; остальные — дома или в зоне отдыха */
export function whoIs(d: OfficeData, people: ScenePerson[]): WhoRow[] {
  const runById = new Map(d.runs.map((r) => [r.id, r]));
  const busy = new Map<string, { room: RoomId | undefined; note: string }>();
  const used = new Set<string>();
  for (const h of d.helpers.slice().sort((a, b) => a.startedAt - b.startedAt)) {
    if (h.status !== "work" || !h.runId) continue;
    const r = runById.get(h.runId); if (!r || (r.status !== "active" && r.status !== "waiting_owner")) continue;
    const p = people.find((x) => x.agent === h.agent && !used.has(x.id) && !x.vacancy);
    if (!p) continue;
    used.add(p.id); busy.set(p.id, { room: stageRoom(r.stage), note: h.stale ? "завис (больше 2 ч)" : h.note || "работает" });
  }
  return people.filter((p) => !p.human).map((p) => {
    const b = busy.get(p.id), home = PLACE_BY_ID[p.home]?.roomId;
    if (p.vacancy) return { id: p.id, name: p.name, role: p.role, room: roomName(home), doing: "вакансия", vacancy: true };
    if (b) return { id: p.id, name: p.name, role: p.role, room: roomName(b.room), doing: b.note };
    return { id: p.id, name: p.name, role: p.role, room: roomName(p.fixed ? home : "rest"), doing: p.fixed ? (p.council ? "в зале совета" : "на месте") : "отдыхает" };
  });
}
