# Снимки Главной и Продаж для ограниченных ролей (демо) + проверка дыр в мозаике (Pack: по ячейкам сетки) + ошибки консоли.
# Роли: seller(Премиум), cashier(Яшнабад), marketer(C1) — через ?demo&role=..&point=..; права можно добавить &perms=...
# Точки просмотра (с 07.12.2026): marketerV — C1 + Премиум, Яшнабад; cashierV — Яшнабад + Премиум (&view=...).
# Запуск: uv run --no-project -q --with playwright python -X utf8 -I scripts/shots-roles.py http://localhost:5191 [outdir]
import json, os, sys
from playwright.sync_api import sync_playwright
BASE = sys.argv[1]
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(os.path.abspath(__file__)), ".out", "roles"); os.makedirs(OUT, exist_ok=True)
ROLES = [("seller", "Премиум", "plan_view"), ("cashier", "Яшнабад", "plan_view"), ("marketer", "C1", "plan_view"), ("marketer0", "C1", ""),
         ("marketerV", "C1", "", "Премиум,Яшнабад"), ("cashierV", "Яшнабад", "", "Премиум")]
# разделы по роли: маркетолог — ещё аналитика; с точками просмотра — ещё план и задания
SECS = lambda role: ["home", "sales"] + (["analytics"] if role.startswith("marketer") else []) + (["plan", "tasks"] if role.endswith("V") else [])
WIDTHS = [2000, 1440, 1024, 390]
HOLES = """() => { const out = [];
  document.querySelectorAll('[data-main] div.grid').forEach((g) => {
    const kids = [...g.children].filter((k) => k.hasAttribute('data-blk') && getComputedStyle(k).display !== 'none'); if (!kids.length) return;
    const cols = getComputedStyle(g).gridTemplateColumns.split(' ').length, cells = new Set(); let rows = 0;
    kids.forEach((k) => { const cs = getComputedStyle(k), c = cs.gridColumnStart, r = cs.gridRowStart, ce = cs.gridColumnEnd, re = cs.gridRowEnd;
      const c0 = parseInt(c), r0 = parseInt(r), c1 = ce.startsWith('span') ? c0 + parseInt(ce.split(' ')[1]) : parseInt(ce), r1 = re.startsWith('span') ? r0 + parseInt(re.split(' ')[1]) : parseInt(re);
      rows = Math.max(rows, r1 - 1); for (let x = c0; x < c1; x++) for (let y = r0; y < r1; y++) cells.add(x + ',' + y); });
    const miss = []; for (let y = 1; y <= rows; y++) for (let x = 1; x <= cols; x++) if (!cells.has(x + ',' + y)) miss.push(x + ',' + y);
    out.push({ cols, rows, blocks: kids.map((k) => k.getAttribute('data-blk')).join(' '), holes: miss.slice(0, 8) });
  }); return out; }"""
res = {}
with sync_playwright() as pw:
    b = pw.chromium.launch()
    for role, point, perms, *rest in ROLES:
        view = rest[0] if rest else ""
        for w in WIDTHS:
            p = b.new_page(viewport={"width": w, "height": 900}, color_scheme="light" if w < 600 else "dark"); errs = []
            p.on("pageerror", lambda e: errs.append(str(e)[:200])); p.on("console", lambda m: m.type == "error" and errs.append(m.text[:200]))
            for sec in SECS(role):
                errs.clear()
                q = f"?demo&role={role.rstrip('0V')}&point={point}" + (f"&perms={perms}" if perms else "") + (f"&view={view}" if view else "")
                p.goto(f"{BASE}/{q}#{sec}"); p.wait_for_timeout(1800)
                key = f"{role}_{sec}_{w}"; p.screenshot(path=os.path.join(OUT, key + ".png"), full_page=True)
                res[key] = {"errors": list(errs), "hscroll": p.evaluate("document.documentElement.scrollWidth > innerWidth + 1"), "grids": p.evaluate(HOLES)}
            p.close()
    b.close()
bad = {k: v for k, v in res.items() if v["errors"] or v["hscroll"] or any(g["holes"] for g in v["grids"])}
print(json.dumps({"всего": len(res), "проблемы": bad}, ensure_ascii=False, indent=1))
