// Эталоны сверок: scripts/ref/<имя>.json.gz — результаты старого сайта (снято 29.11.2026), по ним сверяется новый расчёт.
// Флаг --update у скрипта сверки перезаписывает эталон новым расчётом — только по решению владельца.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const DIR = path.resolve(import.meta.dirname, "ref");
const file = (name: string) => path.join(DIR, name + ".json.gz");
export const wantUpdate = process.argv.includes("--update");
/** значение, как оно выглядит после записи в JSON (undefined и -0 исчезают так же, как в эталоне) */
export const viaJson = <T>(x: T): T => JSON.parse(JSON.stringify(x));
export function readRef<T = any>(name: string): T {
  if (!fs.existsSync(file(name))) throw new Error(`нет эталона ${file(name)} — запусти сверку с --update (только по решению владельца)`);
  return JSON.parse(zlib.gunzipSync(fs.readFileSync(file(name))).toString("utf8"));
}
export function writeRef(name: string, data: unknown) {
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(file(name), zlib.gzipSync(JSON.stringify(data), { level: 9 }));
}
/** общий итог: «совпало N из N» + список расхождений, код выхода 1 при расхождениях */
export function finish(ok: number, n: number, bad: string[], limit = 25) {
  console.log(`совпало ${ok} из ${n}`);
  bad.slice(0, limit).forEach((x) => console.log(" ✗ " + x));
  if (bad.length > limit) console.log(` … ещё ${bad.length - limit}`);
  process.exit(bad.length ? 1 : 0);
}

// ── Симметричное сравнение: набор ключей эталона и нового расчёта должен совпадать ──
const hasKey = (o: unknown, k: string) => o != null && typeof o === "object" && Object.prototype.hasOwnProperty.call(o, k);
/** эталон не должен быть пустым (иначе сверка ничего не проверяет) */
export function needRef(x: unknown, name: string) {
  const empty = x == null || (Array.isArray(x) ? !x.length : typeof x === "object" ? !Object.keys(x as object).length : false);
  if (empty) throw new Error(`эталон «${name}» пустой — сверка ничего не проверяет`);
}
/** обход объединения ключей: ключ только с одной стороны — расхождение («нет в новом расчёте» / «нет в эталоне»), иначе each(k) */
export function walkKeys(label: string, x: unknown, y: unknown, fail: (msg: string) => void, each: (k: string) => void) {
  const ks = new Set([...Object.keys((x ?? {}) as object), ...Object.keys((y ?? {}) as object)]);
  for (const k of ks) {
    const hx = hasKey(x, k), hy = hasKey(y, k);
    if (hx && !hy) fail(`${label ? label + " " : ""}${k}: нет в новом расчёте`);
    else if (!hx && hy) fail(`${label ? label + " " : ""}${k}: нет в эталоне`);
    else each(k);
  }
}
