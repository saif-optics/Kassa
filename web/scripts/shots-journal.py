# Снимки «Журнала продаж по дням» (демо, владелец, день с большим числом чеков) на 2000/1440/1024/390 в обеих темах.
# Запуск: uv run --no-project -q --with playwright python -X utf8 -I scripts/shots-journal.py http://localhost:5191 outdir [day]
import os, sys
from playwright.sync_api import sync_playwright
BASE, OUT = sys.argv[1], sys.argv[2]; DAY = sys.argv[3] if len(sys.argv) > 3 else "2026-11-24"; os.makedirs(OUT, exist_ok=True)
with sync_playwright() as pw:
    b = pw.chromium.launch()
    for w in (2000, 1440, 1024, 390):
        for th in ("light", "dark"):
            p = b.new_page(viewport={"width": w, "height": 900}, color_scheme=th)
            p.goto(f"{BASE}/?demo#sales?day={DAY}"); p.wait_for_timeout(2000)
            if w < 640: p.get_by_role("button", name="Журнал").first.click(); p.wait_for_timeout(600)
            card = p.locator("section", has=p.get_by_role("heading", name="Журнал продаж по дням")).last
            card.scroll_into_view_if_needed(); p.wait_for_timeout(400)
            card.screenshot(path=os.path.join(OUT, f"journal_{w}_{th}.png"))
            print(w, th, "hscroll", p.evaluate("document.documentElement.scrollWidth > innerWidth + 1")); p.close()
    b.close()
