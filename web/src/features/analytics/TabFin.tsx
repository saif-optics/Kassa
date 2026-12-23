// Вкладка «Финансы» (показатели 60–70): свой переключатель месяца, не зависит от периода вверху страницы.
import { useMemo, useState, type ReactNode } from "react";
import { Segments } from "@/components/Segments";
import { Empty } from "./parts";
import type { Ctx } from "./cost";
import { FIN_ALL, finMonth, finMonths } from "./fin";
import { Piece, Puzzle } from "./Puzzle";
import { MHINT } from "./texts";
import { BlockBack, BlockBe, BlockCash, BlockCust, BlockGap, BlockOurs, BlockPay, BlockPL, BlockRec, BlockUnit } from "./FinBlocks";
import { BlockPlanFact } from "./FinPlan";
import { pfInfo } from "./planFact";
import { MONTHS, MONTHS_FULL } from "./util";

const KEY = "kassa-web.an.finM";
const readM = (ms: string[]) => { try { const v = localStorage.getItem(KEY); if (v && ms.includes(v)) return v; } catch { /* нет хранилища */ } return ms[ms.length - 1]; };
const mLabel = (m: string) => { const s = MONTHS[+m.slice(5, 7) - 1]; return s[0].toUpperCase() + s.slice(1) + " " + m.slice(2, 4); };

const NOD: [number, number, number, number] = [0, 0, 12, 1]; // прямоугольник не используется: высоту задаёт содержимое

/** колонка пазла: на телефоне и планшете на всю ширину, на компьютере span из 12; блоки в ней тянутся по высоте ряда */
const Col = ({ span, children }: { span: string; children: ReactNode }) => {
  const kids = (Array.isArray(children) ? children : [children]).filter(Boolean);
  return kids.length ? <div className={"col-span-2 flex min-w-0 flex-col gap-[var(--pg)] @min-[640px]/main:col-span-6 " + span}>{kids}</div> : null;
};

export function TabFin({ c, on }: { c: Ctx; on: (id: number) => boolean }) {
  const ms = useMemo(() => finMonths(c), [c]);
  const [M, setMS] = useState(() => readM(ms));
  const m = ms.includes(M) ? M : ms[ms.length - 1];
  const setM = (k: string) => { setMS(k); try { localStorage.setItem(KEY, k); } catch { /* нет хранилища */ } };
  const fm = useMemo(() => finMonth(c, m), [c, m]);
  const sw = <Segments aria-label="Месяц" size="sm" items={ms.map((k) => ({ key: k, label: mLabel(k) }))} value={m} onChange={setM} />;
  if (!fm) return <div className="flex flex-col gap-3">{sw}<Empty>За этот месяц данных нет.</Empty></div>;
  if (!FIN_ALL.some(on)) return <div className="flex flex-col gap-3">{sw}<Empty>Все показатели этой вкладки выключены. Включите нужные в «Показатели».</Empty></div>;
  const pts = c.points;
  // высота блока — по содержимому; в паре блоки одного ряда выравниваются по высоте (короткий растягивается)
  const P = (id: number, title: string, note: string | undefined, body: ReactNode, more?: string) => on(id) && (
    <Piece key={id} d={NOD} m={[6, 0]} f={[2, 0]} className="flex-1" stack title={title} info={more ? MHINT[id] + "\n" + more : MHINT[id]} note={note}><div className="flex min-h-0 min-w-0 flex-1 flex-col">{body}</div></Piece>
  );
  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        {sw}
        <span className="pz-s">Месяц выбирается здесь; период вверху страницы на эту вкладку не влияет.{fm.pl.hist ? " P&L — отчёт и расчёт по деньгам; остальные блоки — расчёт сайта." : ""}</span>
      </div>
      <Puzzle flow pf className="@min-[1060px]/main:auto-rows-auto!">
        <Col span="@min-[1060px]/main:col-span-12">{P(60, "P&L за месяц", fm.pl.hist ? `по отчёту за ${MONTHS_FULL[+m.slice(5, 7) - 1].toLowerCase()} ${m.slice(0, 4)} и расчёт сайта по деньгам` : fm.live ? "месяц идёт: на сегодня — факт, по прогнозу — до конца месяца" : undefined, <BlockPL fm={fm} />)}</Col>
        <Col span="@min-[1060px]/main:col-span-12">{P(70, "План-факт месяца", "сколько собирались и сколько вышло, по статьям", <BlockPlanFact c={c} M={m} />, pfInfo(!!fm.pl.hist, fm.live))}</Col>
        <Col span="@min-[1060px]/main:col-span-12">{P(69, "Рекомендации", fm.rec.length ? `${fm.rec.length} по цифрам месяца, сначала срочные` : undefined, <BlockRec fm={fm} points={pts} />)}</Col>
        <Col span="@min-[1060px]/main:col-span-12">{P(61, "Движение денег", "сколько пришло, ушло и осталось", <BlockCash fm={fm} />)}</Col>
        <Col span="@min-[1060px]/main:col-span-5">{P(62, "Экономика одного чека", undefined, <BlockUnit fm={fm} />)}</Col>
        {/* кассовый разрыв — только идущий месяц (прогноз до конца месяца); в прошлых месяцах блока нет, «Выход в ноль» занимает всю колонку */}
        <Col span="@min-[1060px]/main:col-span-7">{[P(63, "Выход в ноль по точкам", undefined, <BlockBe fm={fm} points={pts} />), fm.live && P(64, "Ближайший кассовый разрыв", undefined, <BlockGap fm={fm} />)]}</Col>
        <Col span="@min-[1060px]/main:col-span-7">{P(65, "Зарплаты в выручке", undefined, <BlockPay fm={fm} points={pts} />)}</Col>
        <Col span="@min-[1060px]/main:col-span-5">{P(66, "Долги покупателей", undefined, <BlockCust fm={fm} points={pts} />)}</Col>
        <Col span="@min-[1060px]/main:col-span-5">{P(67, "Наши долги", undefined, <BlockOurs fm={fm} />)}</Col>
        <Col span="@min-[1060px]/main:col-span-7">{P(68, "Срок окупаемости точки", undefined, <BlockBack fm={fm} points={pts} />)}</Col>
      </Puzzle>
    </div>
  );
}
