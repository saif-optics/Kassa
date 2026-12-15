// Фото в чате: миниатюра подгружается лениво (когда блок виден), ссылки берутся пачкой, на весь экран — по нажатию.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ImageOff, X } from "lucide-react";
import { cachedUrl, photoUrls } from "./api";
import { cn } from "@/lib/utils";

// ссылки за один «кадр» собираются в один запрос createSignedUrls
let queue = new Set<string>(), flush = 0;
const waiters = new Map<string, ((u: string | null) => void)[]>();
function want(path: string): Promise<string | null> {
  const c = cachedUrl(path); if (c) return Promise.resolve(c);
  return new Promise((res) => {
    waiters.set(path, [...(waiters.get(path) || []), res]); queue.add(path);
    if (!flush) flush = window.setTimeout(async () => {
      const paths = [...queue]; queue = new Set(); flush = 0;
      let got: Record<string, string> = {};
      try { got = await photoUrls(paths); } catch { /* ссылки не пришли */ }
      paths.forEach((p) => { (waiters.get(p) || []).forEach((f) => f(got[p] || null)); waiters.delete(p); });
    }, 30);
  });
}

export function usePhotoUrl(path: string | null, eager = true) {
  const [u, setU] = useState<string | null>(() => (path ? cachedUrl(path) : null)), [bad, setBad] = useState(false);
  useEffect(() => {
    if (!path || !eager) return; let dead = false;
    const c = cachedUrl(path); if (c) { setU(c); return; }
    void want(path).then((x) => { if (dead) return; if (x) setU(x); else setBad(true); });
    return () => { dead = true; };
  }, [path, eager]);
  return { url: u, bad };
}

/** миниатюра: ссылка запрашивается, когда блок попал в видимую область */
export function Thumb({ path, onOpen, className }: { path: string; onOpen: (path: string) => void; className?: string }) {
  const ref = useRef<HTMLButtonElement>(null), [seen, setSeen] = useState(!!cachedUrl(path)), { url, bad } = usePhotoUrl(path, seen);
  useEffect(() => {
    const el = ref.current; if (!el || seen) return;
    const io = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { setSeen(true); io.disconnect(); } }, { rootMargin: "300px" });
    io.observe(el); return () => io.disconnect();
  }, [seen]);
  return (
    <button ref={ref} type="button" onClick={() => url && onOpen(path)} aria-label="Открыть фото" disabled={!url}
      className={cn("relative block aspect-[4/3] w-[min(260px,100%)] overflow-hidden rounded-xl bg-muted/70 outline-none focus-visible:ring-2 focus-visible:ring-primary/50", className)}>
      {url ? <img src={url} alt="Фото из чата" loading="lazy" decoding="async" className="size-full object-cover" onError={() => undefined} />
        : bad ? <span className="grid size-full place-items-center text-muted-foreground"><ImageOff className="size-6" /><span className="sr-only">Фото недоступно</span></span>
        : <span className={cn("block size-full bg-muted", seen && "animate-pulse")} />}
    </button>
  );
}

/** просмотр на весь экран; Esc и нажатие мимо — закрыть */
export function Lightbox({ path, onClose }: { path: string; onClose: () => void }) {
  const { url, bad } = usePhotoUrl(path), btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k); btn.current?.focus();
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Фото" className="fixed inset-0 z-[70] grid place-items-center bg-black/80 p-4" onClick={onClose}>
      <button ref={btn} type="button" onClick={onClose} aria-label="Закрыть" className="absolute top-[max(1rem,env(safe-area-inset-top))] right-4 grid size-11 place-items-center rounded-full bg-white/15 text-white outline-none hover:bg-white/25 focus-visible:ring-2 focus-visible:ring-white"><X className="size-5" /></button>
      {url ? <img src={url} alt="Фото из чата" className="max-h-full max-w-full rounded-lg object-contain" onClick={(e) => e.stopPropagation()} />
        : <span className="text-[14px] text-white/80">{bad ? "Фото недоступно" : "Загрузка…"}</span>}
    </div>, document.body);
}
