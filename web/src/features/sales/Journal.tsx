// «Журнал продаж по дням»: полоса дня (стрелки, дата, итог крупно, выгрузка) и плитки точек — итог точки, деньги по способам оплаты,
// чеки карточками. Плитки уложены колонками по высоте (без пустот под короткими), чек раскрывается по нажатию — внутри позиции
// с правкой и удалением. Длинный список чеков листается ступенями («Ещё N» добавляет порцию, в конце — «Свернуть»).
import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, FileSpreadsheet, FileText, Pencil, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/Card";
import { pickCols, fillLayout } from "@/lib/fillgrid";
import { cn } from "@/lib/utils";
import { PAYCOL, PAYS, PAYSHORT, WD, discOf, fmt, journalOf, payOf, plural, pointColor, wdIdx, type Ctx, type Filter, type SaleX } from "./logic";
import { useWidth } from "./useWidth";

type J = ReturnType<typeof journalOf>;
type Col = J["cols"][number];
type G = Col["groups"][number];
/** что из денег точки показывать в плитке: Б/Ч → в кассу (cash) и расходы дня (exp); без money — всё */
export type JournalMoney = (pt: string) => { cash: boolean; exp: boolean };
interface JProps {
  c: Ctx; F: Filter; list: SaleX[]; jDay: string; setJDay: (d: string) => void; editingId: string | null; onEdit: (s: SaleX) => void; onDelete: (id: string) => void;
  onCsv: () => void; onXlsx: () => void; msg: { t: string; bad?: boolean } | null; canEdit?: (s: SaleX) => boolean; money?: JournalMoney; i?: number;
}

const MON = ["янв", "фев", "мар", "апр", "мая", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];
const dayLabel = (d: string) => `${WD[wdIdx(d)]} ${+d.slice(8, 10)} ${MON[+d.slice(5, 7) - 1]}`;
const remPx = () => (typeof document === "undefined" ? 16 : parseFloat(getComputedStyle(document.documentElement).fontSize) || 16);
const sumOf = (g: G) => g.items.reduce((x, s) => x + (+s.sum || 0), 0);
/** способы оплаты чека (по всем позициям) */
const paysOf = (g: G) => { const o: Record<string, number> = {}; g.items.forEach((s) => Object.entries(payOf(s)).forEach(([k, v]) => { if (v) o[k] = (o[k] || 0) + v; })); return PAYS.filter((p) => o[p]).concat(Object.keys(o).filter((k) => !PAYS.includes(k))); };
/** позиции одной строкой: «Оправа 5801 + Линзы Seiko 1.67 + 1» */
const itemsLine = (g: G) => { const n = g.items.map((s) => s.product || s.cat || "—"); return n.slice(0, 2).join(" + ") + (n.length > 2 ? ` + ${n.length - 2}` : ""); };
const ckKey = (pt: string, g: G, j: number) => `${pt}|${g.c || g.items[0].id}|${j}`;

// ===================== укладка плиток =====================
// Размеры плитки в px (замерены на демо, размер текста «m»): поля и рамка 40, шапка 81 (+21,5 за каждую лишнюю строку денег),
// чек 55,5 + зазор 6, кнопка «Ещё» с отступом 46, зазор между плитками 12. «Строка» — половина чека с зазором (≈31 px).
const SHOW = 6, TILE_MIN = 21, SUB_MIN = 17, GAP = 12, PAD = 28;
const T_BASE = 40, T_HEAD = 81.2, T_MONEY = 21.5, T_CHECK = 61.5, T_BTN = 46, ROW = T_CHECK / 2, VOID_MAX = 2.5 * ROW;
// раскрытый чек под карточкой: зазор, рамка, поля и шапка 52 px, позиция 36 px (+19,5 за вторую строку — количество, скидка, долг)
const T_OPEN = 52, T_ITEM = 36, T_ITEM2 = 19.5;
const openH = (g: G) => T_OPEN + g.items.reduce((a, s) => a + T_ITEM + ((s.qty || 0) > 1 || discOf(s) || s.debt ? T_ITEM2 : 0), 0);
/** колонок чеков внутри плитки шириной w (px): чек не уже 17rem, не больше трёх */
const subCols = (w: number, rem: number) => Math.max(1, Math.min(3, Math.floor((w - PAD + 6) / (SUB_MIN * rem + 6))));
/** сколько чеков показано: порция SHOW×колонки на каждую ступень; «Ещё 1» не бывает — последний чек показывается сразу */
const shownOf = (n: number, lim: number, step: number) => { const cnt = lim * (step + 1); return n <= cnt + 1 ? n : cnt; };
/** подписи строки денег точки (как в PointMoney) — для оценки, сколько строк она займёт */
function moneyItems(col: Col, money?: JournalMoney) {
  const mo = money ? money(col.pt) : { cash: true, exp: true }, out: string[] = [];
  PAYS.filter((p) => col.pay[p]).forEach((p) => out.push((PAYSHORT[p] || p) + fmt(col.pay[p])));
  if (mo.exp && col.ex) out.push("Расходы−" + fmt(col.ex));
  if (mo.cash && (col.ex || col.pay["Наличные"])) out.push("Б/Ч → кассу" + fmt((col.pay["Наличные"] || 0) - col.ex));
  return out;
}
/** строк денег при ширине iw: подписи переносятся целиком (символ ≈ 7,2 px, промежуток 14 px) */
function moneyLines(items: string[], iw: number) {
  let lines = 1, x = 0;
  items.forEach((t) => { const wd = t.length * 7.2 + 6; if (x && x + 14 + wd > iw) { lines++; x = wd; } else x += (x ? 14 : 0) + wd; });
  return lines;
}
/** оценка высоты плитки (px): sub — колонок чеков, step — ступень «Ещё», fill — чеков сверх порции, iw — ширина внутри плитки */
function tileH(col: Col, sub: number, step: number, fill: number, iw: number, money?: JournalMoney) {
  const n = col.groups.length, sh = Math.min(n, shownOf(n, SHOW * sub, step) + fill);
  return T_BASE + T_HEAD + T_MONEY * (moneyLines(moneyItems(col, money), iw) - 1) + Math.ceil(sh / sub) * T_CHECK - 6 + (sh < n || step > 0 ? T_BTN : 0);
}
/** плитки по порядку ровно в n колонок так, чтобы самая высокая колонка была как можно ниже (линейное разбиение, DP) */
function splitCols<T>(gs: T[], n: number, h: (g: T) => number): T[][] {
  const m = gs.length; n = Math.max(1, Math.min(n, m));
  const pre = [0]; gs.forEach((g) => pre.push(pre[pre.length - 1] + h(g) + GAP));
  const dp = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(Infinity)), cut = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  dp[0][0] = 0;
  for (let j = 1; j <= n; j++) for (let i = j; i <= m; i++) for (let p = j - 1; p < i; p++) {
    const v = Math.max(dp[j - 1][p], pre[i] - pre[p]);
    if (v < dp[j][i] - 1e-9) { dp[j][i] = v; cut[j][i] = p; }
  }
  const out: T[][] = []; let i = m;
  for (let j = n; j >= 1; j--) { const p = cut[j][i]; out.unshift(gs.slice(p, i)); i = p; }
  return out;
}
/** колонки плиток. Для каждого k (плитка не уже 21rem, не больше четырёх и числа точек) — DP-разбиение; в колонке ниже самой высокой
 *  плитки (с последней) получают меньше колонок чеков (вплоть до одной), пока колонка не выше общей, затем показываются их скрытые чеки,
 *  пока есть место. Берётся наибольшее k, при котором пустота в каждой колонке ≤ 2,5 строки (её добирают растянутые чеки последней
 *  плитки); нет такого — k с наименьшей суммарной пустотой. После выбора k остаток колонки заполняется содержимым: чеки плиток с одной
 *  колонкой чеков показываются раскрытыми с первого (auto — номера), пока по оценке помещаются; чек, который не влезает, пропускается,
 *  а последний может вылезти за остаток меньше, чем на половину своей высоты раскрытия (перебор добирают растянутые чеки соседних колонок);
 *  что осталось — растяжение чеков */
type Lay = { cols: Col[][]; subs: Record<string, number>; fill: Record<string, number>; auto: Record<string, number[]> };
function layTiles(full: Col[], w: number, rem: number, step: (pt: string) => number, money?: JournalMoney): Lay {
  const fit = Math.max(1, Math.min(4, full.length, Math.floor((w + GAP) / (TILE_MIN * rem + GAP))));
  const plan = (k: number): Lay & { voids: number[] } => {
    const cw = (w - GAP * (k - 1)) / k, iw = cw - PAD, sub = w ? subCols(cw, rem) : 1, fill: Record<string, number> = {}, subs: Record<string, number> = {};
    full.forEach((c) => (subs[c.pt] = sub));
    const h = (c: Col) => tileH(c, subs[c.pt], step(c.pt), fill[c.pt] || 0, iw, money);
    const colH = (cc: Col[]) => cc.reduce((a, c) => a + h(c), 0) + GAP * (cc.length - 1);
    const cols = k === 1 ? [full] : splitCols(full, k, h);
    const mx = Math.max(...cols.map(colH));
    cols.forEach((cc) => {
      [...cc].reverse().forEach((c) => { while (subs[c.pt] > 1) { subs[c.pt]--; if (colH(cc) > mx) { subs[c.pt]++; break; } } });
      [...cc].reverse().forEach((c) => {
        const s = subs[c.pt], d = mx - colH(cc), n = c.groups.length, hidden = n - shownOf(n, SHOW * s, step(c.pt));
        if (hidden <= 0 || d < T_CHECK) return;
        let add = Math.min(hidden, Math.floor(d / T_CHECK) * s); if (hidden - add <= 1) add = hidden;
        fill[c.pt] = add;
      });
    });
    const hs = cols.map(colH), top = Math.max(...hs), auto: Record<string, number[]> = {};
    // раскрытие с первого чека — в выбор k не входит (иначе широкие раскладки «добирали» бы дыры раскрытием)
    cols.forEach((cc, i) => {
      let d = top - hs[i];
      for (const c of cc) {
        if (subs[c.pt] !== 1) continue;
        const n = c.groups.length, sh = c.groups.slice(0, Math.min(n, shownOf(n, SHOW, step(c.pt)) + (fill[c.pt] || 0)));
        const js: number[] = [];
        for (let j = 0; j < sh.length && d > 0; j++) { const o = openH(sh[j]); if (o < 2 * d) { js.push(j); d -= o; } }
        if (js.length) auto[c.pt] = js;
        if (d <= 0) break;
      }
    });
    return { cols, subs, fill, auto, voids: hs.map((x) => top - x) };
  };
  if (fit < 2) return plan(1);
  let best: Lay | null = null, bs = Infinity;
  for (let k = fit; k >= 2; k--) {
    const L = plan(k), st = L.voids.reduce((a, x) => a + x, 0);
    if (L.voids.every((x) => x <= VOID_MAX)) return L;
    if (st < bs) { bs = st; best = L; }
  }
  return best!;
}

function PayChip({ k, title }: { k: string; title?: string }) {
  const c = PAYCOL[k] || "var(--muted-foreground)";
  return <span title={title || k} className="inline-flex h-[22px] shrink-0 items-center rounded-md px-1.5 text-[13px] font-semibold" style={{ color: c, background: `color-mix(in oklab, ${c} 16%, transparent)` }}>{PAYSHORT[k] || k}</span>;
}

/** полоса дня: стрелки, дата, итог крупно, выгрузка */
function DayBar({ J, setJDay, onCsv, onXlsx, msg, list, className }: { J: J; setJDay: (d: string) => void; onCsv: () => void; onXlsx: () => void; msg: JProps["msg"]; list: SaleX[]; className?: string }) {
  const n = J.dayList.length, ch = J.cols.reduce((a, c) => a + c.groups.length, 0);
  const exp = `Выгрузка берёт все записи за период фильтра (${list.length} ${plural(list.length, "позиция", "позиции", "позиций")})`;
  return (
    <div className={cn("glass-inner flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2.5 rounded-2xl px-3.5 py-3", className)}>
      <div className="flex items-center gap-1.5">
        <Button type="button" variant="secondary" size="icon" aria-label="Предыдущий день" disabled={!J.prev} onClick={() => setJDay(J.prev)}><ChevronLeft /></Button>
        <Input type="date" aria-label="День журнала" value={J.day} onChange={(e) => e.target.value && setJDay(e.target.value)} className="num w-[9.5rem]" />
        <Button type="button" variant="secondary" size="icon" aria-label="Следующий день" disabled={!J.next} onClick={() => setJDay(J.next)}><ChevronRight /></Button>
      </div>
      <div className="flex min-w-0 flex-col">
        <span className="text-[13px] leading-tight text-muted-foreground">{dayLabel(J.day)} · {ch} {plural(ch, "чек", "чека", "чеков")} · {n} {plural(n, "позиция", "позиции", "позиций")}</span>
        <b className="num text-[36px] leading-[1.05] font-bold tracking-tight">{fmt(J.tot)}</b>
      </div>
      <div className="ml-auto flex items-center gap-2 max-sm:ml-0 max-sm:w-full max-sm:[&>button]:flex-1">
        <Button type="button" variant="secondary" title={exp} onClick={onCsv} className="max-sm:h-11"><FileText />CSV</Button>
        <Button type="button" variant="secondary" title={exp} onClick={onXlsx} className="max-sm:h-11"><FileSpreadsheet />Excel</Button>
      </div>
      {msg?.t && <p role="status" className={cn("basis-full text-[13px]", msg.bad ? "text-minus" : "text-plus")}>{msg.t}</p>}
    </div>
  );
}

/** позиция чека с карандашом и корзиной (удаление — вторым нажатием за 3 с) */
function ItemLine({ s, editingId, onEdit, onDelete, can }: { s: SaleX; editingId: string | null; onEdit: (s: SaleX) => void; onDelete: (id: string) => void; can: boolean }) {
  const [ask, setAsk] = useState(false), d = discOf(s), p = payOf(s), timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []); // таймер «удалить?» не переживает строку
  const del = () => { if (!ask) { setAsk(true); clearTimeout(timer.current); timer.current = setTimeout(() => setAsk(false), 3000); return; } onDelete(s.id); };
  return (
    <div className={cn("flex min-w-0 items-center gap-2 rounded-lg px-2 py-1.5", s.id === editingId && "bg-accent")}>
      <span className="min-w-0 flex-1 text-[13.5px] leading-snug">
        <span className="block truncate">{s.product || s.cat}{s.sku ? <small className="ml-1.5 text-[12px] text-muted-foreground" title="Код с бирки">{s.sku}</small> : null}</span>
        {((s.qty || 0) > 1 || d || s.debt) ? <span className="block truncate text-[13px] text-muted-foreground">
          {[(s.qty || 0) > 1 ? `${s.qty} × ${fmt(s.price || 0)}` : "", d ? `скидка ${fmt(d)}` : ""].filter(Boolean).join(" · ")}
          {s.debt ? <span className="font-semibold text-minus">{(s.qty || 0) > 1 || d ? " · " : ""}долг {fmt(s.debt)}</span> : null}</span> : null}
      </span>
      <span className="flex shrink-0 gap-1">{Object.keys(p).filter((k) => p[k]).map((k) => <PayChip key={k} k={k} title={`${k}: ${fmt(p[k])}`} />)}</span>
      <b className="num shrink-0 text-[14px]">{fmt(s.sum)}</b>
      {can && <span className="flex shrink-0">
        <Button type="button" variant="ghost" size="icon-xs" data-se={s.id} aria-label="Изменить" title="Изменить" onClick={() => onEdit(s)}><Pencil /></Button>
        <Button type="button" variant="ghost" size="icon-xs" data-sd={s.id} aria-label="Удалить" title="Удалить" onClick={del} className={cn(ask && "bg-minus-soft px-1 text-minus")}>{ask ? <span className="text-[13px] font-semibold">удалить?</span> : <Trash2 />}</Button></span>}
    </div>
  );
}

/** раскрытый чек: позиции с правкой */
function CheckOpen({ g, onClose, p }: { g: G; onClose: () => void; p: JProps }) {
  const can = p.canEdit || (() => true);
  return (
    <div className="flex min-w-0 flex-col rounded-xl border border-border bg-background/55 p-1.5 dark:bg-white/[0.03]">
      <div className="flex items-center gap-2 px-2 pt-0.5 pb-1 text-[13px] text-muted-foreground">
        <span className="font-semibold text-foreground">{g.c ? "Чек №" + g.c : "Без чека"}</span><span>{g.items.length} {plural(g.items.length, "позиция", "позиции", "позиций")}</span>
        <button type="button" onClick={onClose} aria-label="Свернуть чек" className="ml-auto grid size-7 place-items-center rounded-md hover:bg-accent"><X className="size-4" /></button>
      </div>
      {g.items.map((s) => <ItemLine key={s.id} s={s} can={can(s)} editingId={p.editingId} onEdit={p.onEdit} onDelete={p.onDelete} />)}
    </div>
  );
}

/** деньги точки одной строкой: способы оплаты, расходы дня, Б/Ч */
function PointMoney({ col, money, className }: { col: Col; money?: JournalMoney; className?: string }) {
  const mo = money ? money(col.pt) : { cash: true, exp: true }, cash = (col.pay["Наличные"] || 0) - col.ex;
  return (
    <span className={cn("flex min-w-0 flex-wrap gap-x-3.5 gap-y-0.5 text-[13px]", className)}>
      {PAYS.filter((p) => col.pay[p]).map((p) => <span key={p} className="flex gap-1.5"><span className="text-muted-foreground">{PAYSHORT[p] || p}</span><span className="num">{fmt(col.pay[p])}</span></span>)}
      {mo.exp && col.ex ? <span className="flex gap-1.5"><span className="text-muted-foreground">Расходы</span><span className="num text-minus">−{fmt(col.ex)}</span></span> : null}
      {mo.cash && (col.ex || col.pay["Наличные"]) ? <span className="flex gap-1.5"><span className="text-muted-foreground">Б/Ч {col.kassa ? "→ кассу" : "на точке"}</span><b className="num">{fmt(cash)}</b></span> : null}
    </span>
  );
}

/** плитка точки: итог, деньги, чеки (в sub колонок); step — сколько порций «Ещё» раскрыто, fill — сколько чеков показать сверх порции */
/** open/setOpen — раскрыт ли чек (ключ, номер); хранится в Journal, чтобы не теряться при переносе плитки в другую колонку;
 *  picked — раскрыт нажатием (подсвечивается; раскрытый раскладкой выглядит обычной строкой) */
function PointTile({ col, p, sub, step, fill, setStep, open, setOpen, picked }: { col: Col; p: JProps; sub: number; step: number; fill: number; setStep: (n: number) => void; open: (key: string, j: number) => boolean; setOpen: (key: string, v: boolean) => void; picked: (key: string) => boolean }) {
  const color = pointColor(col.pt, p.c.settings.points), n = col.groups.length;
  const lim = SHOW * sub, cnt = Math.min(n, shownOf(n, lim, step) + fill), shown = col.groups.slice(0, cnt), rest = n - cnt, add = rest <= lim + 1 ? rest : lim;
  const kk = pickCols(shown.length, Infinity, 0, 0, sub), L = fillLayout(shown.length, kk);
  const btn = "flex h-9 items-center justify-center gap-1.5 rounded-full px-3 text-[13px] font-semibold text-primary outline-none hover:bg-primary/10 focus-visible:ring-2 focus-visible:ring-primary/40";
  return (
    // flex-grow = число рядов чеков: лишняя высота колонки делится между всеми плитками колонки поровну на ряд чеков
    <div style={{ boxShadow: `inset 0 3px 0 ${color}`, flexGrow: Math.ceil(shown.length / kk) || 1 }} className="glass-inner flex min-w-0 flex-col gap-2.5 overflow-hidden rounded-2xl p-3.5">
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="flex items-center gap-2 text-[15px] font-bold"><i aria-hidden="true" className="size-2.5 rounded-full" style={{ background: color }} />{col.pt}
          <span className="ml-auto text-[13px] font-normal text-muted-foreground">{n} {plural(n, "чек", "чека", "чеков")} · {col.items.length} поз.</span></span>
        <b className="num text-[32px] leading-[1.1] font-bold tracking-tight">{fmt(col.sum)}</b>
        <PointMoney col={col} money={p.money} />
      </div>
      <div className="grid min-w-0 flex-1 gap-1.5" style={L.style}>
        {shown.map((g, j) => {
          const key = ckKey(col.pt, g, j), o = open(key, j);
          return (
            <div key={key} className="flex min-w-0 flex-col gap-1" style={o ? { gridColumn: "1 / -1" } : L.span(j)}>
              <button type="button" aria-expanded={o} onClick={() => setOpen(key, !o)}
                className={cn("flex w-full min-w-0 flex-1 flex-col justify-center gap-0.5 rounded-xl bg-muted/45 px-2.5 py-1.5 text-left outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-primary/40", o && picked(key) && "bg-accent ring-2 ring-primary/35")}>
                <span className="flex w-full min-w-0 items-center gap-2">
                  <span className="num shrink-0 text-[13px] font-semibold text-muted-foreground">{g.c ? "№" + g.c : "б/н"}</span>
                  <span className="flex min-w-0 gap-1 overflow-hidden">{paysOf(g).map((x) => <PayChip key={x} k={x} />)}</span>
                  <b className="num ml-auto shrink-0 text-[15px] leading-tight">{fmt(sumOf(g))}</b>
                </span>
                <span className="w-full truncate text-[13px] text-muted-foreground">{itemsLine(g)}</span>
              </button>
              {o && <CheckOpen g={g} p={p} onClose={() => setOpen(key, false)} />}
            </div>);
        })}
      </div>
      {(rest > 0 || step > 0) && <div className="mt-auto flex flex-wrap justify-center gap-1">
        {rest > 0 && <button type="button" onClick={() => setStep(step + 1)} className={btn}>Ещё {add} {plural(add, "чек", "чека", "чеков")}{rest > add && <span className="font-normal text-muted-foreground">из {rest}</span>}<ChevronDown className="size-4" /></button>}
        {step > 0 && <button type="button" onClick={() => setStep(0)} className={btn}>Свернуть<ChevronUp className="size-4" /></button>}
      </div>}
    </div>
  );
}

export function Journal(p: JProps) {
  const J = journalOf(p.c, p.F, p.list, p.jDay), [ref, w] = useWidth<HTMLDivElement>();
  // ступени «Ещё» по точкам — на день; другой день начинается свёрнутым
  const [steps, setSteps] = useState<{ day: string; m: Record<string, number> }>({ day: "", m: {} });
  const step = (pt: string) => (steps.day === J.day ? steps.m[pt] || 0 : 0);
  const setStep = (pt: string, n: number) => setSteps((s) => ({ day: J.day, m: { ...(s.day === J.day ? s.m : {}), [pt]: n } }));
  // раскрытые чеки — нажатия пользователя по ключу чека, на день; поверх них — раскрытие раскладкой (первые lay.auto чеков плитки)
  const [opens, setOpens] = useState<{ day: string; m: Record<string, boolean> }>({ day: "", m: {} });
  const setOpen = (k: string, v: boolean) => setOpens((s) => ({ day: J.day, m: { ...(s.day === J.day ? s.m : {}), [k]: v } }));
  const full = J.cols.filter((c) => c.items.length), empty = J.cols.filter((c) => !c.items.length);
  const lay = full.length ? layTiles(full, w, remPx(), step, p.money) : { cols: [], subs: {}, fill: {}, auto: {} } as Lay;
  const openOf = (pt: string) => (k: string, j: number) => (opens.day === J.day ? opens.m[k] : undefined) ?? !!lay.auto[pt]?.includes(j);
  return (
    <Card title="Журнал продаж по дням" i={p.i}>
      {/* полоса дня и пустые точки — маленькими плитками в той же строке */}
      <div className="flex min-w-0 flex-wrap items-stretch gap-3">
        <DayBar J={J} setJDay={p.setJDay} onCsv={p.onCsv} onXlsx={p.onXlsx} msg={p.msg} list={p.list} className="min-w-[min(100%,34rem)] flex-[3_1_34rem]" />
        {J.dayList.length > 0 && empty.map((col) => (
          <div key={col.pt} style={{ boxShadow: `inset 0 3px 0 ${pointColor(col.pt, p.c.settings.points)}` }} className="glass-inner flex min-w-[9.5rem] flex-[1_1_9.5rem] flex-col justify-center gap-0.5 rounded-2xl px-3.5 py-3">
            <span className="flex items-center gap-2 text-[15px] font-bold"><i aria-hidden="true" className="size-2.5 rounded-full" style={{ background: pointColor(col.pt, p.c.settings.points) }} />{col.pt}</span>
            <span className="text-[13.5px] text-muted-foreground">продаж нет</span>
          </div>))}
      </div>
      {/* колонки плиток: плитки колонки тянутся до общего низа пропорционально числу рядов чеков — низы колонок ровные */}
      <div ref={ref} className={cn("grid min-w-0 items-stretch gap-3", !full.length && "hidden")} style={{ gridTemplateColumns: `repeat(${Math.max(1, lay.cols.length)}, minmax(0, 1fr))` }}>
        {lay.cols.map((cc, k) => (
          <div key={k} className="flex min-w-0 flex-col gap-3">
            {cc.map((col) => <PointTile key={col.pt} col={col} p={p} sub={lay.subs[col.pt] || 1} step={step(col.pt)} fill={lay.fill[col.pt] || 0} setStep={(n) => setStep(col.pt, n)} open={openOf(col.pt)} setOpen={setOpen} picked={(k) => opens.day === J.day && opens.m[k] === true} />)}
          </div>))}
      </div>
      {!J.dayList.length && <p className="py-4 text-center text-[13.5px] text-muted-foreground">В этот день продаж нет. Выберите другой день.</p>}
    </Card>
  );
}
