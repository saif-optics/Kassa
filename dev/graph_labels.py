# -*- coding: utf-8 -*-
"""Русские названия групп графа Graphify по файлам, которые в группе преобладают.

Graphify при каждом `graphify update .` заново делит граф на группы и теряет ручные имена,
поэтому имена считаются автоматически: читаем graphify-out/graph.json, для каждой группы берём
преобладающие файлы и самый связанный узел (хаб), пишем graphify-out/.graphify_labels.json и
просим graphify перерисовать отчёт и картинку: `graphify cluster-only . --no-label`.

Запуск из корня репо: python dev/graph_labels.py  (делает и kassa-build).
"""
import json, os, re, subprocess, sys, random
from collections import Counter, defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "graphify-out")
GRAPH = os.path.join(OUT, "graph.json")
STATE = os.path.join(OUT, ".graphify_groups.json")
# Детальность деления подбирается сама: число групп не должно уменьшаться от обновления к обновлению
# (Leiden при одной и той же детальности «схлопывает» группы, когда граф растёт). Зависимость не монотонная,
# поэтому перебираем набор. Цель = max(MIN_GROUPS, прошлое число), но не больше +10 % за одно обновление.
# 20.12.2026: чужая библиотека распознавания лиц (smena/vendor, 1801 узел) убрана из графа через .graphifyignore;
# из прежних 237 групп 134 целиком состояли из её файлов, поэтому пол = 237 − 134 = 103 (а не 235, иначе группы раздувались бы искусственно).
MIN_GROUPS = 103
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
           "recon": "Сверка", "office": "Офис", "att": "Приход", "stock": "Склад", "stock-billz": "Склад Billz", "stock-margin": "Склад (файл, маржа)"}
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

# ---------------------------------------------------------------------------------------------
# Объяснение каждой точки (без LLM, только из кода и рёбер графа): что это, где, что делает, связи.
# Результат: подсказка при наведении (title), блок «Объяснение» в панели справа, файл .graphify_explain.json.
# ---------------------------------------------------------------------------------------------
EXPL_MARK = "/*kassa-explain*/"
DIRECTIVE = re.compile(r"eslint|@ts-|prettier-ignore|istanbul|vite-ignore|biome-ignore|webpackChunk|^\W*region\b|^\W*endregion\b|^[-=_*#/ ]{3,}$|^\s*(noqa|type:\s*ignore|pylint|fmt:)", re.I)
_FILES: dict = {}


def _lines(rel: str) -> list:
    if rel not in _FILES:
        try: _FILES[rel] = open(os.path.join(ROOT, rel), encoding="utf-8", errors="replace").read().split("\n")
        except OSError: _FILES[rel] = []
    return _FILES[rel]


def _clean(parts: list, limit: int = 300) -> str:
    out = []
    for t in parts:
        t = t.strip()
        if not t or DIRECTIVE.search(t): continue
        out.append(t)
    txt = re.sub(r"\s+", " ", " ".join(out)).strip()
    if len(txt) > limit:
        cut = txt[:limit].rsplit(" ", 1)[0].rstrip(",;:—-")
        txt = cut + "…"
    return txt


def _line_comment(l: str, ext: str):
    """Текст строки-комментария или None."""
    t = l.strip()
    if ext in ("py", "yml", "yaml", "ps1", "pre-commit", "sh") or ext.endswith("pre-commit"):
        if t.startswith("#") and not t.startswith("#!"): return t.lstrip("#").strip()
        return None
    if ext == "sql":
        return t[2:].strip() if t.startswith("--") else None
    if t.startswith("//"): return t.lstrip("/").strip()
    return None


def _block_above(lines: list, idx: int, ext: str) -> list:
    """Комментарий, стоящий вплотную над строкой idx (0-based). Возвращает список строк текста."""
    i = idx - 1
    while i >= 0 and lines[i].strip().startswith("@") and ext == "py": i -= 1  # декораторы Python
    if i < 0: return []
    t = lines[i].strip()
    if t.endswith("*/") and ext not in ("py", "sql"):  # блок /** … */
        j = i
        while j >= 0 and "/*" not in lines[j]: j -= 1
        if j < 0 or i - j > 40: return []
        blk = lines[j:i + 1]
        return [re.sub(r"^\s*(/\*+|\*+/?|\*)\s?", "", re.sub(r"\*+/\s*$", "", b)) for b in blk]
    got = []
    while i >= 0:
        c = _line_comment(lines[i], ext)
        if c is None: break
        got.append(c); i -= 1
    return list(reversed(got))


def _docstring(lines: list, idx: int) -> list:
    """Python: строка с тремя кавычками сразу после def/class."""
    k = idx
    while k < min(idx + 6, len(lines)) and not lines[k].rstrip().endswith(":"): k += 1
    k += 1
    if k >= len(lines): return []
    t = lines[k].strip()
    m = re.match(r"^[rRuU]?(\"\"\"|\'\'\')(.*)$", t)
    if not m: return []
    q, rest = m.group(1), m.group(2)
    if q in rest: return [rest.split(q)[0]]
    got = [rest]
    for l in lines[k + 1:k + 25]:
        if q in l: got.append(l.split(q)[0]); break
        got.append(l)
    return got


def _file_header(rel: str, ext: str) -> str:
    lines = _lines(rel)
    i = 0
    while i < min(len(lines), 12):
        t = lines[i].strip()
        if not t or t.startswith(("#!", "'use ", '"use ', "# -*-")) or (t.startswith("/*") and DIRECTIVE.search(t)): i += 1; continue
        break
    if i >= len(lines): return ""
    t = lines[i].strip()
    if ext == "py":
        m = re.match(r"^[rRuU]?(\"\"\"|\'\'\')(.*)$", t)
        if m:
            q, rest = m.group(1), m.group(2)
            if q in rest: return _clean([rest.split(q)[0]])
            got = [rest]
            for l in lines[i + 1:i + 30]:
                if q in l: got.append(l.split(q)[0]); break
                got.append(l)
            return _clean(got)
    if t.startswith("/*") and ext not in ("py", "sql"):
        got, j = [], i
        while j < len(lines) and j - i < 40:
            got.append(re.sub(r"^\s*(/\*+|\*+/?|\*)\s?", "", re.sub(r"\*+/\s*$", "", lines[j])))
            if "*/" in lines[j]: break
            j += 1
        return _clean(got)
    got, j = [], i
    while j < len(lines):
        c = _line_comment(lines[j], ext)
        if c is None: break
        got.append(c); j += 1
    return _clean(got)


def _trailing(l: str, ext: str) -> str:
    """Комментарий в конце самой строки определения (вне кавычек)."""
    mark = "#" if ext == "py" else ("--" if ext == "sql" else "//")
    pos = l.find(" " + mark + " ")
    if pos < 0: return ""
    before = l[:pos]
    if any(before.count(q) % 2 for q in ("'", '"', "`")): return ""
    return l[pos + len(mark) + 2:].strip()


def _role(path: str) -> str:
    p = path.replace("\\", "/")
    if p.startswith("web/scripts/") and re.search(r"-(check|parity)\.ts$", p): return "проверка расчётов"
    if p.startswith("supabase/functions/"): return "серверная функция"
    if p.startswith("supabase/migrations/"): return "изменение базы"
    if p.startswith("supabase/tests/"): return "тест базы"
    return ""


def _where(n: dict) -> str:
    sf = n.get("source_file") or ""
    if not sf: return "не из нашего кода"
    a = area(sf)
    if a.startswith("Новая версия: "):
        a = ("Раздел сайта «" if "/features/" in sf else "Сайт, «") + a[len("Новая версия: "):] + "»"
    loc = (n.get("source_location") or "").lstrip("L")
    return f"{a} · {sf}" + (f", строка {loc}" if loc.isdigit() else "")


def _kind(n: dict, defline: str) -> str:
    ft, label, sf = n.get("file_type"), n.get("label") or "", n.get("source_file") or ""
    ext = sf.rsplit(".", 1)[-1] if "." in os.path.basename(sf) else ""
    role = _role(sf)
    if ft == "document": return "Раздел документа" if n.get("node_kind") == "heading" else "Документ"
    if ft == "rationale": return "Пояснение в коде"
    if ft == "concept" or n.get("external"): return "Подключаемая библиотека (не наш код)"
    if not sf: return "Внешнее понятие (не наш код)"
    base = os.path.basename(sf)
    loc = n.get("source_location") or ""
    if (label == base or label.endswith(("." + ext)) and loc in ("L1", "") and ext) and re.search(r"\.(ts|tsx|js|py|sql|ps1|yml|json)$", label):
        return ("Файл: " + role) if role else "Файл"
    d = defline.strip()
    name = label.replace("()", "")
    if ext in ("tsx", "ts") and re.match(r"^(export\s+)?(declare\s+)?(type|interface)\b", d): return "Описание данных (тип)"
    if re.match(r"^(export\s+)?(default\s+)?(abstract\s+)?class\b", d) or d.startswith("class "): return "Класс"
    if ext == "tsx" and name[:1].isupper() and not re.fullmatch(r"[A-Z0-9_]+", name) and label.endswith("()") or (ext == "tsx" and name[:1].isupper() and n.get("_callable") and not re.fullmatch(r"[A-Z0-9_]+", name)):
        return "Экран / часть экрана"
    if re.match(r"^use[A-Z]", name): return "Функция-«хук» (общая логика экрана)"
    if label.endswith("()") or n.get("_callable"): return "Функция" + (f" ({role})" if role else "")
    if re.fullmatch(r"[A-Z][A-Z0-9_]+", name): return "Константа (настройка)" + (f" ({role})" if role else "")
    return "Значение / объект" + (f" ({role})" if role else "")


def _rels(g: dict):
    out, inn = defaultdict(Counter), defaultdict(Counter)
    lab = {n["id"]: (n.get("label") or n["id"]) for n in g["nodes"]}
    contains = Counter()
    for e in g.get("links", []):
        s, t, r = e.get("source"), e.get("target"), e.get("relation")
        if s not in lab or t not in lab or s == t: continue
        if r == "contains": contains[s] += 1; continue
        if r in ("calls", "indirect_call", "references", "dynamic_import"): out[s][t] += 1
        if r in ("calls", "indirect_call", "references", "imports", "imports_from", "re_exports", "dynamic_import"): inn[t][s] += 1
        if r in ("imports", "imports_from"): out[s][t] += 1
    return lab, out, inn, contains


def _names(cnt: Counter, lab: dict, deg: Counter, top: int = 5) -> str:
    seen, items = set(), []
    for nid, _ in sorted(cnt.items(), key=lambda kv: (-kv[1], -deg[kv[0]], lab[kv[0]])):
        nm = lab[nid].replace("()", "")
        if nm in seen: continue
        seen.add(nm); items.append(nm)
    if not items: return ""
    s = ", ".join(items[:top])
    return f"{s} (всего {len(items)})"


def build_explain(g: dict) -> dict:
    lab, out, inn, contains = _rels(g)
    deg = Counter()
    for e in g.get("links", []):
        deg[e.get("source")] += 1; deg[e.get("target")] += 1
    res = {}
    for n in g["nodes"]:
        sf = n.get("source_file") or ""
        ext = (os.path.basename(sf).rsplit(".", 1)[-1] if "." in os.path.basename(sf) else os.path.basename(sf))
        loc = (n.get("source_location") or "").lstrip("L")
        lines = _lines(sf) if sf else []
        idx = int(loc) - 1 if loc.isdigit() and lines and int(loc) - 1 < len(lines) else None
        defline = lines[idx] if idx is not None else ""
        kind = _kind(n, defline)
        what, cover = "", "none"
        if n.get("file_type") == "rationale":
            what, cover = _clean([n.get("label") or ""]), "own"
        elif n.get("file_type") == "concept" or n.get("external") or not sf:
            what, cover = "Готовый модуль, который подключает наш код; сам он в проекте не написан.", "ext"
        elif n.get("file_type") == "document" and idx is not None:
            body = []
            for l in lines[idx + 1:idx + 12]:
                t = l.strip()
                if t.startswith("#") and body: break
                if t.startswith("#") or not t or t.startswith(("```", "|", "---")):
                    if body: break
                    continue
                body.append(re.sub(r"[*_`]", "", t.lstrip("-> ")))
            what = _clean(body)
            cover = "own" if what else "none"
        elif kind.startswith(("Файл", "Документ")):
            what = _file_header(sf, ext)
            cover = "own" if what else "none"
        elif idx is not None:
            parts = _block_above(lines, idx, ext)
            if ext == "py" and not _clean(parts): parts = _docstring(lines, idx)
            what = _clean(parts)
            if not what:
                tr = _trailing(defline, ext)
                what = _clean([tr]) if tr else ""
            if what: cover = "own"
        if not what and cover == "none" and sf and idx is not None or (not what and cover == "none" and sf):
            hdr = _file_header(sf, ext)
            if hdr: what, cover = "о файле: " + hdr, "file"
        if not what: what = "описания в коде нет"
        nid = n["id"]
        calls = _names(out[nid], lab, deg)
        used = _names(inn[nid], lab, deg)
        rows = [["Что это", kind], ["Где", _where(n)], ["Что делает", what]]
        if kind.startswith("Файл") and contains[nid]: rows.append(["Внутри", f"{contains[nid]} частей (функции, значения)"])
        if calls: rows.append(["Вызывает" if not kind.startswith("Файл") else "Подключает", calls])
        if used: rows.append(["Его используют" if not kind.startswith("Файл") else "Файл подключают", used])
        first = re.split(r"(?<=[.!?…])\s", what, maxsplit=1)[0][:140]
        short = f"{kind} · {area(sf).replace('Новая версия: ', '') if sf else 'внешнее'} · {first}"
        res[nid] = {"rows": rows, "title": short, "cover": cover}
    return res


def _js(obj) -> str:
    """JSON, безопасный для вставки в <script>: без <, >, & и разделителей строк."""
    return (json.dumps(obj, ensure_ascii=False, separators=(",", ":"))
            .replace("<", "\\u003c").replace(">", "\\u003e").replace("&", "\\u0026")
            .replace("\u2028", "\\u2028").replace("\u2029", "\\u2029"))


def apply_explain(g: dict) -> None:
    html_path = os.path.join(OUT, "graph.html")
    ex = build_explain(g)
    with open(os.path.join(OUT, ".graphify_explain.json"), "w", encoding="utf-8") as f:
        json.dump({k: ex[k]["rows"] for k in sorted(ex)}, f, ensure_ascii=False, indent=0)
    if not os.path.exists(html_path):
        print("ПРЕДУПРЕЖДЕНИЕ: graph.html нет — объяснения не вставлены"); return
    h = open(html_path, encoding="utf-8").read()
    m = re.search(r"^const RAW_NODES = (\[.*\]);$", h, re.M)
    if not m:
        print("ПРЕДУПРЕЖДЕНИЕ: в graph.html не найден RAW_NODES — подсказки не поставлены"); return
    raw = json.loads(m.group(1))
    for rn in raw:
        e = ex.get(rn["id"])
        if e: rn["title"] = e["title"]
    h = h[:m.start()] + "const RAW_NODES = " + _js(raw) + ";" + h[m.end():]
    expl_js = EXPL_MARK + "const EXPL = " + _js({k: v["rows"] for k, v in ex.items()}) + ";"
    first = EXPL_MARK in h
    if first:
        h = re.sub(r"^" + re.escape(EXPL_MARK) + r"const EXPL = .*;$", lambda _: expl_js, h, count=1, flags=re.M)
    else:
        line = re.search(r"^const RAW_NODES = .*$", h, re.M)
        h = h[:line.end()] + "\n" + expl_js + h[line.end():]
        # блок «Объяснение» в панели справа (showInfo)
        anchor = "  let html = `<div class=\"field\"><b>${esc(n.label)}</b></div>`;\n"
        block = ("  if (typeof EXPL !== 'undefined' && EXPL[nodeId]) {\n"
                 "    html += '<div class=\"expl\"><div class=\"expl-h\">Объяснение</div>' + EXPL[nodeId].map(r => '<div class=\"expl-row\"><b>' + esc(r[0]) + ':</b> ' + esc(r[1]) + '</div>').join('') + '</div>';\n"
                 "  }\n")
        if anchor in h:
            h = h.replace(anchor, anchor + block, 1)
            # служебные строки старого блока заменяем русскими
            for a, b in [("Type: ${esc(n.file_type || 'unknown')}", "Тип в графе: ${esc(n.file_type || '?')}"),
                         ("Community: ${esc(n.community_name || '')}", "Группа: ${esc(n.community_name || '')}"),
                         ("Source: ${esc(n.source_file || '-')}", "Файл: ${esc(n.source_file || '-')}"),
                         ("Members: ${esc(n.member_count)}", "Точек в группе: ${esc(n.member_count)}"),
                         ("Degree: ${n.degree}", "Связей: ${n.degree}"),
                         ("Neighbors (${neighborIds.length})", "Соседние точки (${neighborIds.length})")]:
                h = h.replace(a, b)
        else:
            print("ПРЕДУПРЕЖДЕНИЕ: в graph.html не найдено место вставки в showInfo — панель без блока «Объяснение» (подсказки есть)")
        css = ("  #info-content .expl { margin: 8px 0; padding: 8px 10px; border-radius: 6px; background: var(--bg); border: 1px solid var(--border); }\n"
               "  #info-content .expl-h { font-size: 11px; color: var(--text-2); text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 4px; }\n"
               "  #info-content .expl-row { margin-bottom: 5px; word-break: break-word; }\n"
               "  #sidebar { width: 340px; }\n")
        if "</style>" in h: h = h.replace("</style>", css + "</style>", 1)
        else: print("ПРЕДУПРЕЖДЕНИЕ: нет </style> — стили панели не добавлены")
        tr = [('<html lang="en">', '<html lang="ru">'),
              ("<title>graphify - graphify-out/graph.html</title>", "<title>Карта кода Кассы Оптики</title>"),
              ("<h3>Node Info</h3>", "<h3>О точке</h3>"),
              ("Click a node to inspect it", "Нажмите на точку — появится объяснение"),
              ("<h3>Communities</h3>", "<h3>Группы</h3>"),
              ("Select All</label>", "Все</label>"),
              ('placeholder="Search nodes..."', 'placeholder="Поиск по названию…"'),
              (">Light</button>", ">Светлая</button>"), (">Dark</button>", ">Тёмная</button>"), (">System</button>", ">Как в системе</button>")]
        for a, b in tr:
            if a not in h: print(f"ПРЕДУПРЕЖДЕНИЕ: не найдена строка «{a}» — перевод пропущен")
            h = h.replace(a, b)
        h, k = re.subn(r"(\d+) nodes &middot; (\d+) edges &middot; (\d+) communities", r"\1 точек &middot; \2 связей &middot; \3 групп", h)
        if not k: print("ПРЕДУПРЕЖДЕНИЕ: не найдена подпись «N nodes · M edges · K communities»")
    open(html_path, "w", encoding="utf-8").write(h)
    cnt = Counter(v["cover"] for v in ex.values())
    print(f"объяснения: всего {len(ex)}, свой комментарий {cnt['own']}, «о файле» {cnt['file']}, внешние {cnt['ext']}, описания нет {cnt['none']}")


NOINDEX = '<meta name="robots" content="noindex, nofollow">'


# Страницы карты кода выложены на Pages: закрываем их от поисковиков (повторный запуск тег не дублирует)
def apply_noindex() -> None:
    for name in ("graph.html", "GRAPH_TREE.html"):
        path = os.path.join(OUT, name)
        if not os.path.exists(path):
            continue
        h = open(path, encoding="utf-8").read()
        if NOINDEX in h:
            continue
        h, k = re.subn(r"(<meta charset=[^>]*>)", lambda m: m.group(1) + "\n" + NOINDEX, h, count=1, flags=re.I)
        if not k:
            print(f"ПРЕДУПРЕЖДЕНИЕ: в {name} нет <meta charset> — запрет индексации не вставлен"); continue
        open(path, "w", encoding="utf-8").write(h)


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
    apply_explain(json.load(open(GRAPH, encoding="utf-8")))
    apply_noindex()
    return 0


if __name__ == "__main__":
    sys.exit(main())
