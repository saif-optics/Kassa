# Стресс-проверка новой версии (демо-режим): разделы × ширины × темы, быстрые переключения, клики, крайние данные,
# анимации, замедление. Результат — JSON и отчёт .md.
# Запуск (сервер уже поднят: npx vite --port 5188 или vite preview):
#   uv run --no-project -q --with playwright --with pillow python -X utf8 -I scripts/stress.py http://localhost:5188 [--parts matrix,rapid,clicks,edge,anim,slow] [--out DIR] [--shots]
# Части: matrix — все состояния на 5 ширинах и 2 темах; rapid — быстрые переключения; clicks — клики по всем элементам;
# edge — пустые периоды и роли без прав; anim — движение, счётчики, сдвиги раскладки, загрузочный экран; slow — медленная сеть и процессор.
import argparse, json, os, random, re, sys, time
from multiprocessing import Pool
from playwright.sync_api import sync_playwright

ap = argparse.ArgumentParser()
ap.add_argument("base"); ap.add_argument("--parts", default="matrix,rapid,clicks,edge,anim,slow")
ap.add_argument("--size", default="m", choices=["s", "m", "l"], help="размер текста (localStorage kassa-web.size) для всех частей")
ap.add_argument("--out", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), ".out", "stress"))
ap.add_argument("--shots", action="store_true", help="снимки состояний (st_*.png) в OUT/shots")
ap.add_argument("--sections", default="", help="для частей matrix и clicks: только эти разделы через запятую")
ap.add_argument("--report-view", default="", help="вид раздела «Отчёт р/с» (localStorage kassa-web.report.view): rs или fm")
ap.add_argument("--mid", action="store_true", help="matrix: «промежуточные» размеры 1310x818, 930x700, 698x931, 354x767 вместо набора по умолчанию")
ap.add_argument("--preview", default="", help="адрес vite preview (сборка) для части slow; по умолчанию base")
args = ap.parse_args()
BASE = args.base.rstrip("/")
OUT = args.out
SECTIONS = ["home", "kassa", "sales", "report", "pay", "tasks", "chat", "analytics", "plan", "lens", "recon", "batch", "users", "office"]
LABEL = {"home": "Главная", "kassa": "Касса", "sales": "Продажи", "report": "Отчёт р/с", "pay": "Платежи", "tasks": "Задания", "chat": "Чат", "analytics": "Аналитика", "plan": "План", "lens": "Линзы", "recon": "Сверка", "batch": "Склад", "users": "Пользователи", "office": "Офис"}
SIZES = [(2000, 1048), (1440, 900), (1024, 768), (768, 1024), (390, 844)]
if args.mid: SIZES = [(1310, 818), (930, 700), (698, 931), (354, 767)]

# ---- проверки страницы (в браузере) ----
CHECK = r"""(opts) => {
 const out = [], vis = (e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
 const de = document.documentElement, txt = (e) => (e.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 40);
 if (de.scrollWidth > innerWidth + 1) { const w = []; document.querySelectorAll('body *').forEach((e) => { const r = e.getBoundingClientRect(); if (r.right > innerWidth + 1 && r.width > 0 && getComputedStyle(e).position !== 'fixed' && w.length < 3) w.push((e.tagName + '.' + (e.className + '').slice(0, 40)).replace(/\s+/g, '.')); }); out.push(['hscroll', de.scrollWidth + '>' + innerWidth + ' ' + w.join(' | ')]); }
 const scroller = (a) => { const s = getComputedStyle(a); return /auto|scroll/.test(s.overflowX); };
 document.querySelectorAll('.num, .pz-v, .pz-vh, [data-num]').forEach((e) => {
   if (!vis(e) || e.closest('.sp-root') || e.closest('[aria-hidden=true]')) return;
   if (e.scrollWidth > e.clientWidth + 1 && !scroller(e) && getComputedStyle(e).display !== 'inline' && (e.children.length === 0 || e.matches('.pz-v, .pz-vh'))) out.push(['clipnum', txt(e) + ' sw' + e.scrollWidth + '>' + e.clientWidth]);
   const r = e.getBoundingClientRect();
   for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) {
     const s = getComputedStyle(a); if (/auto|scroll/.test(s.overflowX)) break;
     if (s.overflowX === 'hidden' || s.overflowX === 'clip') { const b = a.getBoundingClientRect(); if (r.right > b.right + 1 || r.left < b.left - 1) { out.push(['clipnum', txt(e) + ' вне ' + (a.className + '').slice(0, 30)]); break; } }
   }
 });
 document.querySelectorAll('.glass, .pz-i, [data-blk], [data-main] section').forEach((e) => {
   const r = e.getBoundingClientRect(), s = getComputedStyle(e);
   if (s.display === 'none' || s.display === 'contents' || e.closest('[aria-hidden=true]') || e.closest('.sp-root')) return;
   if (r.width > 0 && r.height < 1 && e.textContent.trim()) out.push(['zeroh', (e.className + '').slice(0, 40) + ' ' + txt(e)]);
 });
 document.querySelectorAll('[data-main] *, #root > div > div *').forEach((g) => {
   if (getComputedStyle(g).display !== 'grid') return;
   const k = [...g.children].filter((c) => { const s = getComputedStyle(c); return vis(c) && s.position !== 'absolute' && s.position !== 'fixed' && s.display !== 'contents'; });
   if (k.length < 2 || k.length > 60) return;
   const R = k.map((c) => c.getBoundingClientRect());
   for (let i = 0; i < k.length; i++) for (let j = i + 1; j < k.length; j++) {
     const ix = Math.min(R[i].right, R[j].right) - Math.max(R[i].left, R[j].left), iy = Math.min(R[i].bottom, R[j].bottom) - Math.max(R[i].top, R[j].top);
     if (ix > 3 && iy > 3) out.push(['overlap', txt(k[i]).slice(0, 18) + ' × ' + txt(k[j]).slice(0, 18) + ' ' + Math.round(ix) + 'x' + Math.round(iy)]);
   }
 });
 document.querySelectorAll('.pz').forEach((g) => {
   if (!vis(g) || g.closest('[aria-hidden=true]')) return;
   const gs = getComputedStyle(g), gap = parseFloat(gs.rowGap) || 0, cols = gs.gridTemplateColumns.split(' ').filter(Boolean).length;
   const k = [...g.children].filter((c) => vis(c) && getComputedStyle(c).position !== 'absolute');
   if (!k.length || cols < 2) return;
   const gb = g.getBoundingClientRect(), pad = gap / 2 + 2, R = k.map((c) => c.getBoundingClientRect());
   const cw = (gb.width - gap * (cols - 1)) / cols, miss = [];
   for (let y = gb.top + 6; y < gb.bottom - 3 && miss.length < 3; y += 8) for (let ci = 0; ci < cols; ci++) {
     const x = gb.left + ci * (cw + gap) + cw / 2;
     if (!R.some((r) => x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad)) { miss.push('кол' + (ci + 1) + ' y' + Math.round(y - gb.top)); break; }
   }
   if (miss.length) out.push(['hole', 'сетка .pz ' + cols + ' кол, дыра: ' + miss.join(', ')]);
 });
 // gap: пустоты внутри списков однотипных карточек (не .pz): сетка / flex с переносом / CSS-колонки
 document.querySelectorAll('[data-main] *, #root > div > div *').forEach((g) => {
   if (g.classList.contains('pz') || /^(FORM|TABLE|TBODY|THEAD|TR|SELECT)$/.test(g.tagName)) return;
   if (/^(group|tablist|radiogroup|toolbar|listbox|menu)$/.test(g.getAttribute('role') || '')) return;
   if (!vis(g) || g.closest('[aria-hidden=true]') || g.closest('.sp-root') || g.closest('svg') || g.closest('form')) return;
   const gs = getComputedStyle(g), isGrid = gs.display === 'grid' && gs.gridTemplateColumns.split(' ').filter(Boolean).length >= 2;
   const isFlex = gs.display === 'flex' && gs.flexWrap === 'wrap' && /^row/.test(gs.flexDirection), isCols = (parseInt(gs.columnCount) || 0) >= 2;
   if (!isGrid && !isFlex && !isCols) return;
   const all = [...g.children].filter((c) => { const s = getComputedStyle(c); return vis(c) && s.position !== 'absolute' && s.position !== 'fixed' && s.display !== 'contents'; });
   // «карточка» = есть видимая поверхность (фон, рамка, тень или размытие); голые строки списков без фона под проверку не идут
   const surf = (c) => { const s = getComputedStyle(c); return !/^(rgba\(0, 0, 0, 0\)|transparent)$/.test(s.backgroundColor) || s.backgroundImage !== 'none' || (parseFloat(s.borderTopWidth) > 0 && s.borderTopStyle !== 'none') || s.boxShadow !== 'none' || (s.backdropFilter && s.backdropFilter !== 'none'); };
   const k = all.filter((c) => { const r = c.getBoundingClientRect(); return r.width >= 160 && r.height >= 40 && surf(c); });
   if (k.length < 3 || k.length < all.length * 0.7 || k.length > 80) return;
   const R = k.map((c) => c.getBoundingClientRect()), ws = R.map((r) => r.width);
   if ((Math.max(...ws) - Math.min(...ws)) / Math.max(...ws) > 0.1) return;
   const rg = parseFloat(gs.rowGap) || 0, cg = parseFloat(gs.columnGap) || 0, found = [], gb = g.getBoundingClientRect();
   for (let i = 0; i < k.length && found.length < 3; i++) {
     let best = null;
     for (let j = 0; j < k.length; j++) {
       if (j === i || R[j].top < R[i].bottom - 2) continue;
       const ox = Math.min(R[i].right, R[j].right) - Math.max(R[i].left, R[j].left);
       if (ox < Math.min(R[i].width, R[j].width) * 0.5) continue;
       if (!best || R[j].top < R[best].top) best = j;
     }
     if (best !== null) { const d = R[best].top - R[i].bottom; if (d > rg + 12) found.push(['gap', 'пустота ' + Math.round(d) + ' px под карточкой «' + txt(k[i]).slice(0, 24) + '»']); }
   }
   if (!isCols && found.length < 3) {
     const tops = [...new Set(R.map((r) => Math.round(r.top / 6)))];
     if (tops.length > 1) {
       const lt = Math.max(...R.map((r) => r.top)), last = R.filter((r) => Math.abs(r.top - lt) < 6), right = Math.max(...last.map((r) => r.right));
       const cr = gb.right - (parseFloat(gs.paddingRight) || 0) - (parseFloat(gs.borderRightWidth) || 0), cw = Math.max(...ws), rem = cr - right;
       if (rem > cw + cg + 1) found.push(['gap', 'ряд не заполнен, справа пусто ' + Math.round(rem) + ' px']);
     }
   }
   found.forEach((f) => out.push(f));
 });
 // inner-scroll: прокрутка вбок внутри раздела (таблица или блок шире своего места); намеренная — с атрибутом data-scroll-ok
 { const seen = []; document.querySelectorAll('[data-main] *').forEach((e) => {
   if (seen.length >= 3 || !vis(e) || e.closest('[data-scroll-ok]') || e.closest('[aria-hidden=true]') || e.closest('.sp-root')) return;
   if (!/auto|scroll/.test(getComputedStyle(e).overflowX) || e.scrollWidth <= e.clientWidth + 2) return;
   if (e.scrollHeight > e.clientHeight && e.scrollWidth <= e.clientWidth + 20) return;  // вертикальный скроллбар, а не содержимое шире места
   seen.push((e.tagName + '.' + (e.className + '').slice(0, 30)).replace(/\s+/g, '.') + ' sw' + e.scrollWidth + '>' + e.clientWidth + ' «' + txt(e).slice(0, 24) + '»');
 }); seen.forEach((x) => out.push(['inner-scroll', x])); }
 const body = document.body.innerText, m =body.match(/\bNaN\b|undefined|\bnull\b|\[object Object\]|Invalid Date/);
 if (m) { const i = body.indexOf(m[0]); out.push(['badtext', m[0] + ' …' + body.slice(Math.max(0, i - 25), i + 25).replace(/\s+/g, ' ')]); }
 const main = document.querySelector('[data-main]') || document.body;
 if (main.innerText.trim().length < (opts && opts.min || 30)) out.push(['empty', 'текста ' + main.innerText.trim().length]);
 if (document.querySelector('[data-main] [data-slot=skeleton], [data-main] .animate-pulse')) out.push(['skeleton', 'скелет остался']);
 if (opts && opts.tap) {
   const small = [], tiny = new Set();
   document.querySelectorAll('button, a[href], [role=tab], [role=switch], [role=checkbox], input, select, [role=link]').forEach((e) => {
     if (!vis(e) || e.closest('.sp-root') || (e.tagName === 'SELECT' && e.getAttribute('aria-hidden') === 'true') || e.className.toString().includes('sr-only')) return;  // скрытый native-select Radix не нажимается; остальное под aria-hidden (диалог) проверяем
     const r = (e.closest('label') || e).getBoundingClientRect(); if (r.height < 39.5 || r.width < 39.5) small.push(  // переключатель внутри label — нажимается весь label
       (e.getAttribute('aria-label') || txt(e) || e.tagName) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
   });
   const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
   for (let n; (n = w.nextNode());) { const p = n.parentElement; if (!p || !n.nodeValue.trim() || !vis(p) || p.closest('.sp-root') || /SCRIPT|STYLE/.test(p.tagName)) continue; const f = parseFloat(getComputedStyle(p).fontSize); if (f < 10.5) tiny.add(n.nodeValue.trim().slice(0, 20) + ' ' + f); }
   if (small.length) out.push(['tap', small.length + ': ' + small.slice(0, 6).join('; ')]);
   if (tiny.size) out.push(['tiny', [...tiny].slice(0, 6).join('; ')]);
 }
 return out;
}"""

def url(q="", h="home"): return f"{BASE}/?demo{q}#{h}"

class Run:
    """журнал прогона: число проверок и найденное (повторы схлопываются)"""
    def __init__(s, name): s.name, s.n, s.found, s.t0 = name, 0, {}, time.time()
    @staticmethod
    def norm(d): return re.sub(r"\d+([ ,.]\d+)*", "N", str(d))[:110]  # числа в описании — одной находкой
    def ok(s, ctx, kind, detail=""):
        s.n += 1
        if kind: s.found.setdefault(f"{kind}|{s.norm(detail)}", []).append(ctx + " :: " + str(detail)[:60])
    def res(s, ctx, probs):
        s.n += 1
        for k, d in probs: s.found.setdefault(f"{k}|{s.norm(d)}", []).append(ctx + " :: " + str(d)[:60])
    def dump(s):
        os.makedirs(OUT, exist_ok=True)
        p = os.path.join(OUT, f"{s.name}.json")
        json.dump({"checks": s.n, "sec": round(time.time() - s.t0), "found": {k: v[:6] + ([f"… всего {len(v)}"] if len(v) > 6 else []) for k, v in s.found.items()}}, open(p, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        return p

def hook(page, R, ctx):
    page.on("pageerror", lambda e: R.ok(ctx(), "pageerror", str(e)[:160]))
    page.on("console", lambda m: m.type == "error" and R.ok(ctx(), "console", m.text[:160]))

def boot(b, w, h, scheme="dark", q="", hash_="home", **kw):
    c = b.new_context(viewport={"width": w, "height": h}, color_scheme=scheme, **kw)
    c.add_init_script(f"try{{localStorage.setItem('kassa-web.theme','{scheme}')}}catch(e){{}}")
    c.add_init_script(f"try{{localStorage.setItem('kassa-web.size','{args.size}')}}catch(e){{}}")
    if args.report_view: c.add_init_script(f"try{{localStorage.setItem('kassa-web.report.view','{args.report_view}')}}catch(e){{}}")
    p = c.new_page(); p.goto(url(q, hash_)); wait_splash(p); return c, p

def wait_splash(p, ms=6000):
    try: p.wait_for_selector(".sp-root", state="detached", timeout=ms)
    except Exception: pass
    p.wait_for_timeout(700)

def tablists(p):
    return p.evaluate("""() => [...document.querySelectorAll('[role=tablist]')].filter(t => t.getBoundingClientRect().width > 0).map((t, i) => ({ i, aria: t.getAttribute('aria-label') || '', keys: [...t.querySelectorAll('[role=tab]')].map(x => x.dataset.key || x.innerText.trim()) }))""")

def click_tab(p, aria, key):
    loc = p.locator(f'[role=tablist][aria-label="{aria}"] [role=tab][data-key="{key}"]') if aria else None
    if loc is None or loc.count() == 0: return False
    try: loc.first.click(timeout=2500); return True
    except Exception: return False

def explore(p, sec, R, w, scheme, shots, depth=0, seen=None, trail=""):
    """обойти все вкладки/сегменты раздела (и вложенные); на каждом состоянии — проверки"""
    seen = seen if seen is not None else set()
    for tl in tablists(p):
        sig = tl["aria"] + "|" + ",".join(tl["keys"])
        if sig in seen or not tl["aria"]: continue
        seen.add(sig)
        for key in tl["keys"]:
            if not click_tab(p, tl["aria"], key): R.ok(f"{sec} {w} {scheme}", "notclick", f"{tl['aria']}={key}"); continue
            p.wait_for_timeout(1300)
            ctx = f"{sec}/{trail}{tl['aria']}={key} {w} {scheme}"
            R.res(ctx, p.evaluate(CHECK, {"tap": w < 640}))
            if shots: shot(p, sec, f"{trail}{tl['aria']}-{key}", w, scheme)
            if depth < 2: explore(p, sec, R, w, scheme, shots, depth + 1, seen, f"{trail}{tl['aria']}={key}/")

def shot(p, sec, name, w, scheme):
    d = os.path.join(OUT, "shots"); os.makedirs(d, exist_ok=True)
    safe = re.sub(r"[^\w=-]+", "_", name)[:60]
    try: p.screenshot(path=os.path.join(d, f"st_{sec}_{safe}_{w}_{scheme}.png"), full_page=True)
    except Exception: pass

# ---------- 1. матрица ----------
def matrix_job(a):
    w, h, scheme = a; R = Run(f"matrix_{w}_{scheme}"); cur = [""]
    with sync_playwright() as pw:
        b = pw.chromium.launch(); c, p = boot(b, w, h, scheme)
        hook(p, R, lambda: cur[0])
        for sec in ([x.strip() for x in args.sections.split(",") if x.strip()] if args.sections else SECTIONS):
            cur[0] = f"{sec} {w} {scheme}"
            p.evaluate(f"location.hash='{sec}'"); p.wait_for_timeout(1700)
            R.res(cur[0], p.evaluate(CHECK, {"tap": w < 640}))
            if args.shots: shot(p, sec, "base", w, scheme)
            explore(p, sec, R, w, scheme, args.shots)
        b.close()
    return R.dump()

# ---------- 2. быстрые переключения ----------
RAPID_JS = """async ([secs, n]) => { for (let i = 0; i < n; i++) { location.hash = secs[Math.floor(Math.random() * secs.length)]; await new Promise(r => setTimeout(r, 50 + Math.random() * 100)); } }"""
NAVBTN = re.compile(r"Предыдущ|Следующ|Назад|Вперёд|месяц", re.I)
def rapid_job(_):
    R = Run("rapid"); cur = [""]; random.seed(7)
    with sync_playwright() as pw:
        b = pw.chromium.launch()
        for (w, h) in [(1440, 900), (390, 844)]:
            c, p = boot(b, w, h); hook(p, R, lambda: cur[0])
            for rnd in range(3):
                last = random.choice(SECTIONS); cur[0] = f"rapid-sections {w} #{rnd}"
                p.evaluate(RAPID_JS, [SECTIONS, 30]); p.evaluate(f"location.hash='{last}'"); p.wait_for_timeout(2200)
                shown = p.evaluate("() => { const a = document.querySelector('aside [aria-current=page], nav [aria-current=page]'); return a ? (a.getAttribute('aria-label') || a.innerText.trim()) : ''; }")
                probs = p.evaluate(CHECK, {"min": 60})
                if w > 600 and shown != LABEL[last]: probs.append(["wrongsection", f"ждали {LABEL[last]}, показан {shown}"])
                R.res(cur[0], probs)
            for sec in SECTIONS:
                p.evaluate(f"location.hash='{sec}'"); p.wait_for_timeout(1500)
                # вкладки/сегменты: 30 быстрых переключений случайных сегментов каждого переключателя; кнопки месяцев/дней/страниц
                for tl in tablists(p):
                    if not tl["aria"] or len(tl["keys"]) < 2: continue
                    cur[0] = f"rapid-tabs {sec}/{tl['aria']} {w}"
                    p.evaluate("""async ([aria, keys]) => { for (let i = 0; i < 30; i++) { const k = keys[Math.floor(Math.random() * keys.length)], el = document.querySelector(`[role=tablist][aria-label="${aria}"] [role=tab][data-key="${CSS.escape(k)}"]`); el && el.click(); await new Promise(r => setTimeout(r, 50 + Math.random() * 100)); } }""", [tl["aria"], tl["keys"]])
                    p.wait_for_timeout(1500); R.res(cur[0], p.evaluate(CHECK, {}))
                cur[0] = f"rapid-nav {sec} {w}"
                p.evaluate("""async () => { for (let i = 0; i < 30; i++) { const bs = [...document.querySelectorAll('button')].filter(b => !b.disabled && /Предыдущ|Следующ|Назад|Вперёд|месяц/i.test(b.getAttribute('aria-label') || '') && b.getBoundingClientRect().width > 0); if (bs.length) bs[Math.floor(Math.random() * bs.length)].click(); await new Promise(r => setTimeout(r, 50 + Math.random() * 100)); } }""")
                p.wait_for_timeout(1200); R.res(cur[0], p.evaluate(CHECK, {}))
            c.close()
        b.close()
    return R.dump()

# ---------- 3. клики по всем элементам ----------
SKIP = re.compile(r"Выйти|Выход|Инструкц", re.I)
GATHER = """() => { const out = []; document.querySelectorAll('button, [role=tab], [role=switch], [role=checkbox], [role=link], a[href], summary, [aria-expanded], [role=combobox]').forEach((e, i) => {
  const r = e.getBoundingClientRect(), s = getComputedStyle(e); if (r.width < 4 || r.height < 4 || s.visibility === 'hidden' || e.disabled || e.closest('[role=dialog]') || e.closest('.sp-root')) return;
  out.push({ i, lab: (e.getAttribute('aria-label') || e.innerText || e.dataset.key || e.tagName).replace(/\\s+/g, ' ').trim().slice(0, 40) }); }); return out; }"""
def close_layers(p, R, ctx):
    """закрыть листы/окна: Esc, затем клик мимо; записать, если не закрылись"""
    dl = p.locator("[role=dialog], [role=alertdialog]")
    if dl.count() == 0: return
    p.keyboard.press("Escape"); p.wait_for_timeout(900)
    if p.locator("[role=dialog], [role=alertdialog]").count() == 0: R.ok(ctx, ""); return
    p.mouse.click(4, 4); p.wait_for_timeout(450)
    if p.locator("[role=dialog], [role=alertdialog]").count() == 0: R.ok(ctx + " (закрылся только кликом мимо)", "esc", "Esc не закрывает окно"); return
    R.ok(ctx, "noclose", "окно не закрывается Esc и кликом мимо")
    p.reload(); wait_splash(p)

def fill_dialog(p):
    try:
        for e in p.locator("[role=dialog] input:visible, [role=dialog] textarea:visible").all()[:12]:
            t = e.get_attribute("type") or "text"
            if t in ("checkbox", "radio", "file", "hidden", "submit"): continue
            try: e.fill("123" if t in ("number", "tel") else "2026-11-20" if t == "date" else "Тест" if t != "email" else "t@example.com", timeout=800)
            except Exception: pass
    except Exception: pass

def clicks_job(sec):
    R = Run(f"clicks_{sec}"); cur = [""]; random.seed(3)
    with sync_playwright() as pw:
        b = pw.chromium.launch(); c, p = boot(b, 1440, 900, "light", "", sec); hook(p, R, lambda: cur[0])
        i = 0; seen = 0
        for rnd in range(2):  # второй круг — по состоянию после первого (вкладки уже сменены)
            items = p.evaluate(GATHER); n = len(items)
            for k in range(min(n, 150)):
                items = p.evaluate(GATHER)
                if k >= len(items): break
                it = items[k]
                if SKIP.search(it["lab"]): continue
                cur[0] = f"{sec}: клик «{it['lab']}»"
                h0 = p.evaluate("location.hash")
                try: p.evaluate("(i) => document.querySelectorAll('button, [role=tab], [role=switch], [role=checkbox], [role=link], a[href], summary, [aria-expanded], [role=combobox]')[i].scrollIntoView({block:'center'})", it["i"]); p.locator("button, [role=tab], [role=switch], [role=checkbox], [role=link], a[href], summary, [aria-expanded], [role=combobox]").nth(it["i"]).click(timeout=2000)
                except Exception as e: R.ok(cur[0], "notclick", it["lab"] + " | " + str(e).replace(chr(10), " ")[-170:]); continue
                p.wait_for_timeout(350)
                if p.locator("[role=dialog], [role=alertdialog]").count():
                    probs = p.evaluate(CHECK, {"min": 5}); R.res(cur[0] + " [окно]", [x for x in probs if x[0] in ("badtext",)])
                    if p.locator("[role=alertdialog]").count():
                        cn = p.get_by_role("button", name=re.compile("Отмена|Нет|Не удалять"));
                        if cn.count(): cn.first.click(); p.wait_for_timeout(300)
                    else:
                        fill_dialog(p)
                        sub = p.locator("[role=dialog] button[type=submit]:visible")
                        if sub.count() and rnd == 0 and random.random() < 0.7:
                            try: sub.first.click(timeout=1500); p.wait_for_timeout(500)
                            except Exception: pass
                    close_layers(p, R, cur[0])
                else:
                    R.ok(cur[0], "")
                    # выпадающие списки и поповеры (Select, подсказки) — закрыть Esc; если страница осталась «закрытой» для кликов — это находка
                    if p.evaluate("() => !!document.querySelector('[role=listbox], [data-radix-popper-content-wrapper], [data-state=open][role=menu]') || document.body.style.pointerEvents === 'none'"):
                        p.keyboard.press("Escape"); p.wait_for_timeout(300)
                        if p.evaluate("() => document.body.style.pointerEvents === 'none'"): R.ok(cur[0], "stuck", "после закрытия списка страница не кликается"); p.reload(); wait_splash(p)
                if p.evaluate("location.hash").split("?")[0] != "#" + sec:
                    R.ok(cur[0], ""); p.go_back(); p.wait_for_timeout(500)
                    if p.evaluate("location.hash").split("?")[0] != "#" + sec: p.evaluate(f"location.hash='{sec}'"); p.wait_for_timeout(700)
                R.res(cur[0], [x for x in p.evaluate(CHECK, {"min": 20}) if x[0] in ("badtext", "empty", "hscroll")])
        # поиск с пустым результатом
        for inp in p.locator("input[type=search], input[placeholder*='оиск' i]").all()[:3]:
            try: inp.fill("яяяяяя_нет_такого"); p.wait_for_timeout(500); cur[0] = f"{sec}: пустой поиск"; R.res(cur[0], [x for x in p.evaluate(CHECK, {"min": 20}) if x[0] in ("badtext", "empty", "hscroll")]); inp.fill("")
            except Exception: pass
        b.close()
    return R.dump()

# ---------- 4. крайние данные, роли ----------
def edge_job(_):
    R = Run("edge"); cur = [""]
    with sync_playwright() as pw:
        b = pw.chromium.launch()
        # роли: ручной хэш на недоступный раздел
        for role in ["cashier", "seller", "admin", "marketer"]:
            c, p = boot(b, 1440, 900, "dark", f"&role={role}&point=Премиум"); hook(p, R, lambda: cur[0])
            for sec in SECTIONS:
                cur[0] = f"role={role} #{sec}"; p.evaluate(f"location.hash='{sec}'"); p.wait_for_timeout(1300)
                R.res(cur[0], [x for x in p.evaluate(CHECK, {"min": 30}) if x[0] in ("badtext", "empty", "hscroll", "zeroh", "overlap", "clipnum")])
            for bad in ["nonexistent", "", "%E0%A4%A", "kit", "sales?point=Нет&day=bad"]:
                cur[0] = f"role={role} hash '{bad}'"; p.evaluate(f"location.hash={json.dumps(bad)}"); p.wait_for_timeout(900)
                R.res(cur[0], [x for x in p.evaluate(CHECK, {"min": 30}) if x[0] in ("badtext", "empty")])
            c.close()
        # периоды: Продажи, Аналитика, Линзы, Сверка — все пресеты и точки; «Свои даты» в будущем и один день
        c, p = boot(b, 1440, 900, "light"); hook(p, R, lambda: cur[0])
        for sec in ["sales", "analytics", "lens", "recon", "pay", "plan", "report", "kassa", "tasks", "users"]:
            p.evaluate(f"location.hash='{sec}'"); p.wait_for_timeout(1400)
            for tl in tablists(p):
                if tl["aria"] in ("Период", "Точка", "Месяц") or "ериод" in tl["aria"]:
                    for k in tl["keys"]:
                        if click_tab(p, tl["aria"], k): p.wait_for_timeout(900); cur[0] = f"{sec} {tl['aria']}={k}"; R.res(cur[0], p.evaluate(CHECK, {"min": 30}))
            # поля дат: будущий период, один день, перевёрнутый
            dates = p.locator("input[type=date]:visible")
            if dates.count() >= 2:
                for a, z in [("2030-01-01", "2030-01-31"), ("2026-11-20", "2026-11-20"), ("2026-11-30", "2026-11-01")]:
                    try: dates.nth(0).fill(a); dates.nth(1).fill(z)
                    except Exception: break
                    p.wait_for_timeout(900); cur[0] = f"{sec} даты {a}…{z}"; R.res(cur[0], p.evaluate(CHECK, {"min": 30}))
        c.close()
        b.close()
    return R.dump()

# ---------- 5. анимации ----------
OFFS = """() => { const out = {}; const pos = (e) => { let x = 0, y = 0; for (let n = e; n; n = n.offsetParent) { x += n.offsetLeft; y += n.offsetTop; } return [x, y, e.offsetWidth, e.offsetHeight]; };
 document.querySelectorAll('[data-main] .pz-i, [data-main] .glass, [data-main] [data-blk]').forEach((e, i) => { if (e.offsetWidth) out[i] = [(e.className + '').slice(0, 24) + '|' + (e.innerText || '').slice(0, 14).replace(/\\s+/g, ' '), ...pos(e)]; }); return out; }"""
NUMS = "() => [...document.querySelectorAll('[data-main] .num, [data-main] .pz-v, [data-main] .pz-vh')].filter(e => e.getBoundingClientRect().width > 0).map(e => e.innerText.trim()).join('|')"
BARS = """() => { let bad = 0, tot = 0; document.querySelectorAll('.recharts-bar-rectangle path, .recharts-bar-rectangle rect, .recharts-rectangle').forEach(e => { const r = e.getBoundingClientRect(); if (r.width > 0) { tot++; if (r.height < 0.5 && Math.abs(parseFloat(e.getAttribute('height') || '0')) > 1) bad++; } });
 const empt = [...document.querySelectorAll('.recharts-wrapper')].filter(w => w.getBoundingClientRect().height > 20 && !w.querySelector('svg *:not(defs):not(clipPath)')).length; return [tot, bad, empt]; }"""
def anim_job(_):
    R = Run("anim"); cur = [""]
    with sync_playwright() as pw:
        b = pw.chromium.launch()
        # экран загрузки
        for w, h in [(1440, 900), (390, 844)]:
            c = b.new_context(viewport={"width": w, "height": h}); p = c.new_page(); hook(p, R, lambda: cur[0]); cur[0] = f"splash {w}"
            t0 = time.time(); p.goto(url("", "home"))
            try: p.wait_for_selector(".sp-root", state="detached", timeout=6000); dt = time.time() - t0
            except Exception: dt = 99
            R.ok(f"splash {w}: {dt:.1f} с", "splash" if dt > 3.0 else "", f"экран загрузки дольше 3 с ({dt:.1f})")
            p.wait_for_timeout(300)
            top = p.evaluate("() => { const e = document.elementFromPoint(innerWidth / 2, innerHeight / 2); return e ? !!e.closest('.sp-root') : false; }")
            R.ok(f"splash {w}", "splash-block" if top else "", "экран загрузки перекрывает центр после ухода")
            c.close()
        # reduced motion: без движения; эталон чисел
        # обычный и «без движения» режимы открыты вместе и переключаются по очереди: зависящие от времени подписи не расходятся
        pg = {}
        for rm in ["reduce", "no-preference"]:
            c = b.new_context(viewport={"width": 1440, "height": 900}, reduced_motion=rm); p = c.new_page(); hook(p, R, lambda: cur[0]); p.goto(url("", "home")); wait_splash(p); pg[rm] = (c, p)
        for sec in SECTIONS:
            pr, pn = pg["reduce"][1], pg["no-preference"][1]
            cur[0] = f"anim reduce {sec}"; pr.evaluate(f"location.hash='{sec}'"); pn.evaluate(f"location.hash='{sec}'")
            try: pr.wait_for_function("() => !document.querySelector('[data-main] [data-slot=skeleton], [data-main] .animate-pulse') && document.querySelector('[data-main]').innerText.length > 100", timeout=6000)  # ленивый раздел догружен: иначе снимок ловит сам монтаж
            except Exception: pass
            pr.wait_for_timeout(300)
            SNAP = "() => [...document.querySelectorAll('[data-main] *')].map(e => { const s = getComputedStyle(e); return s.transform + '|' + s.opacity; })"
            s1 = pr.evaluate(SNAP); pr.wait_for_timeout(500); s2 = pr.evaluate(SNAP)  # двигается = значения меняются со временем (статичные повороты и сдвиги не в счёт)
            mv = sum(1 for x, y in zip(s1, s2) if x != y); op = 0
            R.ok(cur[0], "motion-reduce" if (mv or op) else "", f"при reduce остаётся движение: transform {mv}, opacity {op} (через 120 мс)")
            cur[0] = f"anim {sec}"
            o1 = pn.evaluate(OFFS); pn.wait_for_timeout(1350); o2 = pn.evaluate(OFFS)
            moved = [(v[0], max(abs(v[1] - o2[k][1]), abs(v[2] - o2[k][2]), abs(v[3] - o2[k][3]), abs(v[4] - o2[k][4]))) for k, v in o1.items() if k in o2 and v[0] == o2[k][0]]
            bad = [m for m in moved if m[1] > 2]
            R.ok(cur[0], "layoutshift" if bad else "", f"сдвиг раскладки >2 px у {len(bad)} блоков из {len(moved)}, напр. {bad[:2]}")
            pn.wait_for_timeout(700); pr.wait_for_timeout(600)
            a_, b_ = pr.evaluate(NUMS).split("|"), pn.evaluate(NUMS).split("|")
            dif = [(x, y) for x, y in zip(a_, b_) if x != y]
            R.ok(cur[0], "counter" if (dif or len(a_) != len(b_)) else "", f"числа после 2 с не совпали с итоговыми (без анимации): {sec}: {dif[:3]}")
            bars = pn.evaluate(BARS); R.ok(cur[0], "charts" if (bars[1] or bars[2]) else "", f"графики не дорисованы: столбцов {bars[0]}, нулевых {bars[1]}, пустых диаграмм {bars[2]}")
        for c, _ in pg.values(): c.close()
        b.close()
    return R.dump()

# ---------- 6. замедление ----------
def slow_job(_):
    R = Run("slow"); cur = [""]
    base = (args.preview or BASE).rstrip("/")
    with sync_playwright() as pw:
        b = pw.chromium.launch()
        for secs in [["home", "kassa", "sales", "analytics", "lens", "batch"]]:
            c = b.new_context(viewport={"width": 1440, "height": 900}); p = c.new_page(); hook(p, R, lambda: cur[0])
            cd = c.new_cdp_session(p)
            cd.send("Network.enable"); cd.send("Network.emulateNetworkConditions", {"offline": False, "latency": 400, "downloadThroughput": 50000, "uploadThroughput": 25000})  # slow 3G ≈ 400 кбит/с
            cd.send("Emulation.setCPUThrottlingRate", {"rate": 4})
            t0 = time.time(); p.goto(f"{base}/?demo#home", timeout=120000)
            try: p.wait_for_selector(".sp-root", state="detached", timeout=60000)
            except Exception: pass
            try: p.wait_for_function("() => (document.querySelector('[data-main]')||{innerText:''}).innerText.length > 100", timeout=60000)
            except Exception: pass
            cur[0] = f"slow home (загрузка {time.time() - t0:.1f} с)"; R.res(cur[0], [x for x in p.evaluate(CHECK, {"min": 100}) if x[0] in ("empty", "skeleton", "badtext")])
            for sec in secs[1:]:
                cur[0] = f"slow #{sec}"; t1 = time.time(); p.evaluate(f"location.hash='{sec}'")
                try: p.wait_for_function("() => (document.querySelector('[data-main]')||{innerText:''}).innerText.length > 100 && !document.querySelector('[data-main] [data-slot=skeleton], [data-main] .animate-pulse')", timeout=45000); ok = True
                except Exception: ok = False
                R.ok(f"{cur[0]} {time.time() - t1:.1f} с", "" if ok else "slow-stuck", "содержимое не появилось за 45 с (slow 3G, CPU ×4)")
            c.close()
        b.close()
    return R.dump()

def main():
    parts = [x.strip() for x in args.parts.split(",") if x.strip()]; os.makedirs(OUT, exist_ok=True); files = []
    with Pool(5) as pool:
        jobs = []
        if "matrix" in parts: jobs += [pool.apply_async(matrix_job, ((w, h, sc),)) for (w, h) in SIZES for sc in ("dark", "light")]
        if "rapid" in parts: jobs.append(pool.apply_async(rapid_job, (0,)))
        if "clicks" in parts: jobs += [pool.apply_async(clicks_job, (s,)) for s in ([x.strip() for x in args.sections.split(",") if x.strip()] if args.sections else SECTIONS)]
        if "edge" in parts: jobs.append(pool.apply_async(edge_job, (0,)))
        if "anim" in parts: jobs.append(pool.apply_async(anim_job, (0,)))
        if "slow" in parts: jobs.append(pool.apply_async(slow_job, (0,)))
        for j in jobs:
            try: files.append(j.get(timeout=1500))
            except Exception as e: print("job failed:", repr(e)[:200])
    tot, found = 0, {}
    for f in files:
        d = json.load(open(f, encoding="utf-8")); tot += d["checks"]
        for k, v in d["found"].items(): found.setdefault(k, []).extend(v)
    print(f"проверок: {tot}; уникальных находок: {len(found)}")
    for k, v in sorted(found.items()): print(f"- [{k.split('|')[0]}] {k.split('|', 1)[1]} — {len(v)}× напр. {v[:2]}")

if __name__ == "__main__": main()
