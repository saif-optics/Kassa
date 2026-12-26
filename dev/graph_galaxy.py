# -*- coding: utf-8 -*-
"""Превью карты кода в виде трёхмерной галактики: index.html и data.json в указанной папке.

Действующую страницу graphify-out/graph.html не трогает, graphify-out только читает.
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
TWIST = 2.5          # закрутка логарифмической спирали: угол = TWIST * ln(r / r0)
STAR_STEP = 9.0      # радиус группы = STAR_STEP * sqrt(числа точек) + STAR_STEP
GROUP_GAP = 14.0     # зазор между группами внутри раздела
SECTION_GAP = 55.0   # зазор между разделами
GOLDEN = math.pi * (3 - math.sqrt(5))


def jitter(key: str) -> float:
    """Постоянный «случайный» сдвиг от -1 до 1 по хэшу строки."""
    return int(hashlib.md5(key.encode("utf-8")).hexdigest()[:8], 16) / 0xFFFFFFFF * 2 - 1


def cluster(ids: list, keys: list, radius: float) -> list:
    """Звёзды группы вокруг начала координат: хаб в центре, остальные по сфере Фибоначчи, слегка сплюснутой."""
    n = len(ids) - 1
    out = [(0.0, 0.0, 0.0)]
    if n <= 0:
        return out
    # направления раздаются в порядке хэша, чтобы близость к центру (число связей) не зависела от высоты
    order = sorted(range(n), key=lambda j: hashlib.md5(keys[j + 1].encode("utf-8")).hexdigest())
    slot = {j: k for k, j in enumerate(order)}
    for j in range(n):
        k = slot[j]
        uy = 1 - 2 * (k + .5) / n
        flat = math.sqrt(max(0.0, 1 - uy * uy))
        d = radius * (.22 + .78 * ((j + 1) / n) ** (1 / 2.4))
        a = k * GOLDEN
        out.append((d * flat * math.cos(a), d * uy * .55, d * flat * math.sin(a)))
    return out


def arm_point(arm: int, r: float, r0: float) -> tuple:
    """Точка рукава номер arm на расстоянии r от центра галактики (плоскость x-z)."""
    a = arm * 2 * math.pi / ARMS + TWIST * math.log(r / r0)
    return r * math.cos(a), r * math.sin(a)


def place_sections(names: list, radii: list) -> tuple:
    """Центры разделов: ядро в нуле, остальные по рукавам — крупные ближе, без наложений."""
    core = names.index(CORE) if CORE in names else 0
    r0 = radii[core] + SECTION_GAP
    pos = {core: (0.0, 0.0)}
    reach = [r0] * ARMS
    for i in range(len(names)):  # names уже идут от крупных разделов к мелким
        if i == core:
            continue
        best = None
        for arm in range(ARMS):
            r = reach[arm]
            while True:
                x, z = arm_point(arm, r, r0)
                if all(math.hypot(x - px, z - pz) >= radii[i] + radii[j] + SECTION_GAP for j, (px, pz) in pos.items()):
                    break
                r += 6.0
            if best is None or r < best[0]:
                best = (r, arm, x, z)
        reach[best[1]] = best[0]
        pos[i] = (best[2], best[3])
    return pos, {"n": ARMS, "twist": TWIST, "r0": round(r0, 1), "rmax": round(max(reach), 1)}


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

    # группы внутри раздела — плоской укладкой кругов, высота — по хэшу
    local, radii = {}, []
    for si, s in enumerate(base["sections"]):
        gis = [gi for gi, gr in enumerate(base["groups"]) if gr["s"] == si]
        rad = [STAR_STEP * math.sqrt(len(members[gi])) + STAR_STEP for gi in gis]
        flat = pack(rad, GROUP_GAP, 1.0)
        cx = (min(x - r for (x, _), r in zip(flat, rad)) + max(x + r for (x, _), r in zip(flat, rad))) / 2
        cz = (min(z - r for (_, z), r in zip(flat, rad)) + max(z + r for (_, z), r in zip(flat, rad))) / 2
        for gi, (x, z), r in zip(gis, flat, rad):
            local[gi] = (x - cx, jitter("g:" + nodes[members[gi][0]][0]) * min(70.0, r * .7), z - cz, r)
        radii.append(max(math.hypot(x - cx, z - cz) + r for (x, z), r in zip(flat, rad)))

    centers, arms = place_sections([s["name"] for s in base["sections"]], radii)
    sections = []
    for si, s in enumerate(base["sections"]):
        x, z = centers[si]
        y = 0.0 if s["name"] == CORE else jitter("s:" + s["name"]) * 75
        sections.append({"name": s["name"], "x": round(x, 1), "y": round(y, 1), "z": round(z, 1),
                         "r": round(radii[si], 1), "color": s["color"], "count": s["count"]})

    groups, points = [], [None] * len(nodes)
    for gi, gr in enumerate(base["groups"]):
        s = sections[gr["s"]]
        lx, ly, lz, r = local[gi]
        x, y, z = s["x"] + lx, s["y"] + ly, s["z"] + lz
        ids = members[gi]
        groups.append({"name": gr["name"], "hub": gr["hub"], "s": gr["s"], "x": round(x, 1), "y": round(y, 1),
                       "z": round(z, 1), "r": round(r, 1), "color": gr["color"], "count": gr["count"]})
        for j, (i, (dx, dy, dz)) in enumerate(zip(ids, cluster(ids, [nodes[i][0] for i in ids], r))):
            nid, label, file = nodes[i][0], nodes[i][1], nodes[i][6]
            size = 2.0 + min(4.5, math.sqrt(deg[i]) * .55) + (2.5 if j == 0 else 0)
            points[i] = [label, round(x + dx, 1), round(y + dy, 1), round(z + dz, 1), round(size, 2), gi, file,
                         explain.get(nid, [])]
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


PAGE = r"""<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="UTF-8">
<meta name="robots" content="noindex, nofollow">
<title>Касса — карта кода: галактика</title>
<meta name="claude:search" content="Трёхмерная карта кода программы кассы в виде галактики. Разделы — звёздные скопления, части кода — звёзды. Можно вращать, приближать, искать по названию и читать объяснение каждой части.">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  :root { --bg:#05060f; --glass:rgba(17,20,40,.82); --line:rgba(150,165,220,.22); --text:#e9ecf8; --text-2:#a4abc8; --accent:#7c9cff; }
  * { box-sizing:border-box; margin:0; padding:0; }
  html, body { height:100%; overflow:hidden; background:var(--bg); color:var(--text); font:13px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif; }
  #stage { position:fixed; inset:0; touch-action:none; cursor:grab; overflow:hidden; user-select:none; -webkit-user-select:none; }
  #stage.drag { cursor:grabbing; }
  #stage.over { cursor:pointer; }
  #stage canvas { position:absolute; left:0; top:0; display:block; }
  #labels { position:absolute; inset:0; pointer-events:none; }
  .lab { position:absolute; left:0; top:0; height:40px; display:flex; align-items:center; background:none; border:0; padding:0 4px; font:inherit; color:inherit; cursor:pointer; pointer-events:auto; white-space:nowrap; }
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
  #stats { font-size:11.5px; color:var(--text-2); }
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
    #stats { font-size:11px; }
    .lab span { font-size:11px; padding:1px 7px; }
    #panel { left:8px; right:8px; bottom:8px; top:auto; width:auto; max-height:52vh; max-height:52dvh; transform:translateY(32px); }
  }
  @media (prefers-reduced-motion:reduce) { #panel, #panel.on { transition:none; } }
</style>
</head>
<body>
<div id="stage"><canvas id="sky"></canvas><canvas id="gal" aria-label="Карта кода в виде галактики"></canvas><div id="labels"></div></div>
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
</aside>
<section id="panel" class="glass" aria-label="О выбранной части кода">
  <div id="phead"><div id="pname"></div><button type="button" class="btn" id="pclose">Закрыть</button></div>
  <div id="pbody"></div>
</section>
<div id="err" class="glass">Не удалось загрузить данные карты (data.json).</div>
<script>
'use strict';
// все длительности и скорости — здесь; уход короче входа
const T = { flyIn: 750, flyOut: 500, turn: 600, panelIn: 260, panelOut: 160, spin: 0.000045 };
const CAM = { pitchMin: 0.05, pitchMax: 1.54, pitchWide: 0.95, pitchTall: 1.22, near: 30, distMin: 160 };
document.documentElement.style.setProperty('--t-in', T.panelIn + 'ms');
document.documentElement.style.setProperty('--t-out', T.panelOut + 'ms');

const $ = id => document.getElementById(id);
const stage = $('stage'), sky = $('sky'), gal = $('gal'), ctx = gal.getContext('2d');
const haze = document.createElement('canvas'), hctx = haze.getContext('2d'), HAZE = 4;  // туман рисуется вчетверо мельче: он мягкий, а кадр легче
const still = matchMedia('(prefers-reduced-motion: reduce)');
const phone = () => innerWidth <= 700;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

let D = null, ADJ = [], W = 0, H = 0, dpr = 1, focal = 800;
let PX, PY, PR, PA, dust = [], clouds = [];
const cam = { x: 0, y: 0, z: 0, yaw: 0, pitch: CAM.pitchWide, dist: 3000, cx: 0, cy: 0 };
let home = null, flight = null, spinning = !still.matches, queued = false, last = 0;
let selected = -1, hovered = -1;
const times = [];
window.__frameMs = 0;

// генератор псевдослучайных чисел с постоянным зерном: украшения неба каждый раз одинаковые
function seeded(seed) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// свечение заранее рисуется один раз на каждую пару «цвет + размер»
const sprites = new Map();
function sprite(color, px, soft) {
  const size = px <= 12 ? 16 : px <= 28 ? 32 : px <= 70 ? 64 : 128;
  const key = color + size + (soft ? 's' : '');
  let c = sprites.get(key);
  if (c) return c;
  c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'), h = size / 2, grad = g.createRadialGradient(h, h, 0, h, h, h);
  const n = parseInt(color.slice(1), 16), rgb = (n >> 16) + ',' + ((n >> 8) & 255) + ',' + (n & 255);
  if (soft) {
    grad.addColorStop(0, 'rgba(' + rgb + ',1)'); grad.addColorStop(.45, 'rgba(' + rgb + ',.45)');
  } else {
    grad.addColorStop(0, 'rgba(255,255,255,1)'); grad.addColorStop(.13, 'rgba(' + rgb + ',1)'); grad.addColorStop(.42, 'rgba(' + rgb + ',.28)');
  }
  grad.addColorStop(1, 'rgba(' + rgb + ',0)');
  g.fillStyle = grad; g.fillRect(0, 0, size, size);
  sprites.set(key, c);
  return c;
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

// свободная от панелей часть экрана: в неё вписывается вид
function freeRect() {
  if (phone()) {
    const top = $('side').classList.contains('open') ? 120 : $('side').getBoundingClientRect().bottom + 4;
    const bottom = selected >= 0 ? H - $('panel').offsetHeight - 16 : H - 8;
    return { x0: 6, y0: top, x1: W - 6, y1: Math.max(top + 120, bottom) };
  }
  return { x0: 286, y0: 12, x1: selected >= 0 ? W - 368 : W - 12, y1: H - 12 };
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

// пыль и туман вдоль рукавов — только украшение, это не части кода
function makeDust() {
  const rnd = seeded(11), a = D.arms, gauss = () => rnd() + rnd() + rnd() - 1.5;
  dust = []; clouds = [];
  for (let arm = 0; arm < a.n; arm++) {
    for (let i = 0; i < 950; i++) {
      const r = a.r0 * .45 + (a.rmax * 1.08 - a.r0 * .45) * rnd();
      const ang = arm * 2 * Math.PI / a.n + a.twist * Math.log(r / a.r0) + gauss() * .2;
      const p = [r * Math.cos(ang) + gauss() * 40, gauss() * 45, r * Math.sin(ang) + gauss() * 40];
      if (i % 14 === 0) clouds.push([...p, 130 + rnd() * 170, rnd() > .5 ? '#4a5fd0' : '#7a48b8']);
      else dust.push([...p, .12 + rnd() * .38, rnd() > .8 ? '#ffd9b8' : '#9fb4ff']);
    }
  }
}

// размеры холстов под окно
function resize() {
  W = innerWidth; H = innerHeight; dpr = Math.min(2, window.devicePixelRatio || 1);
  for (const c of [sky, gal]) { c.width = W * dpr; c.height = H * dpr; c.style.width = W + 'px'; c.style.height = H + 'px'; }
  haze.width = Math.ceil(W / HAZE); haze.height = Math.ceil(H / HAZE);
  focal = Math.max(Math.min(W, H) * 1.35, 520);
  drawSky();
}

// сдвиг центра проекции в середину свободной части
function centre(snap) {
  const r = freeRect(), x = (r.x0 + r.x1) / 2, y = (r.y0 + r.y1) / 2;
  if (snap) { cam.cx = x; cam.cy = y; return; }
  fly({}, T.turn);
}

// плавный перелёт камеры; при «меньше движения» — сразу конечный кадр
function fly(to, ms) {
  const r = freeRect();
  const goal = { x: cam.x, y: cam.y, z: cam.z, yaw: cam.yaw, pitch: cam.pitch, dist: cam.dist, ...to, cx: (r.x0 + r.x1) / 2, cy: (r.y0 + r.y1) / 2 };
  goal.yaw = cam.yaw + Math.atan2(Math.sin(goal.yaw - cam.yaw), Math.cos(goal.yaw - cam.yaw));
  if (still.matches) { Object.assign(cam, goal); flight = null; }
  else flight = { from: { ...cam }, to: goal, start: performance.now(), ms };
  render();
}

function stopSpin() { spinning = false; }
// кадр запрашивается только когда что-то изменилось
function render() {
  if (!queued && D) { queued = true; requestAnimationFrame(tick); }
}

// один шаг: перелёт и медленное вращение, затем рисование
function tick(now) {
  queued = false;
  const dt = last ? Math.min(50, now - last) : 16;
  last = now;
  if (flight) {
    const t = clamp((now - flight.start) / flight.ms, 0, 1), e = t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    for (const k in flight.to) cam[k] = flight.from[k] + (flight.to[k] - flight.from[k]) * e;
    if (t >= 1) flight = null;
  } else if (spinning && !still.matches) cam.yaw += dt * T.spin;
  const t0 = performance.now();
  draw();
  times.push(performance.now() - t0);
  if (times.length > 60) times.shift();
  window.__frameMs = times.reduce((a, b) => a + b, 0) / times.length;
  window.__busy = !!flight;
  if (flight || (spinning && !still.matches)) render(); else last = 0;
}

// кадр целиком
function draw() {
  const pr = projector(cam), sel = selected, cur = hovered >= 0 ? hovered : selected;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.globalCompositeOperation = 'lighter';
  const zoom = home ? home.dist / cam.dist : 1;
  const flat = .45 + .55 * Math.sin(cam.pitch);  // сбоку слои накладываются — свечение слабее, чтобы не выгорало в белое
  const put = (g, color, p, d, alpha, soft) => {
    if (p.x + d < 0 || p.x - d > W || p.y + d < 0 || p.y - d > H) return;
    g.globalAlpha = alpha; g.drawImage(sprite(color, d, soft), p.x - d / 2, p.y - d / 2, d, d);
  };
  const fade = (sel >= 0 ? .4 : 1) * flat * flat;
  // туман рукавов, разделов, групп и свечение ядра
  hctx.setTransform(1 / HAZE, 0, 0, 1 / HAZE, 0, 0);
  hctx.clearRect(0, 0, W + HAZE, H + HAZE);
  hctx.globalCompositeOperation = 'lighter';
  for (const c of clouds) { const p = pr(c[0], c[1], c[2]); if (p) put(hctx, c[4], p, Math.min(700, c[3] * 2 * p.k), .06 * fade, true); }
  for (const s of D.sections) { const p = pr(s.x, s.y, s.z); if (p) put(hctx, s.color, p, Math.min(900, s.r * 2.4 * p.k), .09 * fade / Math.max(1, zoom * .6), true); }
  for (const g of D.groups) { const p = pr(g.x, g.y, g.z); if (p) put(hctx, g.color, p, Math.min(600, g.r * 2.2 * p.k), .11 * fade / Math.max(1, zoom * .5), true); }
  const core = pr(0, 0, 0);
  if (core) {
    put(hctx, '#ffd8a0', core, Math.min(1100, D.arms.r0 * 3 * core.k), .2 * fade, true);
    put(hctx, '#fff3dc', core, Math.min(500, D.arms.r0 * 1.1 * core.k), .2 * fade, true);
  }
  ctx.globalAlpha = 1;
  ctx.drawImage(haze, 0, 0, haze.width * HAZE, haze.height * HAZE);
  for (const d of dust) {
    const p = pr(d[0], d[1], d[2]);
    if (!p) continue;
    ctx.globalAlpha = Math.min(1, d[3] * 1.25 * (sel >= 0 ? .4 : 1) * flat); ctx.fillStyle = d[4];
    const s = clamp(5 * p.k, .7, 2.4);
    ctx.fillRect(p.x, p.y, s, s);
  }
  // звёзды
  const near = sel >= 0 ? new Set(ADJ[sel]) : null;
  const pts = D.points;
  for (let i = 0; i < pts.length; i++) {
    const n = pts[i], p = pr(n[1], n[2], n[3]);
    if (!p) { PR[i] = 0; continue; }
    const lit = !near || i === sel || near.has(i);
    let d = clamp(n[4] * p.k * 5.2, 2.6, 46);
    let alpha = clamp(.95 * Math.pow(cam.dist / p.depth, 1.6), .25, 1) * (.5 + .5 * flat);
    if (!lit) alpha *= .16;
    if (near && lit) { d = Math.max(d * 1.35, i === sel ? 30 : 9); alpha = 1; }
    PX[i] = p.x; PY[i] = p.y; PR[i] = d / 2; PA[i] = p.depth;
    put(ctx, D.groups[n[5]].color, p, d, alpha, false);
  }
  // связи выбранной точки
  if (sel >= 0 && PR[sel]) {
    ctx.lineCap = 'round';
    const color = D.groups[pts[sel][5]].color;
    for (const [width, alpha, style] of [[5, .07, color], [1.2, .5, '#cfe0ff']]) {
      ctx.lineWidth = width; ctx.globalAlpha = alpha * clamp(40 / Math.max(1, ADJ[sel].length), .35, 1); ctx.strokeStyle = style;
      ctx.beginPath();
      for (const j of ADJ[sel]) if (PR[j]) { ctx.moveTo(PX[sel], PY[sel]); ctx.lineTo(PX[j], PY[j]); }
      ctx.stroke();
    }
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  if (cur >= 0 && PR[cur]) {
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(PX[cur], PY[cur], Math.max(8, PR[cur] * .55), 0, 7); ctx.stroke();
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
  ctx.lineWidth = 3.5; ctx.strokeStyle = 'rgba(3,4,12,.9)'; ctx.strokeText(str, x, y);
  ctx.fillStyle = color; ctx.fillText(str, x, y);
}

// подписи: разделы всегда (ближние главнее), группы при приближении, точки — у выбранной и соседей
function labels(pr, zoom, cur) {
  taken.length = 0;
  const limit = freeRect(), FONT = 'px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif';
  if (cur >= 0 && PR[cur]) {
    const ids = [cur, ...ADJ[cur].slice().sort((a, b) => D.points[b][4] - D.points[a][4])];
    let shown = 0;
    for (const i of ids) {
      if (shown > (phone() ? 8 : 24)) break;
      if (!PR[i]) continue;
      let str = D.points[i][0];
      const max = phone() ? 26 : 38;
      if (str.length > max) str = str.slice(0, max - 1) + '…';
      ctx.font = '600 ' + (i === cur ? 13 : 11) + FONT;
      const w = ctx.measureText(str).width + 6, h = i === cur ? 18 : 15, x = clamp(PX[i], limit.x0 + w / 2 + 3, Math.max(limit.x0 + w / 2 + 3, limit.x1 - w / 2 - 3));
      const at = spot(w, h, [[x, PY[i] - PR[i] * .6 - 12], [x, PY[i] + PR[i] * .6 + 12]], limit);
      if (at) { text(str, at[0], at[1], i === cur ? '#ffffff' : '#cdd6f6', ctx.font); shown++; }
    }
  }
  const order = D.sections.map((s, i) => ({ i, s, p: pr(s.x, s.y, s.z) })).sort((a, b) => (a.p ? a.p.depth : 1e9) - (b.p ? b.p.depth : 1e9));
  let count = 0;
  order.forEach((o, rank) => {
    const el = o.s.el, p = o.p;
    let at = null;
    if (p && p.x > limit.x0 - 20 && p.x < limit.x1 + 20 && p.y > limit.y0 - 20 && p.y < limit.y1 + 20) {
      const r = o.s.r * p.k * Math.max(.35, Math.sin(cam.pitch)), w = o.s.w, h = phone() ? 19 : 23;
      const x = clamp(p.x, limit.x0 + w / 2 + 3, limit.x1 - w / 2 - 3), y = p.y - r * .7;
      const places = [[x, y], [x, p.y + r * .7], [x, p.y]];
      for (let k = 1; k <= 3; k++) places.push([x, y - k * h], [x, p.y + r * .7 + k * h]);
      places.push([x - w * .7, p.y], [x + w * .7, p.y]);
      places.forEach(q => { q[1] = clamp(q[1], limit.y0 + h / 2 + 2, limit.y1 - h / 2 - 2); });
      at = spot(w, h, places, limit);
    }
    if (!at) { el.style.display = 'none'; return; }
    count++;
    el.style.display = 'flex';
    el.style.transform = 'translate(' + Math.round(at[0] - el.offsetWidth / 2) + 'px,' + Math.round(at[1] - 20) + 'px)';
    el.style.opacity = clamp(1.05 - (p.depth / cam.dist - 1) * 1.1, .55, 1) * (selected >= 0 ? .55 : 1);
    el.style.zIndex = 100 - rank;
  });
  window.__labelsShown = count;
  if (zoom < 1.7) return;
  D.groups.map(g => ({ g, p: pr(g.x, g.y, g.z) })).filter(o => o.p && o.g.r * o.p.k > (phone() ? 30 : 42))
    .sort((a, b) => a.p.depth - b.p.depth).forEach(({ g, p }) => {
      if (selected >= 0) return;
      const str = g.hub + ' · ' + g.count;
      ctx.font = '500 12' + FONT;
      const w = ctx.measureText(str).width + 8, r = g.r * p.k * .75;
      const at = spot(w, 17, [[p.x, p.y + r], [p.x, p.y - r], [p.x, p.y + r * .5]], limit);
      if (at) text(str, at[0], at[1], '#dbe2fa', '500 12' + FONT);
    });
}

// звезда под курсором или пальцем
function starAt(x, y, reach) {
  let best = -1, score = Infinity;
  for (let i = 0; i < PR.length; i++) {
    if (!PR[i]) continue;
    const d = Math.hypot(PX[i] - x, PY[i] - y), r = Math.max(reach, PR[i] * .6);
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
  body.scrollTop = 0;
}

// выбор звезды (-1 — снять выбор)
function select(i) {
  const was = selected;
  selected = i; hovered = -1;
  if (i >= 0) { showPanel(i); $('panel').classList.add('on'); }
  else $('panel').classList.remove('on');
  // если после сдвига вида звезда окажется под панелью или за краем — камера наводится на неё
  if (i >= 0 && PR[i]) {
    const r = freeRect(), x = PX[i] + (r.x0 + r.x1) / 2 - cam.cx, y = PY[i] + (r.y0 + r.y1) / 2 - cam.cy;
    if (x < r.x0 + 30 || x > r.x1 - 30 || y < r.y0 + 30 || y > r.y1 - 30) {
      const n = D.points[i];
      fly({ x: n[1], y: n[2], z: n[3] }, T.turn);
      return;
    }
  }
  if ((was >= 0) !== (i >= 0)) centre(false); else render();
}

// закрыть список разделов на телефоне
function closeSheet() {
  $('side').classList.remove('open');
  $('toSections').setAttribute('aria-expanded', 'false');
}

// подлёт к разделу
function goSection(k) {
  stopSpin(); closeSheet(); select(-1);
  const s = D.sections[k], rect = freeRect();
  const dist = s.r * focal / (Math.min(rect.x1 - rect.x0, rect.y1 - rect.y0) * .46);
  fly({ x: s.x, y: s.y, z: s.z, pitch: clamp(cam.pitch, .75, 1.25), dist: Math.max(CAM.distMin, dist) }, T.flyIn);
}

// подлёт к точке и её выбор
function goPoint(i) {
  stopSpin(); closeSheet(); select(i);
  const n = D.points[i];
  fly({ x: n[1], y: n[2], z: n[3], dist: Math.max(CAM.distMin, focal * 1.15) }, T.flyIn);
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
    stopSpin(); flight = null; closeSheet(); $('found').classList.remove('on');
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
    down = null; pinch = 0;
  };
  stage.addEventListener('pointerup', end);
  stage.addEventListener('pointercancel', end);
  stage.addEventListener('pointerleave', () => { if (hovered >= 0 && !fingers.size) { hovered = -1; render(); } });
  stage.addEventListener('wheel', e => {
    e.preventDefault();
    stopSpin(); flight = null;
    const step = e.deltaY * (e.deltaMode === 1 ? 33 : 1);
    zoomAt(e.clientX, e.clientY, Math.exp(clamp(step, -300, 300) * .0014));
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
  $('vSide').addEventListener('click', () => goView(.07));
  $('pclose').addEventListener('click', () => select(-1));
  $('toSections').addEventListener('click', () => {
    stopSpin();
    const open = $('side').classList.toggle('open');
    $('toSections').setAttribute('aria-expanded', String(open));
    render();
  });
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

// ширина подписей разделов — для проверки наложений
function measure() {
  for (const s of D.sections) { s.el.style.display = 'flex'; s.w = s.el.firstChild.offsetWidth; }
}

addEventListener('resize', () => {
  if (!D) return;
  const wasPhone = gal.width / dpr <= 700, oldW = W;
  resize();
  if (wasPhone !== phone()) D.sections.forEach(s => { s.el.firstChild.textContent = phone() ? s.name.replace(/ \(.*\)| и .*/, '') : s.name; });
  measure();
  home = homeView();
  if (W !== oldW) { flight = null; Object.assign(cam, home); selected = -1; $('panel').classList.remove('on'); }
  centre(true);
  render();
});

fetch('data.json').then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }).then(data => {
  D = data;
  ADJ = D.points.map(() => []);
  for (const [a, b] of D.edges) { ADJ[a].push(b); ADJ[b].push(a); }
  const n = D.points.length;
  PX = new Float32Array(n); PY = new Float32Array(n); PR = new Float32Array(n); PA = new Float32Array(n);
  resize(); makeDust(); ui(); controls();
  home = homeView();
  Object.assign(cam, home);
  centre(true);
  render();
}).catch(err => { console.error(err); $('err').style.display = 'block'; $('stats').textContent = 'Нет данных'; });
</script>
</body>
</html>
"""


if __name__ == "__main__":
    main()
