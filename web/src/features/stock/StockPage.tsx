// «Склад»: остатки Billz и перемещения (stock-billz) + склад из файла (stock-margin).
import { useMemo, useRef, useState } from "react";
import { FileSpreadsheet, RefreshCw, Upload } from "lucide-react";
import { toast } from "sonner";
import { PageHead } from "@/components/PageHead";
import { Segments } from "@/components/Segments";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { Data } from "@/lib/types";
import { BzStock, BzTransfers, bzView, useBzRefresh, type Exp } from "../stock-billz/BzStockView";
import { StockFile } from "../stock-margin/StockFile";
import { makeCtx } from "../analytics/cost";
import { stockSheets } from "../analytics/exports";
import { saveXlsx } from "../analytics/xl";
import { dLong, fmt } from "../analytics/util";

type View = "st" | "tr" | "file";
const VIEWS = [{ key: "st", label: "Остатки Billz" }, { key: "tr", label: "Перемещения" }, { key: "file", label: "Склад из файла" }];
const LS = "kassa-web.stock.view";

export function StockPage({ d }: { d: Data }) {
  const c = useMemo(() => makeCtx(d), [d]), meta = c.stockMeta;
  const [view, setViewS] = useState<View>(() => { try { return localStorage.getItem(LS) === "file" ? "file" : bzView.get(); } catch { return "st"; } });
  const setView = (v: string) => { setViewS(v as View); try { localStorage.setItem(LS, v); } catch { /* нет хранилища */ } if (v !== "file") bzView.set(v); };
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
  const segs = <Segments aria-label="Вид" items={VIEWS} value={view} onChange={setView} />;
  // шапка общая для трёх видов; «Остатки» добавляют своё (место, дата) и держат кнопку обновления в блоке «Billz»
  const head = (extra?: React.ReactNode) => (
    <PageHead eyebrow={file ? "Saif-Optics · товары и цены покупки" : "Saif-Optics · данные Billz"} title="Склад" mid={segs}
      sub={file ? (meta ? `Загружен ${dLong(meta.date)} из «${meta.file || "файла"}»: ${fmt(c.stockItems.length)} позиций` : "Склад ещё не загружен") : "остатки, продажи и перемещения по Billz"}
      actions={<>{extra}{file && <Button variant="secondary" size="lg" onClick={() => pick.current?.()}><Upload />Загрузить файл</Button>}
        {!file && <Button variant="secondary" size="lg" disabled={busy} onClick={refresh}><RefreshCw className={cn(busy && "animate-spin")} />{busy ? "Загружаю из Billz…" : "Обновить из Billz"}</Button>}
        {excel}</>} />
  );
  return (
    <div className="solid flex flex-col gap-3.5 @min-[640px]/main:gap-4">
      {st ? <BzStock reg={reg} head={head} ctl={ctl} /> : view === "tr" ? <BzTransfers reg={reg} head={head} ctl={ctl} /> : <StockFile c={c} pick={pick} head={head} />}
    </div>
  );
}
