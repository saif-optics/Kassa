// Десять блоков группы «Финансы» (показатели 60–69): тело плиток. Расчёты — в fin.ts, здесь только показ простыми словами.
import { useRef, useState, type ReactNode } from "react";
import { Segments } from "@/components/Segments";
import { RowCards, type RowColumn } from "@/components/RowCards";
import { Shades, useScrollShade } from "@/components/ScrollShade";
import { useIsPhone, useMedia } from "@/lib/useMedia";
import { go } from "@/lib/go";
import { cn } from "@/lib/utils";
import { WaterfallC } from "./charts";
import { Dim, Sw } from "./parts";
import { pointColor } from "./base";
import { UNIT_COVER_MIN, UNIT_WD_MIN, type FinBackRow, type FinBeRow, type FinMix, type FinMonth, type FinRec, type FinRecon, type FinReconRow, type FinStep, type FinUnitRow } from "./fin";
import type { InvMiss } from "./finWords";
import { TAX_BASE_TXT } from "./logic";
import type { TaxBase } from "./cost";
import { dLong, dShort, fmt, fmtM, MONTHS, MONTHS_FULL, pl } from "./util";
import { mln } from "./pace";

/** сумма со знаком и «сум» не добавляем: подпись колонки или текста говорит сама */
const sg = (n: number) => (n < 0 ? "−" : "") + fmt(Math.abs(n));
const tone = (n: number) => (n < 0 ? "text-minus" : n > 0 ? "text-plus" : "");
const monthName = (M: string) => MONTHS[+M.slice(5, 7) - 1] + " " + M.slice(0, 4);

/** короткие подписи столбиков лесенки (полные длинные подписи не помещаются под столбиком; длинные делятся на две строки) */
const SHORT: Record<string, string> = {
  "Валовая прибыль": "Валовая", "Платежи точек": "Точки", "Расходы дня": "Расх. дня", "Общие расходы": "Общие", "Прочие расходы (Общее)": "Прочие", "Налог с оборота": "Налог", "Бонусы продавцам": "Бонусы", "Мастеру за работу": "Работа мастера",
  "Чистая прибыль": "Чистая", "Проценты по кредиту": "Проценты кредита", "Разница отчёта": "Разница", "Другие приходы": "Прочее", "Расходы кассы": "Расходы", "Сдача и размен": "Размен", "До менеджера": "До мен.", "Менеджеру": "Менедж.", "До кредита": "До кред.",
};
/** на телефоне — ещё короче, одним словом: столбики узкие */
const PHONE: Record<string, string> = { "Начало месяца": "Начало", "Наличные продажи": "Продажи", "В резерв": "Резерв", "Должно быть": "Итог", "Средний чек": "Чек", "Собственнику": "Итог" };
const short = (s: FinStep[], phone: boolean) => s.map((x) => ({ ...x, label: (phone && PHONE[x.label]) || SHORT[x.label] || x.label }));

/** пустая карточка: что не посчиталось и почему */
export const Soft = ({ children }: { children: ReactNode }) => <p className="py-2 text-[13px] leading-snug text-muted-foreground">{children}</p>;

/** подпись + крупное число */
function Big({ label, v, cls, sub }: { label: string; v: ReactNode; cls?: string; sub?: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <span className="pz-s">{label}</span>
      <span className={cn("num text-[24px] leading-tight font-bold tracking-tight whitespace-nowrap", cls)}>{v}</span>
      {sub && <span className="pz-s">{sub}</span>}
    </div>
  );
}

/** лесенка: на узком экране прокручивается вбок внутри блока (тени по краям), страница не шире экрана;
 *  ширина столбика — по самому длинному слову подписи и самой длинной сумме, чтобы все подписи и суммы были видны.
 *  fill — график растягивается по высоте блока (не ниже 260 px), когда текст слева выше графика */
function Ladder({ steps, fill }: { steps: FinStep[]; fill?: boolean }) {
  const phone = useIsPhone(), ref = useRef<HTMLDivElement>(null), sh = useScrollShade(ref), st = short(steps, phone), [tip, setTip] = useState<HTMLDivElement | null>(null);
  // ширина столбика: самое длинное слово подписи (11,5 px ≈ 6,2 px на букву) и самое длинное число суммы (12 px жирным ≈ 6,4 px на компьютере,
  // 6,8 px на телефоне); сумма под столбиком в две строки — число, ниже «млн»/«тыс» (см. WaterfallC), поэтому считаем только число.
  // На компьютере столбик не уже 48 px и не уже числа: график растягивается на всю ширину блока, прокрутка лишь если места совсем нет
  const word = Math.max(...st.map((x) => Math.max(...x.label.split(" ").map((w) => w.length))));
  const num = Math.max(...st.map((x) => (x.value < 0 ? 1 : 0) + fmtM(Math.abs(x.value)).split(" ")[0].length));
  const col = phone ? Math.max(46, Math.ceil(word * 6.2) + 8, Math.ceil(num * 6.8) + 12) : Math.max(st.length > 13 ? 52 : 48, Math.ceil(num * 6.4) + 10);
  return (
    <div className={cn("relative -mx-1", fill && "flex flex-1 flex-col")}>
      <div ref={ref} data-scroll-ok className={cn("overflow-x-auto px-1", fill && "flex flex-1 flex-col")}>
        <div className={cn(fill && "flex flex-1 flex-col")} style={{ minWidth: (phone ? 52 : 66) + st.length * col, minHeight: fill ? 260 : undefined }}><WaterfallC steps={st} h={fill ? "fill" : undefined} all tip={phone ? tip : undefined} /></div>
      </div>
      {/* подсказка на телефоне — здесь, по центру видимой части: у столбика её обрезал бы край прокрутки */}
      {phone && <div ref={setTip} className="pointer-events-none absolute inset-x-1 top-0 z-10 flex justify-center" />}
      <Shades l={sh.l} r={sh.r} />
    </div>
  );
}

/** строка «название — значение» для небольших таблиц-списков */
function Kv({ k, v, cls, hint, b }: { k: ReactNode; v: ReactNode; cls?: string; hint?: ReactNode; b?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-border/60 py-1.5 text-[13px] last:border-0">
      <span className="min-w-0 text-muted-foreground">{k}{hint && <small className="block text-[11.5px] leading-snug">{hint}</small>}</span>
      <span className={cn("num shrink-0 whitespace-nowrap", b && "font-semibold", cls)}>{v}</span>
    </div>
  );
}

/** на телефоне в карточке перед значением показываем подпись («нужно 12 млн»), в таблице подпись — в заголовке колонки */
const Lb = ({ children }: { children: string }) => <span className="mr-1 text-muted-foreground sm:hidden">{children}</span>;

// ============ 60. P&L ============
/** одна лесенка: слева — что это и итог, справа — график (на узком экране друг под другом) */
function Sec({ title, sub, big, children, chart }: { title: string; sub: string; big: ReactNode; children?: ReactNode; chart: ReactNode }) {
  return (
    <div className="grid min-w-0 gap-x-6 gap-y-2 @min-[1060px]/main:grid-cols-[250px_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-col gap-2"><div><b className="text-[14.5px]">{title}</b><p className="pz-s">{sub}</p></div>{big}{children}</div>
      <div className="flex min-w-0 flex-col">{chart}</div>
    </div>
  );
}
/** «Вне P&L» под лесенкой: только цифры, в прибыль не входят. Строка: подпись, сумма, подсказка, цвет суммы; sub — вложенная строка («из них …»);
 *  keep — показывать и при нуле (родитель вложенных строк). Ширина ограничена: число не уезжает далеко от названия на широком экране */
type OutRow = { k: string; v: number; hint?: ReactNode; cls?: string; sub?: boolean; keep?: boolean };
function Outside({ rows, note }: { rows: OutRow[]; note?: ReactNode }) {
  const l = rows.filter((r) => r.v || r.keep);
  if (!l.length) return null;
  return (
    <div className="min-w-0 max-w-[760px]">
      <b className="text-[13.5px]">Вне P&L</b><span className="pz-s"> — справочно, в прибыль не входит</span>
      <div className="mt-1">{l.map((r) => <Kv key={r.k} k={r.sub ? <span className="block pl-4">{r.k}</span> : r.k} hint={r.hint && (r.sub ? <span className="block pl-4">{r.hint}</span> : r.hint)} v={fmt(r.v)} cls={r.cls} />)}</div>
      {note}
    </div>
  );
}
/** янтарный текст предупреждения: в светлой теме темнее токена warn (контраст на белом), в тёмной — токен */
const WARN = "text-amber-700 dark:text-warn";
type InvX = { invKilled: number; invOther: number; invFounder: number; invMissing: InvMiss[] };
/** вложения по списку settings/invest в «Вне P&L» (с 20.12.2026): строка-итог (по отчёту или по списку) и под ней «из них»: найдено и убрано из расходов,
 *  найдено, но учтено как закупка или перевод, оплачено учредителем, в списке, но не найдено (янтарным). Сумма четырёх = вложения по списку */
function invRows(x: InvX | null, head: OutRow): OutRow[] {
  if (!x) return [head];
  const miss = x.invMissing.reduce((a, m) => a + m.a, 0), sub: OutRow[] = [
    { k: "из них найдено в кассе и выписке и убрано из расходов", v: x.invKilled, sub: true },
    { k: "найдено, учтено как закупка или перевод", v: x.invOther, sub: true, hint: "в расходах этой строки и не было" },
    { k: "оплачено учредителем", v: x.invFounder, sub: true },
    { k: "в списке, но не найдено в кассе и выписке", v: miss, sub: true, cls: WARN },
  ];
  return [{ ...head, keep: head.keep || sub.some((r) => r.v) }, ...sub];
}
/** предупреждение о вложениях из списка без строки в кассе и выписке: «В списке вложений 1 запись, которой нет …: 12.11 · Название · 6 500 000
 *  (та же сумма 14.11 — проверьте дату). Пока эта сумма считается расходом.» Не больше пяти записей, остальные — «и ещё N» */
function InvWarn({ ms }: { ms: InvMiss[] }) {
  const n = ms.length;
  if (!n) return null;
  return (
    <p className={cn("mt-1.5 text-[12.5px] leading-snug", WARN)}>
      В списке вложений {n} {pl(n, "запись", "записи", "записей")}, {pl(n, "которой", "которых", "которых")} нет в кассе и выписке: {ms.slice(0, 5).map((m, i) => (
        <span key={i}>{i > 0 && "; "}{dShort(m.d)} · {m.n || "без названия"} · <Nb v={m.a} />{m.near && <> (та же сумма {dShort(m.near.d)} — проверьте дату)</>}</span>
      ))}{n > 5 && <> и ещё {n - 5}</>}. Пока {n === 1 ? "эта сумма считается" : "эти суммы считаются"} расходом.
    </p>
  );
}

type RcRow = { k: string; key?: FinReconRow["key"]; label: string; rep: number | null; money: number | null; diff: number; kind: "row" | "bridge" | "other" | "mis" };
/** сверка «Отчёт и деньги» месяца по отчёту: строки P&L — по отчёту, по деньгам, разница (деньги − отчёт); под «Расходами» — статьи bridge и «прочее».
 *  Разница не красится, только знак; строка «не сходится» — янтарная. Ниже 1440 px — карточки: разница полной суммой в шапке, отчёт и деньги — подписью, в млн */
function Recon({ r }: { r: FinRecon }) {
  const cards = useMedia("(max-width: 1439px)");
  const rows: RcRow[] = [];
  for (const x of r.rows) {
    rows.push({ k: x.key, key: x.key, label: x.label, rep: x.rep, money: x.money, diff: x.diff, kind: "row" });
    if (x.key === "op") {
      r.bridge.forEach((b, i) => rows.push({ k: "b" + i, label: b.n, rep: null, money: null, diff: b.a, kind: "bridge" }));
      if (r.other != null) rows.push({ k: "other", label: "прочее — не объяснено статьями", rep: null, money: null, diff: r.other, kind: "other" });
    }
  }
  if (r.mismatch) rows.push({ k: "mis", label: "Строки отчёта не дают его итог", rep: null, money: null, diff: r.mismatch, kind: "mis" });
  const dCls = (x: RcRow) => (x.kind === "mis" ? WARN : "");
  const df = (n: number) => (n ? sgn(n) : "0");
  // «не сходится»: на телефоне сумма — справа в шапке карточки, в таблице — и в подписи (сумма не переносится)
  const lbl = (x: RcRow) => x.kind === "row" ? x.label
    : <span className={cn("block font-normal whitespace-normal", x.kind === "mis" ? WARN : "pl-3 text-muted-foreground")}>{x.kind === "mis" ? (cards ? x.label : <>{x.label}: расхождение <Nb v={x.diff} s /></>) : x.label}</span>;
  const cols: RowColumn<RcRow>[] = cards ? [
    { key: "n", title: "Статья", main: true, cell: lbl },
    { key: "d", title: "Разница", align: "right", cell: (x) => <span className={cn("whitespace-nowrap", dCls(x))}><small className="mr-1 text-[11.5px] font-normal text-foreground/75">разница</small>{df(x.diff)}</span> },
    { key: "r", title: "По отчёту", sub: true, cell: (x) => (x.rep == null ? null : <span className="whitespace-nowrap">отчёт {fmtM(x.rep)}</span>) },
    { key: "m", title: "По деньгам", sub: true, cell: (x) => (x.money == null ? null : <span className="whitespace-nowrap">деньги {fmtM(x.money)}</span>) },
  ] : [
    { key: "n", title: "Статья", main: true, cell: lbl },
    { key: "r", title: "По отчёту", align: "right", cell: (x) => (x.rep == null ? "" : fmt(x.rep)) },
    { key: "m", title: "По деньгам", align: "right", cell: (x) => (x.money == null ? "" : fmt(x.money)) },
    { key: "d", title: "Разница (деньги − отчёт)", align: "right", cell: (x) => <span className={dCls(x)}>{df(x.diff)}</span> },
  ];
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div><b className="text-[14.5px]">Отчёт и деньги</b><p className="pz-s">По деньгам — что оплачено в этом месяце; по отчёту — что относится к месяцу. Поэтому цифры расходятся, ниже — из чего.</p></div>
      <RowCards<RcRow> columns={cols} rows={rows} rowKey={(x) => x.k} cardsBelow="xl" dense rowClass={(x) => (x.key === "owner" ? "font-semibold" : undefined)} />
      <p className="pz-s">Разница = по деньгам − по отчёту; у расходов плюс — заплачено больше, чем отнесено к месяцу.</p>
    </div>
  );
}
/** курс доллара — с копейками, как в строке выписки: «12 345,67» */
const rateTxt = (x: number) => x.toLocaleString("ru-RU", { maximumFractionDigits: 2 });
const sgn = (n: number) => (n < 0 ? "−" : "+") + fmt(Math.abs(n));
/** сумма внутри текста — не рвётся между строками */
const Nb = ({ v, s }: { v: number; s?: boolean }) => <span className="num whitespace-nowrap">{s ? sgn(v) : fmt(v)}</span>;
const monthFull = (M: string) => MONTHS_FULL[+M.slice(5, 7) - 1].toLowerCase() + " " + M.slice(0, 4);
/** подпись налога — одна для обоих P&L и отчёта: «Налог 4 % со всей выручки» (между числом и % — неразрывный пробел) */
const taxTxt = (tp: number, base: TaxBase, note?: string) => `Налог${tp ? ` ${tp}\u00a0%` : ""} ${TAX_BASE_TXT[base]}${note ? ` (${note})` : ""}`;
/** №60 за закрытый месяц: цифры утверждённого отчёта */
function HistPL({ fm }: { fm: FinMonth }) {
  const money = fm.pl.money, x = fm.pl.hist!, h = x.h, cr = h.credit, per = h.rev > 0 ? Math.round((h.owner / h.rev) * 100) : null;
  const diff = x.steps.find((s) => s.label === "Разница отчёта")?.value || 0;
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <Sec title="По отчёту" sub={`утверждённый отчёт за ${monthFull(fm.M)}: цифры как в отчёте`}
        big={<Big label="Остаётся собственнику" v={sg(h.owner)} cls={tone(h.owner)} sub={h.ownerEst ? "в отчёте — оценка" : undefined} />}
        chart={<Ladder steps={x.steps} fill />}>
        {per != null && <p className="pz-s">С каждых 100 сум выручки собственнику остаётся <b className={tone(h.owner)}>{per}</b> сум.</p>}
        <p className="pz-s">
          {h.repaid > 0 && <>Выручка — в т.ч. погашения долгов <Nb v={h.repaid} />. </>}
          {taxTxt(fm.pl.hist!.tp, h.taxBase)}.{cr && cr.interest > 0 && cr.inOpex && <> {cr.body > 0 ? "Проценты по кредиту" : "Платёж по кредиту"} <Nb v={cr.interest} /> в отчёте — внутри расходов, здесь показан отдельно.</>}
          {h.mgrAdv > 0 && <> Менеджеру выплачено авансом <Nb v={h.mgrAdv} />.</>}
        </p>
        {(x.artsDiff !== 0 || x.opDiff !== 0 || diff !== 0) && <p className="pz-s text-warn">
          {x.artsDiff !== 0 && <>Статьи отчёта не сходятся на <Nb v={x.artsDiff} s /> (сумма статей против расходов <Nb v={h.opex} />). </>}
          {x.opDiff !== 0 && <>Операционная прибыль отчёта не сходится на <Nb v={x.opDiff} s /> (выручка − товар − расходы). </>}
          {diff !== 0 && <>Итог отчёта не сходится с суммой строк на <Nb v={diff} s /> — шаг «Разница отчёта».</>}
        </p>}
        {h.note && <p className="pz-s">{h.note}</p>}
      </Sec>
      {x.arts.length > 0 && <details className="min-w-0">
        <summary className="cursor-pointer text-[13.5px] font-semibold">Статьи расходов по отчёту · {x.arts.length}</summary>
        <div className="mt-1 max-w-[760px]">{x.arts.map((a, i) => <Kv key={i} k={a.n} v={fmt(a.a)} />)}<Kv k="Всего расходов" v={fmt(h.opex)} b /></div>
      </details>}
      {money && <Sec title="По деньгам" sub="расчёт сайта по кассе и выписке — для сравнения с отчётом"
        big={<Big label="Остаётся собственнику" v={sg(money.owner)} cls={tone(money.owner)} sub={`в отчёте ${sg(h.owner)}; разница ${sgn(money.owner - h.owner)}`} />}
        chart={<Ladder steps={money.steps} fill />}>
        <p className="pz-s">
          {money.repaid > 0 && <>Выручка — в т.ч. погашения долгов <Nb v={money.repaid} />. </>}
          {taxTxt(money.tp, money.taxUsed, money.taxNote)}.
          {money.creditOn && <> Кредит — только проценты{money.creditBody ? <>; тело <Nb v={money.creditBody} /> — по строке выписки, вне P&L</> : ""}{money.creditNote ? ` (${money.creditNote})` : ""}.</>}
          {money.cogsAdj !== 0 && <> Товар с поправкой <Nb v={money.cogsAdj} s />.</>}
        </p>
      </Sec>}
      {money && x.recon && <Recon r={x.recon} />}
      {/* один «Вне P&L» на месяц (D1): тело кредита и вложения по отчёту, под ними — что из списка вложений найдено в кассе и выписке */}
      <Outside rows={[
        { k: "Тело кредита", v: x.outside.body, hint: cr?.rate ? `по отчёту, курс ${rateTxt(cr.rate)}` : "по отчёту" },
        ...invRows(money, { k: "Вложения по отчёту", v: x.outside.inv, hint: money && money.inv !== x.outside.inv ? <>по списку вложений — <Nb v={money.inv} /></> : undefined }),
      ]} note={money ? <InvWarn ms={money.invMissing} /> : undefined} />
      <p className="pz-s">Цифры точек и остальные блоки за этот месяц — расчёт сайта, не отчёта.</p>
    </div>
  );
}
export function BlockPL({ fm }: { fm: FinMonth }) {
  const { money, month, outside, taxBaseDiff } = fm.pl, [fc, setFc] = useState(false);
  if (fm.pl.hist) return <div className="flex min-w-0 flex-col gap-3">{taxBaseDiff && <p className="pz-s text-warn">▲/▼ к прошлому месяцу: {taxBaseDiff}.</p>}<HistPL fm={fm} /></div>;
  if (!money && !month) return <Soft>За {monthName(fm.M)} нет продаж и расходов: считать нечего.</Soft>;
  const col = month ? (fm.live && month.fc && fc ? month.fc : month.cur) : null;
  const per = (net: number, rev: number) => (rev > 0 ? Math.round((net / rev) * 100) : null);
  const p1 = money ? per(money.owner, money.rev) : null, p2 = col ? per(col.net, col.rev) : null;
  const mc = month?.credit;
  return (
    <div className="flex min-w-0 flex-col gap-6">
      {taxBaseDiff && <p className="pz-s text-warn">Сравнение с прошлым месяцем: {taxBaseDiff}.</p>}
      <Sec title="По деньгам" sub="как в «Прибыли собственнику»: что реально заплачено и получено"
        big={money ? <Big label="Остаётся собственнику" v={sg(money.owner)} cls={tone(money.owner)} /> : null}
        chart={money ? <Ladder steps={money.steps} fill /> : <Soft>Нет цен покупки или выручки: прибыль по деньгам не посчитать.</Soft>}>
        {p1 != null && <p className="pz-s">С каждых 100 сум выручки собственнику остаётся <b className={tone(money!.owner)}>{p1}</b> сум.</p>}
        {money && <p className="pz-s">
          {money.repaid > 0 && <>Выручка — в т.ч. погашения долгов <Nb v={money.repaid} />. </>}
          {taxTxt(money.tp, money.taxUsed, money.taxNote)}{money.taxPaid ? <>; уплачено по выписке <Nb v={money.taxPaid} /> (за прошлый месяц)</> : ""}.
          {money.creditOn && <> Кредит — только проценты{money.creditBody ? <>; тело <Nb v={money.creditBody} /> — по строке выписки, вне P&L</> : ""}{money.creditNote ? ` (${money.creditNote})` : ""}.</>}
          {money.cogsAdj !== 0 && <> Товар с поправкой <Nb v={money.cogsAdj} s />.</>}
        </p>}
      </Sec>
      <Sec title="По месяцу" sub="все расходы месяца целиком: платежи, налог и бонусы начислены"
        big={col ? <Big label={fm.live && month?.fc && fc ? "Чистая прибыль по прогнозу" : fm.live ? "Чистая прибыль на сегодня" : "Чистая прибыль"} v={sg(col.net)} cls={tone(col.net)} /> : null}
        chart={month && col ? <Ladder steps={col.steps} fill /> : <Soft>За месяц нет продаж: прибыль по месяцу не посчитать.</Soft>}>
        {month && col && <>
          {fm.live && month.fc && <Segments size="sm" dense aria-label="Месяц идёт" items={[{ key: "now", label: "На сегодня" }, { key: "fc", label: "По прогнозу" }]} value={fc ? "fc" : "now"} onChange={(k) => setFc(k === "fc")} />}
          {p2 != null && <p className="pz-s">С каждых 100 сум выручки остаётся <b className={tone(col.net)}>{p2}</b> сум.{month.repaid > 0 && <> Выручка — в т.ч. погашения долгов <Nb v={month.repaid} />.</>}</p>}
          <p className="pz-s">
            {taxTxt(month.tp, month.taxUsed, month.taxNote)}.
            {month.cogsAdj !== 0 && <> Товар с поправкой <Nb v={month.cogsAdj} s />.</>}
            {(month.fines !== 0 || month.raises !== 0) && <> В окладах: {month.fines !== 0 && <>штрафы <Nb v={month.fines} s /></>}{month.fines !== 0 && month.raises !== 0 && " / "}{month.raises !== 0 && <>надбавки <Nb v={month.raises} s /></>}.</>}
            {mc?.on && mc.full > 0 && <> Проценты по кредиту = платёж <Nb v={mc.full} /> − тело <Nb v={mc.body} />{mc.rate ? <> (плановое: <span className="num whitespace-nowrap">{fmt(mc.bodyUsd)}{"\u00a0"}$</span> × курс <span className="num whitespace-nowrap">{rateTxt(mc.rate)}</span>{mc.src && mc.src !== "текст" ? ", " + mc.src : ""}{mc.body < Math.round(mc.bodyUsd * mc.rate) ? ", не больше платежа" : ""})</> : ""}{mc.note && !mc.rate ? ` — ${mc.note}` : ""}; выход в ноль и окупаемость считают весь платёж.</>}
          </p>
          {month.noBe && <p className="pz-s text-warn">Постоянные расходы и кредит не заведены: прибыль завышена.</p>}
        </>}
      </Sec>
      {outside && <Outside rows={[
        { k: "Тело кредита", v: outside.body, hint: "по строке выписки" },
        ...(outside.taxPaid != null ? [{ k: "Налог за прошлый месяц", v: outside.taxPaid, hint: "уплачен в этом месяце, в P&L прошлого месяца" }] : []),
        ...invRows(outside, { k: "Вложения по списку", v: outside.inv }),
        { k: "Переводы", v: outside.move, hint: "сдача, размен, межбанк, обналичка, инкассация" },
      ]} note={<InvWarn ms={outside.invMissing} />} />}
    </div>
  );
}

// ============ 61. Движение денег ============
export function BlockCash({ fm }: { fm: FinMonth }) {
  const { kassa: k, bank: b, reserve: r } = fm.cash;
  const noData = !k.cashIn && !k.expenses && !k.otherIn && b.start == null;
  if (noData) return <Soft>За {monthName(fm.M)} нет движения по кассе и по счёту.</Soft>;
  return (
    <div className="grid min-w-0 gap-5 @min-[1060px]/main:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] @min-[1060px]/main:gap-8">
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
          <div><b className="text-[14.5px]">Касса (наличные)</b><p className="pz-s">{k.start != null ? "начало — остаток прошлого месяца" : k.prevEnd != null ? `начала месяца в записях нет; конец прошлого месяца по расчёту: ${fmt(k.prevEnd)}` : "начала месяца в записях нет, считаем с нуля"}</p></div>
          <Big label="Должно быть на конец" v={sg(k.expected)} />
        </div>
        <Ladder steps={k.steps} />
        {(k.inv > 0 || r.inv > 0) && <p className="pz-s">Расходы кассы — в том числе вложения по списку <Nb v={k.inv} />{r.inv > 0 && <>; из резерва — <Nb v={r.inv} /></>}: деньги ушли, поэтому здесь они остаются, а в прибыль не входят.</p>}
        {k.actual != null && k.diff != null
          ? <p className="pz-s">По последнему пересчёту: <b className="num">{fmt(k.actual)}</b> · {k.diff === 0 ? "сходится" : k.diff > 0 ? <span className="text-plus">излишек {fmt(k.diff)}</span> : <span className="text-minus">недостача {fmt(-k.diff)}</span>}</p>
          : <p className="pz-s">Пересчёта кассы в этом месяце не было.</p>}
      </div>
      <div className="flex min-w-0 flex-col gap-1">
        <b className="text-[14.5px]">Расчётный счёт</b>
        {b.start == null || b.end == null ? <Soft>Выписки за месяц нет — по счёту ничего не посчитать.</Soft> : (
          <div className="flex flex-col">
            <Kv k="Было на начало" hint={b.from ? "на " + dShort(b.from) : undefined} v={fmt(b.start)} />
            <Kv k="Поступило на счёт" v={"+" + fmt(b.inn ?? 0)} cls="text-plus" hint="выведено из выписки" />
            <Kv k="Списано со счёта" v={"−" + fmt(b.out)} cls="text-minus" hint={b.inv > 0 ? <>в том числе вложения по списку <Nb v={b.inv} /></> : undefined} />
            <Kv k="Стало на конец" hint={b.to ? "на " + dShort(b.to) : undefined} v={fmt(b.end)} b />
            <Kv k="Безналичные продажи" v={fmt(b.sales.total)} hint="терминал, QR/Payme, перечисления" />
            {b.gap != null && <Kv k="Разница с поступлением" v={sg(b.gap)} cls={b.gap > 0 ? "text-warn" : ""} hint={b.gap > 0 ? "часть безналичных ещё в пути или удержана банком" : "поступило больше, чем безналичных продаж"} />}
          </div>
        )}
        <Kv k="Резерв (отложено)" v={fmt(r.bal)} hint={r.mIn || r.mOut ? `за месяц: +${fmtM(r.mIn)} −${fmtM(r.mOut)}` : undefined} b />
      </div>
    </div>
  );
}

// ============ 62. Экономика чека ============
const n1 = (x: number) => String(x).replace(".", ",");
/** проценты везде в одном виде: «40 %» (с неразрывным пробелом) */
const pc = (x: number | null) => (x == null ? "—" : Math.round(x * 100) + "\u00a0%");
const pcN = (x: number) => n1(x) + "\u00a0%";
/** ▲/▼ к прошлому месяцу: проценты (pts — в процентных пунктах для долей); нет прошлого месяца — ничего;
 *  разница меньше 1 % — «без изменений». Что с чем сравнивается — в подсказке при наведении (what) и в подписи под разрезом */
function Delta({ cur, prev, pts, what }: { cur: number | null; prev: number | null | undefined; pts?: boolean; what?: string }) {
  if (cur == null || prev == null || (!pts && !prev)) return null;
  const v = pts ? Math.round((cur - prev) * 100) : Math.round(((cur - prev) / prev) * 100), t = `${what || "к прошлому месяцу"}: было ${pts ? pc(prev) : Math.abs(prev) >= 1000 ? fmt(prev) : n1(prev)}`;
  if (!v) return <small title={t} className="ml-1 text-[11.5px] font-normal whitespace-nowrap text-muted-foreground">без изменений</small>;
  return <small title={t} className={cn("ml-1 text-[11.5px] font-semibold whitespace-nowrap", v > 0 ? "text-plus" : "text-minus")}>{v > 0 ? "▲" : "▼"}{"\u00a0"}{Math.abs(v)}{pts ? "\u00a0п.п." : "\u00a0%"}</small>;
}
/** подпись под разрезом: с каким месяцем сравниваем */
const Vs = ({ pv }: { pv: FinUnitRow["prev"] }) => (pv ? <p className="pz-s">▲/▼ — к прошлому месяцу ({monthName(pv.M)}); «без изменений» — разница меньше 1 %.</p> : null);
const mixV = (x: FinMix) => (x.n ? <>{x.n} · {x.avg == null ? "—" : fmtM(x.avg)}</> : <Dim />);
const VIEWS = [{ key: "chk", label: "Чек" }, { key: "mix", label: "Состав" }, { key: "band", label: "Диапазоны" }, { key: "who", label: "Дни и продавцы" }];
function UnitMain({ fm, r }: { fm: FinMonth; r: FinUnitRow }) {
  const u = fm.unit!, pv = r.prev;
  const goods = Math.round((r.avg * u.rates.cogs) / 100), tax = Math.round((r.avg * u.rates.tax) / 100), bonus = r.avg - goods - tax - r.keep;
  const steps: FinStep[] = [{ label: "Средний чек", value: r.avg, type: "start" }, { label: "Товар", value: -goods, type: "minus" }, { label: "Налог", value: -tax, type: "minus" }, { label: "Бонус", value: -bonus, type: "minus" }, { label: "Остаётся", value: r.keep, type: "total" }];
  const over = r.perDay != null && r.factDay >= r.perDay;
  // идущий месяц: число чеков ещё растёт — сравниваем чеки в рабочий день, а не за месяц
  const chk = fm.live ? <Delta cur={r.factDay} prev={pv?.factDay} what="чеков в день к прошлому месяцу" /> : <Delta cur={r.checks} prev={pv?.checks} what="чеков к прошлому месяцу" />;
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-x-5 gap-y-2">
        <Big label="С одного чека остаётся" v={fmt(r.keep) + "\u00a0сум"} cls={tone(r.keep)} sub={<>из среднего чека {fmt(r.avg)}<Delta cur={r.avg} prev={pv?.avg} what="средний чек к прошлому месяцу" /> · {r.checks} {pl(r.checks, "чек", "чека", "чеков")}{chk}</>} />
        {r.perDay != null
          ? <Big label="Чтобы выйти в ноль, нужно чеков в день" v={<>{n1(r.perDay)} <small className="text-[14px] font-semibold text-muted-foreground">сейчас {n1(r.factDay)}</small></>} cls={over ? "text-plus" : "text-warn"} sub={over ? "уже больше нужного: точка в плюсе" : r.perMonth != null ? `за месяц — ${r.perMonth} ${pl(r.perMonth, "чек", "чека", "чеков")}` : undefined} />
          : <Big label="Чеков в день до нуля" v="—" sub="нет постоянных расходов" />}
      </div>
      <Ladder steps={steps} />
      <p className="pz-s">Ставки как в «Плане»: товар {pcN(u.rates.cogs)}, налог {pcN(u.rates.tax)}, бонус {pcN(u.rates.bonus)}. Расходы точки за месяц {fmt(r.need)}, рабочих дней {u.workDays}.</p>
      {r.margin != null && (r.diff != null
        ? <p className="pz-s">Маржа по факту{r.adj ? ` (с поправкой ${sgn(r.adj)})` : ""} {pc(r.margin)} против нормы {pc(r.normM)}: <b className={cn("num whitespace-nowrap", tone(r.diff))}>{r.diff > 0 ? "+" : ""}{sg(r.diff)}{"\u00a0"}сум</b> на чек к нормативу.</p>
        : <p className="pz-s">Маржа по факту{r.adj ? ` (с поправкой ${sgn(r.adj)})` : ""} {pc(r.margin)}, но цены покупки только у {pc(r.cover)} выручки (нужно от {pc(UNIT_COVER_MIN)}): с нормой не сравниваем.</p>)}
      {pv && <p className="pz-s">▲/▼ — к прошлому месяцу ({monthName(pv.M)}): средний чек {fmtM(pv.avg)}, {fm.live ? `чеков в день ${n1(pv.factDay)}` : `чеков ${pv.checks}`}; «без изменений» — разница меньше 1 %.</p>}
    </>
  );
}
function UnitMix({ r }: { r: FinUnitRow }) {
  const c = r.comp, pv = r.prev;
  if (!c.n) return <Soft>Нет чеков для разбора состава (задатки, долги и погашения не считаются).</Soft>;
  return (
    <div className="flex flex-col">
      <Kv k="Чеков с очковыми линзами" hint={`из ${c.n} ${pl(c.n, "чека", "чеков", "чеков")}; задатки, долги и погашения не считаются`} v={<>{pc(c.lensShare)}<Delta cur={c.lensShare} prev={pv?.lensShare} pts what="доля к прошлому месяцу" /></>} b />
      <Kv k="Оправа + линзы" hint="чеков · средний чек" v={mixV(c.frameLens)} />
      <Kv k="Только линзы" hint="без оправы в чеке" v={mixV(c.lensOnly)} />
      <Kv k="Без линз" hint="оправы, солнцезащитные, контактные, услуги" v={mixV(c.noLens)} />
      <Kv k="Позиций в чеке" hint="в среднем строк товара" v={<>{c.items == null ? "—" : n1(c.items)}<Delta cur={c.items} prev={pv?.items} what="позиций в чеке к прошлому месяцу" /></>} />
      <Vs pv={pv} />
    </div>
  );
}
function UnitBands({ r }: { r: FinUnitRow }) {
  if (!r.checks) return <Soft>Чеков нет.</Soft>;
  return (
    <div className="flex flex-col gap-2">
      <Big label="Медиана чека" v={r.median == null ? "—" : fmt(r.median) + "\u00a0сум"} sub={<>половина чеков меньше, половина больше{r.prev?.median != null && <> ·<Delta cur={r.median} prev={r.prev.median} what="медиана к прошлому месяцу" /></>}</>} />
      <div className="flex flex-col">
        {r.bands.map((b) => (
          <div key={b.key} className="flex flex-col gap-1 border-b border-border/60 py-1.5 text-[13px] last:border-0">
            <div className="flex items-baseline justify-between gap-3"><span className="min-w-0 text-muted-foreground">{b.label}</span><span className="num shrink-0 whitespace-nowrap">{b.n} · {pc(b.share)}</span></div>
            <div className="h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${Math.round((b.share || 0) * 100)}%` }} /></div>
          </div>
        ))}
      </div>
      <Vs pv={r.prev} />
    </div>
  );
}
function UnitWho({ r, all }: { r: FinUnitRow; all: boolean }) {
  return (
    <div className="grid min-w-0 gap-x-6 gap-y-3 @min-[640px]/main:grid-cols-2">
      <div className="flex min-w-0 flex-col">
        <b className="text-[12.5px] text-muted-foreground">По дням недели</b>
        {r.wd.map((w) => <Kv key={w.label} k={w.label} hint={`${w.n} ${pl(w.n, "чек", "чека", "чеков")}`} v={w.few ? <Dim>мало чеков</Dim> : fmtM(w.avg!)} />)}
        <span className="pz-s mt-1">Средний чек — от {UNIT_WD_MIN} чеков в такой день за месяц.</span>
      </div>
      <div className="flex min-w-0 flex-col">
        <b className="text-[12.5px] text-muted-foreground">По продавцам</b>
        {all ? <Soft>Выберите точку: продавцы считаются по графику смен точки.</Soft>
          : r.sellers == null ? <Soft>Точка без графика смен: продавца дня не определить.</Soft>
          : !r.sellers.length ? <Soft>Чеков нет.</Soft>
          : r.sellers.map((x) => <Kv key={x.sid || "_"} k={x.name} hint={`${x.n} ${pl(x.n, "чек", "чека", "чеков")}`} v={x.avg == null ? <Dim /> : fmtM(x.avg)} />)}
      </div>
    </div>
  );
}
export function BlockUnit({ fm }: { fm: FinMonth }) {
  const u = fm.unit, [sel, setSel] = useState("all"), [view, setView] = useState("chk");
  if (!u) return <Soft>За {monthName(fm.M)} нет продаж: чек не посчитать.</Soft>;
  const key = sel === "all" || !u.pts[sel] ? "all" : sel, r = key === "all" ? u.all : u.pts[key];
  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      {u.order.length > 1 && <Segments size="sm" dense scroll aria-label="Точка" items={[{ key: "all", label: "Все точки" }, ...u.order.map((p) => ({ key: p, label: p }))]} value={key} onChange={setSel} />}
      <Segments size="sm" dense scroll aria-label="Разрез чека" items={VIEWS} value={view} onChange={setView} />
      {r.closedIn && <p className="pz-s text-warn">Точка закрыта {dShort(r.closedIn)}: доли общих расходов и кредита на неё не делятся, с прошлым месяцем не сравниваем.</p>}
      {view === "mix" ? <UnitMix r={r} /> : view === "band" ? <UnitBands r={r} /> : view === "who" ? <UnitWho r={r} all={key === "all"} /> : <UnitMain fm={fm} r={r} />}
    </div>
  );
}

/** сумма в узкой таблице: в карточках на телефоне — целиком, в таблице — коротко («81,3 млн»), точная — при наведении */
function useSum() {
  const cards = useMedia("(max-width: 639px)"); // тот же порог, что cardsBelow="sm"
  return (n: number | null | undefined) => (n == null ? <Dim /> : cards ? fmt(n) : <span title={fmt(n)} className="whitespace-nowrap">{mln(n)}</span>);
}
/** заголовок колонки в две строки, чтобы таблица помещалась в блок */
const H = ({ children }: { children: string }) => <span className="inline-block max-w-24 leading-tight whitespace-normal">{children}</span>;

// ============ 63. Выход в ноль ============
const ST = { ok: ["Вышла в ноль", "bg-plus-soft text-plus"], will: ["Выйдет по прогнозу", "bg-warn-soft text-warn"], no: ["Не выходит", "bg-minus-soft text-minus"] } as const;
const Chip = ({ st }: { st: FinBeRow["st"] }) => st ? <span className={cn("inline-block rounded-2xl px-2.5 py-0.5 text-center text-[12px] leading-tight font-semibold sm:max-w-28 sm:whitespace-normal max-sm:whitespace-nowrap", ST[st][1])}>{ST[st][0]}</span> : <Dim />;
export function BlockBe({ fm, points }: { fm: FinMonth; points: string[] }) {
  const be = fm.be, sum = useSum();
  if (!be) return <Soft>«Окупаемость» не настроена: в «Плане» нет расходов точек, выход в ноль не посчитать.</Soft>;
  if (be.future) return <Soft>Месяц ещё не начался.</Soft>;
  const cols: RowColumn<FinBeRow>[] = [
    { key: "p", title: "Точка", main: true, cell: (r) => r.p === "Сеть" ? <b className="sm:inline-block sm:max-w-20 sm:leading-tight sm:whitespace-normal">Сеть в целом</b> : <><Sw color={pointColor(points, r.p)} />{r.p}</> },
    { key: "st", title: "Статус", align: "right", cell: (r) => <Chip st={r.st} /> },
    { key: "need", title: <H>Нужно продать</H>, align: "right", sub: true, cell: (r) => <><Lb>нужно</Lb>{sum(r.need)}</> },
    { key: "fact", title: "Продано", align: "right", sub: true, cell: (r) => <><Lb>продано</Lb>{sum(r.fact)}</> },
    ...(be.past ? [] : [{ key: "fc", title: "Прогноз", align: "right" as const, sub: true, cell: (r: FinBeRow) => <><Lb>прогноз</Lb>{sum(r.forecast)}</> }]),
  ];
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <RowCards<FinBeRow> columns={cols} rows={[...be.rows, be.net]} rowKey={(r) => r.p} cardsBelow="sm" dense rowClass={(r) => (r.p === "Сеть" ? "font-semibold" : undefined)} />
      <p className="pz-s">«Нужно продать» — выручка, при которой выручка покрывает товар, налог, бонусы, постоянные расходы и кредит. <button type="button" onClick={() => go("plan")} className="font-semibold text-primary underline-offset-2 outline-none max-sm:inline-flex max-sm:min-h-11 max-sm:items-center hover:underline focus-visible:ring-2 focus-visible:ring-primary/40">Подробнее — в Плане</button></p>
    </div>
  );
}

// ============ 64. Кассовый разрыв ============
function Mini({ days }: { days: { d: string; cash: number; bank: number }[] }) {
  const v = days.map((x) => x.cash + x.bank), lo = Math.min(0, ...v), hi = Math.max(0, ...v), W = 300, H = 56, span = hi - lo || 1;
  const X = (i: number) => (v.length > 1 ? (i / (v.length - 1)) * W : 0), Y = (n: number) => 4 + (1 - (n - lo) / span) * (H - 8);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-full min-h-28 w-full" preserveAspectRatio="none" role="img" aria-label="Остаток денег по дням до конца месяца">
      <line x1="0" x2={W} y1={Y(0)} y2={Y(0)} stroke="var(--border)" strokeDasharray="4 3" />
      <polyline points={v.map((n, i) => `${X(i).toFixed(1)},${Y(n).toFixed(1)}`).join(" ")} fill="none" stroke="var(--primary)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      {v.map((n, i) => n < 0 && <circle key={i} cx={X(i)} cy={Y(n)} r="2" fill="var(--minus)" />)}
    </svg>
  );
}
export function BlockGap({ fm }: { fm: FinMonth }) {
  const g = fm.gap;
  if (!g) return <Soft>Прогноз денег строится только на идущий месяц. Выберите текущий месяц, чтобы увидеть ближайший разрыв.</Soft>;
  const f = g.first, pocket = f ? (f.pocket === "cash" ? "в кассе" : f.pocket === "bank" ? "на счёте" : "в кассе и на счёте") : "";
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-2.5">
      {f ? <Big label="Деньги закончатся" v={dLong(f.d)} cls="text-minus" sub={`${pocket}: касса ${sg(f.cash)}, счёт ${sg(f.bank)}`} />
        : <Big label="До конца месяца" v="разрыва не видно" cls="text-plus" sub={`денег хватает до ${dShort(g.horizon)}`} />}
      <div className="flex min-h-28 flex-1 flex-col"><Mini days={g.days} /></div>
      <p className="pz-s">Сейчас: касса {fmt(g.cash0)}, счёт {fmt(g.bank0)}{g.bankDay ? ` (на ${dShort(g.bankDay)})` : ""}. Минимум — {dShort(g.minCash.d)}: касса {sg(g.minCash.v)}; {dShort(g.minBank.d)}: счёт {sg(g.minBank.v)}. Прогноз по платежам и среднему приходу за 4 недели, до конца месяца.</p>
    </div>
  );
}

// ============ 65. Зарплаты в выручке ============
type PayR = NonNullable<FinMonth["pay"]>["rows"][number];
export function BlockPay({ fm, points }: { fm: FinMonth; points: string[] }) {
  const p = fm.pay, sum = useSum();
  if (!p || !p.rows.length) return <Soft>Нет платежей-зарплат и бонусов за {monthName(fm.M)}.</Soft>;
  const pct = pc;
  const cols: RowColumn<PayR>[] = [
    { key: "p", title: "Точка", main: true, cell: (r) => <><Sw color={pointColor(points, r.p)} />{r.p}</> },
    { key: "pct", title: <H>Доля выручки</H>, align: "right", cell: (r) => <b>{pct(r.pct)}</b> },
    { key: "fot", title: <H>Зарплаты и бонусы</H>, align: "right", sub: true, cell: (r) => <><Lb>на зарплаты</Lb>{sum(r.fot)}</> },
    { key: "rev", title: "Выручка", align: "right", sub: true, cell: (r) => <><Lb>выручка</Lb>{sum(r.rev)}</> },
    { key: "per", title: <H>Выручка на продавца</H>, align: "right", sub: true, cell: (r) => r.revPer == null ? <Dim /> : <><Lb>на продавца</Lb>{sum(r.revPer)}{r.n > 0 && <small className="text-[12px] text-muted-foreground sm:block"><span className="sm:hidden"> · </span>{r.n} чел.</small>}</> },
  ];
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <RowCards<PayR> columns={cols} rows={p.rows} rowKey={(r) => r.p} cardsBelow="sm" dense />
      <p className="pz-s">Всего по сети: зарплаты и бонусы {fmt(p.total.fot)}{p.common > 0 && <> (с общими {fmt(p.common)})</>}{p.total.master !== 0 && <>, в т.ч. мастеру за работу {fmt(p.total.master)}</>} — <b>{pct(p.total.pct)}</b> выручки {fmt(p.total.rev)}.</p>
    </div>
  );
}

// ============ 66. Долги покупателей ============
type CustR = FinMonth["cust"]["top"][number];
export function BlockCust({ fm, points }: { fm: FinMonth; points: string[] }) {
  const c = fm.cust;
  if (!c.n) return <Soft>На {dLong(c.asOf)} открытых долгов покупателей нет.</Soft>;
  const cols: RowColumn<CustR>[] = [
    { key: "d", title: "Дата", main: true, cell: (r) => <>{dShort(r.date)} · <Sw color={pointColor(points, r.point)} />{r.point}</> },
    { key: "rest", title: "Остаток", align: "right", cell: (r) => fmt(r.rest) },
    { key: "pr", title: "Товар", sub: true, cell: (r) => <span className="line-clamp-2">{r.product || "—"}</span> },
  ];
  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      <Big label={`Должны покупатели на ${dShort(c.asOf)}`} v={fmt(c.sum) + " сум"} sub={`${c.n} ${pl(c.n, "долг", "долга", "долгов")} · новых в месяце ${c.newN} на ${fmt(c.newSum)}, закрыто ${c.closedN}`} />
      <b className="text-[12.5px] text-muted-foreground">Самые старые</b>
      <RowCards<CustR> columns={cols} rows={c.top} rowKey={(r) => r.date + r.point + r.product + r.rest} cardsBelow="sm" dense />
    </div>
  );
}

// ============ 67. Наши долги ============
type OurR = FinMonth["ours"]["rows"][number];
export function BlockOurs({ fm }: { fm: FinMonth }) {
  const o = fm.ours;
  if (!o.rows.length) return <Soft>Долгов в «Платежах» нет.</Soft>;
  const cols: RowColumn<OurR>[] = [
    // ячейки таблицы не переносят строки (TableCell nowrap): длинное название и подпись кредита переносим сами, иначе колонка «Осталось» уходит за край блока
    { key: "n", title: "Кому", main: true, cell: (r) => <span className="block whitespace-normal">{r.name}{r.total > 0 && <small className="block text-[12px] font-normal text-muted-foreground">{r.usd
      ? <>осталось <Nb v={r.usd.left} />{"\u00a0"}$ из <Nb v={r.usd.total} />{"\u00a0"}$ · тело снято {r.usd.n} {pl(r.usd.n, "раз", "раза", "раз")} · курс <span className="num whitespace-nowrap">{rateTxt(r.usd.rate)}</span></>
      : <>оплачено {fmtM(r.paid)} из {fmtM(r.total)}</>}</small>}</span> },
    { key: "left", title: "Осталось", align: "right", cell: (r) => r.left == null ? <span className="font-normal text-warn">сумма не задана</span> : fmt(r.left) },
  ];
  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      <Big label={`Мы должны на ${dShort(o.asOf)}`} v={fmt(o.sum) + " сум"} sub={o.noSum > 0 ? `и ещё ${o.noSum} ${pl(o.noSum, "долг", "долга", "долгов")} без суммы` : undefined} />
      <RowCards<OurR> columns={cols} rows={o.rows} rowKey={(r) => r.id} cardsBelow="sm" dense />
    </div>
  );
}

// ============ 68. Окупаемость ============
function Back({ r, points, wide = 1 }: { r: FinBackRow; points: string[]; wide?: number }) {
  const term = r.months != null ? <>{String(r.months).replace(".", ",")} <small className="text-[14px] font-semibold text-muted-foreground">мес.</small></> : r.loss ? "пока убыток" : r.few ? "мало данных" : "—";
  return (
    <div className={cn("glass-inner flex min-w-0 flex-col gap-1.5 rounded-2xl px-3.5 py-3", wide === 2 && "@min-[640px]/main:col-span-2", wide === 3 && "@min-[640px]/main:col-span-3")}>
      <b className="text-[14px]"><Sw color={pointColor(points, r.p)} />{r.p}</b>
      <span className={cn("num text-[24px] leading-tight font-bold whitespace-nowrap", r.loss && "text-minus")}>{term}</span>
      <span className="pz-s">{r.months != null ? "столько месяцев вернётся всё вложенное" : r.loss ? "окупаемость не наступает: точка в минусе" : r.few ? "нет полного месяца торговли" : "нужны вложения и прибыль"}</span>
      <div className="mt-1 flex flex-col text-[12.5px]">
        {/* карточки узкие (до трёх в ряд): суммы коротко («40 млн»), точная — при наведении */}
        <Kv k="Вложено" v={<span title={fmt(r.inv)}>{fmtM(r.inv)}</span>} />
        {r.left < r.inv && <Kv k="Не возвращено" v={<span title={fmt(r.left)}>{fmtM(r.left)}</span>} hint={r.leftMonths != null ? `≈ ${String(r.leftMonths).replace(".", ",")} мес.` : undefined} />}
        {r.avg != null && <Kv k="Прибыль в мес." v={<span title={sg(r.avg)}>{r.avg < 0 ? "−" : ""}{fmtM(Math.abs(r.avg))}</span>} cls={tone(r.avg)} hint={`среднее за ${r.n} мес., до кредита`} />}
      </div>
    </div>
  );
}
export function BlockBack({ fm, points }: { fm: FinMonth; points: string[] }) {
  const b = fm.back;
  if (!b.rows.length) return <Soft>Вложения не заведены: добавьте в «Платежах» долг учредителю точки, и здесь появится срок окупаемости.</Soft>;
  const rows = [...b.rows].sort((x, y) => (x.p === b.main ? -1 : y.p === b.main ? 1 : 0));
  // колонок столько, чтобы последний ряд не оставался с одной карточкой: 1–3 точки — в один ряд, 4 — 2 × 2, больше — по 3
  const n = rows.length, cols = n <= 3 ? n : n === 4 ? 2 : 3;
  const gc = cols === 3 ? "@min-[640px]/main:grid-cols-3" : cols === 2 ? "@min-[640px]/main:grid-cols-2" : "";
  return <div className={cn("grid min-w-0 flex-1 items-start gap-3", gc)}>{rows.map((r, i) => <Back key={r.p} r={r} points={points} wide={cols === 3 && i === n - 1 && n % 3 !== 0 ? 4 - (n % 3) : 1} />)}</div>;
}

// ============ 69. Рекомендации ============
const SEV: Record<FinRec["severity"], [string, string]> = { 3: ["Срочно", "bg-minus-soft text-minus"], 2: ["Важно", "bg-warn-soft text-warn"], 1: ["К сведению", "bg-muted text-muted-foreground"] };
export function BlockRec({ fm, points }: { fm: FinMonth; points: string[] }) {
  const l = fm.rec;
  if (!l.length) return <Soft>Нет рекомендаций: за {monthName(fm.M)} по цифрам слабых мест не видно (или для правил мало данных).</Soft>;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <ul className="min-w-0 gap-2.5 @min-[1060px]/main:columns-2">
        {l.map((x, i) => (
          <li key={x.k + x.point + i} className="glass-inner mb-2.5 flex min-w-0 break-inside-avoid flex-col gap-1 rounded-2xl px-4 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className={cn("inline-flex rounded-full px-2.5 py-0.5 text-[12px] font-semibold whitespace-nowrap", SEV[x.severity][1])}>{SEV[x.severity][0]}</span>
              <span className="text-[12.5px] text-muted-foreground">{x.point === "Сеть" ? "Сеть" : <><Sw color={pointColor(points, x.point)} />{x.point}</>}</span>
            </div>
            <b className="text-[14px] leading-snug">{x.text}</b>
            <span className="text-[12.5px] leading-snug text-foreground/75 dark:text-muted-foreground">{x.why}</span>
          </li>
        ))}
      </ul>
      <p className="pz-s">Правила по цифрам блоков «Финансов» этого месяца. Если данных для правила нет, рекомендации по нему не показываются.</p>
    </div>
  );
}
