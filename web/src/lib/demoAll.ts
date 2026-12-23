// Тестовые данные всех разделов: общие (demo.ts) + свои у каждого раздела (features/<раздел>/demo.ts → demoExtra()).
// Работа мастера — отдельный файл pay/demoMaster.ts и только здесь: проверочные скрипты берут demo.ts разделов, их ожидания от него не зависят.
// Так же — «План-факт» и «Выручка на сотрудника» (analytics/demoPlanFact.ts): последним, потому что дополняет уже собранные настройки финансов.
import type { Row } from "./source";
import { demoRows } from "./demo";
import { demoMaster } from "../features/pay/demoMaster";
import { demoPlanFact } from "../features/analytics/demoPlanFact";

const extras = import.meta.glob<{ demoExtra?: () => Row[]; demoBillzExp?: () => Row[] }>("../features/*/demo.ts", { eager: true });

export function demoAll(): Row[] {
  const out = demoRows();
  for (const m of Object.values(extras)) if (m.demoExtra) out.push(...m.demoExtra());
  for (const m of Object.values(extras)) if (m.demoBillzExp) for (const r of m.demoBillzExp()) { const k = out.findIndex((x) => x.col === r.col && x.id === r.id); if (k >= 0) out.splice(k, 1); out.push(r); }
  out.push(...demoMaster());
  out.push(...demoPlanFact(out));
  return out;
}
