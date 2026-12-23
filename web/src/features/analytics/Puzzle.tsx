// «Пазл» Аналитики: сетка непрозрачных блоков с уголками (L-формы) и перемычками между родственными блоками.
// Геометрия и соединения — в index.css (.pz*), здесь только разметка. Ширина — по контейнеру @main:
// от 1060 — 12 колонок и ряды фиксированной высоты, 640–1059 — 6 колонок без соединений, до 640 — 2 колонки.
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { Info, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { goProps, type Dest } from "@/lib/go";
import { useCanGo } from "@/lib/access";
import { EdgeShades, useScrollShade, useScrollShadeY } from "@/components/ScrollShade";
import { hintOf } from "./parts";

/** подсказки-значки в заголовках блоков: включаются переключателем «Пояснения» */
export const HintCtx = createContext(true);
/** высота ряда пазла на компьютере, px (считает страница по высоте окна); null — по умолчанию из CSS */
export const RowHCtx = createContext<number | null>(null);

export type Tone = "n" | "b" | "c" | "g";
/** вид соединения: a — рукав снизу уже, прижат влево; b — вправо; c — рукав снизу шире верхней части, влево */
export type Join = "a-top" | "a-sleeve" | "b-top" | "b-sleeve" | "c-top" | "c-sleeve";
export interface Bridge { dir: "v" | "h"; d: string; p?: string }

/** планшетный режим (6 колонок): блок, оставшийся в ряду последним при неполном ряду, растягивается на остаток ряда.
 *  Читает ширину детей из переменной `from` (колонок из 6), пишет итог в `to`; считает по DOM, поэтому работает при любом наборе блоков */
export function useFillRow(ref: RefObject<HTMLElement | null>, from: string, to: string, phone: string, def = 3) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let busy = false;
    const fit = () => {
      if (busy) return;
      busy = true;
      const items = [...el.children].filter((c): c is HTMLElement => c instanceof HTMLElement && c.classList.contains("pz-i") && getComputedStyle(c).display !== "none");
      const free: number[] = [], last: number[] = [], span = items.map((c) => Math.max(1, Math.min(6, parseInt(getComputedStyle(c).getPropertyValue(from)) || def)));
      // плотная укладка: каждый блок — в первый ряд, где ему хватает места (как grid-auto-flow: dense)
      items.forEach((_, i) => {
        let r = free.findIndex((f) => f >= span[i]);
        if (r < 0) { r = free.length; free.push(6); last.push(-1); }
        free[r] -= span[i]; last[r] = i;
      });
      free.forEach((f, r) => { if (f > 0) span[last[r]] += f; });
      items.forEach((c, i) => { const v = String(span[i]); if (c.style.getPropertyValue(to) !== v) c.style.setProperty(to, v); });
      // телефон (2 колонки): блок, рядом с которым справа ничего нет, растягивается на весь ряд (--phone)
      items.forEach((c) => c.style.removeProperty(phone));
      if (getComputedStyle(el).gridTemplateColumns.split(" ").length === 2) {
        const R = items.map((c) => c.getBoundingClientRect()), er = el.getBoundingClientRect();
        items.forEach((c, i) => {
          const a = R[i];
          if (a.right < er.right - 4 && !R.some((b, j) => j !== i && b.left >= a.right - 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 3)) c.style.setProperty(phone, "2");
        });
      }
      busy = false;
    };
    fit();
    const opt = { childList: true, subtree: true, attributes: true, attributeFilter: ["style", "class"] };
    const mo = new MutationObserver((rs) => {
      // важны только прямые дети (появились/исчезли/сменили стиль); свои записи сюда тоже попадают, но второй проход ничего не меняет
      if (!rs.some((r) => (r.type === "childList" ? r.target === el : r.target.parentElement === el))) return;
      mo.disconnect(); fit(); mo.observe(el, opt);
    });
    mo.observe(el, opt);
    // смена ширины (поворот, размер текста) — пересчёт
    const ro = new ResizeObserver(() => { mo.disconnect(); fit(); mo.observe(el, opt); });
    ro.observe(el);
    return () => { mo.disconnect(); ro.disconnect(); };
  });
}

/** полоса плиток (.pz-strip) с той же растяжкой последнего блока ряда */
export function PzStrip({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useFillRow(ref, "--sm", "--sms", "--spf");
  return <div ref={ref} className="pz-strip">{children}</div>;
}

/** сетка вкладки: pf — на телефоне блоки идут потоком (высота по содержимому); auto — часть блоков выключена (авто-раскладка, без соединений); flow — обычный поток для вкладок без пазла; jd/jp — соединения на компьютере/телефоне */
export function Puzzle({ auto, flow, pf, jd = true, jp = true, className, children }: { auto?: boolean; flow?: boolean; pf?: boolean; jd?: boolean; jp?: boolean; className?: string; children: ReactNode }) {
  const on = !auto && !flow, rh = useContext(RowHCtx), ref = useRef<HTMLDivElement>(null);
  useFillRow(ref, "--mw", "--mws", "--pwf");
  return <div ref={ref} className={cn("pz", className)} style={rh ? ({ "--rh": rh + "px" } as CSSProperties) : undefined} data-auto={auto || flow ? "" : undefined} data-fp={flow ? "" : undefined} data-pf={pf ? "" : undefined} data-jd={on && jd ? "" : undefined} data-jp={on && jp && !pf ? "" : undefined}>{children}</div>;
}

export interface PieceProps {
  /** компьютер: колонка, ряд, ширина, высота (с нуля, в колонках и рядах) */
  d: [number, number, number, number];
  /** телефон: колонка, ряд, ширина, высота (ряд 40 px); без колонки и ряда — авто-размещение */
  p?: [number | undefined, number | undefined, number, number];
  /** компьютер уже 1500: колонка и ширина (если раскладка другая) */
  dn?: [number, number];
  /** планшет: колонок из 6 и минимальная высота */
  m?: [number, number];
  /** вкладки-потоки на телефоне: колонок из 2 и минимальная высота */
  f?: [number, number];
  tone?: Tone; join?: Join; bridge?: Bridge;
  label?: ReactNode; title?: string; note?: ReactNode; hint?: string; right?: ReactNode;
  /** пояснение сверх общего (подзаголовок блока) — показывается в подсказке значка i */
  info?: string;
  /** nh — на телефоне заметку справа не показывать (узкий блок) */
  nh?: boolean;
  /** stack — на телефоне заметка под заголовком целиком (без многоточия), заголовок во всю ширину */
  stack?: boolean;
  /** значение внизу, подпись вверху */
  spread?: boolean;
  /** вся плитка — ссылка в другой раздел (подпись «Открыть …» — в label или title) */
  to?: Dest; className?: string; children?: ReactNode;
}

export function Piece({ d, dn, p, m, f, tone = "n", join, bridge, label, title, note, hint, info, right, spread, nh, stack, to, className, children }: PieceProps) {
  const hintsOn = useContext(HintCtx), [open, setOpen] = useState(false), can = useCanGo();
  if (to && !can(to)) to = undefined; // раздел закрыт по правам — обычный блок
  const h = hintsOn ? [hintOf(hint || title || (typeof label === "string" ? label : "")), info].filter(Boolean).join("\n") : "";
  const st = {
    "--x": d[0], "--y": d[1], "--w": d[2], "--h": d[3], "--xn": dn?.[0], "--wn": dn?.[1],
    "--px": p?.[0] != null ? p[0] + 1 : undefined, "--py": p?.[1] != null ? p[1] + 1 : undefined, "--pw": p?.[2] ?? f?.[0], "--ph": p?.[3],
    "--mw": m?.[0], "--mh": m ? m[1] + "px" : undefined, "--pmh": f ? f[1] + "px" : undefined,
  } as CSSProperties;
  return (
    <section {...(to ? goProps(to, (title || (typeof label === "string" ? label : "") || "раздел").toLowerCase()) : {})} className={cn("pz-i", spread && "pz-t", f?.[1] === 0 && "pz-hug", to && "cursor-pointer outline-none transition-[translate,box-shadow] hover:-translate-y-0.5 hover:shadow-lg focus-visible:ring-2 focus-visible:ring-primary/50", className)} data-tone={tone === "n" ? undefined : tone} data-j={join} style={st}>
      <div className="pz-in">
        {(label || title || note || right) && (
          <div className={cn("flex min-w-0 items-baseline justify-between gap-3", stack && "@max-[639px]/main:flex-col @max-[639px]/main:items-start @max-[639px]/main:gap-0.5")}>
            <div className="flex min-w-0 items-center gap-1.5">
              {label ? <span className="pz-lbl">{label}</span> : title ? <h3 className="pz-h line-clamp-2">{title}</h3> : null}
              {h && <button type="button" aria-label="Что это?" aria-expanded={open} title={h} onClick={() => setOpen((x) => !x)} className="grid size-5 max-sm:-m-2.5 max-sm:size-10 shrink-0 place-items-center rounded-full text-muted-foreground opacity-70 outline-none hover:opacity-100 focus-visible:ring-2 focus-visible:ring-primary/50">{open ? <X className="size-3.5" /> : <Info className="size-3.5" />}</button>}
            </div>
            {right ?? (note ? <span className={cn("pz-s min-w-0 truncate text-right", nh && "@max-[1499px]/main:hidden", stack && "@max-[639px]/main:text-left @max-[639px]/main:whitespace-normal @max-[639px]/main:overflow-visible")}>{note}</span> : null)}
          </div>
        )}
        {children}
        {open && h && <div className="absolute inset-0 z-30 overflow-auto bg-[var(--bg)] p-4 text-[13.5px] leading-snug @min-[640px]/main:p-6"><b className="mb-1.5 block text-[15px]">{title || hint || (typeof label === "string" ? label : "")}</b><span className="whitespace-pre-line">{h}</span><button type="button" onClick={() => setOpen(false)} className="mt-3 block text-[13px] font-semibold underline">Понятно</button></div>}
      </div>
      {bridge && <span aria-hidden="true" className={cn("pz-br", bridge.dir === "v" ? "pz-brv" : "pz-brh")} style={{ "--bd": bridge.d, "--bp": bridge.p ?? bridge.d } as CSSProperties}><i /><i /><i /><i /></span>}
    </section>
  );
}

/** прокручиваемое тело блока фиксированной высоты: по краям — тени, раскладка не едет при любом числе строк */
export function Scroll({ x, xy, fit, className, children }: { x?: boolean; xy?: boolean; fit?: string; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null), sx = useScrollShade(ref), sy = useScrollShadeY(ref);
  const [hid, setHid] = useState(0), [all, setAll] = useState(false);
  // fit: строки с data-fit показываются только целиком; не влезшие скрыты, вместо них кнопка «Показать все» (лист со всем списком)
  useLayoutEffect(() => {
    const el = ref.current;
    if (!fit || !el) return;
    const run = () => {
      const rows = [...el.querySelectorAll<HTMLElement>("[data-fit]")];
      rows.forEach((r) => { r.style.display = ""; });
      if (el.scrollHeight <= el.clientHeight + 1) { setHid(0); return; }
      const top = el.getBoundingClientRect().top, room = el.clientHeight - 38;
      let n = 0;
      rows.forEach((r) => { if (r.getBoundingClientRect().bottom - top > room) { r.style.display = "none"; n++; } });
      setHid(n);
    };
    run();
    const ro = new ResizeObserver(run); ro.observe(el);
    return () => ro.disconnect();
  });
  return (
    <div className={cn("relative min-h-0 flex-1", className)}>
      <div ref={ref} data-scroll-ok={x || undefined} className={cn("pz-body h-full min-h-0", x ? "overflow-x-auto overflow-y-hidden" : xy ? "pz-ys overflow-auto" : "pz-ys overflow-y-auto overflow-x-hidden")}>{children}</div>
      <EdgeShades l={(x || xy) && sx.l} r={(x || xy) && sx.r} t={!x && sy.t} b={!x && !hid && sy.b} />
      {fit && hid > 0 && <>
        <button type="button" onClick={() => setAll(true)} className="absolute inset-x-0 bottom-0 flex h-8 items-center justify-center rounded-full text-[13px] font-semibold text-primary outline-none transition-colors hover:bg-primary/10 focus-visible:ring-2 focus-visible:ring-primary/40">Показать все · ещё {hid}</button>
        <Sheet open={all} onOpenChange={setAll}>
          <SheetContent side="right" className="gap-3 overflow-y-auto p-5 data-[side=right]:sm:max-w-xl"><SheetTitle>{fit}</SheetTitle>
            <div className="@container/main">{children}</div>
          </SheetContent>
        </Sheet>
      </>}
    </div>
  );
}

/** полоска доли */
export function Bar({ v, color = "var(--piece-blue)", h = 7, className }: { v: number; color?: string; h?: number; className?: string }) {
  return <div className={cn("overflow-hidden rounded-full bg-muted", className)} style={{ height: h }}><i className="block h-full rounded-full" style={{ width: Math.max(0, Math.min(1, v)) * 100 + "%", background: color }} /></div>;
}

/** чип роста/значения: «▲ 9%» */
export function Chip({ children, tone = "plain", title }: { children: ReactNode; tone?: "plain" | "up" | "down" | "warn" | "bad"; title?: string }) {
  const c = { plain: "bg-white/20 text-white", up: "bg-plus-soft text-plus", down: "bg-minus-soft text-minus", warn: "bg-warn-soft text-warn", bad: "bg-minus-soft text-minus" }[tone];
  return <span title={title} className={cn("num inline-flex min-h-[24px] max-w-full items-center rounded-full px-2.5 py-[2px] text-[12px] leading-[1.15] font-semibold @min-[640px]/main:min-h-[26px] @min-[640px]/main:px-[11px] @min-[640px]/main:text-[13px]", c)}>{children}</span>;
}

/** колонки по горизонтали: помещаются только целые (не уже min px), остальные — прокруткой с «примагничиванием» */
export function FitCols({ count, min, gap, wrap, className, children }: { count: number; min: number; gap: number; wrap?: string; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null), [n, setN] = useState(Math.max(1, count));
  useEffect(() => {
    const el = ref.current?.parentElement;
    if (!el) return;
    const upd = () => setN(Math.max(1, Math.min(count, Math.floor((el.clientWidth + gap) / (min + gap)))));
    upd();
    const ro = new ResizeObserver(upd); ro.observe(el);
    return () => ro.disconnect();
  }, [count, min, gap]);
  return (
    <Scroll x className={wrap}>
      <div ref={ref} className={cn("grid h-full grid-flow-col snap-x snap-mandatory", className)} style={{ gap, gridAutoColumns: `calc((100% - ${(n - 1) * gap}px) / ${n})` }}>{children}</div>
    </Scroll>
  );
}
