// Новая версия Кассы: вход, оболочка (панель разделов, верхняя строка, тема) и раздел «Платежи».
// Остальные разделы пока открываются на рабочем сайте — переносим по одному.
import { Suspense, useEffect, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { QueryClient, QueryClientProvider, useIsFetching, useQuery } from "@tanstack/react-query";
import { motion } from "motion/react";
import { Check, ChevronsLeft, ChevronsRight, LogOut, MoreHorizontal, Moon, RotateCcw, Sun, type LucideIcon } from "lucide-react";
import { Toaster } from "sonner";
import { TooltipProvider, Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Brand } from "@/components/Logo";
import { FlowPill } from "@/components/FlowPill";
import { NoSection } from "@/components/NoSection";
import { fade, rise, useReducedMotion } from "@/lib/motion";
import { go as goTo, fixHash, hashTab } from "@/lib/go";
import { NAV } from "@/lib/nav";
import { cn } from "@/lib/utils";
import { getSession, isDemo, onAuth, signOut } from "@/lib/source";
import { AccessProvider, canTab, loadAccess, ROLE_LABEL, useAccess } from "@/lib/access";
import { useData } from "@/lib/useData";
import { Splash } from "@/components/Splash";
import { useIsPhone } from "@/lib/useMedia";
import { Section, SectionBoundary, SectionSkeleton, prefetch, prefetchIdle } from "@/lib/sections";
// экран входа — в основной части: без него вышедший пользователь не войдёт, и он не должен зависеть от догрузки отдельного файла
import { Login } from "@/components/Login";
import { Bell } from "@/components/Bell";
import { useChatBadge, useChatMentions } from "@/features/chat/unread";

// витрина общих компонентов — только в демо-режиме: ?demo#kit
const KIT = () => isDemo && location.hash === "#kit";

// часть текущего раздела просим сразу при загрузке сайта — параллельно со входом и данными
{
  // только если вход уже был (сессия в хранилище) или демо: экрану входа часть раздела не нужна
  let had = isDemo; try { had ||= Object.keys(localStorage).some((k) => k === "kassa-web-auth" || /^sb-.+-auth-token$/.test(k)); } catch { /* нет хранилища */ }
  const h = hashTab() || "home"; if (had && h !== "kit") void prefetch(h);
}

const qc = new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1 } } });

// нижнее меню телефона: первые четыре раздела, остальные — в «Ещё» (если разделов не больше пяти — все в панели)

function useTheme() {
  const sys = () => matchMedia("(prefers-color-scheme: dark)").matches;
  const [dark, setDark] = useState(() => { try { const v = localStorage.getItem("kassa-web.theme") || localStorage.getItem("kassaTheme"); return v ? v === "dark" : sys(); } catch { return sys(); } });
  useEffect(() => { document.documentElement.classList.toggle("dark", dark); }, [dark]);
  return { dark, toggle: () => setDark((x) => { try { localStorage.setItem("kassa-web.theme", !x ? "dark" : "light"); } catch { /* нет хранилища */ } return !x; }) };
}
// размер текста: мелкий / обычный / крупный; атрибут html[data-size] ставит скрипт в index.html до отрисовки
const SIZES = ["s", "m", "l"] as const, SIZE_NAME = { s: "мелкий", m: "обычный", l: "крупный" } as const;
type Size = (typeof SIZES)[number];
function useSize() {
  const [size, setSize] = useState<Size>(() => { const v = document.documentElement.dataset.size; return v === "s" || v === "l" ? v : "m"; });
  useEffect(() => { document.documentElement.dataset.size = size; window.dispatchEvent(new Event("resize")); }, [size]); // страницы пересчитывают высоты рядов от окна
  return { size, set: (n: Size) => { try { localStorage.setItem("kassa-web.size", n); } catch { /* нет хранилища */ } setSize(n); } };
}
// кнопка «Аа»: открывает короткий список размеров с отметкой текущего и пунктом «Сбросить» (обычный)
function SizeMenu({ sz }: { sz: ReturnType<typeof useSize> }) {
  const [open, setOpen] = useState(false), ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); }, esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", away); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <Button variant="secondary" size="icon-lg" className="glass rounded-full" onClick={() => setOpen((v) => !v)} aria-haspopup="menu" aria-expanded={open} aria-label={"Размер текста: " + SIZE_NAME[sz.size] + ". Нажмите, чтобы выбрать"} title={"Размер текста: " + SIZE_NAME[sz.size]}>
        <span className="relative font-semibold leading-none tracking-tight">А<span className={cn("align-baseline", sz.size === "s" ? "text-[0.7em]" : sz.size === "l" ? "text-[1.2em]" : "text-[0.85em]")}>а</span>
          <span aria-hidden className="absolute -bottom-1.5 left-1/2 flex -translate-x-1/2 gap-[3px]">{SIZES.map((k) => <i key={k} className={cn("size-[3px] rounded-full", k === sz.size ? "bg-primary" : "bg-foreground/25")} />)}</span>
        </span>
      </Button>
      {open && <div role="menu" aria-label="Размер текста" className="glass absolute top-full right-0 z-40 mt-2 flex min-w-44 flex-col gap-0.5 rounded-2xl p-1.5 text-[14px]">
        {SIZES.map((k) => <button key={k} type="button" role="menuitemradio" aria-checked={k === sz.size} onClick={() => { sz.set(k); setOpen(false); }}
          className={cn("flex h-10 items-center justify-between gap-3 rounded-full px-3 text-left capitalize outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-primary/40", k === sz.size && "font-semibold text-primary")}>{SIZE_NAME[k]}{k === sz.size && <Check className="size-4" />}</button>)}
        <button type="button" role="menuitem" disabled={sz.size === "m"} onClick={() => { sz.set("m"); setOpen(false); }} className="mt-0.5 flex h-10 items-center gap-2 rounded-full border-t border-foreground/8 px-3 text-left text-muted-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-primary/40 disabled:opacity-40"><RotateCcw className="size-4" />Сбросить</button>
      </div>}
    </div>
  );
}
// сайдбар: свёрнут/развёрнут; без выбора пользователя на 640–1279px свёрнут
function useSidebar(forceMin = false) {
  const narrow = () => matchMedia("(max-width: 1279px)").matches;
  const [pref, setPref] = useState<string | null>(() => { try { return localStorage.getItem("kassa-web.sidebar"); } catch { return null; } });
  const [nar, setNar] = useState(narrow);
  useEffect(() => { const m = matchMedia("(max-width: 1279px)"), f = () => setNar(m.matches); m.addEventListener("change", f); return () => m.removeEventListener("change", f); }, []);
  // раздел «Офис» держит меню свёрнутым (сцене нужна ширина); выбор пользователя в localStorage не трогаем и вернётся при уходе
  const [peek, setPeek] = useState(false);
  useEffect(() => { if (!forceMin) setPeek(false); }, [forceMin]);
  const min = forceMin ? !peek : pref ? pref === "min" : nar;
  if (forceMin) return { min, toggle: () => setPeek((v) => !v) };
  return { min, toggle: () => { const v = min ? "max" : "min"; setPref(v); try { localStorage.setItem("kassa-web.sidebar", v); } catch { /* нет хранилища */ } } };
}
function Clock() {
  const [n, setN] = useState(Date.now()); useEffect(() => { const id = setInterval(() => setN(Date.now()), 15000); return () => clearInterval(id); }, []);
  const d = new Date(n + 5 * 3600e3), W = ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"], M = ["янв", "фев", "мар", "апр", "мая", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];
  return <span className="glass hidden shrink-0 flex-col justify-center rounded-full px-4 py-1 leading-tight whitespace-nowrap md:flex"><b className="num text-[13px]">{String(d.getUTCHours()).padStart(2, "0")}:{String(d.getUTCMinutes()).padStart(2, "0")}</b><small className="text-[10.5px] text-muted-foreground">{W[d.getUTCDay()]}, {d.getUTCDate()} {M[d.getUTCMonth()]}</small></span>;
}

// выход: раздел из адреса убираем, чтобы следующий пользователь не начал с чужого («нет доступа»)
function leave() { history.replaceState(null, "", location.pathname + location.search); window.dispatchEvent(new HashChangeEvent("hashchange")); void signOut(); qc.clear(); }

// «Выйти» в шапке телефона — для ролей без кнопки «Ещё» (разделов не больше пяти): сначала переспрашиваем
function PhoneLogout() {
  const [open, setOpen] = useState(false), ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); }, esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", away); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <div ref={ref} className="relative sm:hidden">
      <Button variant="secondary" size="icon-lg" className="glass rounded-full" onClick={() => setOpen((v) => !v)} aria-haspopup="dialog" aria-expanded={open} aria-label="Выйти"><LogOut /></Button>
      {open && <div role="dialog" aria-label="Выйти из аккаунта?" className="glass absolute top-full right-0 z-40 mt-2 flex w-60 flex-col gap-3 rounded-2xl p-3 text-[14px]">
        <b>Выйти из аккаунта?</b>
        <div className="grid grid-cols-2 gap-2">
          <Button className="h-11 rounded-full" onClick={() => { setOpen(false); leave(); }}>Выйти</Button>
          <Button variant="secondary" className="h-11 rounded-full" onClick={() => setOpen(false)}>Отмена</Button>
        </div>
      </div>}
    </div>
  );
}

// раздел — из адреса (#kassa, #pay); неготовые разделы открываются на рабочем сайте
// пустой адрес — «Главная»; чужой по правам раздел — DENIED, неизвестный адрес — MISSING (экран NoSection, адрес не меняем)
const DENIED = "!denied", MISSING = "!missing";
function useTab(allowed: string[]) {
  const get = () => { const h = hashTab(); if (!h) return allowed[0] || "home"; if (KIT() && h === "kit") return "home"; return allowed.includes(h) ? h : NAV.some((n) => n.id === h) ? DENIED : MISSING; };
  const [t, setT] = useState(get);
  useEffect(() => {
    const f = () => {
      const h = location.hash.replace("#", "").split("?")[0], n = get();
      // синоним, другой регистр или пустой адрес — в адресе пишем настоящий раздел
      if (!(KIT() && h === "kit") && h !== n && n !== DENIED && n !== MISSING) fixHash(n);
      setT(n);
    };
    f(); window.addEventListener("hashchange", f); return () => window.removeEventListener("hashchange", f);
  }, [allowed.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  return [t, (x: string) => goTo(x)] as const;
}

// кнопка боковой панели: Tooltip всегда на месте (подсказка только в свёрнутом виде), чтобы фокус не терялся
// число непрочитанных на значке раздела (чат)
// at — среди непрочитанных есть упоминания меня (чат): перед числом «@»
const Count = ({ n, at, className }: { n: number; at?: boolean; className?: string }) => (n > 0 ? <span aria-hidden="true" className={cn("num absolute flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-minus px-1 text-[10.5px] leading-none font-bold text-white", className)}>{at && "@"}{n > 99 ? "99+" : n}</span> : null);

function SideBtn({ min, label, icon: Icon, on, current, expanded, k, badge = 0, at = 0, onClick }: { k?: string; min: boolean; label: string; icon: LucideIcon; on?: boolean; current?: boolean; expanded?: boolean; badge?: number; at?: number; onClick: () => void }) {
  return (
    <Tooltip><TooltipTrigger asChild>
      <button type="button" data-key={k} aria-label={badge ? `${label}: непрочитанных ${badge}${at ? `, упоминаний вас ${at}` : ""}` : label} aria-current={current ? "page" : undefined} aria-expanded={expanded} onClick={onClick}
        className={cn("relative z-10 flex h-11 w-full items-center gap-3 rounded-full bg-transparent px-3 text-left text-[14px] font-medium whitespace-nowrap transition outline-none focus-visible:ring-2 focus-visible:ring-primary/40", on ? "text-primary" : "text-muted-foreground hover:bg-muted hover:text-foreground")}>
        <Icon className="size-5 shrink-0" strokeWidth={1.8} /><span className={cn(min && "hidden")}>{label}</span>
        <Count n={badge} at={at > 0} className={min ? "top-1 right-1" : "top-1/2 right-3 -translate-y-1/2"} />
      </button>
    </TooltipTrigger><TooltipContent side="right" hidden={!min}>{label}</TooltipContent></Tooltip>
  );
}

// усечённый текст («…») получает подсказку с полным текстом при наведении: один обработчик на весь сайт
function useAutoTitle() {
  useEffect(() => {
    const over = (e: Event) => {
      let el = e.target as HTMLElement | null;
      for (let i = 0; el && el !== document.body && i < 5; i++, el = el.parentElement) {
        // свой title (не наш) — не трогаем; наш (data-auto-title) обновляем, если текст сменился
        if (el.title && !el.hasAttribute("data-auto-title")) return;
        const cut = (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1) && (() => { const cs = getComputedStyle(el!); return cs.textOverflow === "ellipsis" || (cs.webkitLineClamp !== "none" && cs.webkitLineClamp !== ""); })();
        if (!cut) continue;
        const t = (el.textContent || "").replace(/\s+/g, " ").trim();
        if (t) { if (el.title !== t) { el.title = t; el.setAttribute("data-auto-title", "1"); } return; }
      }
    };
    document.addEventListener("pointerover", over, true);
    return () => document.removeEventListener("pointerover", over, true);
  }, []);
}

function Shell({ email }: { email: string }) {
  useAutoTitle();
  const { dark, toggle } = useTheme();
  const sz = useSize();
  const q = useData();
  const access = useAccess();
  const nav = NAV.filter((n) => n.ready && canTab(access, n.id));
  const [tab, go] = useTab(nav.map((n) => n.id));
  const chatN = useChatBadge(access, canTab(access, "chat"), tab === "chat"), badgeOf = (id: string) => (id === "chat" ? chatN : 0);
  const chatAt = useChatMentions(canTab(access, "chat")), atOf = (id: string) => (id === "chat" ? chatAt : 0);
  const sb = useSidebar(tab === "office"), phone = useIsPhone(), reduceMotion = useReducedMotion();
  const [more, setMore] = useState(false);
  const sideRef = useRef<HTMLElement>(null), botRef = useRef<HTMLElement>(null);
  // части остальных разделов — по очереди в простое, когда данные уже показаны; наведение на пункт меню — сразу
  const ids = nav.map((n) => n.id).join(), ready = !!q.data;
  useEffect(() => { if (!ready) return; const rest = ids.split(",").filter((x) => x && x !== tab); return prefetchIdle([tab, ...rest]); }, [ids, ready]); // eslint-disable-line react-hooks/exhaustive-deps
  const warm = (e: React.SyntheticEvent) => { const k = (e.target as HTMLElement).closest?.("[data-key]")?.getAttribute("data-key"); if (k) void prefetch(k); };
  const MAIN = nav.length <= 5 ? nav : nav.slice(0, 4), REST = nav.slice(MAIN.length);
  const special = tab === DENIED || tab === MISSING, inMain = special || MAIN.some((n) => n.id === tab), botKey = inMain ? tab : "more";
  const role = access.role === "owner" || access.role === "admin" ? "" : ROLE_LABEL[access.role] + (access.point ? " · " + access.point : "");
  return (
    <div className="min-h-[calc(100dvh/var(--ui-z))]">
      {/* панель разделов: на телефоне — снизу, равные колонки */}
      <nav ref={botRef} onPointerDown={warm} onFocus={warm} aria-label="Разделы" style={{ gridTemplateColumns: `repeat(${MAIN.length + (REST.length ? 1 : 0)}, minmax(0, 1fr))` }} className="glass fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-30 grid rounded-[30px] p-1.5 sm:hidden">
        <FlowPill containerRef={botRef} activeKey={botKey} axis="x" className="inset-y-1.5" />
        {MAIN.map((n) => (
          <button key={n.id} type="button" data-key={n.id} aria-current={n.id === tab ? "page" : undefined} onClick={() => go(n.id)}
            className={cn("relative z-10 flex h-[52px] flex-col items-center justify-center gap-0.5 rounded-full bg-transparent text-[10.5px] font-medium transition", n.id === tab ? "text-primary" : "text-muted-foreground")}>
            <n.icon className="size-5" strokeWidth={1.8} />{n.label}<Count n={badgeOf(n.id)} at={atOf(n.id) > 0} className="top-1.5 left-1/2 ml-2" />
          </button>
        ))}
        {REST.length > 0 && <button type="button" data-key="more" aria-expanded={more} onClick={() => setMore(true)}
          className={cn("relative z-10 flex h-[52px] flex-col items-center justify-center gap-0.5 rounded-full bg-transparent text-[10.5px] font-medium transition", !inMain ? "text-primary" : "text-muted-foreground")}>
          <MoreHorizontal className="size-5" strokeWidth={1.8} />Ещё<Count n={REST.reduce((x, n) => x + badgeOf(n.id), 0)} at={REST.some((n) => atOf(n.id) > 0)} className="top-1.5 left-1/2 ml-2" />
        </button>}
      </nav>
      <Sheet open={more} onOpenChange={setMore}>
        <SheetContent side="bottom" showCloseButton={false} className="max-h-[calc(85dvh/var(--ui-z))] overflow-y-auto rounded-t-[28px] p-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:hidden">
          <SheetTitle className="sr-only">Разделы</SheetTitle>
          <div className="grid gap-1" onPointerDown={warm}>
            {REST.map((n) => (
              <button key={n.id} type="button" data-key={n.id} aria-current={n.id === tab ? "page" : undefined} onClick={() => { go(n.id); setMore(false); }}
                className={cn("flex h-12 items-center gap-3 rounded-full px-4 text-left text-[15px] font-medium", n.id === tab ? "bg-primary/12 text-primary" : "text-foreground hover:bg-muted")}>
                <n.icon className="size-5" strokeWidth={1.8} />{n.label}
                {badgeOf(n.id) > 0 && <span className="num ml-auto grid h-5 min-w-5 place-items-center rounded-full bg-minus px-1.5 text-[11px] leading-none font-bold text-white">{atOf(n.id) > 0 && "@"}{badgeOf(n.id) > 99 ? "99+" : badgeOf(n.id)}</span>}
              </button>
            ))}
          </div>
          <div className="mt-2 flex items-center gap-2 border-t pt-3 text-[13px]">
            <i className="size-2 shrink-0 rounded-full bg-plus" /><span className="min-w-0 flex-1 truncate">{email}</span>
            <Button variant="ghost" size="sm" className="rounded-full" onClick={() => { setMore(false); leave(); }}><LogOut />Выйти</Button>
          </div>
        </SheetContent>
      </Sheet>
      {/* боковая панель на компьютере */}
      <aside aria-label="Разделы" className={cn("glass fixed inset-y-0 left-0 z-30 hidden flex-col overflow-x-hidden overflow-y-auto rounded-none border-y-0 border-l-0 py-4 transition-[width] duration-(--dur-base) ease-(--ease-out) sm:flex", sb.min ? "w-16" : "w-64")}>
        <div className="mb-3 flex h-11 items-center gap-3 px-3">
          <Brand compact={sb.min} />
        </div>
        <nav ref={sideRef} onPointerOver={warm} onFocus={warm} className="relative mx-3 flex flex-1 flex-col gap-1">
          <FlowPill containerRef={sideRef} activeKey={tab} axis="y" />
          {nav.map((n) => <SideBtn key={n.id} k={n.id} badge={badgeOf(n.id)} at={atOf(n.id)} min={sb.min} label={n.label} icon={n.icon} on={n.id === tab} current={n.id === tab} onClick={() => go(n.id)} />)}
        </nav>
        <div className="mt-3 flex flex-col gap-1 px-3">
          <SideBtn key="theme" min={sb.min} label={dark ? "Светлая тема" : "Тёмная тема"} icon={dark ? Sun : Moon} onClick={toggle} />
          <SideBtn key="fold" min={sb.min} label={sb.min ? "Развернуть панель" : "Свернуть панель"} icon={sb.min ? ChevronsRight : ChevronsLeft} expanded={!sb.min} onClick={sb.toggle} />
        </div>
      </aside>
      <div className={cn("transition-[padding] duration-(--dur-base) ease-(--ease-out)", sb.min ? "sm:pl-16" : "sm:pl-64")}>
      <div data-main="" className="px-4 @container/main pt-5 pb-[calc(7rem+env(safe-area-inset-bottom))] sm:px-6 sm:pb-10 xl:px-8">
        <div className="mb-6 flex min-h-11 items-center gap-2.5">
          {/* с кнопкой «Выйти» на узком телефоне название не помещается — оставляем только знак */}
          <span className={cn("glass flex min-w-0 shrink items-center overflow-hidden rounded-full px-4 py-2 sm:hidden", REST.length === 0 && "max-[439px]:[&_.flex-col]:hidden")}><Brand sub={false} /></span>
          {/* с 640 px в тесной шапке (планшет, крупный текст) первой сжимается почта (блок справа занимает остаток), затем подписи слева — многоточием; кнопки не сжимаются */}
          <span className="glass hidden min-w-0 items-center gap-2 rounded-full px-4 py-2.5 text-[13.5px] whitespace-nowrap sm:flex"><b className="min-w-0 truncate">Saif-Optics</b>{!special && <><span className="text-muted-foreground">›</span><span className="min-w-0 truncate text-muted-foreground">{NAV.find((n) => n.id === tab)?.label}</span></>}</span>
          {role && <span title={role} className="glass hidden min-w-0 truncate rounded-full px-3 py-2.5 text-[12.5px] text-muted-foreground md:block">{role}
            {/* точки просмотра — маленькой подписью, только где хватает места */}
            {access.viewPoints.length > 0 && <span className="ml-1.5 hidden text-[11.5px] lg:inline">+ просмотр: {access.viewPoints.join(", ")}</span>}</span>}
          <div className="ml-auto flex shrink-0 items-center gap-2 sm:flex-1 sm:justify-end">
            <Bell />
            <Clock />
            <SizeMenu sz={sz} />
            <Button variant="secondary" size="icon-lg" className="glass rounded-full" onClick={toggle} aria-label="Сменить тему">{dark ? <Sun /> : <Moon />}</Button>
            {REST.length === 0 && <PhoneLogout />}
            <span className="glass hidden w-44 max-w-fit min-w-0 grow items-center gap-2 rounded-full py-1 pr-1 pl-4 text-[13px] sm:flex"><i className="size-2 shrink-0 rounded-full bg-plus" /><span title={email} className="min-w-0 truncate">{email}</span>
              <Button variant="ghost" size="sm" className="shrink-0 rounded-full" onClick={leave}><LogOut />Выйти</Button></span>
          </div>
        </div>
        {/* раздел меняется по ключу без AnimatePresence: новый не ждёт ухода старого (в скрытой вкладке уход не заканчивается — оставалась пустота), поэтому только подъём при входе */}
        {special ? (
          <motion.div key={tab} {...rise(!!reduceMotion)}><NoSection denied={tab === DENIED} /></motion.div>
        ) : q.isLoading ? (
          <motion.div key="load" {...fade} className="grid gap-4"><Skeleton className="h-24 rounded-3xl" /><div className="grid gap-4 sm:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24 rounded-3xl" />)}</div><Skeleton className="h-96 rounded-3xl" /></motion.div>
        ) : q.error ? (
          <motion.p key="err" className="glass rounded-3xl p-6 text-minus">Не удалось загрузить данные: {String((q.error as Error).message || q.error)}</motion.p>
        ) : q.data ? (
          <motion.div key={tab} {...rise(!!reduceMotion)}><SectionBoundary key={tab}><Suspense fallback={<SectionSkeleton />}><Section id={KIT() ? "kit" : tab} d={q.data} /></Suspense></SectionBoundary></motion.div>
        ) : (
          <Skeleton className="h-96 rounded-3xl" />
        )}
      </div>
      </div>
      <Toaster theme={dark ? "dark" : "light"} position={phone ? "top-center" : "bottom-right"} richColors />
    </div>
  );
}

const Loading = () => (
  <div className="grid gap-4 px-4 pt-5 sm:px-6 xl:px-8"><Skeleton className="h-24 rounded-3xl" /><div className="grid gap-4 sm:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24 rounded-3xl" />)}</div><Skeleton className="h-96 rounded-3xl" /></div>
);

// после входа: узнаём права; нет доступа — экран с кнопкой «Выйти»
function Gate({ email }: { email: string }) {
  const q = useQuery({ queryKey: ["kassa-access", email], queryFn: () => loadAccess(email), staleTime: Infinity, retry: false });
  if (q.isLoading) return <Loading />;
  if (!q.data) return (
    <div className="grid min-h-[calc(100dvh/var(--ui-z))] place-items-center p-4">
      <div className="glass flex max-w-md flex-col items-center gap-4 rounded-[28px] p-8 text-center">
        <Brand />
        <p className="text-[15px]">У {email} нет доступа к кассе. Попросите владельца добавить эту почту.</p>
        <Button className="rounded-full" onClick={leave}><LogOut />Выйти</Button>
      </div>
    </div>
  );
  return <AccessProvider value={q.data}><Shell email={isDemo ? "демо-данные" : email} /></AccessProvider>;
}

// экран загрузки: готов, когда известна сессия и (если вошли) загружены права и данные
function SplashHost({ session }: { session: Session | null | undefined }) {
  useIsFetching(); // перерисовка при смене состояния запросов
  const [chunk, setChunk] = useState(false); // часть открытого раздела тоже должна быть загружена — иначе под заставкой был бы скелет
  useEffect(() => { if (session) void prefetch(hashTab() || "home").then(() => setChunk(true)); }, [!!session]); // eslint-disable-line react-hooks/exhaustive-deps
  let ready = session !== undefined;
  if (session) {
    const acc = qc.getQueryState(["kassa-access", session.user.email || ""]);
    if (!acc || acc.status === "pending") ready = false;
    else if (acc.data) { const dt = qc.getQueryState(["kassa-data"]); ready = !!dt && dt.status !== "pending"; }
  }
  ready = ready && (session ? chunk : true);
  // фоновое фото (≈600 КБ) — только когда сайт уже готов: на медленной сети оно иначе отнимает канал у кода раздела; под заставкой (≥1,8 с) успевает проявиться
  useEffect(() => {
    if (!ready) return;
    const on = () => document.documentElement.classList.add("bg-on"), im = new Image(); // класс — когда фото уже в кэше, и оно проявляется плавно (index.css)
    im.onload = im.onerror = on; im.src = document.documentElement.classList.contains("dark") ? "./bg-night.webp" : "./bg-day.webp";
  }, [ready]);
  return <Splash ready={ready} />;
}

export default function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  // при смене пользователя (выход, вход под другим) кэш данных и прав очищается, чтобы не показать чужое
  const lastEmail = useRef<string>("");
  const apply = (s: Session | null) => { const e = s?.user?.email || ""; if (e !== lastEmail.current) { lastEmail.current = e; qc.clear(); } setSession(s); };
  useEffect(() => { getSession().then(apply); return onAuth(apply); }, []);
  return (
    <QueryClientProvider client={qc}>
      <TooltipProvider delayDuration={150}>
        {session === undefined ? null : session ? <Gate email={session.user.email || ""} /> : <Login />}
        <SplashHost session={session} />
      </TooltipProvider>
    </QueryClientProvider>
  );
}
