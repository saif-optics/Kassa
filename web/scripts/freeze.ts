// Заморозка «сегодня» для сверок: подключается ПЕРВЫМ импортом, до любого кода из src.
// Подменяет new Date() без аргументов и Date.now() на фиксированный момент, чтобы демо-данные и расчёты
// не зависели от текущего времени. Другой момент (для проверки, что сверка его замечает): PARITY_NOW=2026-12-31T12:00:00+05:00
process.env.TZ = "Asia/Tashkent";
export const FROZEN_ISO = process.env.PARITY_NOW || "2026-11-25T12:00:00+05:00";
const T0 = Date.parse(FROZEN_ISO);
if (Number.isNaN(T0)) throw new Error("PARITY_NOW: не дата — " + FROZEN_ISO);
const RealDate = Date;
class FrozenDate extends RealDate {
  constructor(...a: unknown[]) { if (a.length === 0) super(T0); else super(...(a as [number])); }
  static now() { return T0; }
}
globalThis.Date = FrozenDate as unknown as DateConstructor;
