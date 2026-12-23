// Разбор суммы из поля формы — общий для «Настроек KPI», «Работы мастера» и «Изменить план».
// Правило одно: лишние знаки не выбрасываются молча («1 млн» — не 1, «1,5» — не 15), а дают ошибку у поля.

export const AMOUNT_ERR = "Впишите сумму цифрами целиком, например 1\u00a0500\u00a0000";
export const AMOUNT_MAX = 1e10;
export const AMOUNT_MAX_ERR = "не больше 10 млрд";

/** только цифры и пробелы (любые, и неразрывные) → число; иначе и на пустом — null. «1.000.000», «1 млн», «1e9», «-5» — null */
export const strictSum = (v: string): number | null => (/^[\s\d]+$/.test(v) && /\d/.test(v) ? Number(v.replace(/\s/g, "")) : null);

/** то же плюс копейки в конце («5 000 000,00»): отбрасываются, только когда целая часть не короче 4 цифр — «1,5», скорее всего, полтора
 *  миллиона, а не один сум. Пусто — v: null без ошибки; непонятный ввод или больше 10 млрд — err */
export function parseAmount(s: string): { v: number | null; err?: string } {
  const t = String(s ?? "").replace(/\s/g, ""); if (!t) return { v: null };
  const m = /^(\d+)$/.exec(t) || /^([1-9]\d{3,})[.,]\d{1,2}$/.exec(t); if (!m) return { v: null, err: AMOUNT_ERR };
  const v = Number(m[1]); return v > AMOUNT_MAX ? { v: null, err: AMOUNT_MAX_ERR } : { v };
}
