# -*- coding: utf-8 -*-
"""Картинка graph.html: упорядоченный вид «раздел → группа → точки» без физики.

Раскладка считается здесь (детерминированно), страница собирается заново из graph.json, имён групп и объяснений,
поэтому повторный запуск ничего не дублирует. Из прежней страницы graphify берётся только подключение vis-network.
Вызывается из dev/graph_labels.py.
"""
import colorsys, json, math, os, re
from collections import Counter, defaultdict

# Разделы в постоянном порядке с оттенком цвета (0-360) и насыщенностью — цвет раздела не меняется между сборками
SECTIONS = {
    "Касса": (130, .62), "Продажи": (212, .78), "Платежи": (32, .88), "Аналитика": (265, .66), "Линзы": (290, .45),
    "План": (176, .65), "Главная": (52, .82), "Отчёт р/с": (196, .72), "Сверка": (342, .72), "Склад": (92, .50),
    "Задания": (12, .80), "Чат": (232, .72), "Офис": (312, .60), "Пользователи и приход": (156, .45),
    "Киоск смены (Face ID)": (74, .80), "Серверные функции и база": (156, .80), "Общие компоненты и каркас": (220, .22),
    "Скрипты проверок": (24, .35), "Документация": (48, .28), "Прочее": (0, .0),
}
FEATURES = {"kassa": "Касса", "sales": "Продажи", "pay": "Платежи", "analytics": "Аналитика", "lens": "Линзы", "plan": "План",
            "home": "Главная", "report": "Отчёт р/с", "recon": "Сверка", "stock": "Склад", "stock-billz": "Склад",
            "stock-margin": "Склад", "tasks": "Задания", "chat": "Чат", "office": "Офис", "users": "Пользователи и приход",
            "att": "Пользователи и приход"}
# Если vis-network не нашёлся в странице graphify — то же подключение, что она ставит сама
VIS_TAG = ('<script src="https://unpkg.com/vis-network@9.1.6/standalone/umd/vis-network.min.js"\n'
           '        integrity="sha384-Ux6phic9PEHJ38YtrijhkzyJ8yQlH8i/+buBR8s3mAZOJrP1gwyvAcIYl3GWtpX1"\n'
           '        crossorigin="anonymous"></script>')
STEP = 11.0        # шаг спирали между точками группы
GROUP_GAP = 30.0   # зазор между «цветками» внутри раздела
SECTION_GAP = 80.0 # зазор между разделами
GOLDEN = math.radians(137.50776)


def section_of(path: str) -> str:
    """Раздел картинки по пути файла."""
    p = path.replace("\\", "/")
    m = re.match(r"web/src/features/([^/]+)/", p)
    if m: return FEATURES.get(m.group(1), "Прочее")
    if p.startswith("web/src/"): return "Общие компоненты и каркас"
    if p.startswith("web/scripts/"): return "Скрипты проверок"
    if p.startswith("smena/"): return "Киоск смены (Face ID)"
    if p.startswith("supabase/"): return "Серверные функции и база"
    if p.endswith(".md") or p.startswith(("docs/", ".claude/")): return "Документация"
    return "Прочее"


def pack(radii: list, gap: float, stretch: float) -> list:
    """Укладка кругов без наложений: по порядку, каждый — в первое свободное место на раскручивающейся спирали."""
    placed, out = [], []
    for r in radii:
        theta, step = 0.0, max(8.0, gap / 4)
        while True:
            d = step * theta / (2 * math.pi) * 1.5
            x, y = d * math.cos(theta) * stretch, d * math.sin(theta)
            if all((x - px) ** 2 + (y - py) ** 2 >= (r + pr + gap) ** 2 for px, py, pr in placed): break
            theta += step / max(d, step)
        placed.append((x, y, r)); out.append((x, y))
    return out


def shade(hue: float, sat: float, i: int) -> str:
    """Оттенок группы внутри раздела: соседние группы различаются светлотой и чуть тоном."""
    light = (.56, .70, .46, .63, .51, .76)[i % 6]
    h = (hue + (0, 9, -9, 5, -5)[i % 5]) % 360
    r, g, b = colorsys.hls_to_rgb(h / 360, light if sat else light * .9, sat)
    return "#%02x%02x%02x" % (round(r * 255), round(g * 255), round(b * 255))


def layout(g: dict, labels: dict) -> dict:
    """Координаты точек, групп и разделов; возвращает данные для страницы."""
    nodes = sorted(g["nodes"], key=lambda n: n["id"])  # порядок в graph.json плавает между запусками
    index = {n["id"]: i for i, n in enumerate(nodes)}
    pairs = set()
    for e in g.get("links", []):
        a, b = index.get(e.get("source")), index.get(e.get("target"))
        if a is not None and b is not None and a != b: pairs.add((min(a, b), max(a, b)))
    pairs = sorted(pairs)
    deg = Counter()
    for a, b in pairs:
        deg[a] += 1; deg[b] += 1

    members = defaultdict(list)
    for i, n in enumerate(nodes):
        members[str(n.get("community"))].append(i)
    by_section = defaultdict(list)
    for c, ids in members.items():
        cnt = Counter(section_of(nodes[i].get("source_file") or "") for i in ids if nodes[i].get("source_file"))
        sec = min(cnt, key=lambda s: (-cnt[s], s)) if cnt else "Прочее"
        ids.sort(key=lambda i: (-deg[i], nodes[i].get("label") or "", nodes[i]["id"]))
        by_section[sec].append(c)

    secs = []
    for name in SECTIONS:
        comms = by_section.get(name)
        if not comms: continue
        comms.sort(key=lambda c: (-len(members[c]), nodes[members[c][0]].get("label") or "", nodes[members[c][0]]["id"]))
        radii = [STEP * math.sqrt(len(members[c])) + STEP for c in comms]
        pos = pack(radii, GROUP_GAP, 1.0)
        cx = (min(x - r for (x, _), r in zip(pos, radii)) + max(x + r for (x, _), r in zip(pos, radii))) / 2
        cy = (min(y - r for (_, y), r in zip(pos, radii)) + max(y + r for (_, y), r in zip(pos, radii))) / 2
        pos = [(x - cx, y - cy) for x, y in pos]
        rad = max(math.hypot(x, y) + r for (x, y), r in zip(pos, radii)) + STEP * 2
        secs.append({"name": name, "comms": comms, "pos": pos, "radii": radii, "r": rad,
                     "count": sum(len(members[c]) for c in comms)})
    secs.sort(key=lambda s: (-s["count"], s["name"]))  # крупные — в центре
    centers = pack([s["r"] for s in secs], SECTION_GAP, 1.35)  # растянуто по ширине под экран

    out_nodes, groups, sections = [None] * len(nodes), [], []
    for si, (s, (sx, sy)) in enumerate(zip(secs, centers)):
        hue, sat = SECTIONS[s["name"]]
        base = shade(hue, sat, 0)
        sections.append({"name": s["name"], "x": round(sx), "y": round(sy), "r": round(s["r"]), "color": base, "count": s["count"]})
        for k, (c, (gx, gy), gr) in enumerate(zip(s["comms"], s["pos"], s["radii"])):
            ids = members[c]
            x0, y0, color, gi = sx + gx, sy + gy, shade(hue, sat, k), len(groups)
            hub = (nodes[ids[0]].get("label") or nodes[ids[0]]["id"]).replace("()", "")
            groups.append({"name": labels.get(c, "Группа " + c), "hub": hub, "s": si, "x": round(x0), "y": round(y0),
                           "r": round(gr), "color": color, "count": len(ids)})
            for j, i in enumerate(ids):
                d, a = STEP * math.sqrt(j + .35) if len(ids) > 1 else 0.0, j * GOLDEN
                size = 3.4 + min(3.2, math.sqrt(deg[i]) * .5) + (1.8 if j == 0 else 0)
                n = nodes[i]
                out_nodes[i] = [n["id"], n.get("label") or n["id"], round(x0 + d * math.cos(a), 1), round(y0 + d * math.sin(a), 1),
                                round(size, 1), gi, n.get("source_file") or "", n.get("file_type") or ""]
    return {"nodes": out_nodes, "edges": pairs, "groups": groups, "sections": sections,
            "links": len(g.get("links", []))}


def render(html_path: str, g: dict, labels: dict, ex: dict, noindex: str, js) -> None:
    """Собирает graph.html заново: раскладка, объяснения, панель."""
    vis = VIS_TAG
    if os.path.exists(html_path):
        m = re.search(r'<script src="[^"]*vis-network[^"]*"[^>]*></script>', open(html_path, encoding="utf-8").read())
        if m: vis = m.group(0)
    d = layout(g, labels)
    stats = f"{len(d['nodes'])} точек &middot; {d['links']} связей &middot; {len(d['groups'])} групп"
    data = ("const NODES = " + js(d["nodes"]) + ";\n"
            "const EDGES = " + js(d["edges"]) + ";\n"
            "const GROUPS = " + js(d["groups"]) + ";\n"
            "const SECTIONS = " + js(d["sections"]) + ";\n"
            "const EXPL = " + js({k: ex[k]["rows"] for k in sorted(ex)}) + ";\n"
            "const TITLES = " + js({k: ex[k]["title"] for k in sorted(ex)}) + ";")
    h = (PAGE.replace("__NOINDEX__", noindex).replace("__VIS__", vis).replace("__STATS__", stats)
         .replace("__DATA__", data))
    with open(html_path, "w", encoding="utf-8") as f:
        f.write(h)
    print("раскладка: " + ", ".join(
        f"{s['name']} — {sum(1 for gr in d['groups'] if gr['s'] == i)} гр./{s['count']}" for i, s in enumerate(d["sections"])))


PAGE = r"""<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="UTF-8">
__NOINDEX__
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Карта кода Кассы Оптики</title>
__VIS__
<style>
  :root { --bg:#0f0f1a; --panel:#1a1a2ef2; --card:#12121f; --border:#2a2a4e; --text:#e8e8f0; --text-2:#a2a2b8; --hit:#ff4d4f; }
  [data-theme="light"] { --bg:#ffffff; --panel:#f8f9faf2; --card:#ffffff; --border:#d9dee5; --text:#1d1f24; --text-2:#646b78; --hit:#d9141c; }
  * { box-sizing:border-box; margin:0; padding:0; }
  body { background:var(--bg); color:var(--text); font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif; height:100vh; height:100dvh; overflow:hidden; }
  #graph { position:absolute; inset:0; }
  #panel { position:absolute; left:12px; top:12px; bottom:12px; width:320px; display:flex; flex-direction:column; background:var(--panel); border:1px solid var(--border); border-radius:14px; box-shadow:0 8px 30px #0004; overflow:hidden; z-index:5; }
  body.closed #panel { display:none; }
  #open { position:absolute; left:12px; top:12px; z-index:4; display:none; }
  body.closed #open { display:block; }
  button { font:inherit; font-size:12px; color:var(--text); background:var(--card); border:1px solid var(--border); border-radius:8px; padding:6px 10px; cursor:pointer; }
  button:hover { border-color:#4e79a7; }
  button[aria-pressed="true"] { background:#4e79a7; border-color:#4e79a7; color:#fff; }
  .head { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:10px 12px 6px; font-weight:600; font-size:14px; }
  .row { display:flex; gap:6px; padding:0 12px 8px; align-items:center; }
  .row > button { flex:1; }
  #search { width:100%; font:inherit; font-size:13px; color:var(--text); background:var(--card); border:1px solid var(--border); border-radius:8px; padding:8px 10px; outline:none; }
  #search:focus { border-color:#4e79a7; }
  label.check { display:flex; gap:7px; align-items:center; font-size:12px; color:var(--text-2); cursor:pointer; user-select:none; }
  #info { display:none; border-top:1px solid var(--border); padding:10px 12px; max-height:45%; overflow:auto; flex-shrink:0; font-size:12.5px; line-height:1.5; }
  #info.on { display:block; }
  #info h3, #list h3 { font-size:11px; color:var(--text-2); text-transform:uppercase; letter-spacing:.06em; margin-bottom:6px; }
  #info .name { font-weight:600; font-size:13.5px; word-break:break-word; }
  .expl-row { margin-top:4px; word-break:break-word; }
  .nb { display:block; padding:2px 7px; margin:2px 0; cursor:pointer; border-left:3px solid; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .nb:hover { background:var(--border); }
  #list { flex:1; overflow-y:auto; border-top:1px solid var(--border); padding:10px 8px; }
  .item { display:flex; align-items:center; gap:8px; width:100%; text-align:left; background:none; border-color:transparent; padding:5px 6px; font-size:12.5px; }
  .item .t { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .item .c { color:var(--text-2); font-size:11px; }
  .dot { width:11px; height:11px; border-radius:50%; flex-shrink:0; }
  .sec { display:flex; align-items:center; } .sec .item { flex:1; min-width:0; font-weight:600; }
  .more { background:none; border:none; color:var(--text-2); width:28px; flex-shrink:0; }
  .subs { display:none; padding-left:18px; } .subs.on { display:block; }
  #stats { padding:8px 12px; border-top:1px solid var(--border); font-size:11px; color:var(--text-2); }
  #chip { position:absolute; left:12px; right:12px; bottom:12px; z-index:4; display:none; text-align:left; padding:10px 12px; }
  /* свои стили vis-network добавляет позже, поэтому селектор точнее */
  body div.vis-tooltip { position:absolute; max-width:340px; white-space:normal; overflow-wrap:break-word; padding:7px 10px; border-radius:8px; font:12px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif; background:var(--card); color:var(--text); border:1px solid var(--border); box-shadow:0 4px 16px #0005; pointer-events:none; z-index:6; }
  @media (max-width:700px) {
    #panel { left:6px; top:6px; bottom:6px; width:calc(100% - 12px); }
    body.closed #chip.on { display:block; }
    .vis-tooltip { display:none !important; }
  }
</style>
<script>
(function () {
  var pref = null;
  try { pref = localStorage.getItem('graphify-theme'); } catch (e) {}
  var light = pref === 'light' || (pref === 'system' && window.matchMedia && matchMedia('(prefers-color-scheme: light)').matches);
  document.documentElement.setAttribute('data-theme', light ? 'light' : 'dark');
})();
</script>
</head>
<body>
<div id="graph"></div>
<button id="open" type="button">Разделы и поиск</button>
<button id="chip" type="button"></button>
<aside id="panel">
  <div class="head"><span>Карта кода</span><button id="close" type="button">Свернуть</button></div>
  <div class="row"><input id="search" type="text" placeholder="Поиск: точка, группа, файл…" autocomplete="off"></div>
  <div class="row"><button id="all" type="button">Весь граф</button></div>
  <div class="row"><label class="check"><input type="checkbox" id="links">Показать все связи</label></div>
  <div class="row" role="group" aria-label="Тема">
    <button type="button" data-theme-choice="light">Светлая</button>
    <button type="button" data-theme-choice="dark">Тёмная</button>
    <button type="button" data-theme-choice="system">Как в системе</button>
  </div>
  <div id="info"></div>
  <div id="list"></div>
  <div id="stats">__STATS__</div>
</aside>
<script>
__DATA__

// экранирование перед вставкой в innerHTML
const esc = s => String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
const $ = id => document.getElementById(id);
const phone = () => innerWidth <= 700;
const ID = new Map(NODES.map((n, i) => [n[0], i]));
const ADJ = NODES.map(() => []);
EDGES.forEach(([a, b]) => { ADJ[a].push(b); ADJ[b].push(a); });
// на узком высоком экране раскладка поворачивается набок: так граф крупнее
if (innerHeight > innerWidth * 1.2) {
  NODES.forEach(n => { [n[2], n[3]] = [n[3], n[2]]; });
  [...GROUPS, ...SECTIONS].forEach(o => { [o.x, o.y] = [o.y, o.x]; });
}
const color = i => GROUPS[NODES[i][5]].color;
const INNER = GROUPS.map(() => []), OUTER = [];
EDGES.forEach(e => { const g = NODES[e[0]][5]; if (g === NODES[e[1]][5]) INNER[g].push(e); else OUTER.push(e); });
const GNODES = GROUPS.map(() => []);
NODES.forEach((n, i) => GNODES[n[5]].push(i));

// выбранное (щелчком или из списка) и точка под курсором: {type: 'node'|'group'|'section', i}
let picked = null, hover = null, allLinks = false, moving = false, theme = {};

function readTheme() {
  const s = getComputedStyle(document.documentElement);
  theme = { bg: s.getPropertyValue('--bg').trim(), text: s.getPropertyValue('--text').trim(), hit: s.getPropertyValue('--hit').trim() };
}
readTheme();

const container = $('graph');
const network = new vis.Network(container, {
  nodes: new vis.DataSet(NODES.map((n, i) => ({ id: i, x: n[2], y: n[3], size: n[4], title: TITLES[n[0]], color: { background: color(i), border: color(i),
    highlight: { background: color(i), border: color(i) }, hover: { background: color(i), border: color(i) } } }))),
  edges: []
}, {
  physics: false,
  layout: { improvedLayout: false },
  nodes: { shape: 'dot', borderWidth: 0, borderWidthSelected: 0, chosen: false },
  interaction: { hover: true, tooltipDelay: 120, dragNodes: false, selectConnectedEdges: false }
});

// видимая часть холста в координатах графа
function viewBox(pad) {
  const a = network.DOMtoCanvas({ x: 0, y: 0 }), b = network.DOMtoCanvas({ x: container.clientWidth, y: container.clientHeight });
  return { x0: a.x - pad, y0: a.y - pad, x1: b.x + pad, y1: b.y + pad };
}
const seen = (v, x, y, r) => x + r >= v.x0 && x - r <= v.x1 && y + r >= v.y0 && y - r <= v.y1;

// связи одним путём на набор — так быстро даже для 15 тысяч
function lines(ctx, edges, style, width, alpha) {
  ctx.globalAlpha = alpha; ctx.strokeStyle = style; ctx.lineWidth = width;
  ctx.beginPath();
  for (const [a, b] of edges) { ctx.moveTo(NODES[a][2], NODES[a][3]); ctx.lineTo(NODES[b][2], NODES[b][3]); }
  ctx.stroke(); ctx.globalAlpha = 1;
}
function dots(ctx, ids) {
  for (const i of ids) { const n = NODES[i]; ctx.fillStyle = color(i); ctx.beginPath(); ctx.arc(n[2], n[3], n[4], 0, 7); ctx.fill(); }
}

network.on('beforeDrawing', ctx => {
  const v = viewBox(0), k = network.getScale();
  SECTIONS.forEach(s => {
    if (!seen(v, s.x, s.y, s.r)) return;
    ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, 7);
    ctx.fillStyle = s.color; ctx.globalAlpha = .06; ctx.fill();
    ctx.strokeStyle = s.color; ctx.globalAlpha = .28; ctx.lineWidth = 1 / k; ctx.stroke(); ctx.globalAlpha = 1;
  });
  if (moving) return;
  if (allLinks) lines(ctx, OUTER, '#8a8aa8', .7 / k, .07);
  GROUPS.forEach((g, gi) => { if (seen(v, g.x, g.y, g.r)) lines(ctx, INNER[gi], g.color, .8 / k, .22); });
});

// подпись постоянного экранного размера; не рисуется, если налезает на уже нарисованные (кроме обязательных)
function caption(ctx, taken, text, x, ys, px, bold, fill, must) {
  const k = network.getScale(), h = px * 1.3 / k;
  ctx.font = (bold ? '700 ' : '500 ') + (px / k) + 'px -apple-system,"Segoe UI",sans-serif';
  const w = ctx.measureText(text).width + 6 / k;
  let box = null;
  for (const y of ys) {
    const b = [x - w / 2, y - h / 2, x + w / 2, y + h / 2];
    if (!taken.some(t => b[0] < t[2] && b[2] > t[0] && b[1] < t[3] && b[3] > t[1])) { box = b; break; }
  }
  if (!box) { if (!must) return; box = [x - w / 2, ys[0] - h / 2, x + w / 2, ys[0] + h / 2]; }
  taken.push(box);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  ctx.lineWidth = 3.5 / k; ctx.strokeStyle = theme.bg; ctx.strokeText(text, x, (box[1] + box[3]) / 2);
  ctx.fillStyle = fill; ctx.fillText(text, x, (box[1] + box[3]) / 2);
}

network.on('afterDrawing', ctx => {
  if (window.__firstFrame === undefined) window.__firstFrame = performance.now();
  const k = network.getScale(), v = viewBox(60), cur = hover || picked, taken = [];
  let lit = null;  // какие точки яркие; null — все
  if (cur) {
    ctx.fillStyle = theme.bg; ctx.globalAlpha = .82;
    ctx.fillRect(v.x0, v.y0, v.x1 - v.x0, v.y1 - v.y0); ctx.globalAlpha = 1;
    if (cur.type === 'node') {
      const nb = ADJ[cur.i];
      lit = [cur.i, ...nb];
      lines(ctx, nb.map(j => [cur.i, j]), theme.hit, 1.4 / k, .85);
      dots(ctx, lit);
      const n = NODES[cur.i];
      ctx.strokeStyle = theme.hit; ctx.lineWidth = 2.5 / k;
      ctx.beginPath(); ctx.arc(n[2], n[3], n[4] + 3 / k, 0, 7); ctx.stroke();
    } else {
      const gs = cur.type === 'group' ? [cur.i] : GROUPS.map((g, i) => i).filter(i => GROUPS[i].s === cur.i);
      lit = [];
      gs.forEach(gi => { lines(ctx, INNER[gi], GROUPS[gi].color, 1 / k, .45); GNODES[gi].forEach(i => lit.push(i)); });
      dots(ctx, lit);
    }
  }
  // подписи разделов — всегда
  const spx = phone() ? 11 : 15;
  SECTIONS.forEach((s, si) => {
    const off = cur && !(cur.type === 'section' && cur.i === si);
    ctx.globalAlpha = off ? .45 : 1;
    const name = phone() ? s.name.replace(/ \(.*\)| и .*/, '') : s.name;
    let y = s.y - s.r;
    if (cur && cur.type === 'section' && cur.i === si) y = Math.max(y, v.y0 + 60 + 20 / k);
    caption(ctx, taken, name, s.x, [y, y - spx * 1.3 / k, y + spx * 1.3 / k, s.y, s.y + s.r], spx, true, theme.text, true);
    ctx.globalAlpha = 1;
  });
  // точка под курсором и соседи
  if (cur && cur.type === 'node') {
    lit.forEach((i, j) => {
      const n = NODES[i];
      if (j < 60 && seen(v, n[2], n[3], 0)) caption(ctx, taken, n[1], n[2], [n[3] - n[4] - 9 / k, n[3] + n[4] + 9 / k], j ? 11 : 13, !j, theme.text, !j);
    });
  }
  if (moving) return;
  // подписи групп — от среднего масштаба
  if (k > .7 && !(cur && cur.type === 'node')) {
    GROUPS.forEach((g, gi) => {
      if (!seen(v, g.x, g.y, g.r) || g.r * k < 26) return;
      if (cur && !(cur.type === 'group' ? cur.i === gi : g.s === cur.i)) return;
      caption(ctx, taken, g.hub + ' · ' + g.count, g.x, [g.y - g.r - 4 / k, g.y + g.r + 4 / k, g.y], 12, false, theme.text, false);
    });
  }
  // подписи точек — только при сильном приближении
  if (k > 1.7 && !(cur && cur.type === 'node')) {
    const only = lit && new Set(lit);
    NODES.forEach((n, i) => {
      if (!seen(v, n[2], n[3], 0) || (only && !only.has(i))) return;
      caption(ctx, taken, n[1].length > 34 ? n[1].slice(0, 33) + '…' : n[1], n[2], [n[3] + n[4] + 8 / k], 10.5, false, theme.text, false);
    });
  }
});

// плавный переезд; vis считает анимацию по кадрам, поэтому на это время связи и мелкие подписи не рисуются
function glide(position, scale, animate) {
  if (animate) {
    moving = true;
    network.once('animationFinished', () => { moving = false; network.redraw(); });
  }
  network.moveTo({ position, scale, animation: animate ? { duration: 600, easingFunction: 'easeInOutQuad' } : false });
}
// подъехать к прямоугольнику так, чтобы панель его не закрывала
function frame(x0, y0, x1, y1, animate, maxScale) {
  const W = container.clientWidth, H = container.clientHeight;
  const left = !phone() && !document.body.classList.contains('closed') ? 344 : 0, pad = phone() ? 10 : 30;
  const scale = Math.min((W - left - 2 * pad) / (x1 - x0), (H - 2 * pad) / (y1 - y0), maxScale || 3);
  glide({ x: (x0 + x1) / 2 - left / 2 / scale, y: (y0 + y1) / 2 }, scale, animate);
}
const frameCircle = (c, animate) => frame(c.x - c.r, c.y - c.r - 20, c.x + c.r, c.y + c.r, animate);
function frameAll(animate) {
  frame(Math.min(...SECTIONS.map(s => s.x - s.r)), Math.min(...SECTIONS.map(s => s.y - s.r)) - 40,
        Math.max(...SECTIONS.map(s => s.x + s.r)), Math.max(...SECTIONS.map(s => s.y + s.r)), animate);
}

// панель «О точке»
function showInfo(i) {
  const box = $('info'), chip = $('chip');
  if (i === null) { box.className = ''; box.innerHTML = ''; chip.className = ''; return; }
  const n = NODES[i], g = GROUPS[n[5]], nb = ADJ[i];
  box.innerHTML = '<h3>О точке</h3><div class="name">' + esc(n[1]) + '</div>'
    + (EXPL[n[0]] || []).map(r => '<div class="expl-row"><b>' + esc(r[0]) + ':</b> ' + esc(r[1]) + '</div>').join('')
    + '<div class="expl-row"><b>Группа:</b> ' + esc(g.name) + ' (' + esc(SECTIONS[g.s].name) + ')</div>'
    + '<div class="expl-row"><b>Файл:</b> ' + esc(n[6] || '—') + '</div>'
    + '<div class="expl-row"><b>Связей:</b> ' + nb.length + '</div>'
    + nb.slice(0, 200).map(j => '<span class="nb" data-n="' + j + '" style="border-color:' + color(j) + '">' + esc(NODES[j][1]) + '</span>').join('');
  box.className = 'on'; box.scrollTop = 0;
  chip.textContent = n[1] + ' — о точке'; chip.className = 'on';
}
function pick(target) {
  picked = target; hover = null;
  showInfo(target && target.type === 'node' ? target.i : null);
  network.redraw();
}
// переход из списка или поиска: подсветить и подъехать
function go(type, i) {
  if (phone()) document.body.classList.add('closed');
  pick({ type, i });
  if (type === 'node') {
    const n = NODES[i], scale = 2.2, left = !phone() && !document.body.classList.contains('closed') ? 344 : 0;
    glide({ x: n[2] - left / 2 / scale, y: n[3] }, scale, true);
  } else frameCircle(type === 'group' ? GROUPS[i] : SECTIONS[i], true);
}

network.on('hoverNode', p => { hover = { type: 'node', i: p.node }; container.style.cursor = 'pointer'; network.redraw(); });
network.on('blurNode', () => { hover = null; container.style.cursor = 'default'; network.redraw(); });
network.on('click', p => pick(p.nodes.length ? { type: 'node', i: p.nodes[0] } : null));
// пока граф тащат или масштабируют, связи и мелкие подписи не рисуются
let rest = null;
function busy() {
  moving = true; clearTimeout(rest);
  rest = setTimeout(() => { moving = false; network.redraw(); }, 160);
}
network.on('dragging', busy);
network.on('zoom', busy);
network.on('dragEnd', () => { moving = false; network.redraw(); });

const item = (type, i, dot, title, count, tip) => '<button type="button" class="item" data-go="' + type + '" data-i="' + i + '" title="' + esc(tip || title) + '">'
  + '<span class="dot" style="background:' + dot + '"></span><span class="t">' + esc(title) + '</span><span class="c">' + count + '</span></button>';
const open_ = new Set();
// список разделов и групп, а при запросе — результаты поиска
function drawList() {
  const q = $('search').value.toLowerCase().trim(), list = $('list');
  if (!q) {
    list.innerHTML = '<h3>Разделы</h3>' + SECTIONS.map((s, si) => '<div class="sec">' + item('section', si, s.color, s.name, s.count)
      + '<button type="button" class="more" data-more="' + si + '" aria-label="Группы раздела">' + (open_.has(si) ? '−' : '+') + '</button></div>'
      + '<div class="subs' + (open_.has(si) ? ' on' : '') + '">' + GROUPS.map((g, gi) => g.s === si ? item('group', gi, g.color, g.hub, g.count, g.name) : '').join('') + '</div>').join('');
    return;
  }
  const has = t => t.toLowerCase().includes(q);
  const ss = SECTIONS.map((s, i) => i).filter(i => has(SECTIONS[i].name));
  const gs = GROUPS.map((g, i) => i).filter(i => has(GROUPS[i].name) || has(GROUPS[i].hub) || has(SECTIONS[GROUPS[i].s].name));
  const ns = [];
  for (let i = 0; i < NODES.length && ns.length < 60; i++) if (has(NODES[i][1]) || has(NODES[i][6])) ns.push(i);
  list.innerHTML = (ss.length ? '<h3>Разделы</h3>' + ss.map(i => item('section', i, SECTIONS[i].color, SECTIONS[i].name, SECTIONS[i].count)).join('') : '')
    + (gs.length ? '<h3>Группы</h3>' + gs.slice(0, 40).map(i => item('group', i, GROUPS[i].color, GROUPS[i].hub, GROUPS[i].count, GROUPS[i].name)).join('') : '')
    + (ns.length ? '<h3>Точки' + (ns.length === 60 ? ' (первые 60)' : '') + '</h3>' + ns.map(i => item('node', i, color(i), NODES[i][1], '', NODES[i][6])).join('') : '')
    || '<h3>Ничего не найдено</h3>';
}
drawList();
$('search').addEventListener('input', drawList);
document.addEventListener('click', e => {
  const more = e.target.closest('[data-more]'), to = e.target.closest('[data-go]'), nb = e.target.closest('[data-n]');
  if (more) { const si = +more.dataset.more; open_.has(si) ? open_.delete(si) : open_.add(si); drawList(); }
  else if (to) go(to.dataset.go, +to.dataset.i);
  else if (nb) go('node', +nb.dataset.n);
});
$('all').onclick = () => { if (phone()) document.body.classList.add('closed'); pick(null); frameAll(true); };
$('links').onchange = e => { allLinks = e.target.checked; network.redraw(); };
$('close').onclick = () => document.body.classList.add('closed');
$('open').onclick = $('chip').onclick = () => document.body.classList.remove('closed');

function themeButtons() {
  let p = 'dark';
  try { p = localStorage.getItem('graphify-theme') || 'dark'; } catch (e) {}
  document.querySelectorAll('[data-theme-choice]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.themeChoice === p)));
}
document.querySelectorAll('[data-theme-choice]').forEach(b => b.onclick = () => {
  const p = b.dataset.themeChoice;
  try { localStorage.setItem('graphify-theme', p); } catch (e) {}
  const light = p === 'light' || (p === 'system' && matchMedia('(prefers-color-scheme: light)').matches);
  document.documentElement.setAttribute('data-theme', light ? 'light' : 'dark');
  themeButtons(); readTheme(); network.redraw();
});
themeButtons();

if (phone()) document.body.classList.add('closed');
// начальный вид ставится после того, как vis-network задаст размер холста
network.once('afterDrawing', () => setTimeout(() => frameAll(false), 0));
addEventListener('resize', () => network.redraw());
</script>
</body>
</html>
"""
