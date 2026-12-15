// Сверка «продажи Кассы против склада своей точки»: продажа точки подбирается к позиции склада этой же точки,
// остаток позиции = было по файлу − продано. Чистые функции, без React.
// Подбор v2 (08.12.2026, решения владельца): главный признак — самая близкая цена, затем код с бирки, затем название.
//  · Порядок: подтверждение по кодовому ключу (pt|#КОД|цена) → точное совпадение кода (продажи Billz — зелёная без проверки
//    цены; код с бирки — зелёная при цене ближе 10 %, иначе жёлтая) → подтверждение по старому ключу matchKey (у продажи
//    с кодом — только если позиция есть) → автоподбор.
//  · Зелёная: лучший кандидат один — код совпал и цена ближе 10 %, или цена точная (eqP) и категория подходит;
//    «равноценные» (одинаковы по коду, рангу имени и точности цены) одной модели — тоже зелёная, с позиции с наибольшим остатком.
//  · Жёлтая: ближайшая цена в пределах 10 % (или равноценные разные модели) — СПИСЫВАЕТСЯ ПЕРВЫЙ КАНДИДАТ;
//    подтверждение устарело, нет цены, остатка не хватает — жёлтая без списания.
//  · Красная: ближе 10 % ничего нет — НЕ списывается; до 3 «похожих» в пределах 25 % для ручного выбора.
//  · Семейства категорий («оправы» / «не оправы»): кандидат чужого семейства не списывается и не бывает жёлтым.
//  · Старое подтверждение-строка действует, пока позиция с таким k есть; отпечаток проверяется только у объектов.
//  · Списание в три прохода: все зелёные, потом жёлтые (остаток — признак, не фильтр), потом возвраты.
// Поправки 16.12.2026 (решения владельца):
//  · задатки, предоплаты, авансы и долги (по названию продажи) в сверку не входят — товара за ними нет;
//    у продажи с долгом цена для подбора — полная (price, иначе (sum + debt) / qty), а не оплаченная часть.
//  · «Заведённые вручную» позиции (settings/stockManual, по точкам) добавляются к позициям снимка только здесь
//    (не в makeCtx.stockItems — себестоимость не меняется). Остаток такой позиции = «есть сейчас» (qNow на дату asOf)
//    − продано после заведения. Продажи до заведения (дата раньше asOf или тот же день и createdAt раньше at) подбираются
//    на позицию как обычно (зелёные), но с неё не списываются: их уже нет на полке, qNow их учитывает.
import { NODET, isContact, isLens, type BItem, type Ctx, type S, type StockPart } from "../analytics/cost";
import { normS } from "../analytics/util";

export const RECON_PTS = ["Яшнабад", "Сергели", "C1", "Премиум"];
export type Kind = "sku" | "name" | "cat" | "manual" | "approx" | "pick" | "none" | "skip";
export interface PtLine { it: BItem; loaded: number; sold: number; left: number }
/** кандидат подбора: d — разница цены позиции и продажи в долях цены продажи, со знаком; q — остаток после всех списаний */
export interface MatchCand { k: string; it: BItem; name: string; code: string; p: number; d: number; q: number; codeHit: boolean; otherCat?: boolean }
/** s = null только у «neg», если списанных продаж не нашлось (на деле не бывает: берётся последняя списанная).
 *  key — старый matchKey продажи; codeKey — ключ по коду с бирки (у продаж с кодом подтверждение пишется только по нему). */
export interface PtIssue { key: string; codeKey?: string; s: S | null; it: BItem | null; kind: "approx" | "none" | "neg"; alt: BItem[]; cands: MatchCand[]; took?: boolean; ovStale?: boolean; else?: { pt: string; q: number }[]; why: string }
/** ручная позиция в сверке: остаток после списаний; old — заведена до нового файла склада (в сверке не участвует) */
export interface PtManual { x: ManualItem; left: number; old: boolean }
export interface PtRecon { pt: string; from: string; src: "file" | "billz"; man: number; manuals: PtManual[]; pos: number; loaded: number; sold: number; left: number; nSales: number; green: number; yellow: number; red: number; byCode: number; status: "ok" | "warn" | "err" | "none"; lines: PtLine[]; issues: PtIssue[] }
/** подтверждение: отпечаток позиции (номер k + артикул, модель, цена); старые записи — строка k */
export interface OvPick { k: string; s?: string; m?: string; p?: number }
/** ключ продажи → позиция; null = «нет на складе» (подтверждено) */
export type Overrides = Record<string, string | null | OvPick>;

/** позиция, заведённая владельцем вручную (settings/stockManual → { [точка]: ManualItem[] }); k — «man-<id>» */
export interface ManualItem { k: string; m: string; n: string; c?: string; p: number; s?: string; qNow: number; asOf: string; by?: string; at: number }
export type ManualMap = Record<string, ManualItem[]>;
const NO_MAN: ManualMap = {};
export const manualOf = (c: Ctx): ManualMap => { const o = (c.d.rows.settings || {}).stockManual; return o && typeof o === "object" && !Array.isArray(o) ? (o as ManualMap) : NO_MAN; };
const manOk = (x: ManualItem) => !!x && typeof x.k === "string" && x.k.startsWith("man-") && +x.p > 0 && Number.isFinite(+x.qNow) && /^\d{4}-\d{2}-\d{2}$/.test(String(x.asOf || ""));
/** ручная позиция как позиция склада (по ней же строится отпечаток подтверждения ovPick) */
export const manualBItem = (x: ManualItem, pt: string): BItem => ({ k: x.k, m: x.m || x.n, n: x.n || x.m, s: x.s || undefined, c: x.c || undefined, pt, q: Math.max(0, Math.round(+x.qNow || 0)), p: +x.p });
/** задаток, предоплата, аванс, долг — товара за продажей нет, в «Склад → Касса» не входит.
 *  Ищется с начала слова; «долг» — только сам долг и его падежи («долговечный» не отсекается) */
export const NOT_GOODS = /(^|[^а-яёa-z0-9])(задат(ок|ка|ку|ком|ке|ки|ков)|предопл[а-яё]*|аванс(а|у|ом|е|ы|ов)?|долг(а|и|у|ом|ов|ам|ами|ах|е)?)(?=$|[^а-яёa-z0-9])/i;
/** цена продажи для подбора: полная цена; если её нет — (оплачено + долг) / шт */
export const salePrice = (s: S) => +(s.price || 0) || Math.round(((+s.sum || 0) + Math.max(0, +((s as S & { debt?: number }).debt || 0))) / (+(s.qty || 0) || 1));

export const matchKey = (pt: string, product: string, price: number) => pt + "|" + normS(product) + "|" + Math.round(price || 0);
export const ptFrom = (meta: StockPart | null, pt: string) => (meta?.soldFromPt?.[pt]) || meta?.soldFrom || meta?.date || "";
export const ovPick = (it: BItem): OvPick => ({ k: String(it.k ?? ""), s: it.s || undefined, m: it.m || undefined, p: +(it.p || 0) || undefined });

// ── код с бирки ──
const CYR: Record<string, string> = { "А": "A", "В": "B", "С": "C", "Е": "E", "Н": "H", "К": "K", "М": "M", "О": "O", "Р": "P", "Т": "T", "Х": "X", "У": "Y" };
/** части кода: кириллические двойники → латиница, верхний регистр, деление по пробелу, дефису, слэшу; точки и прочее внутри части убираются */
export const codeParts = (x: unknown) => String(x ?? "").toUpperCase().replace(/[АВСЕНКМОРТХУ]/g, (ch) => CYR[ch]).split(/[\s\-/\\]+/).map((t) => t.replace(/[^0-9A-ZА-ЯЁ]/g, "")).filter(Boolean);
export const codeOf = (x: unknown) => codeParts(x).join("");
/** кодовый ключ подтверждения: точка, код, цена (округлённая, как в matchKey) */
export const codeKeyOf = (pt: string, sku: unknown, price: number) => { const c = codeOf(sku); return c ? pt + "|#" + c + "|" + Math.round(price || 0) : undefined; };
const isBar = (t: string) => /^\d{8,}$/.test(t); // штрих-код — только целиком
/** код продажи совпал с позицией: целиком; или часть склада равна части продажи / начинается с неё (часть ≥ 4 знаков);
 *  хвост — только у кода ≥ 5 знаков и только с отдельной частью */
export function codeHit(sku: unknown, it: BItem) {
  const sc = codeOf(sku); if (!sc) return false;
  const sp = codeParts(sku), mine = [...new Set([sc, ...sp])].filter((a) => a.length >= 4);
  for (const src of [it.s, it.m]) {
    const ic = codeOf(src); if (!ic) continue;
    if (ic === sc) return true;
    if (isBar(sc) || isBar(ic)) continue;
    for (const b of codeParts(src)) for (const a of mine) {
      if (isBar(a) || isBar(b)) { if (a === b) return true; continue; }
      if (a === b || b.startsWith(a) || (a.length >= 5 && b.endsWith(a))) return true;
    }
  }
  return false;
}
const exactCode = (sc: string, it: BItem) => !!sc && (codeOf(it.s) === sc || codeOf(it.m) === sc);

const SKIP_CATS = ["Ремонт и услуги", NODET, "Погашения долгов"];
const STOP = new Set("оправа оправы опр детская детские дет муж жен мужская женская очки с з сз солнцезащитные солнце опись и др металл metal пластик plastik new pl pc мет шт".split(" "));
const STRICT: Record<string, string[]> = { "оправы": ["оправы"], "детские оправы": ["детские оправы"], "солнцезащитные очки": ["очки с/з", "солнцезащитные очки"] };
const OTHER = ["аксессуары", "готовая оптика", "оправы"]; // остальные категории продаж (аксессуары, растворы, готовая оптика, пустая)
const toks = (t: unknown) => normS(t).replace(/[^a-zа-я0-9]+/g, " ").split(" ").filter((w) => w && !STOP.has(w));
const lev = (a: string, b: string) => {
  const d: number[] = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) { let prev = d[0]; d[0] = i; for (let j = 1; j <= b.length; j++) { const tmp = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = tmp; } }
  return d[b.length];
};
const sim = (a: string, b: string) => {
  if (a === b) return 1;
  const [s, l] = a.length <= b.length ? [a, b] : [b, a];
  if (s.length >= 4 && l.startsWith(s)) return 0.9;
  return 1 - lev(a, b) / Math.max(a.length, b.length);
};
const aliasOf = (it: BItem) => [...new Set([...toks(it.m), ...String(it.n || "").split(/[/,;]/).flatMap(toks), ...toks(it.s)])];
const catOk = (cat: string | undefined, ic: string | undefined) => {
  return (STRICT[normS(cat)] || OTHER).includes(normS(ic));
};
const eqP = (p: number, it: BItem) => { const x = +(it.p || 0); return !!x && Math.abs(p - x) <= Math.max(1000, x * 0.01); };
const NEAR = 0.10, FAR = 0.25; // жёлтая — ближе 10 %, «похожие» у красной — до 25 %, дальше в список не попадает никогда
const fmtN = (n: number) => Math.round(n).toString().replace(/\B(?=(\d{3})+$)/g, " ");
const pctS = (d: number) => { const v = Math.round(d * 1000) / 10; return (v > 0 ? "+" : v < 0 ? "−" : "") + String(Math.abs(v)).replace(".", ",") + "\u00a0%"; }; // неразрывный пробел: «%» не уезжает на строку
const model = (it: BItem) => normS(it.m || it.n);
export const candName = (it: BItem) => [it.g || it.c, it.m || it.n || it.s].filter(Boolean).join(" · ") || "—";

function latestParts(c: Ctx) {
  if (!c.stockParts.length) return [] as StockPart[];
  const up = Math.max(...c.stockParts.map((p) => p.uploadedAt || 0));
  return c.stockParts.filter((p) => (p.uploadedAt || 0) === up);
}

/** кандидат: ad — |Δ цены| в долях цены продажи, rank — имя: 2 сильное, 1 слабое, 0 общее/не похоже; num — номер из названия есть в коде позиции */
// ── семейства категорий (поправка 08.12 по живой сверке): «оправы» и «не оправы». Кандидат другого семейства не списывается
//    и не бывает жёлтым — только «похожий по цене, другая категория» у красной строки. Семейство не определено — без ограничений.
type Fam = "frame" | "other" | null;
const FAM_OTHER = /раствор|капл|линз|аксессуар|футляр|шнур|окклюдор|салфет|спрей|цепоч|чехол/;
const FAM_FRAME = /оправ|очк|солнцезащ|готов|(^| )с з( |$)|(^| )сз( |$)/;
const famText = (t: unknown) => normS(t).replace(/[^a-zа-я0-9]+/g, " ").trim();
const famCat = (cat: unknown): Fam => { const t = famText(cat); return !t ? null : FAM_OTHER.test(t) ? "other" : FAM_FRAME.test(t) ? "frame" : null; };
/** семейство продажи: слова «не оправ» в названии важнее категории (футляр для очков — не оправа), затем категория, затем слова оправ */
const famSale = (s: S): Fam => { const n = famText(s.product); if (FAM_OTHER.test(n)) return "other"; return famCat(s.cat) || (FAM_FRAME.test(n) ? "frame" : null); };
/** семейство позиции: сначала слова группы и названия (готовые очки на складе лежат в «Аксессуарах» с группой «Готовая оптика»), затем категория */
const famItem = (it: BItem): Fam => famCat([it.g, it.n, it.m].filter(Boolean).join(" ")) || famCat(it.c);

/** alien — позиция другого семейства категорий, чем продажа */
interface Cx { it: BItem; d: number; ad: number; code: boolean; num: boolean; rank: number; ns: number; eq: boolean; cat: boolean; alien: boolean }
const cx = (s: S, st: string[], nums: string[], p: number, it: BItem, al: string[], sf: Fam = null): Cx => {
  let ns = 0; if (st.length) for (const a of st) for (const b of al) ns = Math.max(ns, sim(a, b));
  const x = +(it.p || 0), d = p > 0 && x > 0 ? (x - p) / p : Infinity;
  const parts = nums.length ? [...codeParts(it.s), ...codeParts(it.m)] : [];
  return { it, d, ad: Math.abs(d), code: codeHit(s.sku, it), num: nums.some((g) => parts.some((b) => b.includes(g))), rank: !st.length ? 0 : ns >= 0.8 ? 2 : ns >= 0.6 ? 1 : 0, ns, eq: eqP(p, it), cat: catOk(s.cat, it.c), alien: !!sf && (() => { const f = famItem(it); return !!f && f !== sf; })() };
};
const tier = (x: Cx) => (x.code ? 100 : 0) + x.rank * 10 + (x.eq ? 1 : 0);

type Plan =
  | { t: "skip" }
  | { t: "green"; its: BItem[]; byCode: boolean; conf?: boolean }
  | { t: "yellow"; it: BItem | null; take: boolean; why: string; cs: Cx[]; ovStale?: boolean }
  | { t: "red"; cs: Cx[] };

export function pointRecon(c: Ctx, pt: string, ov: Overrides, manual: ManualItem[] = manualOf(c)[pt] || []): PtRecon {
  // заведённые вручную: отдельные объекты BItem, их данные — в manMeta (дата и время заведения)
  // заведённая раньше нового файла склада (asOf < from) или при неизвестной дате снимка — в сверке не участвует, только в списке
  const from = ptFrom(c.stockMeta, pt), manAll = (Array.isArray(manual) ? manual : []).filter(manOk);
  const manOld = manAll.filter((x) => !from || x.asOf < from);
  const manMeta = new Map<BItem, ManualItem>();
  const manItems = manAll.filter((x) => !manOld.includes(x)).map((x) => { const it = manualBItem(x, pt); manMeta.set(it, x); return it; });
  const items = [...c.stockItems.filter((i) => (i.pt || "") === pt), ...manItems].filter((i) => normS(i.c) !== "очковые линзы" && !/^линз|^linza/i.test(i.m || ""));
  const src: "file" | "billz" = latestParts(c).some((p) => p.file === "Billz" && (p.items || []).some((i) => (i.pt || "") === pt)) ? "billz" : "file";
  const alias = new Map<BItem, string[]>(items.map((i) => [i, aliasOf(i)]));
  const others = c.stockItems.filter((i) => (i.pt || "") !== pt), oAlias = new Map<BItem, string[]>();
  const sales = c.sales.filter((s) => s.point === pt && s.date >= from && !isLens(s) && !isContact(s) && !SKIP_CATS.includes(s.cat || "") && !!normS(s.product) && !NOT_GOODS.test(s.product || ""))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.createdAt || 0) - (b.createdAt || 0)));
  const sold = new Map<BItem, number>(), last = new Map<BItem, S>();
  const byK = new Map<string, BItem>(); items.forEach((i) => { if (i.k != null) byK.set(String(i.k), i); });
  const issues: PtIssue[] = []; let green = 0, yellow = 0, red = 0, byCode = 0;
  const left = (it: BItem) => (+it.q || 0) - (sold.get(it) || 0);
  /** продажа была до заведения ручной позиции — подбирается на неё, но с остатка не списывается */
  const pre = (it: BItem, s: S) => { const m = manMeta.get(it); return !!m && (s.date < m.asOf || (s.date === m.asOf && (+(s.createdAt || 0)) < (+m.at || 0))); };
  const take = (it: BItem, s: S) => { if (pre(it, s)) return; sold.set(it, (sold.get(it) || 0) + (+(s.qty || 0))); if ((+(s.qty || 0)) > 0) last.set(it, s); };
  const has = (k: string | undefined) => !!k && Object.prototype.hasOwnProperty.call(ov, k);

  /** подтверждение → позиция; null — устарело (позиции нет, отпечаток не сходится, у строки цена дальше 10 %) */
  const resolve = (v: string | OvPick, p: number): BItem | null => {
    // старое подтверждение (строка k): действует, пока позиция с таким k есть, без проверки цены (решение 08.12 после живой сверки)
    if (typeof v === "string") return byK.get(v) || null;
    if (!v || typeof v !== "object") return null;
    const same = (x: BItem) => (x.s || "") === (v.s || "") && (x.m || "") === (v.m || "") && Math.round(+(x.p || 0)) === Math.round(+(v.p || 0));
    const it = byK.get(String(v.k)); if (it && same(it)) return it;
    return v.s || v.m ? items.find(same) || null : null;
  };
  const ordC = (a: Cx, b: Cx) => +b.code - +a.code || +b.num - +a.num || a.ad - b.ad || b.ns - a.ns || left(b.it) - left(a.it);

  const plans: { s: S; ret: boolean; key: string; codeKey?: string; p: number; plan: Plan }[] = [];
  for (const s of sales) {
    const ret = (+(s.qty || 0)) <= 0; // возврат: в зелёные/жёлтые/красные не считается
    const p = salePrice(s), key = matchKey(pt, s.product || "", p), sc = codeOf(s.sku), codeKey = codeKeyOf(pt, s.sku, p);
    const bz = !!(s as S & { billz?: unknown; src?: string }).billz || (s as S & { src?: string }).src === "billz"; // продажа из Billz
    const st = toks(s.product), nums = String(s.product || "").match(/\d{4,}/g) || [];
    const fromSum = !(+(s.price || 0)) && p > 0;
    const sf = famSale(s);
    // кандидаты своего семейства — первыми; чужое семейство только «похожие» у красной строки
    const all = () => { const xs = items.map((it) => cx(s, st, nums, p, it, alias.get(it)!, sf)).filter((x) => x.ad <= FAR).sort(ordC); return [...xs.filter((x) => !x.alien), ...xs.filter((x) => x.alien)]; };
    const conf = (v: string | OvPick): Plan => { const it = resolve(v, p); return it ? { t: "green", its: [it], byCode: false, conf: true } : { t: "yellow", it: null, take: false, ovStale: true, why: "подтверждение устарело: позиция изменилась, выберите заново", cs: all() }; };
    const push = (plan: Plan) => plans.push({ s, ret, key, codeKey, p, plan });
    // 1. подтверждение по коду
    if (sc && has(codeKey)) { const v = ov[codeKey!]; if (v === null) continue; push(conf(v)); continue; }
    // 2. точное совпадение кода (одна модель — тоже). Продажа Billz (sku = артикул склада Billz) — зелёная без проверки цены;
    //    код с бирки, введённый вручную, — зелёная только при цене ближе 10 %, иначе жёлтая с этой позицией первой (опечатка в коде)
    if (sc) {
      const ex = items.filter((it) => exactCode(sc, it)), one = (xs: BItem[]) => xs.length === 1 || (xs.length > 1 && xs.every((it) => model(it) && model(it) === model(xs[0])));
      const dOf = (it: BItem) => (p > 0 && +(it.p || 0) > 0 ? (+(it.p || 0) - p) / p : Infinity);
      if (bz && one(ex)) { push({ t: "green", its: ex, byCode: true }); continue; }
      if (!bz && ex.length) {
        const ok = ex.filter((it) => Math.abs(dOf(it)) <= NEAR);
        if (one(ok)) { push({ t: "green", its: ok, byCode: true }); continue; }
        if (!ok.length && p > 0) {
          const first = ex.map((it) => cx(s, st, nums, p, it, alias.get(it)!, null)).sort((a, b) => a.ad - b.ad);
          const rest = all().filter((x) => !ex.includes(x.it));
          push({ t: "yellow", it: first[0].it, take: true, cs: [...first, ...rest], why: Number.isFinite(first[0].d) ? `код совпал, цена отличается на ${pctS(first[0].d)}` : "код совпал, у позиции нет цены" });
          continue;
        }
      }
    }
    // 3. подтверждение по старому ключу (название и цена). У продажи с кодом — только если позиция есть («нет на складе» — всегда)
    if (has(key)) {
      const v = ov[key]; if (v === null) continue;
      if (!sc) { push(conf(v)); continue; }
      const it = resolve(v, p); if (it) { push({ t: "green", its: [it], byCode: false, conf: true }); continue; }
    }
    // 4. автоподбор
    if (!(p > 0)) { push({ t: "yellow", it: null, take: false, why: "нет цены — укажите позицию", cs: [] }); continue; }
    const cs = all(), own = cs.filter((x) => !x.alien), near = own.filter((x) => x.ad <= NEAR);
    const g = near.filter((x) => x.code || (x.eq && x.cat));
    if (g.length) {
      const top = Math.max(...g.map(tier)), ties = g.filter((x) => tier(x) === top);
      if (ties.length === 1 || ties.every((x) => model(x.it) && model(x.it) === model(ties[0].it))) { push({ t: "green", its: ties.map((x) => x.it), byCode: ties[0].code }); continue; }
      push({ t: "yellow", it: ties[0].it, take: true, why: `равноценных позиций: ${ties.length} по цене ${fmtN(p)}, выберите`, cs: [...ties, ...cs.filter((x) => !ties.includes(x))] });
      continue;
    }
    const tail = fromSum ? " · цена из суммы" : "";
    if (near.length) {
      const b = near[0];
      push({ t: "yellow", it: b.it, take: true, cs, why: (b.code ? "совпал код, " : "") + (b.eq && !b.cat ? "цена точная, категория другая" : `ближайшая цена, Δ\u00a0${pctS(b.d)}`) + tail });
      continue;
    }
    if (fromSum) { push({ t: "yellow", it: own[0]?.it || null, take: !!own.length, cs, why: (own.length ? `ближайшая цена, Δ\u00a0${pctS(own[0].d)}` : "похожих по цене нет") + tail }); continue; }
    push({ t: "red", cs });
  }

  // проход 1 — зелёные; проход 2 — жёлтые; проход 3 — возвраты (на позицию, куда ушла продажа с тем же кодом/названием и ценой)
  const went = new Map<string, BItem>();
  const retKey = (x: { s: S; p: number }) => (codeOf(x.s.sku) ? "#" + codeOf(x.s.sku) : normS(x.s.product)) + "|" + Math.round(x.p || 0);
  const pickMax = (its: BItem[]) => its.reduce((a, b) => (left(b) > left(a) ? b : a));
  const yl: { x: (typeof plans)[number]; it: BItem | null; why: string; cs: Cx[]; took: boolean; ovStale?: boolean }[] = [];
  for (const x of plans) if (!x.ret && x.plan.t === "green") { const it = pickMax(x.plan.its); take(it, x.s); went.set(retKey(x), it); green++; if (x.plan.byCode) byCode++; }
  for (const x of plans) if (!x.ret && x.plan.t === "yellow") {
    const P = x.plan; yellow++;
    let why = P.why, took = false; const it = P.it;
    if (P.take && it) { const q = +(x.s.qty || 0); if (left(it) < q && !pre(it, x.s)) why = `остатка не хватает: осталось ${fmtN(Math.max(0, left(it)))} шт` + (P.why ? " · " + P.why : ""); else { take(it, x.s); went.set(retKey(x), it); took = true; } }
    yl.push({ x, it, why, cs: P.cs, took, ovStale: P.ovStale });
  }
  for (const x of plans) if (x.ret) {
    const P = x.plan, w = went.get(retKey(x));
    if (P.t === "green" && P.conf) { take(P.its[0], x.s); continue; } // подтверждено владельцем
    if (w) { take(w, x.s); continue; }
    if (P.t === "green") take(pickMax(P.its), x.s);
    else if (P.t === "yellow" && P.take && P.it) take(P.it, x.s);
  }

  const mk = (cs: Cx[]): MatchCand[] => cs.slice(0, 3).map((y) => ({ k: String(y.it.k ?? ""), it: y.it, name: candName(y.it), code: y.it.s && y.it.s !== y.it.m ? y.it.s : y.it.m || "", p: +(y.it.p || 0), d: y.d, q: left(y.it), codeHit: y.code, ...(y.alien ? { otherCat: true } : {}) }));
  for (const y of yl) { const cands = mk(y.cs); issues.push({ key: y.x.key, codeKey: y.x.codeKey, s: y.x.s, it: y.it, kind: "approx", alt: cands.map((z) => z.it), cands, took: y.took, why: y.why, ...(y.ovStale ? { ovStale: true } : {}) }); }
  for (const x of plans) if (!x.ret && x.plan.t === "red") {
    // красный: ближе 10 % у точки ничего нет; подсказка — где похожая позиция есть
    red++;
    const s = x.s, st = toks(s.product), el = new Map<string, number>();
    for (const it of others) {
      if (!oAlias.has(it)) oAlias.set(it, aliasOf(it));
      const y = cx(s, st, [], x.p, it, oAlias.get(it)!);
      if ((y.code && y.ad <= NEAR) || (y.eq && (y.rank === 2 || (!st.length && y.cat)))) { const k = it.pt || "Без места"; el.set(k, (el.get(k) || 0) + (+it.q || 0)); }
    }
    const e = [...el].map(([pt2, q]) => ({ pt: pt2, q })), cands = mk(x.plan.cs);
    issues.push({ key: x.key, codeKey: x.codeKey, s, it: null, kind: "none", alt: cands.map((z) => z.it), cands, else: e.length ? e : undefined, why: !cands.length ? "нет похожей позиции" : cands.every((z) => z.otherCat) ? "своей категории ближе 10 % нет, похожие по цене — другой категории" : "ближе 10 % по цене нет, похожие — ниже" });
  }

  const lines: PtLine[] = items.map((it) => ({ it, loaded: +it.q || 0, sold: sold.get(it) || 0, left: left(it) }));
  lines.forEach((l, ix) => { if (l.left < 0) { red++; issues.push({ key: "neg|" + (l.it.k ?? ix), s: last.get(l.it) || null, it: l.it, kind: "neg", alt: [], cands: [], why: l.sold ? "остаток ушёл в минус" : "в снимке остаток отрицательный" }); } });
  const rank = (x: PtIssue) => (x.kind === "approx" ? 1 : 0), dt = (x: PtIssue) => x.s?.date || "", ct = (x: PtIssue) => x.s?.createdAt || 0;
  issues.sort((a, b) => rank(a) - rank(b) || (dt(a) < dt(b) ? -1 : dt(a) > dt(b) ? 1 : ct(a) - ct(b)));
  const loaded = lines.reduce((a, l) => a + l.loaded, 0), soldT = lines.reduce((a, l) => a + l.sold, 0), nSales = sales.length;
  const manuals: PtManual[] = [...manItems.map((it) => ({ x: manMeta.get(it)!, left: left(it), old: false })), ...manOld.map((x) => ({ x, left: Math.max(0, Math.round(+x.qNow || 0)), old: true }))];
  return { pt, from, src, man: manItems.length, manuals, pos: items.length, loaded, sold: soldT, left: loaded - soldT, nSales, green, yellow, red, byCode, status: red > 0 ? "err" : yellow > 0 ? "warn" : nSales > 0 ? "ok" : "none", lines, issues };
}

/** сверка по точкам из RECON_PTS, у которых есть позиции */
const reconCache = new WeakMap<Ctx, { ov: Overrides; rs: PtRecon[] }>();
export function allRecon(c: Ctx, ov: Overrides): PtRecon[] {
  const h = reconCache.get(c); if (h && h.ov === ov) return h.rs;
  const man = manualOf(c);
  // только точки со снимком склада: без него нет даты «продано с», и ручные позиции одни в сверку не попадают
  const rs = RECON_PTS.filter((pt) => c.stockItems.some((i) => (i.pt || "") === pt)).map((pt) => pointRecon(c, pt, ov, man[pt] || []));
  reconCache.set(c, { ov, rs }); return rs;
}

/** ключ подтверждения строки: у продажи с кодом — только кодовый, иначе — старый (название и цена) */
export const keyOf = (x: PtIssue) => x.codeKey || x.key;
/** группа неизвестных продаж: одно название, цена и категория (один ключ подтверждения) */
export interface NewGroup { key: string; name: string; p: number; cat: string; sku: string; q: number; n: number }

/** строки без позиции (красные и жёлтые без найденной позиции), сгруппированные по ключу подтверждения.
 *  «Подтверждение устарело» сюда не входит: позиция на складе есть, её надо выбрать заново, а не заводить дубль */
export function newGroups(r: PtRecon): NewGroup[] {
  const m = new Map<string, NewGroup>();
  r.issues.forEach((x) => {
    if (x.kind === "neg" || x.it !== null || !x.s || x.ovStale) return;
    const k = keyOf(x); let g = m.get(k);
    if (!g) m.set(k, (g = { key: k, name: x.s.product || "", p: salePrice(x.s), cat: x.s.cat || "", sku: x.s.sku || "", q: 0, n: 0 }));
    g.q += +(x.s.qty || 0); g.n++;
  });
  return [...m.values()].sort((a, b) => b.q - a.q || a.name.localeCompare(b.name, "ru"));
}

/** подтверждения владельца из settings/stockMatch */
const NO_OV: Overrides = {};
export const ovOf = (c: Ctx): Overrides => { const o = (c.d.rows.settings || {}).stockMatch; return o && typeof o === "object" && !Array.isArray(o) ? (o as Overrides) : NO_OV; };
