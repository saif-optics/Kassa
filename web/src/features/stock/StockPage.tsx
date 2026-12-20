// «Склад»: две вкладки — остатки Billz и перемещения (stock-billz); склад из файла (stock-margin) открывается
// кнопкой «Открыть» в плитке «Файл склада» и возвращается ссылкой «← Остатки Billz».
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, FileSpreadsheet, RefreshCw, Upload } from "lucide-react";
import { toast } from "sonner";
import { PageHead } from "@/components/PageHead";
import { Segments } from "@/components/Segments";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { Data } from "@/lib/types";
import { BzStock, BzTransfers, useBzRefresh, type Exp } from "../stock-billz/BzStockView";
import { StockFile } from "../stock-margin/StockFile";
import { PlacesSummaryBlock, PlacesSkeleton } from "../stock-margin/PlacesSummary";
import { placeSummary, placesOf, type PlacesSummary } from "../stock-margin/logic";
import { demoSummary, stockDemo } from "../stock-margin/placesDemo";
import { PLACES } from "../stock-billz/logic";
import { makeCtx } from "../analytics/cost";
import { stockSheets } from "../analytics/exports";
import { saveXlsx } from "../analytics/xl";
import { dLong, fmt, today } from "../analytics/util";

type View = "st" | "tr" | "file";
const VIEWS = [{ key: "st", label: "Остатки Billz" }, { key: "tr", label: "Перемещения" }];
// запоминается только вкладка; «file» из прежних сессий (была третьей вкладкой) открывает «Остатки»
const LS = "kassa-web.stock.view";

export function StockPage({ d }: { d: Data }) {
  const c = useMemo(() => makeCtx(d), [d]), meta = c.stockMeta;
  const [view, setViewS] = useState<View>(() => { try { return localStorage.getItem(LS) === "tr" ? "tr" : "st"; } catch { return "st"; } });
  const setView = (v: string) => { setViewS(v as View); if (v === "file") return; try { localStorage.setItem(LS, v); } catch { /* нет хранилища */ } };
  const [place0, setPlace0] = useState("all"); // место, выбранное в сводке: «Файл склада» открывается на нём
  const has = !!meta && c.stockItems.length > 0, need = has && view !== "tr";
  // сводка считается после первой отрисовки (расчёт склада тяжёлый — 1–3 с на больших данных), пока — заглушка той же высоты; прежнее значение при пересчёте остаётся
  const [sum, setSum] = useState<PlacesSummary | null | undefined>(undefined);
  useEffect(() => {
    if (!need || stockDemo) return;
    let t = 0; const r = requestAnimationFrame(() => { t = window.setTimeout(() => setSum(placeSummary(c, today())), 0); });
    return () => { cancelAnimationFrame(r); clearTimeout(t); };
  }, [c, need]);
  const shown = stockDemo ? (stockDemo === "wait" ? undefined : demoSummary(+stockDemo || 4, today())) : sum;
  const reg = useRef<Exp>(null), pick = useRef<(() => void) | null>(null); // выгрузка открытого вида Billz и выбор файла склада
  const ctl = useBzRefresh(d), { busy, refresh } = ctl;
  const xlsx = async () => {
    try {
      const sh = stockSheets(c); if (!sh) { toast.error("Склад ещё не загружен."); return; }
      await saveXlsx(sh, "sklad_" + (meta?.date || "") + ".xlsx"); toast.success("Файл скачан");
    } catch (e) { toast.error("Не удалось выгрузить: " + String(e)); }
  };
  const bzXlsx = () => (reg.current ? reg.current() : Promise.reject(new Error("нечего выгружать"))).then(() => toast.success("Файл скачан")).catch((e) => toast.error("Не удалось выгрузить: " + String(e)));
  const file = view === "file", st = view === "st";
  const placeList = useMemo(() => { const p = placesOf(c.stockItems); return st ? [...PLACES, ...p.filter((x) => !PLACES.includes(x))] : p; }, [c, st]);
  const excel = <Button variant="secondary" size="lg" onClick={file ? xlsx : bzXlsx}><FileSpreadsheet />Выгрузить Excel</Button>;
  const segs = file
    ? <Button variant="ghost" size="lg" className="rounded-full text-primary" onClick={() => setView("st")}><ArrowLeft />Остатки Billz</Button>
    : <Segments aria-label="Вид" items={VIEWS} value={view} onChange={setView} />;
  // шапка общая для трёх видов; «Остатки» и «Перемещения» добавляют свои переключатели (место, дата, период)
  const head = (extra?: React.ReactNode) => (
    <>
    <PageHead eyebrow={file ? "Saif-Optics · товары и цены покупки" : "Saif-Optics · данные Billz"} title="Склад" mid={segs}
      sub={file ? (meta ? `Загружен ${dLong(meta.date)} из «${meta.file || "файла"}»: ${fmt(c.stockItems.length)} позиций` : "Склад ещё не загружен") : "остатки, продажи и перемещения по Billz"}
      actions={<>{extra}{file && <Button variant="secondary" size="lg" onClick={() => pick.current?.()}><Upload />Загрузить файл</Button>}
        {!file && <Button variant="secondary" size="lg" disabled={busy} onClick={refresh}><RefreshCw className={cn(busy && "animate-spin")} />{busy ? "Загружаю из Billz…" : "Обновить из Billz"}</Button>}
        {excel}</>} />
    {(need || stockDemo) && (shown === undefined ? <PlacesSkeleton /> : shown && shown.rows.length > 0 && <PlacesSummaryBlock s={shown} places={placeList} billz={st ? PLACES : undefined} onOpen={st ? (p) => { setPlace0(p); setView("file"); } : undefined} />)}
    </>
  );
  return (
    <div className="solid flex flex-col gap-3.5 @min-[640px]/main:gap-4">
      {st ? <BzStock reg={reg} head={head} ctl={ctl} file={{ date: meta?.date, onOpen: () => { setPlace0("all"); setView("file"); } }} />
        : view === "tr" ? <BzTransfers reg={reg} head={head} ctl={ctl} /> : <StockFile c={c} pick={pick} head={head} place0={place0} />}
    </div>
  );
}
