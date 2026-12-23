// Проверка правила вложенных скруглений (src/lib/radius.ts): npm run radius-check
import { innerRadius } from "../src/lib/radius";

// [радиус блока, отступ, рамка, ожидание, что проверяем]
const CASES: [number, number, number, number | null, string][] = [
  [28, 8, 0, 20, "обычный случай без рамки"],
  [28, 8, 1, 19, "рамка вычитается"],
  [28, 14, 0, 14, "ровно половина"],
  [28, 24, 1, 14, "меньше половины — держим половину"],
  [32, 55, 1, 16, "отступ чуть меньше двух радиусов — ещё половина"],
  [28, 56, 0, null, "отступ в два радиуса — свой радиус"],
  [28, 80, 1, null, "далеко от края — свой радиус"],
  [20, 0, 0, 20, "вплотную — радиус блока"],
];
let bad = 0;
for (const [o, g, b, want, name] of CASES) {
  const got = innerRadius(o, g, b);
  if (got !== want) { bad++; console.error(`НЕ СОВПАЛО: ${name}: innerRadius(${o}, ${g}, ${b}) = ${got}, ожидалось ${want}`); }
}
if (bad) process.exit(1);
console.log(`radius-check: все ${CASES.length} случаев совпали`);
