# -*- coding: utf-8 -*-
"""Карта кода в виде трёхмерной галактики. С 26.12.2026 это и есть картинка graphify-out/graph.html:
её пишет render() одним файлом (данные внутри), вызывается из dev/graph_labels.py.

Отдельный запуск (ниже) кладёт в папку index.html и data.json — так собирается превью.
Отнесение групп к разделам, порядок точек и цвета берутся из dev/graph_view.py.
Раскладка детерминированная: «случайные» сдвиги берутся из хэша id точки, группы или имени раздела.

Запуск: python3 dev/graph_galaxy.py --out <папка>
"""
import argparse, hashlib, json, math, os, sys

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from graph_view import layout, pack  # noqa: E402

CORE = "Общие компоненты и каркас"  # раздел в ядре: им пользуются все остальные
ARMS = 3             # число спиральных рукавов
TWIST = 2.5          # закрутка логарифмической спирали: угол = TWIST * ln(r / r0); дуга рукава — около 210°
SWERVE = .1          # сдвиг раздела вбок от оси рукава (в долях своего радиуса): цепочка читается одной дугой
STAR_STEP = 9.0      # радиус группы = STAR_STEP * sqrt(числа точек) + STAR_STEP
GROUP_GAP = 14.0     # зазор между группами внутри раздела
SECTION_GAP = 55.0   # зазор между разделами
GOLDEN = math.pi * (3 - math.sqrt(5))
# звёзды: радиус = base * min(cap, 1 + k * log2(1 + связи)); самая связанная точка раздела — его солнце
STAR = {
    "base": 3.0,     # радиус точки без связей, в мировых единицах
    "k": .27,        # прибавка за каждое удвоение числа связей
    "cap": 3.0,      # потолок обычной точки (в базовых)
    "sun": 4.5,      # радиус ядра солнца (в базовых)
    "corona": 2.2,   # соседи отодвинуты от солнца на столько его радиусов
    "gap": 1.18,     # расстояние между соседями в группе: сумма радиусов * gap
}


def jitter(key: str) -> float:
    """Постоянный «случайный» сдвиг от -1 до 1 по хэшу строки."""
    return int(hashlib.md5(key.encode("utf-8")).hexdigest()[:8], 16) / 0xFFFFFFFF * 2 - 1


def star_radius(links: int) -> float:
    """Радиус обычной звезды по числу связей: растёт по логарифму и упирается в потолок."""
    return STAR["base"] * min(STAR["cap"], 1 + STAR["k"] * math.log2(1 + links))


def cluster(keys: list, sizes: list, radius: float, flatness: float, sun: bool = False) -> list:
    """Звёзды группы вокруг начала координат: хаб в центре, остальные подсолнухом в плоскости диска без слипания,
    высота — по хэшу внутри сплюснутой до доли flatness сферы. sun — в центре солнце, sizes[0] — радиус его короны."""
    n = len(keys)
    # начальная расстановка: каждой звезде площадь по её размеру, крупные ближе к центру
    area, total = [], 0.0
    for r in sizes:
        area.append(total + r * r / 2 if total else 0.0)
        total += r * r
    top = max(area[-1], 1e-9)
    turn = jitter("t:" + keys[0]) * math.pi
    pos = []
    for j in range(n):
        d = radius * .94 * math.sqrt(area[j] / top)
        pos.append([d * math.cos(turn + j * GOLDEN), d * math.sin(turn + j * GOLDEN)])
    # раздвигаем соседей, пока перекрываются; хаб стоит на месте, за край группы не выходим
    for _ in range(120):
        moved = False
        for i in range(n):
            for j in range(i + 1, n):
                need = (sizes[i] + sizes[j]) * (1 if sun and i == 0 else STAR["gap"])
                dx, dz = pos[j][0] - pos[i][0], pos[j][1] - pos[i][1]
                if abs(dx) >= need or abs(dz) >= need:
                    continue
                d = math.hypot(dx, dz)
                if d >= need:
                    continue
                ux, uz = (dx / d, dz / d) if d > 1e-6 else (math.cos(j * GOLDEN), math.sin(j * GOLDEN))
                push = (need - d) * .5
                # крупная звезда смещается меньше мелкой, хаб не смещается вовсе
                wi = 0.0 if i == 0 else 2 * sizes[j] / (sizes[i] + sizes[j])
                wj = 2 - wi
                pos[i][0] -= ux * push * wi
                pos[i][1] -= uz * push * wi
                pos[j][0] += ux * push * wj
                pos[j][1] += uz * push * wj
                moved = True
        for j in range(1, n):
            d, lim = math.hypot(*pos[j]), max(0.0, radius * 1.04 - sizes[j], sizes[0] + sizes[j] if sun else 0.0)
            if d > lim:
                pos[j][0] *= lim / d
                pos[j][1] *= lim / d
        if not moved:
            break
    out = []
    for j, (x, z) in enumerate(pos):
        room = math.sqrt(max(0.0, 1 - (math.hypot(x, z) / radius) ** 2))
        out.append((x, 0.0 if j == 0 else jitter("y:" + keys[j]) * radius * flatness * room, z))
    return out


def arm_point(arm: int, r: float, r0: float, side: float) -> tuple:
    """Точка рядом с рукавом номер arm на расстоянии r (плоскость x-z); side — сдвиг вбок от оси рукава."""
    a = arm * 2 * math.pi / ARMS + TWIST * math.log(r / r0) + side / r
    return r * math.cos(a), r * math.sin(a)


def arm_order(rest: list) -> list:
    """Очерёдность разделов по рукавам: от ядра наружу крупный и небольшой чередуются, рукава равны по составу."""
    half = (len(rest) + 1) // 2
    arms = [([], []) for _ in range(ARMS)]
    for kind, part in enumerate((rest[:half], rest[half:])):
        for k, i in enumerate(part):
            turn, at = divmod(k, ARMS)
            arms[at if turn % 2 == 0 else ARMS - 1 - at][kind].append(i)
    out = []
    for big, small in arms:
        out.append([i for pair in zip(big, small) for i in pair] + big[len(small):] + small[len(big):])
    return out


def place_sections(names: list, radii: list) -> tuple:
    """Центры разделов: ядро в нуле, остальные вдоль коротких рукавов, без наложений."""
    core = names.index(CORE) if CORE in names else 0
    r0 = radii[core] + SECTION_GAP
    pos = {core: (0.0, 0.0)}
    order = arm_order([i for i in range(len(names)) if i != core])  # names идут от крупных разделов к мелким
    reach, ends, side_of = [r0] * ARMS, [r0] * ARMS, {}
    for step in range(max(len(a) for a in order)):
        for arm in range(ARMS):
            if step >= len(order[arm]):
                continue
            i = order[arm][step]
            r = reach[arm]
            while i not in pos:
                # разделы стоят почти на оси рукава; сторона сдвига задаёт и высоту над диском
                for sign in ((1, -1) if step % 2 else (-1, 1)):
                    x, z = arm_point(arm, r, r0, sign * radii[i] * SWERVE)
                    if all(math.hypot(x - px, z - pz) >= radii[i] + radii[j] + SECTION_GAP for j, (px, pz) in pos.items()):
                        pos[i], side_of[i] = (x, z), sign
                        break
                else:
                    r += 6.0
            reach[arm] = r + 40
            ends[arm] = r
    return pos, side_of, {"n": ARMS, "twist": TWIST, "r0": round(r0, 1), "ends": [round(e, 1) for e in ends]}


def build(g: dict, labels: dict, explain: dict) -> dict:
    """Данные страницы: трёхмерные координаты точек, групп и разделов, связи и объяснения."""
    base = layout(g, labels)  # порядок точек — по отсортированным id, первая точка группы — хаб
    nodes, edges = base["nodes"], base["edges"]
    deg = [0] * len(nodes)
    for a, b in edges:
        deg[a] += 1
        deg[b] += 1
    members = [[] for _ in base["groups"]]
    for i, n in enumerate(nodes):
        members[n[5]].append(i)
    for ids in members:
        ids.sort(key=lambda i: (-deg[i], nodes[i][1] or "", nodes[i][0]))
    # солнце раздела — точка с наибольшим числом связей, при равенстве первая по id; в своей группе оно в центре
    suns = {}
    for i, n in enumerate(nodes):
        si = base["groups"][n[5]]["s"]
        if si not in suns or (-deg[i], n[0]) < (-deg[suns[si]], nodes[suns[si]][0]):
            suns[si] = i
    suns = set(suns.values())
    for ids in members:
        ids.sort(key=lambda i: i not in suns)

    # группы внутри раздела — плоской укладкой кругов, высота — по хэшу
    local, radii = {}, []
    for si, s in enumerate(base["sections"]):
        gis = [gi for gi, gr in enumerate(base["groups"]) if gr["s"] == si]
        rad = [STAR_STEP * math.sqrt(len(members[gi])) + STAR_STEP for gi in gis]
        flat = pack(rad, GROUP_GAP, 1.0)
        cx = (min(x - r for (x, _), r in zip(flat, rad)) + max(x + r for (x, _), r in zip(flat, rad))) / 2
        cz = (min(z - r for (_, z), r in zip(flat, rad)) + max(z + r for (_, z), r in zip(flat, rad))) / 2
        for gi, (x, z), r in zip(gis, flat, rad):
            local[gi] = (x - cx, jitter("g:" + nodes[members[gi][0]][0]), z - cz, r)
        radii.append(max(math.hypot(x - cx, z - cz) + r for (x, z), r in zip(flat, rad)))

    names = [s["name"] for s in base["sections"]]
    centers, side_of, arms = place_sections(names, radii)
    disc = max(math.hypot(*centers[i]) + radii[i] for i in range(len(names)))  # радиус диска
    sections = []
    for si, s in enumerate(base["sections"]):
        x, z = centers[si]
        # соседние по рукаву разделы стоят выше и ниже плоскости диска — сбоку виден объём
        y = 0.0 if s["name"] == CORE else side_of[si] * (.045 + .015 * jitter("s:" + s["name"])) * disc
        sections.append({"name": s["name"], "x": round(x, 1), "y": round(y, 1), "z": round(z, 1),
                         "r": round(radii[si], 1), "color": s["color"], "count": s["count"]})

    groups, points = [], [None] * len(nodes)
    for gi, gr in enumerate(base["groups"]):
        s = sections[gr["s"]]
        lx, ly, lz, r = local[gi]
        bulge = s["name"] == CORE
        if bulge:  # ядро выпуклое: чем ближе группа к середине, тем дальше она может уйти по высоте
            ly *= disc * .13 * max(.25, 1 - math.hypot(lx, lz) / s["r"])
        else:
            ly *= disc * .022
        x, y, z = s["x"] + lx, s["y"] + ly, s["z"] + lz
        ids = members[gi]
        groups.append({"name": gr["name"], "hub": gr["hub"], "s": gr["s"], "x": round(x, 1), "y": round(y, 1),
                       "z": round(z, 1), "r": round(r, 1), "color": gr["color"], "count": gr["count"]})
        sun = ids[0] in suns
        sizes = [STAR["base"] * STAR["sun"] if i in suns else star_radius(deg[i]) for i in ids]
        space = [sizes[0] * STAR["corona"]] + sizes[1:] if sun else sizes
        places = cluster([nodes[i][0] for i in ids], space, r, .95 if bulge else .7, sun)
        for i, size, (dx, dy, dz) in zip(ids, sizes, places):
            nid, label, file = nodes[i][0], nodes[i][1], nodes[i][6]
            points[i] = [label, round(x + dx, 1), round(y + dy, 1), round(z + dz, 1), round(size, 2), gi, file,
                         explain.get(nid, []), 1 if i in suns else 0]
    return {"points": points, "groups": groups, "sections": sections, "edges": edges, "links": base["links"],
            "arms": arms}


def read_json(*parts) -> dict:
    """Читает JSON из папки проекта."""
    with open(os.path.join(HERE, "..", *parts), encoding="utf-8") as f:
        return json.load(f)


def main() -> None:
    """Собирает index.html и data.json в папке --out."""
    ap = argparse.ArgumentParser(description="Карта кода в виде галактики (превью)")
    ap.add_argument("--out", required=True, help="папка для index.html и data.json")
    out = ap.parse_args().out
    d = build(read_json("graphify-out", "graph.json"), read_json("graphify-out", ".graphify_labels.json"),
              read_json("graphify-out", ".graphify_explain.json"))
    os.makedirs(out, exist_ok=True)
    with open(os.path.join(out, "data.json"), "w", encoding="utf-8", newline="\n") as f:
        json.dump(d, f, ensure_ascii=False, separators=(",", ":"))
    with open(os.path.join(out, "index.html"), "w", encoding="utf-8", newline="\n") as f:
        f.write(PAGE)
    print(f"точек {len(d['points'])}, связей {d['links']}, групп {len(d['groups'])}, разделов {len(d['sections'])}")


# Строка страницы, которая берёт данные из соседнего файла; в одном файле заменяется чтением данных из самой страницы
LOAD = "fetch('data.json').then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })"
SCRIPT = "<script>\n'use strict';"


# Страница одним файлом (данные внутри): так карта выкладывается на сайт, куда копируются только *.html
def render(html_path: str, g: dict, labels: dict, explain: dict, js) -> None:
    """Пишет галактику в html_path; js — запись JSON, безопасная внутри <script> (её даёт dev/graph_labels.py)."""
    if PAGE.count(LOAD) != 1 or PAGE.count(SCRIPT) != 1:
        raise RuntimeError("страница галактики изменилась: не найдено место загрузки данных")
    d = build(g, labels, explain)
    page = PAGE.replace(LOAD, "Promise.resolve(JSON.parse(document.getElementById('galaxy-data').textContent))")
    page = page.replace(SCRIPT, '<script type="application/json" id="galaxy-data">' + js(d) + "</script>\n" + SCRIPT)
    with open(html_path, "w", encoding="utf-8", newline="\n") as f:
        f.write(page)


PAGE = r"""<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="UTF-8">
<meta name="robots" content="noindex, nofollow">
<title>Касса — карта кода: галактика</title>
<meta name="claude:search" content="Трёхмерная карта кода программы кассы в виде галактики. Разделы — скопления, части кода — звёзды: чем больше связей, тем крупнее, самая связанная — солнце раздела. Можно вращать, приближать, искать по названию и читать объяснение каждой части.">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  :root { --bg:#05060f; --glass:rgba(17,20,40,.82); --line:rgba(150,165,220,.22); --text:#e9ecf8; --text-2:#a4abc8; --accent:#7c9cff; }
  * { box-sizing:border-box; margin:0; padding:0; }
  html, body { height:100%; overflow:hidden; background:var(--bg); color:var(--text); font:13px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif; }
  #stage { position:fixed; inset:0; touch-action:none; cursor:grab; overflow:hidden; user-select:none; -webkit-user-select:none; }
  #stage.drag { cursor:grabbing; }
  #stage.over { cursor:pointer; }
  #stage canvas { position:absolute; left:0; top:0; display:block; }
  #haze, #hazeHi, #glow { pointer-events:none; }
  #hazeHi { visibility:hidden; }
  #labels { position:absolute; inset:0; pointer-events:none; }
  .lab { position:absolute; left:0; top:0; height:40px; display:flex; align-items:center; background:none; border:0; padding:0 4px; font:inherit; color:inherit; cursor:pointer; pointer-events:auto; white-space:nowrap; transition:opacity .2s linear, visibility 0s; }
  .lab.off { opacity:0 !important; visibility:hidden; pointer-events:none; transition:opacity .2s linear, visibility 0s linear .2s; }
  .lab span { padding:2px 9px; border-radius:20px; border:1px solid; background:rgba(8,10,24,.74); font-weight:650; font-size:13px; }
  .lab:hover span, .lab:focus-visible span { background:rgba(40,48,90,.95); }
  .lab:focus-visible { outline:none; }
  .lab:focus-visible span { outline:2px solid #fff; outline-offset:2px; }
  button { font:inherit; color:var(--text); cursor:pointer; }
  .btn, .chip { min-height:40px; background:rgba(40,46,86,.6); border:1px solid var(--line); border-radius:10px; }
  .btn { padding:0 10px; }
  .btn:hover, .chip:hover { border-color:var(--accent); background:rgba(62,74,140,.65); }
  :focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
  .glass { background:var(--glass); border:1px solid var(--line); border-radius:16px; box-shadow:0 12px 40px rgba(0,0,0,.45); backdrop-filter:blur(10px); -webkit-backdrop-filter:blur(10px); }
  #side { position:fixed; left:12px; top:12px; bottom:12px; width:262px; display:flex; flex-direction:column; gap:8px; padding:12px; z-index:3; }
  h1 { font-size:15px; }
  #find { position:relative; }
  #q { width:100%; min-height:42px; font:inherit; font-size:16px; color:var(--text); background:rgba(8,10,24,.8); border:1px solid var(--line); border-radius:10px; padding:0 12px; }
  #found { position:absolute; left:0; right:0; top:46px; z-index:8; max-height:min(340px,50vh); overflow-y:auto; display:none; padding:4px; background:#12152c; }
  #found.on { display:block; }
  #found button { display:block; width:100%; min-height:40px; text-align:left; background:none; border:0; border-radius:8px; padding:4px 10px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  #found button:hover, #found button.cur { background:rgba(124,156,255,.22); }
  #found small { color:var(--text-2); display:block; overflow:hidden; text-overflow:ellipsis; }
  #found p { padding:10px; color:var(--text-2); }
  #views { display:grid; grid-template-columns:1fr 1fr; gap:6px; }
  #views .wide { grid-column:1 / -1; }
  #toSections { display:none; }
  #chips { flex:1; min-height:0; overflow-y:auto; display:flex; flex-direction:column; gap:4px; }
  .chip { flex-shrink:0; display:flex; align-items:center; gap:8px; padding:0 10px; text-align:left; }
  .chip i, .dot { width:10px; height:10px; border-radius:50%; flex-shrink:0; }
  .chip b { flex:1; min-width:0; font-weight:500; line-height:1.2; }
  .chip em { font-style:normal; color:var(--text-2); font-size:11px; }
  #stats, #hint { font-size:11.5px; color:var(--text-2); }
  #chips.more { -webkit-mask-image:linear-gradient(#000 calc(100% - 36px),transparent); mask-image:linear-gradient(#000 calc(100% - 36px),transparent); }
  @media (min-width:701px) {
    #side { width:276px; }
    #chips { gap:2px; }
    .chip { min-height:28px; font-size:12.5px; border-radius:8px; }
  }
  #pbody .cross { display:flex; flex-wrap:wrap; gap:6px; margin-top:4px; }
  #pbody .cross button { min-height:40px; padding:0 10px; display:flex; align-items:center; gap:6px; }
  #panel { position:fixed; right:12px; top:12px; bottom:12px; width:344px; z-index:4; display:flex; flex-direction:column; visibility:hidden; opacity:0; transform:translateX(24px);
    transition:transform var(--t-out) ease-in, opacity var(--t-out) ease-in, visibility 0s linear var(--t-out); }
  #panel.on { visibility:visible; opacity:1; transform:none; transition:transform var(--t-in) ease-out, opacity var(--t-in) ease-out, visibility 0s; }
  #phead { display:flex; gap:8px; align-items:flex-start; padding:12px 12px 8px; }
  #pname { flex:1; min-width:0; font-size:15px; font-weight:650; overflow-wrap:anywhere; }
  #pbody { flex:1; min-height:0; overflow-y:auto; padding:0 12px 14px; overflow-wrap:anywhere; }
  #pbody h2 { font-size:11px; letter-spacing:.06em; text-transform:uppercase; color:var(--text-2); margin:12px 0 3px; }
  #pbody .tag { display:flex; align-items:center; gap:8px; }
  #err { position:fixed; left:50%; top:50%; transform:translate(-50%,-50%); z-index:9; padding:14px 18px; display:none; }
  @media (max-width:700px) {
    #side { left:8px; right:8px; top:8px; bottom:auto; width:auto; padding:8px; gap:6px; }
    h1 { display:none; }
    #views { grid-template-columns:minmax(0,1fr) minmax(0,1.5fr) minmax(0,1fr) minmax(0,1fr); }
    #views .wide { grid-column:auto; }
    #views .btn { padding:0 4px; font-size:12.5px; }
    #toSections { display:block; }
    #chips { display:none; flex:none; max-height:55vh; max-height:55dvh; flex-direction:row; flex-wrap:wrap; align-content:flex-start; }
    #side.open #chips { display:flex; }
    .chip { flex:1 1 140px; min-width:0; font-size:12.5px; }
    #stats, #hint { font-size:11px; }
    .lab span { font-size:11px; padding:1px 7px; }
    #panel { left:8px; right:8px; bottom:8px; top:auto; width:auto; max-height:52vh; max-height:52dvh; transform:translateY(32px); }
  }
  @media (prefers-reduced-motion:reduce) { #panel, #panel.on, .lab, .lab.off { transition:none; } }
</style>
</head>
<body>
<div id="stage"><canvas id="sky"></canvas><canvas id="haze"></canvas><canvas id="hazeHi"></canvas><canvas id="glow"></canvas><canvas id="gal" aria-label="Карта кода в виде галактики"></canvas><div id="labels"></div></div>
<aside id="side" class="glass">
  <h1>Карта кода — галактика</h1>
  <div id="find">
    <input id="q" type="search" placeholder="Поиск по названию" autocomplete="off" aria-label="Поиск по названию">
    <div id="found" class="glass"></div>
  </div>
  <div id="views">
    <button type="button" class="btn" id="toSections" aria-expanded="false">Разделы</button>
    <button type="button" class="btn wide" id="vAll">Вся галактика</button>
    <button type="button" class="btn" id="vTop">Сверху</button>
    <button type="button" class="btn" id="vSide">Сбоку</button>
  </div>
  <div id="chips"></div>
  <div id="stats">Загружаю карту…</div>
  <div id="hint">Размер звезды — число связей. Самая яркая в разделе — его солнце</div>
</aside>
<section id="panel" class="glass" aria-label="О выбранной части кода">
  <div id="phead"><div id="pname"></div><button type="button" class="btn" id="pclose">Закрыть</button></div>
  <div id="pbody"></div>
</section>
<div id="err" class="glass">Не удалось загрузить данные карты (data.json).</div>
<script>
'use strict';
// все длительности и скорости — здесь; уход короче входа
// inertia и wheel — постоянные затухания; label — проявление подписи; breath — период дыхания короны
const T = { flyIn: 750, flyOut: 500, turn: 600, panelIn: 260, panelOut: 160, spin: 0.000045, inertia: 180, wheel: 90, label: 220, breath: 7000 };
// pitchSide — «сбоку» не в ребро, а под 18° к плоскости диска
const CAM = { pitchMin: 0.05, pitchMax: 1.54, pitchWide: 0.95, pitchTall: 1.22, pitchSide: 0.32, near: 30, distMin: 160 };
// звёзды на экране (радиусы ядра в px): min — самая мелкая, max — предел солнца вблизи, sun — солнце не мельче;
// halo — ореол во столько радиусов ядра; corona — корона солнца; lit/sel — не мельче у подсвеченных и выбранной;
// pick — область нажатия; soft — с какого радиуса звезда рисуется готовыми картинками (тело шириной edge радиусов, bodySteps); haloSteps, coronaSteps — стороны готовых картинок в пикселях экрана
const ST = { min: .9, max: 34, sun: 4.5, halo: 3.6, corona: 5, lit: 2.5, sel: 7, pick: 10, soft: 3.2, edge: 1.3, bodySteps: [16, 32, 64, 128],
             haloSteps: [8, 12, 16, 24, 32, 48, 64, 96, 128, 192, 256, 384], coronaSteps: [48, 96, 144, 208, 288, 400, 544, 720] };
document.documentElement.style.setProperty('--t-in', T.panelIn + 'ms');
document.documentElement.style.setProperty('--t-out', T.panelOut + 'ms');

const $ = id => document.getElementById(id);
const stage = $('stage'), sky = $('sky'), gal = $('gal'), ctx = gal.getContext('2d');
const haze = $('haze'), hctx = haze.getContext('2d');  // туман и пыль в движении — пониженное разрешение
const hazeHi = $('hazeHi'), xctx = hazeHi.getContext('2d');  // они же в покое — полное разрешение
const glow = $('glow'), gctx = glow.getContext('2d');  // короны солнц: дышат, не перерисовывая звёзды
const still = matchMedia('(prefers-reduced-motion: reduce)');
const phone = () => innerWidth <= 700;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

let D = null, ADJ = [], W = 0, H = 0, dpr = 1, focal = 800, kMax = 1;  // kMax — предел масштаба звёзд
let PX, PY, PR, PA, dust = [], clouds = [];
const cam = { x: 0, y: 0, z: 0, yaw: 0, pitch: CAM.pitchWide, dist: 3000, cx: 0, cy: 0 };
let home = null, flight = null, spinning = !still.matches, queued = false, last = 0;
let selected = -1, hovered = -1;
let focus = -1, links = { near: [], far: [], lit: null }, hazeKey = '', hazeSharp = false, sharpJob = null, hazeStill = 0;
let dirty = true, vel = null, wheel = null, fading = false, SUNS = [], glowAt = 0, frameDt = 16;
const times = [];
window.__frameMs = 0;
window.__frameMax = 0;

// генератор псевдослучайных чисел с постоянным зерном: украшения неба каждый раз одинаковые
function seeded(seed) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// мягкое свечение тумана рисуется заранее один раз на каждую пару «цвет + размер»
const sprites = new Map();
function sprite(color, px) {
  const size = px <= 12 ? 16 : px <= 28 ? 32 : px <= 70 ? 64 : px <= 150 ? 128 : px <= 320 ? 256 : 512;
  const key = color + size;
  let c = sprites.get(key);
  if (c) return c;
  c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'), h = size / 2, grad = g.createRadialGradient(h, h, 0, h, h, h);
  const rgb = channels(color).join();
  grad.addColorStop(0, 'rgba(' + rgb + ',1)'); grad.addColorStop(.45, 'rgba(' + rgb + ',.45)'); grad.addColorStop(1, 'rgba(' + rgb + ',0)');
  g.fillStyle = grad; g.fillRect(0, 0, size, size);
  sprites.set(key, c);
  return c;
}

// цвет '#rrggbb' тремя числами
const channels = color => { const n = parseInt(color.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
// смесь цвета с другим: t = 0 — исходный, 1 — другой
const mix = (color, other, t) => {
  const a = channels(color), b = channels(other);
  return '#' + a.map((v, i) => Math.round(v + (b[i] - v) * t).toString(16).padStart(2, '0')).join('');
};
const rgba = (color, alpha) => 'rgba(' + channels(color).join() + ',' + alpha + ')';

// картинка стороной size пикселей экрана, нарисованная функцией paint вокруг центра
function picture(size, paint) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'); g.translate(size / 2, size / 2);
  paint(g, size / 2);
  return c;
}

// мягкий круг: stops — пары «доля радиуса, непрозрачность»
function fadeDisc(g, R, color, stops) {
  const grad = g.createRadialGradient(0, 0, 0, 0, 0, R);
  for (const [at, alpha] of stops) grad.addColorStop(at, rgba(color, alpha));
  g.fillStyle = grad; g.beginPath(); g.arc(0, 0, R, 0, 6.2832); g.fill();
}

// ореол обычной звезды
const haloPaint = color => (g, R) => fadeDisc(g, R, color, [[0, .85], [.24, .5], [.5, .15], [1, 0]]);

// корона солнца с мягкими лучами; лучи разной длины, рисунок постоянный для каждого раздела
const coronaPaint = (color, seed) => (g, R) => {
  fadeDisc(g, R, color, [[0, .95], [.2, .75], [.34, .34], [.62, .1], [1, 0]]);
  fadeDisc(g, R * .46, mix(color, '#ffffff', .65), [[0, 1], [.45, .7], [1, 0]]);
  const rnd = seeded(seed), light = mix(color, '#ffffff', .55);
  for (let i = 0; i < 14; i++) {
    const a = i * 6.2832 / 14 + rnd() * .3, len = R * (i % 2 ? .55 + rnd() * .2 : .8 + rnd() * .2);
    const ray = g.createRadialGradient(0, 0, R * .16, 0, 0, len);
    ray.addColorStop(0, rgba(light, .32)); ray.addColorStop(1, rgba(light, 0));
    g.fillStyle = ray;
    for (const half of [.085, .035]) {  // два клина друг в друге — край луча мягче
      g.beginPath(); g.moveTo(0, 0); g.lineTo(len * Math.cos(a - half), len * Math.sin(a - half)); g.lineTo(len * Math.cos(a + half), len * Math.sin(a + half)); g.fill();
    }
  }
};

// тело крупной звезды: чёткое ядро с белой серединой в цвете группы и мягкое свечение вокруг; R — край картинки
const bodyPaint = color => (g, R) => {
  const grad = g.createRadialGradient(0, 0, 0, 0, 0, R), white = t => mix(color, '#ffffff', t);
  for (const [at, c, alpha] of [[0, white(.96), 1], [.34, white(.92), 1], [.42, white(.5), 1], [.6, white(.2), 1], [.66, color, .42], [.8, color, .18], [1, color, 0]]) grad.addColorStop(at, rgba(c, alpha));
  g.fillStyle = grad; g.beginPath(); g.arc(0, 0, R, 0, 6.2832); g.fill();
};

// готовые картинки ореолов и корон: все рисуются при загрузке, до первого кадра
let HALO = [], CORONA = [], BODY = [], PC = [], PS, shades = [];
function paintStars() {
  HALO = D.sections.map(s => ST.haloSteps.map(v => picture(v, haloPaint(s.color))));
  CORONA = D.sections.map((s, k) => ST.coronaSteps.map(v => picture(v, coronaPaint(s.color, 31 + k))));
  const ids = new Map();
  PS = new Uint16Array(D.points.length);  // номер цвета ядра каждой точки
  PC = D.points.map((n, i) => {
    const c = D.groups[n[5]].color;
    if (!ids.has(c)) { ids.set(c, shades.length); shades.push([mix(c, '#ffffff', .22), mix(c, '#ffffff', .88), mix(c, '#ffffff', .55), c]); }
    PS[i] = ids.get(c);
    return c;
  });
  BODY = shades.map(([, , , c]) => ST.bodySteps.map(v => picture(v, bodyPaint(c))));
  SUNS = D.points.map((n, i) => i).filter(i => D.points[i][8]);
  for (const color of new Set([...D.sections.map(s => s.color), ...D.groups.map(g => g.color), '#5f7cf0', '#9466e0', '#ffe2b4']))
    for (const px of [16, 32, 64, 128, 256, 512]) sprite(color, px);
}

// прогрев до первого кадра: каждая готовая картинка рисуется по разу и пробные кадры идут вхолостую,
// чтобы на первом показе и при первом подлёте не было рывка
function warm() {
  for (const c of [...HALO.flat(), ...CORONA.flat(), ...BODY.flat(), ...sprites.values()]) ctx.drawImage(c, 0, 0, 8, 8);
  const home0 = { ...cam };
  for (const s of D.sections.slice(0, 6)) for (const zoom of [1, 3, 8]) {
    Object.assign(cam, home0, zoom > 1 ? { x: s.x, y: s.y, z: s.z, dist: home0.dist / zoom } : {});
    hazeKey = ''; draw(); drawCoronas(0);
  }
  Object.assign(cam, home0); hazeKey = ''; times.length = 0; shown.clear();
}

// первая готовая картинка не меньше нужной — растягивать вверх не приходится
const fitting = (list, steps, px) => { let i = 0; while (i < steps.length - 1 && steps[i] < px) i++; return list[i]; };
// координата, выровненная по пикселю экрана
const snap = v => Math.round(v * dpr) / dpr;
// прозрачность точки по удалённости
const depthAlpha = depth => clamp(.95 * Math.pow(cam.dist / depth, 1.6), .55, 1);

// короны солнц отдельным слоем; breathe — медленное дыхание
function drawCoronas(now) {
  gctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  gctx.clearRect(0, 0, W, H);
  const lit = links.lit;
  SUNS.forEach((i, k) => {
    if (!PR[i]) return;
    const b = still.matches ? 0 : Math.sin(now / T.breath * 6.2832 + k * 1.7);
    const d = PR[i] * 2 * ST.corona * (1 + .055 * b), on = !lit || lit.has(i);
    gctx.globalAlpha = (on ? depthAlpha(PA[i]) : .18) * (.93 + .07 * b);
    gctx.drawImage(fitting(CORONA[D.groups[D.points[i][5]].s], ST.coronaSteps, d * dpr), PX[i] - d / 2, PY[i] - d / 2, d, d);
  });
}

// крупная звезда: ореол раздела и поверх тело цвета группы
function drawStar(i, alpha) {
  const x = PX[i], y = PY[i], halo = PR[i] * 2 * ST.halo, body = PR[i] * 2 * ST.edge;
  ctx.globalAlpha = alpha * .7;
  ctx.drawImage(fitting(HALO[D.groups[D.points[i][5]].s], ST.haloSteps, halo * dpr), x - halo / 2, y - halo / 2, halo, halo);
  ctx.globalAlpha = alpha;
  ctx.drawImage(fitting(BODY[PS[i]], ST.bodySteps, body * dpr), x - body / 2, y - body / 2, body, body);
}

// ядро солнца рисуется кругом заново — край чёткий при любом приближении
function drawSun(i, alpha) {
  const x = PX[i], y = PY[i], r = PR[i], color = PC[i];
  const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
  grad.addColorStop(0, '#ffffff'); grad.addColorStop(.5, mix(color, '#ffffff', .9)); grad.addColorStop(.82, mix(color, '#ffffff', .66)); grad.addColorStop(1, mix(color, '#ffffff', .25));
  ctx.globalAlpha = alpha; ctx.fillStyle = grad;
  ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832); ctx.fill();
}

// перспективная проекция: поворот вокруг вертикальной оси, затем наклон; view — положение камеры
function projector(view) {
  const ca = Math.cos(view.yaw), sa = Math.sin(view.yaw), cp = Math.cos(view.pitch), sp = Math.sin(view.pitch);
  return (x, y, z) => {
    x -= view.x; y -= view.y; z -= view.z;
    const x1 = x * ca - z * sa, z1 = x * sa + z * ca;
    const depth = view.dist + z1 * cp - y * sp;
    if (depth < CAM.near) return null;
    const k = focal / depth;
    return { x: view.cx + x1 * k, y: view.cy - (y * cp + z1 * sp) * k, k, depth };
  };
}

// расстояние и сдвиг, при которых точки pts помещаются в свободный прямоугольник по центру
function fit(view, rect, pts, padX, padY) {
  const w = rect.x1 - rect.x0 - 2 * padX, h = rect.y1 - rect.y0 - 2 * padY;
  let lo = CAM.distMin, hi = 60000, off = { ox: 0, oy: 0 };
  for (let step = 0; step < 28; step++) {
    const mid = (lo + hi) / 2, pr = projector({ ...view, dist: mid, cx: 0, cy: 0 });
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, ok = true;
    for (const q of pts) {
      const p = pr(q[0], q[1], q[2]);
      if (!p) { ok = false; break; }
      x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y);
    }
    if (ok && x1 - x0 <= w && y1 - y0 <= h) { hi = mid; off = { ox: -(x0 + x1) / 2, oy: -(y0 + y1) / 2 }; } else lo = mid;
  }
  return { dist: hi, ...off };
}

// свободная от панелей часть экрана: в неё вписывается вид
function freeRect() {
  if (phone()) {
    const top = $('side').classList.contains('open') ? 120 : $('side').getBoundingClientRect().bottom + 4;
    const bottom = selected >= 0 ? H - $('panel').offsetHeight - 16 : H - 8;
    return { x0: 6, y0: top, x1: W - 6, y1: Math.max(top + 120, bottom) };
  }
  return { x0: 300, y0: 12, x1: selected >= 0 ? W - 368 : W - 12, y1: H - 12 };
}

// расстояние, при котором все разделы помещаются в свободную часть экрана при заданном повороте
function fitDistance(view, rect) {
  const hw = (rect.x1 - rect.x0) / 2 - (phone() ? 8 : 40), hh = (rect.y1 - rect.y0) / 2 - 24;
  let lo = 200, hi = 60000;
  for (let step = 0; step < 30; step++) {
    const mid = (lo + hi) / 2;
    let ok = true;
    // проверяются два поворота: начальный и тот, до которого галактика успеет довернуться сама
    for (const pr of [0, .3].map(turn => projector({ ...view, yaw: view.yaw + turn, dist: mid, cx: 0, cy: 0 }))) for (const s of D.sections) {
      for (let a = 0; a < 8 && ok; a++) {
        const r = s.r * (phone() ? .85 : .95), p = pr(s.x + r * Math.cos(a * Math.PI / 4), s.y, s.z + r * Math.sin(a * Math.PI / 4));
        ok = !!p && Math.abs(p.x) <= hw && Math.abs(p.y) <= hh;
      }
      if (!ok) break;
    }
    if (ok) hi = mid; else lo = mid;
  }
  return hi;
}

// исходный вид: центр галактики и такой поворот, при котором она крупнее всего
function homeView(pitch) {
  const xs = D.sections.flatMap(s => [s.x - s.r, s.x + s.r]), zs = D.sections.flatMap(s => [s.z - s.r, s.z + s.r]);
  const view = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: 0, z: (Math.min(...zs) + Math.max(...zs)) / 2,
                 yaw: 0, pitch: pitch === undefined ? (H > W ? CAM.pitchTall : CAM.pitchWide) : pitch, dist: 0 };
  const rect = freeRect();
  if (!phone() && view.pitch > .55) {  // широкий экран: по рамке проекции, с центровкой в свободной области
    const pts = D.sections.flatMap(s => [0, 1, 2, 3, 4, 5, 6, 7].map(a => [s.x + s.r * .8 * Math.cos(a * Math.PI / 4), s.y, s.z + s.r * .8 * Math.sin(a * Math.PI / 4)]));
    let pick = null, turn = 0;
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 36) {
      const f = fit({ ...view, yaw: a }, rect, pts, 80, 44);
      if (!pick || f.dist < pick.dist - 1) { pick = f; turn = a; }
    }
    return { ...view, yaw: turn, ...pick };
  }
  let best = Infinity, yaw = 0;
  for (let a = 0; a < Math.PI * 2; a += Math.PI / 18) {
    const d = fitDistance({ ...view, yaw: a }, rect);
    if (d < best - 1) { best = d; yaw = a; }
  }
  return { ...view, yaw, dist: best };
}

// небо: неподвижные далёкие звёзды на отдельном холсте
function drawSky() {
  const g = sky.getContext('2d'), rnd = seeded(7);
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const grad = g.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.max(W, H) * .75);
  grad.addColorStop(0, '#0d1030'); grad.addColorStop(1, '#03040a');
  g.fillStyle = grad; g.fillRect(0, 0, W, H);
  for (let i = 0; i < Math.round(W * H / 2600); i++) {
    const r = rnd();
    g.globalAlpha = .15 + rnd() * .55; g.fillStyle = r > .9 ? '#ffd9b0' : r > .75 ? '#b8ccff' : '#ffffff';
    const s = rnd() > .97 ? 1.6 : .8;
    g.fillRect(rnd() * W, rnd() * H, s, s);
  }
  g.globalAlpha = 1;
}

// пыль и туман вдоль рукавов — только украшение, это не части кода; дальше последнего раздела — короткий хвост
function makeDust() {
  const rnd = seeded(11), a = D.arms, gauss = () => rnd() + rnd() + rnd() - 1.5;
  dust = []; clouds = [];
  for (let arm = 0; arm < a.n; arm++) {
    const from = a.r0 * .5, to = a.ends[arm] * 1.07, base = arm * 2 * Math.PI / a.n;
    // светящаяся полоса: мягкие пятна ровно по оси рукава, к концу сужаются
    for (let i = 0; i < 46; i++) {
      const r = from + (to - from) * i / 45, ang = base + a.twist * Math.log(r / a.r0), t = i / 45;
      clouds.push([r * Math.cos(ang), 0, r * Math.sin(ang), 240 - 90 * t, i % 3 ? '#5f7cf0' : '#9466e0', 1 - .45 * t]);
    }
    for (let i = 0; i < 950; i++) {
      const r = from + (to - from) * rnd();
      const ang = base + a.twist * Math.log(r / a.r0) + gauss() * .14;
      dust.push([r * Math.cos(ang) + gauss() * 45, gauss() * 45, r * Math.sin(ang) + gauss() * 45, rnd() > .8 ? 1 : 0]);
    }
  }
}

// размеры холстов под окно
function resize() {
  W = innerWidth; H = innerHeight; dpr = Math.min(2, window.devicePixelRatio || 1);
  for (const c of [sky, gal, glow, hazeHi]) { c.width = W * dpr; c.height = H * dpr; c.style.width = W + 'px'; c.style.height = H + 'px'; }
  haze.style.width = W + 'px'; haze.style.height = H + 'px'; hazeKey = ''; dirty = true;
  focal = Math.max(Math.min(W, H) * 1.35, 520);
  drawSky();
}

// сдвиг центра проекции в середину свободной части
function centre(snap) {
  const r = freeRect(), x = (r.x0 + r.x1) / 2, y = (r.y0 + r.y1) / 2;
  if (snap) { cam.cx = x + (selected < 0 && home && home.ox || 0); cam.cy = y + (selected < 0 && home && home.oy || 0); return; }
  fly({}, T.turn);
}

// плавный перелёт камеры; при «меньше движения» — сразу конечный кадр
function fly(to, ms) {
  const r = freeRect(), { ox = 0, oy = 0, ...rest } = to;
  const goal = { x: cam.x, y: cam.y, z: cam.z, yaw: cam.yaw, pitch: cam.pitch, dist: cam.dist, ...rest, cx: (r.x0 + r.x1) / 2 + ox, cy: (r.y0 + r.y1) / 2 + oy };
  goal.yaw = cam.yaw + Math.atan2(Math.sin(goal.yaw - cam.yaw), Math.cos(goal.yaw - cam.yaw));
  vel = wheel = null;
  if (still.matches) { Object.assign(cam, goal); flight = null; }
  else flight = { from: { ...cam }, to: goal, start: performance.now(), ms };
  window.__frameMax = 0;
  render();
}

function stopSpin() { spinning = false; }
// кадр запрашивается, когда что-то изменилось
function render() { dirty = true; schedule(); }
function schedule() { if (!queued && D) { queued = true; requestAnimationFrame(tick); } }

// всё движение считается по прошедшему времени: перелёт, вращение, инерция, колесо
function animate(now, dt) {
  if (flight) {
    const t = clamp((now - flight.start) / flight.ms, 0, 1), e = t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    for (const k in flight.to) cam[k] = flight.from[k] + (flight.to[k] - flight.from[k]) * e;
    cam.dist = flight.from.dist * Math.pow(flight.to.dist / flight.from.dist, e);  // приближение равномерно на глаз
    if (t >= 1) flight = null;
    return true;
  }
  let moved = false;
  if (spinning && !still.matches) { cam.yaw += dt * T.spin; moved = true; }
  if (vel) {
    const keep = Math.exp(-dt / T.inertia), way = T.inertia * (1 - keep);
    cam.yaw += vel.yaw * way; cam.pitch = clamp(cam.pitch + vel.pitch * way, CAM.pitchMin, CAM.pitchMax);
    vel.yaw *= keep; vel.pitch *= keep;
    if (Math.hypot(vel.yaw, vel.pitch) < .00004) vel = null;
    moved = true;
  }
  if (wheel) {
    const left = wheel.dist / cam.dist, done = Math.abs(Math.log(left)) < .002;
    zoomAt(wheel.x, wheel.y, done ? left : Math.pow(left, 1 - Math.exp(-dt / T.wheel)));
    if (done) wheel = null;
    moved = true;
  }
  return moved;
}

// кадр: звёзды перерисовываются только при изменениях, короны солнц дышат сами
function tick(now) {
  queued = false;
  const dt = last ? Math.min(100, now - last) : 16;
  last = now;
  const moving = animate(now, dt), full = moving || dirty || fading, t0 = performance.now();
  dirty = false; frameDt = dt;
  if (full) { draw(); drawCoronas(now); glowAt = now; }
  else if (!still.matches && now - glowAt > 30) { drawCoronas(now); glowAt = now; }
  if (moving) hazeStill = now; else if (!hazeSharp && now - hazeStill > T.panelOut) sharpen();
  const spent = performance.now() - t0;
  window.__frameMax = Math.max(window.__frameMax, spent);
  if (full) {
    times.push(spent);
    if (times.length > 60) times.shift();
    window.__frameMs = times.reduce((a, b) => a + b, 0) / times.length;
  }
  window.__busy = !!flight;
  if (moving || fading || !hazeSharp || !still.matches) schedule(); else last = 0;
}

// после остановки туман и пыль рисуются в полном разрешении — частями, чтобы не было рывка
function sharpen() {
  if (!sharpJob) {
    xctx.setTransform(1, 0, 0, 1, 0, 0); xctx.clearRect(0, 0, hazeHi.width, hazeHi.height);
    xctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    sharpJob = hazeOps(xctx, projector(cam));
    return;  // подготовка слоя — отдельным кадром, рисование со следующего
  }
  const until = performance.now() + 2.5;
  while (sharpJob.length && performance.now() < until) sharpJob.shift()();
  if (!sharpJob.length) { sharpJob = null; hazeSharp = true; hazeHi.style.visibility = 'visible'; haze.style.visibility = 'hidden'; }
}

// слой тумана и пыли: в движении перерисовывается мелко при смене ракурса
function drawHaze(pr) {
  const key = [cam.x, cam.y, cam.z, cam.yaw, cam.pitch, cam.dist, cam.cx, cam.cy, selected >= 0].join();
  if (key === hazeKey) return;
  hazeKey = key; hazeSharp = false; sharpJob = null;
  haze.style.visibility = 'visible'; hazeHi.style.visibility = 'hidden';
  const k = .45;
  if (haze.width !== Math.ceil(W * k) || haze.height !== Math.ceil(H * k)) { haze.width = Math.ceil(W * k); haze.height = Math.ceil(H * k); }
  hctx.setTransform(1, 0, 0, 1, 0, 0);
  hctx.clearRect(0, 0, haze.width, haze.height);
  hctx.setTransform(k, 0, 0, k, 0, 0);
  for (const op of hazeOps(hctx, pr)) op();
}

// рисование тумана и пыли на слое hctx списком мелких шагов
function hazeOps(hctx, pr) {
  const sel = selected, ops = [];
  const zoom = home ? home.dist / cam.dist : 1, fade = (sel >= 0 ? .4 : 1) * (.5 + .5 * Math.sin(cam.pitch));
  const put = (color, p, d, alpha) => {
    if (p.x + d / 2 < 0 || p.x - d / 2 > W || p.y + d / 2 < 0 || p.y - d / 2 > H) return;
    ops.push(() => { hctx.globalAlpha = alpha; hctx.drawImage(sprite(color, d), p.x - d / 2, p.y - d / 2, d, d); });
  };
  // обычное наложение, а не сложение света: плотные места не выгорают в белое
  // туман и пыль рукавов: в полную силу сверху и в исходном ракурсе, к виду сбоку плавно слабее
  const open = clamp((cam.pitch - CAM.pitchSide) / (.9 - CAM.pitchSide), 0, 1), dim = sel >= 0 ? .4 : 1;
  for (const c of clouds) { const p = pr(c[0], c[1], c[2]); if (p) put(c[4], p, Math.min(600, c[3] * 2 * p.k), (.025 + .175 * open) * c[5] * dim / Math.max(1, zoom * .6)); }
  for (const s of D.sections) { const p = pr(s.x, s.y, s.z); if (p) put(s.color, p, Math.min(900, s.r * 2.3 * p.k), .15 * fade / Math.max(1, zoom * .6)); }
  for (const g of D.groups) { const p = pr(g.x, g.y, g.z); if (p) put(g.color, p, Math.min(500, g.r * 2.2 * p.k), .16 * fade / Math.max(1, zoom * .5)); }
  const core = pr(0, 0, 0);  // ореол ядра — один мягкий круг
  if (core) put('#ffe2b4', core, Math.min(1100, D.arms.r0 * 2.8 * core.k), .42 * fade);
  for (const warm of [0, 1]) {
    for (let from = 0; from < dust.length; from += 400) ops.push(() => {
      hctx.globalAlpha = (.24 + .42 * open) * dim; hctx.fillStyle = warm ? '#ffd9b8' : '#9fb4ff';
      hctx.beginPath();
      for (let k = from; k < Math.min(dust.length, from + 400); k++) {
        const d = dust[k];
        if (d[3] !== warm) continue;
        const p = pr(d[0], d[1], d[2]);
        if (!p) continue;
        const r = clamp(3.4 * p.k, .8, 1.5);
        hctx.moveTo(p.x + r, p.y); hctx.arc(p.x, p.y, r, 0, 6.2832);
      }
      hctx.fill();
    });
  }
  return ops;
}

// какие связи выбранной точки рисовать: внутри раздела все, в другие — 12 ближайших и раздел, куда перелетели
function linksOf(i) {
  if (i < 0) return { near: [], far: [], lit: null };
  const sec = j => D.groups[D.points[j][5]].s, a = D.points[i];
  const dist = j => Math.hypot(D.points[j][1] - a[1], D.points[j][2] - a[2], D.points[j][3] - a[3]);
  const near = ADJ[i].filter(j => sec(j) === sec(i)), other = ADJ[i].filter(j => sec(j) !== sec(i)).sort((x, y) => dist(x) - dist(y) || x - y);
  const far = other.filter((j, k) => k < 12 || sec(j) === focus);
  return { near, far, lit: new Set([i, ...near, ...far]) };
}

// кадр целиком: ореолы готовыми картинками, поверх чёткие ядра пакетами по цвету, солнца — последними
function draw() {
  const pr = projector(cam), sel = selected, cur = hovered >= 0 ? hovered : selected;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  drawHaze(pr);
  const zoom = home ? home.dist / cam.dist : 1, lit = links.lit, pts = D.points;
  const batches = new Map(), big = [], suns = [];
  // та же проекция, что в projector(), но без нового объекта на каждую из тысяч точек — меньше пауз сборки мусора
  const ca = Math.cos(cam.yaw), sa = Math.sin(cam.yaw), cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch), p = { x: 0, y: 0, k: 0, depth: 0 };
  for (let i = 0; i < pts.length; i++) {
    const n = pts[i], edge = n[8] ? 180 : 60, x = n[1] - cam.x, y = n[2] - cam.y, z = n[3] - cam.z, z1 = x * sa + z * ca;
    p.depth = cam.dist + z1 * cp - y * sp;
    p.k = focal / p.depth; p.x = cam.cx + (x * ca - z * sa) * p.k; p.y = cam.cy - (y * cp + z1 * sp) * p.k;
    if (p.depth < CAM.near || p.x < -edge || p.x > W + edge || p.y < -edge || p.y > H + edge) { PR[i] = 0; continue; }
    const on = !lit || lit.has(i);
    // предел сверху общий для всех размеров: разница между звёздами сохраняется и вблизи
    let r = Math.max(n[8] ? ST.sun : ST.min, n[4] * Math.min(p.k, kMax));
    let alpha = depthAlpha(p.depth);
    if (!on) alpha *= .16;
    if (lit && on) { r = Math.max(r, i === sel ? ST.sel : ST.lit); alpha = 1; }
    PX[i] = p.x; PY[i] = p.y; PR[i] = r; PA[i] = p.depth;
    if (n[8]) { suns.push([i, alpha]); continue; }
    if (r >= ST.soft) { big.push([i, alpha]); continue; }
    const key = PS[i] * 8 + Math.ceil(alpha * 5);
    let b = batches.get(key);
    if (!b) batches.set(key, b = []);
    b.push(p.x, p.y, r);
  }
  for (const [key, b] of batches) {
    const [body, heart] = shades[key >> 3];
    for (let from = 0; from < b.length; from += 360) {  // порциями: одна огромная заливка рисуется заметно дольше
      const to = Math.min(b.length, from + 360);
      // только мелкие: ореол — два прозрачных круга на весь пакет (картинка на каждую из тысяч точек
      // слишком медленна), затем чёткое ядро и белая середина
      for (const [grow, least, part, fill] of [[2.9, 0, .13, body], [1.75, 0, .24, body], [1, 0, 1, body], [.52, 1.6, 1, heart]]) {
        ctx.fillStyle = fill; ctx.globalAlpha = Math.min(1, (key & 7) / 5) * part;
        ctx.beginPath();
        for (let k = from; k < to; k += 3) {
          if (b[k + 2] < least) continue;  // у самых мелких белая середина не различима
          const r = b[k + 2] * grow;
          ctx.moveTo(b[k] + r, b[k + 1]); ctx.arc(b[k], b[k + 1], r, 0, 6.2832);
        }
        ctx.fill();
      }
    }
  }
  big.sort((a, b) => PA[b[0]] - PA[a[0]]);
  for (const [i, alpha] of big) drawStar(i, alpha);
  suns.sort((a, b) => PA[b[0]] - PA[a[0]]);
  for (const [i, alpha] of suns) drawSun(i, alpha);
  // связи выбранной точки
  const from = sel >= 0 ? pr(pts[sel][1], pts[sel][2], pts[sel][3]) : null;
  if (from) {
    ctx.lineCap = 'round';
    const color = D.groups[pts[sel][5]].color, many = clamp(40 / Math.max(1, links.near.length), .4, 1);
    for (const [width, alpha, style] of [[5, .09, color], [1.3, .75, '#d6e4ff']]) {
      ctx.lineWidth = width; ctx.globalAlpha = alpha * many; ctx.strokeStyle = style;
      ctx.beginPath();
      for (const j of links.near) if (PR[j]) { ctx.moveTo(snap(from.x), snap(from.y)); ctx.lineTo(snap(PX[j]), snap(PY[j])); }
      ctx.stroke();
    }
    // связи в другие разделы: тонкие, гаснут к дальнему концу
    ctx.lineWidth = .9; ctx.globalAlpha = 1;
    for (const j of links.far) {
      const q = pts[j], p = pr(q[1], q[2], q[3]);
      if (!p) continue;
      const g = ctx.createLinearGradient(from.x, from.y, p.x, p.y);
      g.addColorStop(0, 'rgba(190,205,255,.45)'); g.addColorStop(.35, 'rgba(190,205,255,.16)'); g.addColorStop(1, 'rgba(190,205,255,0)');
      ctx.strokeStyle = g;
      ctx.beginPath(); ctx.moveTo(snap(from.x), snap(from.y)); ctx.lineTo(snap(p.x), snap(p.y)); ctx.stroke();
    }
  }
  // выбранная или наведённая звезда — поверх сходящихся в неё линий
  if (cur >= 0 && PR[cur]) { if (pts[cur][8]) drawSun(cur, 1); else if (PR[cur] >= ST.soft) drawStar(cur, 1); }
  ctx.globalAlpha = 1;
  if (cur >= 0 && PR[cur]) {  // выделение — белый круг снаружи ядра, с голубым ореолом
    const r = Math.max(11, pts[cur][8] ? PR[cur] * 1.5 + 5 : PR[cur] + 6);
    for (const [grow, width, style] of [[0, 4.5, 'rgba(3,4,12,.85)'], [0, 2, '#ffffff'], [4.5, 3, 'rgba(124,156,255,.6)']]) {
      ctx.lineWidth = width; ctx.strokeStyle = style;
      ctx.beginPath(); ctx.arc(PX[cur], PY[cur], r + grow, 0, 6.2832); ctx.stroke();
    }
  }
  labels(pr, zoom, cur);
}

const taken = [];
const hits = b => taken.some(t => b[0] < t[2] && b[2] > t[0] && b[1] < t[3] && b[3] > t[1]);
// место под подпись: первое из предложенных, где она не налезает на другие и панели
function spot(w, h, places, limit) {
  for (const [x, y] of places) {
    const b = [x - w / 2 - 2, y - h / 2 - 1, x + w / 2 + 2, y + h / 2 + 1];
    if (b[0] >= limit.x0 && b[2] <= limit.x1 && b[1] >= limit.y0 && b[3] <= limit.y1 && !hits(b)) { taken.push(b); return [x, y]; }
  }
  return null;
}

// подпись на холсте с тёмной обводкой
function text(str, x, y, color, font) {
  ctx.font = font; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  x = snap(x); y = snap(y);
  ctx.lineWidth = 3.5; ctx.strokeStyle = 'rgba(3,4,12,.9)'; ctx.strokeText(str, x, y);
  ctx.fillStyle = color; ctx.fillText(str, x, y);
}

// подписи: разделы всегда (ближние главнее), группы при приближении, точки — у выбранной и соседей
function labels(pr, zoom, cur) {
  taken.length = 0;
  const limit = freeRect(), FONT = 'px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif';
  if (cur >= 0 && (PR[cur] || cur === selected)) {
    const around = cur === selected ? links.near.concat(links.far) : ADJ[cur].slice();
    const ids = [cur, ...around.sort((a, b) => D.points[b][4] - D.points[a][4])];
    let shown = 0;
    for (const i of ids) {
      if (shown > (phone() ? 8 : 24)) break;
      if (!PR[i]) continue;
      let str = D.points[i][0];
      const max = phone() ? 26 : 38;
      if (str.length > max) str = str.slice(0, max - 1) + '…';
      ctx.font = '600 ' + (i === cur ? 13 : 11) + FONT;
      const w = ctx.measureText(str).width + 6, h = i === cur ? 18 : 15, x = clamp(PX[i], limit.x0 + w / 2 + 3, Math.max(limit.x0 + w / 2 + 3, limit.x1 - w / 2 - 3));
      const at = spot(w, h, [[x, PY[i] - PR[i] - 14], [x, PY[i] + PR[i] + 14]], limit);
      if (at) { text(str, at[0], at[1], i === cur ? '#ffffff' : '#cdd6f6', ctx.font); shown++; }
    }
  }
  // подпись раздела по возможности не закрывает ядро солнца, но ради этого далеко от своего раздела не уезжает
  const covers = ([x, y], w, h) => SUNS.some(i => PR[i] && Math.abs(PX[i] - x) < w / 2 + PR[i] && Math.abs(PY[i] - y) < h / 2 + PR[i]);
  const order = D.sections.map((s, i) => ({ i, s, p: pr(s.x, s.y, s.z) })).sort((a, b) => (a.p ? a.p.depth : 1e9) - (b.p ? b.p.depth : 1e9));
  let count = 0;
  const m = phone() ? 0 : 12, inner = { x0: limit.x0 + m, y0: limit.y0 + m, x1: limit.x1 - m, y1: limit.y1 - m };
  order.forEach((o, rank) => {
    const el = o.s.el, p = o.p;
    let at = null;
    const low = cam.pitch < .55;  // вид сбоку: дальние подписи скрываются, ближние не переезжают далеко
    if (p && !(low && p.depth > cam.dist * 1.04) && p.x > limit.x0 - 20 && p.x < limit.x1 + 20 && p.y > limit.y0 - 20 && p.y < limit.y1 + 20) {
      const r = o.s.r * p.k * Math.max(.35, Math.sin(cam.pitch)), w = o.s.w, h = phone() ? 19 : 23;
      const x = clamp(p.x, inner.x0 + w / 2 + 3, inner.x1 - w / 2 - 3), y = p.y - r * .7;
      const places = [[x, y], [x, p.y + r * .7], [x, p.y]];
      for (let k = 1; k <= (low ? 1 : 3); k++) places.push([x, y - k * h], [x, p.y + r * .7 + k * h]);
      places.push([x - w * .7, p.y], [x + w * .7, p.y]);
      places.forEach(q => { q[1] = clamp(q[1], inner.y0 + h / 2 + 2, inner.y1 - h / 2 - 2); });
      at = spot(w, h, places.slice(0, 2).filter(q => !covers(q, w, h)), inner) || spot(w, h, places, inner);
    }
    el.classList.toggle('off', !at);
    if (!at) return;
    count++;
    el.style.transform = 'translate(' + snap(at[0] - (o.s.w + 8) / 2) + 'px,' + snap(at[1] - 20) + 'px)';
    el.style.opacity = clamp(1.05 - (p.depth / cam.dist - 1) * 1.1, .55, 1) * (selected >= 0 ? .55 : 1);
    el.style.zIndex = 100 - rank;
  });
  window.__labelsShown = count;
  floating(pr, zoom, limit, FONT);
}

// подписи солнц и групп на холсте: появляются и исчезают прозрачностью, уже видимые занимают место первыми
const shown = new Map();
function floating(pr, zoom, limit, FONT) {
  const want = [];
  if (zoom >= 1.7 && selected < 0) {
    for (const i of SUNS) if (PR[i]) want.push({ key: 's' + i, rank: 0, depth: PA[i], str: D.points[i][0], font: '700 13' + FONT, color: '#ffffff', x: PX[i], y: PY[i], r: PR[i] * 1.5 + 9 });
    D.groups.forEach((g, gi) => {
      const p = pr(g.x, g.y, g.z), key = 'g' + gi;
      if (!p || g.r * p.k <= (phone() ? 30 : 42) * (shown.has(key) ? .9 : 1)) return;
      if (SUNS.some(i => D.points[i][5] === gi && D.points[i][0] === g.hub && PR[i])) return;  // это имя уже у солнца
      want.push({ key, rank: 1, depth: p.depth, str: g.hub + ' · ' + g.count, font: '500 12' + FONT, color: '#dbe2fa', x: p.x, y: p.y, r: g.r * p.k * .75 });
    });
  }
  want.sort((a, b) => a.rank - b.rank || (shown.has(b.key) - shown.has(a.key)) || a.depth - b.depth);
  const placed = new Set();
  for (const w of want) {
    ctx.font = w.font;
    const at = spot(ctx.measureText(w.str).width + 8, 17, [[w.x, w.y + w.r], [w.x, w.y - w.r], [w.x, w.y + w.r * .5]], limit);
    if (!at) continue;
    placed.add(w.key);
    const old = shown.get(w.key);
    shown.set(w.key, { ...w, dx: at[0] - w.x, dy: at[1] - w.y, ax: w.x, ay: w.y, a: old ? old.a : 0 });
  }
  fading = false;
  const step = still.matches ? 1 : frameDt / T.label;
  for (const [key, l] of shown) {
    const on = placed.has(key);
    l.a = clamp(l.a + (on ? step : -step), 0, 1);
    if (!on && !l.a) { shown.delete(key); continue; }
    if (l.a < 1 && (on || l.a > 0)) fading = true;
    ctx.globalAlpha = l.a;
    // уходящая подпись остаётся у своей звезды
    let x = l.ax, y = l.ay;
    if (!on) {
      const i = +key.slice(1), g = key[0] === 'g' ? D.groups[i] : null, p = g ? pr(g.x, g.y, g.z) : PR[i] ? { x: PX[i], y: PY[i] } : null;
      if (!p) continue;
      x = p.x; y = p.y;
    }
    text(l.str, x + l.dx, y + l.dy, l.color, l.font);
  }
  ctx.globalAlpha = 1;
}

// звезда под курсором или пальцем
function starAt(x, y, reach) {
  let best = -1, score = Infinity;
  for (let i = 0; i < PR.length; i++) {
    if (!PR[i]) continue;
    const d = Math.hypot(PX[i] - x, PY[i] - y), r = Math.max(reach, ST.pick, PR[i]);
    if (d > r) continue;
    let s = d / r + PA[i] / cam.dist * .3;
    if (selected >= 0 && i !== selected && !ADJ[selected].includes(i)) s += 1;  // приглушённые — в последнюю очередь
    if (s < score) { score = s; best = i; }
  }
  return best;
}

// панель с объяснением; всё вставляется как текст
function showPanel(i) {
  const n = D.points[i], g = D.groups[n[5]], s = D.sections[g.s], body = $('pbody');
  const add = (tag, str, cls) => { const e = document.createElement(tag); e.textContent = str; if (cls) e.className = cls; body.appendChild(e); return e; };
  body.textContent = '';
  $('pname').textContent = n[0];
  add('h2', 'Раздел');
  const tag = add('div', '', 'tag'), dot = document.createElement('i');
  dot.className = 'dot'; dot.style.background = s.color; tag.append(dot, s.name);
  add('h2', 'Группа'); add('div', g.name);
  if (n[7].length) for (const [head, str] of n[7]) { add('h2', head); add('div', str); }
  else { add('h2', 'Где'); add('div', n[6] || 'не указано'); }
  add('h2', 'Связей'); add('div', String(ADJ[i].length));
  if (n[8]) { add('h2', 'Солнце раздела'); add('div', 'самая связанная часть раздела'); }
  const other = new Map();
  for (const j of ADJ[i]) { const k = D.groups[D.points[j][5]].s; if (k !== g.s) other.set(k, (other.get(k) || 0) + 1); }
  if (other.size) {
    add('h2', 'Связи в других разделах');
    const row = add('div', '', 'cross');
    for (const [k, count] of [...other].sort((a, b) => b[1] - a[1] || a[0] - b[0])) {
      const b = document.createElement('button'), mark = document.createElement('i');
      b.type = 'button'; b.className = 'btn'; mark.className = 'dot'; mark.style.background = D.sections[k].color;
      b.append(mark, D.sections[k].name + ' ' + count);
      b.addEventListener('click', () => goSection(k, true));
      row.appendChild(b);
    }
  }
  body.scrollTop = 0;
}

// выбор звезды (-1 — снять выбор): камера вмещает звезду и соседей по разделу в свободную область
function select(i) {
  const was = selected;
  selected = i; hovered = -1; focus = -1; links = linksOf(i);
  if (i >= 0) {
    stopSpin(); showPanel(i); $('panel').classList.add('on');
    const pts = [i, ...links.near].map(j => D.points[j].slice(1, 4));
    const mid = [0, 1, 2].map(k => (Math.min(...pts.map(q => q[k])) + Math.max(...pts.map(q => q[k]))) / 2);
    const to = { x: mid[0], y: mid[1], z: mid[2] };
    const f = fit({ ...cam, ...to }, freeRect(), pts, phone() ? 40 : 90, phone() ? 28 : 60);
    fly({ ...to, ...f, dist: Math.max(f.dist, focal * .8) }, T.turn);
  } else {
    $('panel').classList.remove('on');
    if (was >= 0) centre(false); else render();
  }
}

// закрыть список разделов на телефоне
function closeSheet() {
  $('side').classList.remove('open');
  $('toSections').setAttribute('aria-expanded', 'false');
}

// подлёт к разделу; keep — выбранная точка остаётся выбранной (переход по связи из панели)
function goSection(k, keep) {
  stopSpin(); closeSheet();
  if (keep) { focus = k; links = linksOf(selected); } else select(-1);
  const s = D.sections[k], to = { x: s.x, y: s.y, z: s.z, pitch: clamp(cam.pitch, .75, 1.25) };
  const pts = D.points.filter(n => D.groups[n[5]].s === k).map(n => n.slice(1, 4));
  const f = fit({ ...cam, ...to }, freeRect(), pts, phone() ? 20 : 60, 50);
  fly({ ...to, ...f, dist: Math.max(CAM.distMin, f.dist) }, T.flyIn);
}

// переход к точке из поиска
function goPoint(i) {
  closeSheet(); select(i);
}

// кнопки видов
function goView(pitch) {
  stopSpin(); closeSheet(); select(-1);
  home = homeView();
  const v = pitch === undefined ? home : homeView(pitch);
  fly(v, T.flyOut);
}

// приближение к точке под курсором: она остаётся на месте на экране
function zoomAt(x, y, factor) {
  const dist = clamp(cam.dist * factor, CAM.distMin, home.dist * 2), k = dist / cam.dist;
  move((x - cam.cx) * cam.dist / focal * (1 - k), -(y - cam.cy) * cam.dist / focal * (1 - k));
  cam.dist = dist;
}

// сдвиг цели камеры на (вправо, вверх) в плоскости экрана
function move(right, up) {
  const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch), ca = Math.cos(cam.yaw), sa = Math.sin(cam.yaw);
  const y = up * cp, z1 = up * sp;
  cam.x += right * ca + z1 * sa; cam.y += y; cam.z += -right * sa + z1 * ca;
}

// мышь и касания: вращение, щипок, нажатие на звезду или подпись
function controls() {
  const fingers = new Map();
  let down = null, pinch = 0;
  stage.addEventListener('pointerdown', e => {
    if (e.button > 0) return;
    stopSpin(); flight = null; vel = wheel = null; closeSheet(); $('found').classList.remove('on');
    stage.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size === 1) down = { x: e.clientX, y: e.clientY, label: e.target.closest('.lab'), moved: false };
    else { down = null; const [a, b] = [...fingers.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); }
  });
  stage.addEventListener('pointermove', e => {
    const f = fingers.get(e.pointerId);
    if (!f) {
      if (e.pointerType !== 'mouse' || flight) return;
      const h = e.target.closest('.lab') ? -1 : starAt(e.clientX, e.clientY, 7);
      stage.classList.toggle('over', h >= 0);
      if (h !== hovered) { hovered = h; render(); }
      return;
    }
    const dx = e.clientX - f.x, dy = e.clientY - f.y;
    f.x = e.clientX; f.y = e.clientY;
    if (fingers.size >= 2) {
      const [a, b] = [...fingers.values()], d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      move(-dx / 2 * cam.dist / focal, dy / 2 * cam.dist / focal);
      if (pinch > 0 && d > 0) zoomAt(mx, my, pinch / d);
      pinch = d;
    } else if (down) {
      if (!down.moved && Math.hypot(e.clientX - down.x, e.clientY - down.y) < (e.pointerType === 'mouse' ? 4 : 10)) return;
      down.moved = true; stage.classList.add('drag'); hovered = -1;
      cam.yaw -= dx * .006;
      cam.pitch = clamp(cam.pitch + dy * .005, CAM.pitchMin, CAM.pitchMax);
      // скорость поворота для инерции — сглаженная по времени между событиями
      const gap = Math.max(8, e.timeStamp - (down.at || e.timeStamp - 16)), mixIn = 1 - Math.exp(-gap / 40), v = down.v || { yaw: 0, pitch: 0 };
      down.v = { yaw: v.yaw + (-dx * .006 / gap - v.yaw) * mixIn, pitch: v.pitch + (dy * .005 / gap - v.pitch) * mixIn };
      down.at = e.timeStamp;
    } else {  // после щипка остался один палец — только вращение
      cam.yaw -= dx * .006;
      cam.pitch = clamp(cam.pitch + dy * .005, CAM.pitchMin, CAM.pitchMax);
    }
    render();
  });
  const end = e => {
    if (!fingers.delete(e.pointerId)) return;
    stage.classList.remove('drag');
    if (e.type === 'pointerup' && down && !down.moved) {
      if (down.label) goSection(+down.label.dataset.s);
      else select(starAt(e.clientX, e.clientY, e.pointerType === 'mouse' ? 9 : 20));
    }
    // отпустили на ходу — поворот по инерции затухает
    if (e.type === 'pointerup' && down && down.moved && down.v && e.timeStamp - down.at < 100 && !still.matches) { vel = down.v; render(); }
    down = null; pinch = 0;
  };
  stage.addEventListener('pointerup', end);
  stage.addEventListener('pointercancel', end);
  stage.addEventListener('pointerleave', () => { if (hovered >= 0 && !fingers.size) { hovered = -1; render(); } });
  stage.addEventListener('wheel', e => {
    e.preventDefault();
    stopSpin(); flight = null; vel = null;
    const step = e.deltaY * (e.deltaMode === 1 ? 33 : 1), factor = Math.exp(clamp(step, -300, 300) * .0014);
    if (still.matches) zoomAt(e.clientX, e.clientY, factor);
    else wheel = { x: e.clientX, y: e.clientY, dist: clamp((wheel ? wheel.dist : cam.dist) * factor, CAM.distMin, home.dist * 2) };
    render();
  }, { passive: false });
}

// поиск по названию: до 8 совпадений, сначала начинающиеся с запроса и самые связанные
function search() {
  const q = $('q'), box = $('found');
  let list = [], cur = 0;
  const choose = i => { box.classList.remove('on'); q.blur(); goPoint(i); };
  const paint = () => box.querySelectorAll('button').forEach((b, k) => b.classList.toggle('cur', k === cur));
  const run = () => {
    const s = q.value.trim().toLowerCase();
    box.textContent = ''; cur = 0; list = [];
    if (!s) { box.classList.remove('on'); return; }
    D.points.forEach((n, i) => { const at = n[0].toLowerCase().indexOf(s); if (at >= 0) list.push([at === 0 ? 0 : 1, -ADJ[i].length, i]); });
    list.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
    list = list.slice(0, 8).map(x => x[2]);
    for (const i of list) {
      const b = document.createElement('button'), sm = document.createElement('small');
      b.type = 'button'; sm.textContent = D.sections[D.groups[D.points[i][5]].s].name;
      b.append(D.points[i][0], sm);
      b.addEventListener('click', () => choose(i));
      box.appendChild(b);
    }
    if (!list.length) { const p = document.createElement('p'); p.textContent = 'Ничего не найдено'; box.appendChild(p); }
    box.classList.add('on'); paint();
  };
  q.addEventListener('input', () => { stopSpin(); run(); });
  q.addEventListener('focus', () => { stopSpin(); closeSheet(); if (q.value) run(); });
  q.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' && list.length) { cur = (cur + 1) % list.length; paint(); e.preventDefault(); }
    else if (e.key === 'ArrowUp' && list.length) { cur = (cur + list.length - 1) % list.length; paint(); e.preventDefault(); }
    else if (e.key === 'Enter' && list.length) { e.preventDefault(); choose(list[cur]); }
  });
  $('find').addEventListener('focusout', e => { if (!$('find').contains(e.relatedTarget)) setTimeout(() => { if (!$('find').contains(document.activeElement)) box.classList.remove('on'); }, T.panelOut); });
}

// кнопки, чипы разделов, клавиатура
function ui() {
  D.sections.forEach((s, k) => {
    const chip = document.createElement('button'), i = document.createElement('i'), b = document.createElement('b'), em = document.createElement('em');
    chip.type = 'button'; chip.className = 'chip'; i.style.background = s.color; b.textContent = s.name; em.textContent = s.count;
    chip.append(i, b, em);
    chip.addEventListener('click', () => goSection(k));
    $('chips').appendChild(chip);
    const lab = document.createElement('button'), span = document.createElement('span');
    lab.type = 'button'; lab.className = 'lab'; lab.dataset.s = k;
    span.textContent = phone() ? s.name.replace(/ \(.*\)| и .*/, '') : s.name;
    span.style.borderColor = s.color; span.style.color = s.color;
    lab.appendChild(span); lab.setAttribute('aria-label', 'Раздел ' + s.name);
    // нажатие мышью и пальцем обрабатывает сцена, здесь — только клавиатура
    lab.addEventListener('click', e => { if (e.detail === 0) goSection(k); });
    $('labels').appendChild(lab);
    s.el = lab;
  });
  measure();
  const word = (n, a, b, c) => (n % 10 === 1 && n % 100 !== 11 ? a : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? b : c);
  const stat = (n, a, b, c) => n + ' ' + word(n, a, b, c);
  $('stats').textContent = [stat(D.points.length, 'точка', 'точки', 'точек'), stat(D.links, 'связь', 'связи', 'связей'),
    stat(D.groups.length, 'группа', 'группы', 'групп'), stat(D.sections.length, 'раздел', 'раздела', 'разделов')].join(' · ');
  $('vAll').addEventListener('click', () => goView());
  $('vTop').addEventListener('click', () => goView(CAM.pitchMax));
  $('vSide').addEventListener('click', () => goView(CAM.pitchSide));
  $('pclose').addEventListener('click', () => select(-1));
  $('toSections').addEventListener('click', () => {
    stopSpin();
    const open = $('side').classList.toggle('open');
    $('toSections').setAttribute('aria-expanded', String(open));
    fade(); render();
  });
  $('chips').addEventListener('scroll', fade);
  addEventListener('keydown', e => {
    stopSpin();
    if (e.key !== 'Escape') return;
    if ($('found').classList.contains('on')) $('found').classList.remove('on');
    else if ($('side').classList.contains('open')) closeSheet();
    else if (selected >= 0) select(-1);
    render();
  });
  search();
}

// затухание нижнего края списка разделов, пока есть что прокрутить
function fade() {
  const c = $('chips');
  c.classList.toggle('more', c.scrollHeight - c.clientHeight - c.scrollTop > 2);
}

// ширина подписей разделов — для проверки наложений
function measure() {
  for (const s of D.sections) s.w = s.el.firstChild.offsetWidth;
}

still.addEventListener('change', () => { vel = wheel = null; render(); });

addEventListener('resize', () => {
  if (!D) return;
  const wasPhone = gal.width / dpr <= 700, oldW = W;
  resize();
  if (wasPhone !== phone()) D.sections.forEach(s => { s.el.firstChild.textContent = phone() ? s.name.replace(/ \(.*\)| и .*/, '') : s.name; });
  measure(); fade();
  home = homeView();
  if (W !== oldW) { flight = null; Object.assign(cam, home); selected = -1; links = linksOf(-1); $('panel').classList.remove('on'); }
  centre(true);
  render();
});

fetch('data.json').then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }).then(data => {
  D = data;
  ADJ = D.points.map(() => []);
  for (const [a, b] of D.edges) { ADJ[a].push(b); ADJ[b].push(a); }
  kMax = ST.max / D.points.reduce((m, p) => Math.max(m, p[4]), 1);
  const n = D.points.length;
  PX = new Float32Array(n); PY = new Float32Array(n); PR = new Float32Array(n); PA = new Float32Array(n);
  paintStars(); resize(); makeDust(); ui(); controls();
  home = homeView();
  Object.assign(cam, home);
  centre(true); fade();
  warm();
  render();
}).catch(err => { console.error(err); $('err').style.display = 'block'; $('stats').textContent = 'Нет данных'; });
</script>
</body>
</html>
"""


if __name__ == "__main__":
    main()
