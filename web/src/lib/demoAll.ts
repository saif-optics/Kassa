// Тестовые данные всех разделов: общие (demo.ts) + свои у каждого раздела (features/<раздел>/demo.ts → demoExtra()).
import type { Row } from "./source";
import { demoRows } from "./demo";

const extras = import.meta.glob<{ demoExtra?: () => Row[]; demoBillzExp?: () => Row[] }>("../features/*/demo.ts", { eager: true });

export function demoAll(): Row[] {
  const out = demoRows();
  for (const m of Object.values(extras)) if (m.demoExtra) out.push(...m.demoExtra());
  for (const m of Object.values(extras)) if (m.demoBillzExp) for (const r of m.demoBillzExp()) { const k = out.findIndex((x) => x.col === r.col && x.id === r.id); if (k >= 0) out.splice(k, 1); out.push(r); }
  return out;
}
