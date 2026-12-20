# -*- coding: utf-8 -*-
"""Русские названия групп графа Graphify по файлам, которые в группе преобладают.

Graphify при каждом `graphify update .` заново делит граф на группы и теряет ручные имена,
поэтому имена считаются автоматически: читаем graphify-out/graph.json, для каждой группы берём
преобладающие файлы и самый связанный узел (хаб), пишем graphify-out/.graphify_labels.json и
просим graphify перерисовать отчёт и картинку: `graphify cluster-only . --no-label`.

Запуск из корня репо: python dev/graph_labels.py  (делает и kassa-build).
"""
import json, os, re, subprocess, sys
from collections import Counter, defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "graphify-out")
GRAPH = os.path.join(OUT, "graph.json")
STATE = os.path.join(OUT, ".graphify_groups.json")
# Детальность деления подбирается сама: число групп не должно уменьшаться от обновления к обновлению
# (Leiden при одной и той же детальности «схлопывает» группы, когда граф растёт). Зависимость не монотонная,
# поэтому перебираем набор. Цель = max(MIN_GROUPS, прошлое число), но не больше +10 % за одно обновление.
MIN_GROUPS = 235
RESOLUTIONS = (1.0, 1.2, 1.4, 1.6, 1.8)
# Картинка graph.html: выше этого числа узлов graphify рисует не сам граф, а только кружки групп
# (по умолчанию предел 5000 — граф перешёл его 18.12.2026 и картинка «обеднела»). Держим предел с запасом.
VIZ_NODE_LIMIT = "30000"


def cluster(res: float, viz: bool) -> subprocess.CompletedProcess:
    cmd = ["graphify", "cluster-only", ".", "--no-label", "--resolution", str(res)]
    if not viz: cmd.append("--no-viz")
    env = {**os.environ, "GRAPHIFY_VIZ_NODE_LIMIT": VIZ_NODE_LIMIT}
    return subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True, env=env)


def count_groups() -> int:
    g = json.load(open(GRAPH, encoding="utf-8"))
    return len({str(n.get("community")) for n in g["nodes"]})


def pick_resolution() -> tuple[int, float]:
    """Подбирает детальность под цель; возвращает (цель, детальность)."""
    prev = 0
    try: prev = int(json.load(open(STATE, encoding="utf-8")).get("groups", 0))
    except Exception: pass
    target = max(MIN_GROUPS, min(prev, int(prev * 1.1))) if prev else MIN_GROUPS
    target = max(MIN_GROUPS, target)
    best = None  # (res, groups)
    for res in RESOLUTIONS:
        r = cluster(res, viz=False)
        if r.returncode != 0: continue
        n = count_groups()
        ok, cur_ok = n >= target, best is not None and best[1] >= target
        if best is None or (ok and not cur_ok) or (ok and cur_ok and n < best[1]) or (not ok and not cur_ok and n > best[1]):
            best = (res, n)
    return target, (best[0] if best else 1.0)

SECTION = {"home": "Главная", "kassa": "Касса", "sales": "Продажи", "report": "Отчёт р/с", "pay": "Платежи",
           "tasks": "Задания", "chat": "Чат", "users": "Пользователи", "analytics": "Аналитика", "plan": "План", "lens": "Линзы",
           "recon": "Сверка", "stock": "Склад", "stock-billz": "Склад Billz", "stock-margin": "Склад (файл, маржа)"}
OLD_MOD = {"bz": "Сверка Billz (bz.js)", "rs": "Отчёт р/с (rs.js)", "fm": "Фискальные модули (fm.js)",
           "pay": "Платежи (pay.js)", "tasks": "Задания (tasks.js)", "role": "Роли и пользователи", "att": "Приход (att.js)",
           "splash": "Заставка с логотипом", "tidy": "Чистка (tidy.js)", "test": "Тесты", "billz": "Billz"}
# хабы base.html → раздел старого сайта
OLD_HUB = [("analytic", "Аналитика"), ("cash", "Касса"), ("journal", "Касса: журнал"), ("sale", "Продажи"),
           ("debt", "Продажи: долги"), ("batch", "Склад и партии"), ("margin", "Склад: маржа"), ("pl", "План"),
           ("tpl", "Шаблоны"), ("enhance", "Оформление полей"), ("ls", "Локальные настройки"), ("home", "Главная"),
           ("report", "Отчёт"), ("photo", "Фото листов"), ("render", "Отрисовка")]


def area(path: str) -> str:
    """Человеческое имя области по пути файла."""
    p = path.replace("\\", "/")
    m = re.match(r"web/src/features/([^/]+)/", p)
    if m:
        return "Новая версия: " + SECTION.get(m.group(1), m.group(1))
    if p.startswith("web/src/components/ui/"): return "UI shadcn"
    if p.startswith("web/src/components/"): return "Новая версия: общие компоненты"
    if p.startswith("web/src/lib/") or p in ("web/src/App.tsx", "web/src/main.tsx"): return "Новая версия: каркас и данные"
    if p.startswith("web/scripts/"): return "Скрипты сверок и выгрузок"
    if p.startswith("web/") and p.endswith((".json", ".config.ts", ".d.ts")): return "Настройки web"
    if p.startswith("supabase/functions/"): return "Серверные функции Supabase"
    if p.startswith("supabase/"): return "База: миграции"
    if p.startswith("dev/graph-src/") or p == "dev/base.html": return "Старый сайт: base.html"
    m = re.match(r"dev/([^/]+)/", p)
    if m:
        return "Старый сайт: " + OLD_MOD.get(m.group(1), m.group(1))
    if p.startswith("dev/patch_"): return "Сборка старого сайта: патчи"
    if p.startswith("dev/"): return "Сборка старого сайта"
    if p.startswith("smena/"): return "Киоск смены (Face ID)"
    if p.endswith(".md"): return "Документация"
    return "Прочее"


def main() -> int:
    if not os.path.exists(GRAPH):
        print("graphify-out/graph.json нет — сначала graphify update ."); return 1
    res = 1.0
    if "--no-render" not in sys.argv:
        _, res = pick_resolution()
        r = cluster(res, viz=True)  # итоговое деление: от него считаются имена
        if r.returncode != 0:
            print((r.stderr or r.stdout).strip()); return r.returncode
    g = json.load(open(GRAPH, encoding="utf-8"))
    nodes = g["nodes"]; by_id = {n["id"]: n for n in nodes}
    deg = Counter()
    for e in g.get("links", []):
        deg[e.get("source")] += 1; deg[e.get("target")] += 1
    groups = defaultdict(list)
    for n in nodes:
        groups[str(n.get("community"))].append(n)
    labels, used = {}, Counter()
    for c, ns in groups.items():
        areas = Counter(area(n.get("source_file") or "") for n in ns if n.get("source_file"))
        name = areas.most_common(1)[0][0] if areas else "Прочее"
        hub = max(ns, key=lambda n: deg[n["id"]])
        hub_name = (hub.get("label") or hub["id"]).replace("()", "")
        if name == "Старый сайт: base.html":
            low = hub_name.lower(); sub = next((s for k, s in OLD_HUB if k in low), None)
            name = "Старый сайт: " + (sub or "base.html") + f" ({hub_name})"
        elif name in ("UI shadcn", "Новая версия: общие компоненты", "Новая версия: каркас и данные", "Скрипты сверок и выгрузок",
                      "Настройки web", "Документация", "Прочее") or used[name]:
            name = f"{name} ({hub_name})"
        used[name] += 1
        if used[name] > 1: name = f"{name} {used[name]}"
        labels[c] = name
    with open(os.path.join(OUT, ".graphify_labels.json"), "w", encoding="utf-8") as f:
        json.dump(labels, f, ensure_ascii=False, indent=0)
    with open(STATE, "w", encoding="utf-8") as f:
        json.dump({"groups": len(labels), "resolution": res}, f)
    print(f"групп: {len(labels)}, детальность: {res}")
    if "--no-render" not in sys.argv:
        r = cluster(res, viz=True)  # перерисовка отчёта и картинки с именами
        # .graphify_labels.pending.json — служебный файл самого graphify (запасные имена-хабы, не отслеживается git)
        try: os.remove(os.path.join(OUT, ".graphify_labels.pending.json"))
        except OSError: pass
        if r.returncode != 0:
            print((r.stderr or r.stdout).strip()); return r.returncode
    return 0


if __name__ == "__main__":
    sys.exit(main())
