// «Склад»: две вкладки — остатки Billz и перемещения (stock-billz); склад из файла (stock-margin) открывается
// кнопкой «Открыть» в плитке «Файл склада» и возвращается ссылкой «← Остатки Billz».
import { useMemo, useRef, useState } from "react";
import { ArrowLeft, FileSpreadsheet, RefreshCw, Upload } from "lucide-react";
import { toast } from "sonner";
import { PageHead } from "@/components/PageHead";
import { Segments } from "@/components/Segments";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { Data } from "@/lib/types";
import { BzStock, BzTransfers, useBzRefresh, type Exp } from "../stock-billz/BzStockView";
import { StockFile } from "../stock-margin/StockFile";
import { makeCtx } from "../analytics/cost";
import { stockSheets } from "../analytics/exports";
import { saveXlsx } from "../analytics/xl";
import { dLong, fmt } from "../analytics/util";

type View = "st" | "tr" | "file";
const VIEWS = [{ key: "st", label: "Остатки Billz" }, { key: "tr", label: "Перемещения" }];
// запоминается только вкладка; «file» из прежних сессий (была третьей вкладкой) открывает «Остатки»
const LS = "kassa-web.stock.view";

export function StockPage({ d }: { d: Data }) {
  const c = useMemo(() => makeCtx(d), [d]), meta = c.stockMeta;
  const [view, setViewS] = useState<View>(() => { try { return localStorage.getItem(LS) === "tr" ? "tr" : "st"; } catch { return "st"; } });
  const setView = (v: string) => { setViewS(v as View); if (v === "file") return; try { localStorage.setItem(LS, v); } catch { /* нет хранилища */ } };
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
  const excel = <Button variant="secondary" size="lg" onClick={file ? xlsx : bzXlsx}><FileSpreadsheet />Выгрузить Excel</Button>;
  const segs = file
    ? <Button variant="ghost" size="lg" className="rounded-full text-primary" onClick={() => setView("st")}><ArrowLeft />Остатки Billz</Button>
    : <Segments aria-label="Вид" items={VIEWS} value={view} onChange={setView} />;
  // шапка общая для трёх видов; «Остатки» и «Перемещения» добавляют свои переключатели (место, дата, период)
  const head = (extra?: React.ReactNode) => (
    <PageHead eyebrow={file ? "Saif-Optics · товары и цены покупки" : "Saif-Optics · данные Billz"} title="Склад" mid={segs}
      sub={file ? (meta ? `Загружен ${dLong(meta.date)} из «${meta.file || "файла"}»: ${fmt(c.stockItems.length)} позиций` : "Склад ещё не загружен") : "остатки, продажи и перемещения по Billz"}
      actions={<>{extra}{file && <Button variant="secondary" size="lg" onClick={() => pick.current?.()}><Upload />Загрузить файл</Button>}
        {!file && <Button variant="secondary" size="lg" disabled={busy} onClick={refresh}><RefreshCw className={cn(busy && "animate-spin")} />{busy ? "Загружаю из Billz…" : "Обновить из Billz"}</Button>}
        {excel}</>} />
  );
  return (
    <div className="solid flex flex-col gap-3.5 @min-[640px]/main:gap-4">
      {st ? <BzStock reg={reg} head={head} ctl={ctl} file={{ date: meta?.date, onOpen: () => setView("file") }} />
        : view === "tr" ? <BzTransfers reg={reg} head={head} ctl={ctl} /> : <StockFile c={c} pick={pick} head={head} />}
    </div>
  );
}
