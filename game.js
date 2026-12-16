(() => {
'use strict';
// =====================================================================
//  EMBERFALL.io — jeu de survie io original (solo + bots), 100 % JavaScript
// =====================================================================
const $ = id => document.getElementById(id);
const C = $('c'), X = C.getContext('2d');
const L = document.createElement('canvas'), LX = L.getContext('2d'); // calque de lumière (nuit)
let VW = 0, VH = 0;
function resize() { VW = C.width = L.width = innerWidth; VH = C.height = L.height = innerHeight; }
addEventListener('resize', resize); resize();

const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const rand = (a, b) => a + Math.random() * (b - a);
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const angDiff = (a, b) => Math.abs(((a - b + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI);
function circle(x, y, r) { X.beginPath(); X.arc(x, y, r, 0, 6.2832); X.fill(); }

// ---------------------------------------------------------------------
//  MONDE : grande carte avec biomes (bruit de valeur)
// ---------------------------------------------------------------------
const MAP = 8000, BC = 100, NB = MAP / BC, GS = 200, SEED = Math.random() * 1000;
function hsh(i, j) { const n = Math.sin(i * 127.1 + j * 311.7 + SEED) * 43758.5453; return n - Math.floor(n); }
function noise(x, y) {
  const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  return hsh(i, j) * (1 - u) * (1 - v) + hsh(i + 1, j) * u * (1 - v) + hsh(i, j + 1) * (1 - u) * v + hsh(i + 1, j + 1) * u * v;
}
// 0 plaines, 1 forêt, 2 désert, 3 neige, 4 marais
function biomeAt(x, y) {
  const n = noise(x / 1600, y / 1600), m = noise(x / 900 + 77, y / 900 + 77);
  if (n < 0.32) return 2;
  if (n > 0.68) return 3;
  if (m > 0.68) return 4;
  return m < 0.42 ? 0 : 1;
}
const BCOL = ['#78c35c', '#4f9e4a', '#e6cf86', '#e9f2f6', '#5d8266'];
const BNAME = ['Plaines', 'Forêt', 'Désert', 'Neige', 'Marais'];
const TREECOL = ['#3c8f3a', '#2f7d32', '#9aa84a', '#9cc7c0', '#3f6b45'];
const B = new Uint8Array(NB * NB);
const mini = document.createElement('canvas'); mini.width = mini.height = NB;
{
  const mx = mini.getContext('2d');
  for (let j = 0; j < NB; j++) for (let i = 0; i < NB; i++) {
    const b = biomeAt((i + .5) * BC, (j + .5) * BC);
    B[j * NB + i] = b; mx.fillStyle = BCOL[b]; mx.fillRect(i, j, 1, 1);
  }
}
const biomeOf = (x, y) => B[clamp(Math.floor(y / BC), 0, NB - 1) * NB + clamp(Math.floor(x / BC), 0, NB - 1)];

// ---------------------------------------------------------------------
//  Grille spatiale (collisions + rendu rapides)
// ---------------------------------------------------------------------
const G = new Map();
const gkey = (x, y) => Math.floor(x / GS) * 100 + Math.floor(y / GS);
function gadd(o) { o.gk = gkey(o.x, o.y); let a = G.get(o.gk); if (!a) G.set(o.gk, a = []); a.push(o); }
function gdel(o) { const a = G.get(o.gk); if (a) { const i = a.indexOf(o); if (i >= 0) a.splice(i, 1); } }
function near(x, y, rad, f) {
  const i0 = Math.floor((x - rad) / GS), i1 = Math.floor((x + rad) / GS);
  const j0 = Math.floor((y - rad) / GS), j1 = Math.floor((y + rad) / GS);
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
    const a = G.get(i * 100 + j);
    if (a) for (let k = 0; k < a.length; k++) f(a[k]);
  }
}

// ---------------------------------------------------------------------
//  Ressources
// ---------------------------------------------------------------------
const RT = {
  tree:  { r: 34, hp: 5,  need: 0, item: 'wood' },
  rock:  { r: 30, hp: 9,  need: 1, item: 'stone' },
  gold:  { r: 26, hp: 12, need: 2, item: 'gold' },
  berry: { r: 22, hp: 2,  need: 0, item: 'food' },
};
const NAMES = { wood: 'bois', stone: 'pierre', gold: 'or', food: 'nourriture' };
const ICONS = { wood: '🪵', stone: '🪨', gold: '🥇', food: '🍖' };
const res = [];
function spawnRes(type, n, dens) {
  let c = 0, tries = 0;
  while (c < n && tries < n * 30) {
    tries++;
    const x = rand(80, MAP - 80), y = rand(80, MAP - 80), b = biomeOf(x, y);
    if (Math.random() > dens[b]) continue;
    const t = RT[type];
    const o = { res: 1, solid: 1, type, x, y, r: t.r * rand(.9, 1.15), hp: t.hp, max: t.hp, need: t.need,
                item: t.item, b, dead: false, shake: 0, seed: Math.random() * 6.28 };
    res.push(o); gadd(o); c++;
  }
}
spawnRes('tree', 2800, [1, 1, .08, .45, .6]);
spawnRes('rock', 950, [.4, .4, 1, .8, .4]);
spawnRes('gold', 380, [.1, .1, .9, .7, .2]);
spawnRes('berry', 480, [.7, .8, 0, .05, .3]);
const respawnQ = [];

// ---------------------------------------------------------------------
//  Acteurs : joueur, bots, animaux
// ---------------------------------------------------------------------
const TOOLN = ['Mains nues', 'Outil en bois', 'Outil en pierre', 'Outil en or'];
const TOOLCOL = ['#e8c9a0', '#a9743a', '#9aa1ab', '#ffd24a'];
const UP = [{ wood: 20 }, { wood: 30, stone: 25 }, { stone: 50, gold: 20 }];
const BD = {
  wall:   { r: 30, cost: { wood: 10 } },
  fire:   { r: 24, cost: { wood: 8, stone: 3 } },
  turret: { r: 28, cost: { stone: 15, gold: 5 } },
};
const costStr = c => Object.entries(c).map(([k, v]) => v + ' ' + NAMES[k]).join(', ');
const afford = (a, c) => { for (const k in c) if (a.inv[k] < c[k]) return false; return true; };
const pay = (a, c) => { for (const k in c) a.inv[k] -= c[k]; };

function mkActor(type, x, y, o) {
  return Object.assign({ type, x, y, r: 22, hp: 100, max: 100, food: 100, ang: 0, cd: 0, sw: 0, hitT: 0, lvl: 0,
    inv: { wood: 0, stone: 0, gold: 0, food: 0 }, score: 0, spd: 210, dead: false, sprint: false, rt: 0,
    col: '#4aa3ff', name: 'Joueur' }, o || {});
}
let now = 0;                 // temps de jeu (s)
let running = false;
const me = mkActor('me', MAP / 2, MAP / 2, { dead: true });
const bots = [], animals = [], blds = [], shots = [];
const cam = { x: MAP / 2, y: MAP / 2, z: 1 };

function findFree(minFromMe) {
  for (let t = 0; t < 300; t++) {
    const x = rand(300, MAP - 300), y = rand(300, MAP - 300);
    if (minFromMe && !me.dead && Math.hypot(x - me.x, y - me.y) < minFromMe) continue;
    let ok = true;
    near(x, y, 110, o => { if (Math.hypot(o.x - x, o.y - y) < o.r + 60) ok = false; });
    if (ok) return { x, y };
  }
  return { x: MAP / 2, y: MAP / 2 };
}

// --- bots ---
const BOTNAMES = ['Aldric', 'Mira', 'Tolo', 'Zephyr', 'Kaya', 'Brisk', 'Nox', 'Luma', 'Orrin', 'Pip', 'Sable', 'Vex', 'Yara', 'Dorn', 'Ilex', 'Roma'];
const newAI = () => ({ t: 0, mode: 'gather', tg: null, t0: null, wa: rand(0, 6.28) });
for (let i = 0; i < 16; i++) {
  const p = findFree(0);
  bots.push(mkActor('bot', p.x, p.y, { name: BOTNAMES[i], col: `hsl(${Math.floor(rand(0, 360))},65%,55%)`, spd: 195, ai: newAI() }));
}
function respawnBot(b) {
  const p = findFree(900);
  Object.assign(b, mkActor('bot', p.x, p.y, { name: b.name, col: b.col, spd: 195 }), { ai: newAI() });
}

// --- animaux ---
const AT = {
  rabbit: { r: 14, hp: 3,  spd: 175, hostile: false, dmg: 0,  loot: 2, pts: 3,  aggro: 220, col: '#f4f1ea' },
  wolf:   { r: 22, hp: 14, spd: 190, hostile: true,  dmg: 7,  loot: 4, pts: 12, aggro: 380, col: '#8d949c' },
  bear:   { r: 34, hp: 50, spd: 150, hostile: true,  dmg: 16, loot: 9, pts: 35, aggro: 300, col: '#6b4a2f' },
};
const ANW = [{ rabbit: .8, wolf: .2 }, { rabbit: .45, wolf: .35, bear: .2 }, { rabbit: .6, wolf: .4 }, { wolf: .6, bear: .4 }, { wolf: .5, bear: .3, rabbit: .2 }];
function makeAnimal() {
  const p = findFree(900), w = ANW[biomeOf(p.x, p.y)];
  let t = Math.random(), type = 'rabbit';
  for (const k in w) { if (t < w[k]) { type = k; break; } t -= w[k]; }
  return Object.assign({ type, x: p.x, y: p.y, hp: AT[type].hp, max: AT[type].hp, ang: 0, cd: 0, hitT: 0, dead: false,
    th: 0, wa: null, wt: 0, tg: null, rt: 0 }, AT[type]);
}
for (let i = 0; i < 280; i++) animals.push(makeAnimal());

// ---------------------------------------------------------------------
//  Cycle jour / nuit
// ---------------------------------------------------------------------
const DAY = 300;
const clock = () => 60 + now;
const sunAt = () => Math.cos(((clock() / DAY) % 1) * 6.2832);
const nightAmt = () => clamp(-sunAt() * 1.5 + 0.2, 0, 1);

// ---------------------------------------------------------------------
//  Déplacement / collisions
// ---------------------------------------------------------------------
function move(a, dx, dy) {
  a.x = clamp(a.x + dx, a.r, MAP - a.r); a.y = clamp(a.y + dy, a.r, MAP - a.r);
  near(a.x, a.y, a.r + 80, o => {
    const ddx = a.x - o.x, ddy = a.y - o.y, d = Math.hypot(ddx, ddy), m = a.r + o.r * .85;
    if (d < m && d > .001) { a.x += ddx / d * (m - d); a.y += ddy / d * (m - d); }
  });
}
function steer(a, tx, ty, dt, mul) {
  const dx = tx - a.x, dy = ty - a.y, d = Math.hypot(dx, dy) || 1, s = a.spd * (mul || 1) * dt;
  move(a, dx / d * s, dy / d * s); return d;
}

// ---------------------------------------------------------------------
//  Combat, récolte, mort
// ---------------------------------------------------------------------
function dmgActor(t, d, by) {
  if (t.dead) return;
  t.hp -= d; t.hitT = .12;
  if (t.hp <= 0) kill(t, by);
}
function kill(t, by) {
  if (t.dead) return;
  t.dead = true; t.rt = now + (t.type === 'bot' ? 6 : 25);
  if (by && by.inv) {
    if (t.type === 'bot' || t === me) {
      for (const k in t.inv) by.inv[k] += Math.floor(t.inv[k] * .6);
      by.score += 60 + Math.floor(t.score * .2);
    } else { by.inv.food += t.loot; by.score += t.pts; }
  }
  if (t === me) gameOver(by);
}
function harvest(a, o) {
  if (a.lvl < o.need) { if (a === me) toast('Il faut un meilleur outil !'); return; }
  o.hp -= [1, 2, 3, 4][a.lvl]; o.shake = .15;
  const gain = 1 + Math.floor(a.lvl / (o.type === 'gold' ? 2 : 1));
  a.inv[o.item] += gain; a.score += gain;
  if (o.hp <= 0) { o.dead = true; gdel(o); respawnQ.push({ o, t: now + rand(45, 80) }); }
}
function swing(a) {
  if (a.cd > 0) return;
  a.cd = .45 - a.lvl * .04; a.sw = .18;
  const reach = a.r + 46 + a.lvl * 4, fight = [6, 10, 15, 22][a.lvl];
  const hit = t => {
    const dx = t.x - a.x, dy = t.y - a.y, d = Math.hypot(dx, dy);
    if (d > reach + t.r) return false;
    return angDiff(Math.atan2(dy, dx), a.ang) < 1.0 || d < t.r + a.r + 6;
  };
  let best = null, bd = 1e9;
  near(a.x, a.y, reach + 50, o => { if (o.res && !o.dead && hit(o)) { const d = dist(a, o); if (d < bd) { bd = d; best = o; } } });
  if (best) harvest(a, best);
  const hurt = t => { if (t !== a && !t.dead && hit(t)) dmgActor(t, fight, a); };
  animals.forEach(hurt); bots.forEach(hurt); hurt(me);
}
function shoot(a) {
  if (a.cd > 0) return;
  if (a.inv.wood < 1) { if (a === me) toast('Plus de bois pour les flèches'); a.cd = .3; return; }
  a.inv.wood--; a.cd = .5;
  shots.push({ x: a.x + Math.cos(a.ang) * a.r, y: a.y + Math.sin(a.ang) * a.r, vx: Math.cos(a.ang) * 760, vy: Math.sin(a.ang) * 760, life: .9, dmg: 8 + a.lvl * 5, owner: a });
}
function eat(a) {
  if (a.inv.food > 0 && a.food < 95) { a.inv.food--; a.food = Math.min(100, a.food + 25); a.hp = Math.min(a.max, a.hp + 6); }
}
function tryUpgrade(a) {
  if (a.lvl >= 3) return false;
  const c = UP[a.lvl];
  if (!afford(a, c)) return false;
  pay(a, c); a.lvl++; a.max += 25; a.hp = Math.min(a.max, a.hp + 25);
  if (a === me) toast('Amélioré : ' + TOOLN[a.lvl]);
  return true;
}
function place(kind) {
  const d = BD[kind];
  if (!afford(me, d.cost)) { toast('Il faut : ' + costStr(d.cost)); return; }
  const x = me.x + Math.cos(me.ang) * (me.r + d.r + 8), y = me.y + Math.sin(me.ang) * (me.r + d.r + 8);
  if (x < d.r || y < d.r || x > MAP - d.r || y > MAP - d.r) return;
  let ok = true;
  near(x, y, 90, o => { if (Math.hypot(o.x - x, o.y - y) < o.r + d.r - 2) ok = false; });
  if (!ok) { toast('Place occupée'); return; }
  pay(me, d.cost);
  const b = { building: 1, solid: 1, kind, x, y, r: d.r, owner: me, cost: d.cost, ang: 0, cool: 0 };
  blds.push(b); gadd(b);
}
function removeBuilding() {
  let best = null, bd = 130;
  for (const b of blds) { const d = dist(me, b); if (d < bd) { bd = d; best = b; } }
  if (!best) return;
  for (const k in best.cost) me.inv[k] += Math.floor(best.cost[k] / 2);
  gdel(best); blds.splice(blds.indexOf(best), 1);
}

// ---------------------------------------------------------------------
//  Survie : faim, soin, froid, feu de camp
// ---------------------------------------------------------------------
function survive(a, dt) {
  a.cd -= dt; a.sw -= dt; a.hitT -= dt;
  let warm = false;
  for (const b of blds) if (b.kind === 'fire' && Math.hypot(a.x - b.x, a.y - b.y) < 170) { warm = true; break; }
  const cold = biomeOf(a.x, a.y) === 3 && !warm;
  a.food = Math.max(0, a.food - (.55 + (cold ? 1.2 : 0) + (a.sprint ? .7 : 0)) * dt);
  if (a.food <= 0) { a.hp -= 3 * dt; if (a.hp <= 0) kill(a, null); }
  else if (a.food > 45 && a.hp < a.max) a.hp += 1.2 * dt;
  if (warm && a.hp < a.max) a.hp += 4 * dt;
  if (a.hp > a.max) a.hp = a.max;
}

// ---------------------------------------------------------------------
//  IA des bots
// ---------------------------------------------------------------------
function chooseRes(b) {
  let want = 'wood';
  if (b.food < 60) want = 'food';
  else if (b.lvl < 3) {
    const c = UP[b.lvl]; let bestDef = 0;
    for (const k in c) { const df = c[k] - b.inv[k]; if (df > bestDef) { bestDef = df; want = k; } }
  } else want = ['wood', 'stone', 'gold', 'food'][Math.floor(Math.random() * 4)];
  let best = null, bd = 1e9, any = null, ad = 1e9;
  near(b.x, b.y, 900, o => {
    if (!o.res || o.dead || o.need > b.lvl) return;
    const d = dist(b, o);
    if (o.item === want && d < bd) { bd = d; best = o; }
    if (d < ad) { ad = d; any = o; }
  });
  b.ai.tg = best || any;
}
function think(b) {
  tryUpgrade(b);
  if (b.food < 50) eat(b);
  const ai = b.ai;
  let en = null, ed = 360;
  const chk = t => {
    if (t === b || t.dead) return;
    if (t.type === 'rabbit' && b.food > 65) return;
    const d = dist(b, t); if (d < ed) { ed = d; en = t; }
  };
  bots.forEach(chk); if (!me.dead) chk(me); animals.forEach(chk);
  const isP = en && (en.type === 'me' || en.type === 'bot');
  if (en && en.type === 'bear' && b.lvl < 2) { ai.mode = 'flee'; ai.t0 = en; }
  else if (en && b.hp <= b.max * .45) { ai.mode = 'flee'; ai.t0 = en; }
  else if (en && (!isP || en.lvl <= b.lvl + 1)) { ai.mode = 'fight'; ai.t0 = en; }
  else { ai.mode = 'gather'; chooseRes(b); }
}
function botUpdate(b, dt) {
  if (b.dead) { if (now > b.rt) respawnBot(b); return; }
  survive(b, dt);
  if (b.dead) return;
  const ai = b.ai;
  ai.t -= dt; if (ai.t <= 0) { ai.t = rand(.35, .7); think(b); }
  if (ai.mode === 'fight') {
    const t = ai.t0;
    if (!t || t.dead) { ai.mode = 'gather'; return; }
    const d = dist(b, t);
    b.ang = Math.atan2(t.y - b.y, t.x - b.x);
    if (d > b.r + t.r + 30) steer(b, t.x, t.y, dt);
    if (d < b.r + t.r + 50 + b.lvl * 4) swing(b);
  } else if (ai.mode === 'flee') {
    const t = ai.t0; if (!t) return;
    b.ang = Math.atan2(b.y - t.y, b.x - t.x);
    move(b, Math.cos(b.ang) * b.spd * dt, Math.sin(b.ang) * b.spd * dt);
  } else {
    const tg = ai.tg;
    if (tg && !tg.dead) {
      const d = steer(b, tg.x, tg.y, dt);
      b.ang = Math.atan2(tg.y - b.y, tg.x - b.x);
      if (d < b.r + tg.r + 40) swing(b);
    } else {
      ai.tg = null;
      move(b, Math.cos(ai.wa) * b.spd * .5 * dt, Math.sin(ai.wa) * b.spd * .5 * dt);
      b.ang = ai.wa;
    }
  }
}

// ---------------------------------------------------------------------
//  IA des animaux
// ---------------------------------------------------------------------
function animalUpdate(an, dt) {
  if (an.dead) { if (now > an.rt) Object.assign(an, makeAnimal()); return; }
  if (Math.abs(an.x - cam.x) > 1600 || Math.abs(an.y - cam.y) > 1200) return; // loin de l'écran : gelé
  an.cd -= dt; an.hitT -= dt; an.th -= dt;
  const night = nightAmt() > .5, aggro = an.aggro * (night ? 1.5 : 1);
  if (an.th <= 0) {
    an.th = rand(.25, .5); an.tg = null;
    let bd = aggro;
    const chk = t => { if (t.dead) return; const d = dist(an, t); if (d < bd) { bd = d; an.tg = t; } };
    bots.forEach(chk); if (!me.dead && running) chk(me);
  }
  if (an.tg && an.tg.dead) an.tg = null;
  if (an.hostile && an.tg) {
    const t = an.tg, d = dist(an, t);
    an.ang = Math.atan2(t.y - an.y, t.x - an.x);
    if (d > an.r + t.r) steer(an, t.x, t.y, dt);
    if (d < an.r + t.r + 10 && an.cd <= 0) { dmgActor(t, an.dmg * (night ? 1.3 : 1), an); an.cd = 1; }
  } else if (!an.hostile && an.tg) {
    const t = an.tg;
    an.ang = Math.atan2(an.y - t.y, an.x - t.x);
    move(an, Math.cos(an.ang) * an.spd * dt, Math.sin(an.ang) * an.spd * dt);
  } else {
    an.wt -= dt;
    if (an.wt <= 0) { an.wt = rand(1.5, 4); an.wa = Math.random() < .35 ? null : rand(0, 6.28); }
    if (an.wa !== null) { move(an, Math.cos(an.wa) * an.spd * .35 * dt, Math.sin(an.wa) * an.spd * .35 * dt); an.ang = an.wa; }
  }
}

// ---------------------------------------------------------------------
//  Entrées clavier / souris
// ---------------------------------------------------------------------
const keys = {}, mouse = { x: 0, y: 0, down: false };
let slot = 0, tmsg = '', tt = 0;
const toast = m => { tmsg = m; tt = 2; };
addEventListener('keydown', e => {
  const k = e.key.toLowerCase(); keys[k] = true;
  if (e.key === 'Shift') keys.shift = true;
  if (!running) return;
  const dm = /^(Digit|Numpad)([1-5])$/.exec(e.code);
  if (dm) slot = +dm[2] - 1;
  if (k === 'e') tryUpgrade(me) || toast('Il faut : ' + (me.lvl < 3 ? costStr(UP[me.lvl]) : 'niveau max'));
  if (k === 'f') eat(me);
  if (k === 'r') removeBuilding();
  if (e.key === ' ') { e.preventDefault(); }
});
addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; if (e.key === 'Shift') keys.shift = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; mouse.down = false; });
addEventListener('mousemove', e => { mouse.x = e.clientX; mouse.y = e.clientY; });
addEventListener('mousedown', e => {
  if (!running || e.button !== 0) return;
  mouse.down = true;
  if (slot === 2) place('wall'); else if (slot === 3) place('fire'); else if (slot === 4) place('turret');
});
addEventListener('mouseup', () => { mouse.down = false; });
addEventListener('contextmenu', e => e.preventDefault());
addEventListener('wheel', e => { cam.z = clamp(cam.z * (e.deltaY > 0 ? .92 : 1.08), .5, 1.5); }, { passive: true });

// ---------------------------------------------------------------------
//  Mise à jour
// ---------------------------------------------------------------------
function updateMe(dt) {
  survive(me, dt);
  if (me.dead) return;
  const ix = (keys.d || keys.arrowright ? 1 : 0) - (keys.a || keys.q || keys.arrowleft ? 1 : 0);
  const iy = (keys.s || keys.arrowdown ? 1 : 0) - (keys.w || keys.z || keys.arrowup ? 1 : 0);
  const m = Math.hypot(ix, iy);
  me.sprint = !!keys.shift && m > 0;
  if (m) { const sp = me.spd * (me.sprint ? 1.35 : 1) * dt; move(me, ix / m * sp, iy / m * sp); }
  me.ang = Math.atan2(mouse.y - VH / 2 - (me.y - cam.y) * cam.z, mouse.x - VW / 2 - (me.x - cam.x) * cam.z);
  if (mouse.down || keys[' ']) { if (slot === 0) swing(me); else if (slot === 1) shoot(me); }
}
function updateBuildings(dt) {
  for (const b of blds) {
    if (b.kind !== 'turret') continue;
    b.cool -= dt; if (b.cool > 0) continue;
    let tg = null, bd = 430;
    const chk = t => { if (t.dead || (t.type === 'rabbit')) return; if (t.hostile === false) return; const d = dist(b, t); if (d < bd) { bd = d; tg = t; } };
    animals.forEach(chk); bots.forEach(chk);
    if (tg) {
      b.ang = Math.atan2(tg.y - b.y, tg.x - b.x); b.cool = .8;
      shots.push({ x: b.x + Math.cos(b.ang) * 34, y: b.y + Math.sin(b.ang) * 34, vx: Math.cos(b.ang) * 700, vy: Math.sin(b.ang) * 700, life: .8, dmg: 7, owner: me });
    }
  }
}
function updateShots(dt) {
  for (let i = shots.length - 1; i >= 0; i--) {
    const p = shots[i];
    p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt;
    if (p.life > 0) {
      const chk = t => {
        if (p.life <= 0 || t === p.owner || t.dead) return;
        if (Math.hypot(t.x - p.x, t.y - p.y) < t.r + 5) { dmgActor(t, p.dmg, p.owner); p.life = 0; }
      };
      animals.forEach(chk); bots.forEach(chk); if (!me.dead) chk(me);
    }
    if (p.life <= 0) shots.splice(i, 1);
  }
}
function update(dt) {
  now += dt;
  if (running) updateMe(dt);
  for (const b of bots) botUpdate(b, dt);
  for (const a of animals) animalUpdate(a, dt);
  updateBuildings(dt); updateShots(dt);
  for (let i = respawnQ.length - 1; i >= 0; i--) {
    const q = respawnQ[i];
    if (now > q.t) { q.o.dead = false; q.o.hp = q.o.max; gadd(q.o); respawnQ.splice(i, 1); }
  }
  cam.x += (me.x - cam.x) * Math.min(1, dt * 8); cam.y += (me.y - cam.y) * Math.min(1, dt * 8);
  if (tt > 0) tt -= dt;
}

// ---------------------------------------------------------------------
//  Rendu
// ---------------------------------------------------------------------
function poly(x, y, r, seed, n) {
  X.beginPath();
  for (let k = 0; k < n; k++) {
    const a = k / n * 6.2832 + seed, rr = r * (.85 + .15 * Math.sin(seed * 3 + k * 2));
    k ? X.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr) : X.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  X.closePath();
}
function drawObj(o, dt) {
  if (o.res) {
    if (o.shake > 0) o.shake -= dt;
    const x = o.x + (o.shake > 0 ? Math.sin(o.shake * 70) * 3 : 0), y = o.y;
    if (o.type === 'tree') {
      X.fillStyle = 'rgba(0,0,0,.18)'; circle(x + 6, y + 8, o.r);
      X.fillStyle = '#6b4423'; circle(x, y, o.r * .35);
      X.fillStyle = TREECOL[o.b]; circle(x, y - 4, o.r);
      X.fillStyle = 'rgba(255,255,255,.13)'; circle(x - o.r * .3, y - o.r * .45, o.r * .45);
    } else if (o.type === 'rock' || o.type === 'gold') {
      X.fillStyle = 'rgba(0,0,0,.18)'; circle(x + 5, y + 7, o.r);
      X.fillStyle = o.type === 'gold' ? '#7b8088' : '#8a8f98'; X.strokeStyle = '#4e545c'; X.lineWidth = 3;
      poly(x, y, o.r, o.seed, 7); X.fill(); X.stroke();
      if (o.type === 'gold') {
        X.fillStyle = '#ffd24a';
        for (let k = 0; k < 4; k++) circle(x + Math.cos(o.seed + k * 1.7) * o.r * .45, y + Math.sin(o.seed + k * 1.7) * o.r * .45, 5);
      }
    } else {
      X.fillStyle = '#3f8f3a'; circle(x, y, o.r);
      X.fillStyle = '#d9333f';
      for (let k = 0; k < 4; k++) circle(x + Math.cos(o.seed + k * 1.6) * o.r * .5, y + Math.sin(o.seed + k * 1.6) * o.r * .5, 4);
    }
    if (o.hp < o.max) { X.fillStyle = 'rgba(0,0,0,.45)'; X.fillRect(x - 18, y - o.r - 12, 36, 5); X.fillStyle = '#ffd24a'; X.fillRect(x - 18, y - o.r - 12, 36 * o.hp / o.max, 5); }
  } else if (o.kind === 'wall') {
    X.fillStyle = '#9b6a3a'; X.strokeStyle = '#5c3a1c'; X.lineWidth = 3;
    X.fillRect(o.x - o.r, o.y - o.r, o.r * 2, o.r * 2); X.strokeRect(o.x - o.r, o.y - o.r, o.r * 2, o.r * 2);
    X.beginPath(); X.moveTo(o.x - o.r, o.y); X.lineTo(o.x + o.r, o.y); X.stroke();
  } else if (o.kind === 'fire') {
    X.fillStyle = '#777'; circle(o.x, o.y, o.r);
    const f = .8 + .2 * Math.sin(now * 12 + o.x);
    X.fillStyle = '#ff8a1f'; circle(o.x, o.y, o.r * .7 * f);
    X.fillStyle = '#ffd24a'; circle(o.x, o.y, o.r * .38 * f);
  } else if (o.kind === 'turret') {
    X.fillStyle = '#58616b'; circle(o.x, o.y, o.r);
    X.save(); X.translate(o.x, o.y); X.rotate(o.ang); X.fillStyle = '#2f353b'; X.fillRect(0, -5, o.r + 10, 10); X.restore();
    X.fillStyle = '#8b95a0'; circle(o.x, o.y, o.r * .55);
  }
}
function drawActor(a) {
  if (a.dead) return;
  X.fillStyle = 'rgba(0,0,0,.2)'; circle(a.x + 4, a.y + 6, a.r);
  const isP = a.type === 'me' || a.type === 'bot';
  if (isP) {
    const sw = a.sw > 0 ? a.sw / .18 : 0, aa = a.ang + (sw ? (sw - .5) * 1.8 : .5);
    X.strokeStyle = TOOLCOL[a.lvl]; X.lineWidth = 6; X.lineCap = 'round';
    X.beginPath(); X.moveTo(a.x + Math.cos(aa) * a.r * .6, a.y + Math.sin(aa) * a.r * .6);
    X.lineTo(a.x + Math.cos(aa) * (a.r + 26 + a.lvl * 3), a.y + Math.sin(aa) * (a.r + 26 + a.lvl * 3)); X.stroke();
  } else {
    X.fillStyle = a.col;
    for (const s of [-.9, .9]) circle(a.x + Math.cos(a.ang + s) * a.r * .9, a.y + Math.sin(a.ang + s) * a.r * .9, a.r * (a.type === 'rabbit' ? .4 : .32));
  }
  X.fillStyle = a.hitT > 0 ? '#fff' : a.col; X.strokeStyle = 'rgba(0,0,0,.45)'; X.lineWidth = 3;
  circle(a.x, a.y, a.r); X.beginPath(); X.arc(a.x, a.y, a.r, 0, 6.2832); X.stroke();
  for (const s of [-.5, .5]) {
    const ex = a.x + Math.cos(a.ang + s) * a.r * .55, ey = a.y + Math.sin(a.ang + s) * a.r * .55;
    X.fillStyle = '#fff'; circle(ex, ey, a.r * .2); X.fillStyle = a.hostile ? '#c00' : '#111'; circle(ex + Math.cos(a.ang) * 2, ey + Math.sin(a.ang) * 2, a.r * .1);
  }
  if (isP || a.hp < a.max) {
    X.textAlign = 'center';
    if (isP) { X.font = 'bold 14px system-ui'; X.fillStyle = '#fff'; X.strokeStyle = 'rgba(0,0,0,.6)'; X.lineWidth = 3; X.strokeText(a.name, a.x, a.y - a.r - 16); X.fillText(a.name, a.x, a.y - a.r - 16); }
    if (a.hp < a.max) { X.fillStyle = 'rgba(0,0,0,.5)'; X.fillRect(a.x - 22, a.y - a.r - 10, 44, 6); X.fillStyle = '#e5484d'; X.fillRect(a.x - 22, a.y - a.r - 10, 44 * Math.max(0, a.hp / a.max), 6); }
  }
}
function render(dt) {
  const z = cam.z;
  X.setTransform(1, 0, 0, 1, 0, 0); X.fillStyle = '#12201a'; X.fillRect(0, 0, VW, VH);
  X.setTransform(z, 0, 0, z, VW / 2 - cam.x * z, VH / 2 - cam.y * z);
  const x0 = cam.x - VW / 2 / z, x1 = cam.x + VW / 2 / z, y0 = cam.y - VH / 2 / z, y1 = cam.y + VH / 2 / z;
  // sol
  const i0 = Math.max(0, Math.floor(x0 / BC)), i1 = Math.min(NB - 1, Math.floor(x1 / BC));
  const j0 = Math.max(0, Math.floor(y0 / BC)), j1 = Math.min(NB - 1, Math.floor(y1 / BC));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { X.fillStyle = BCOL[B[j * NB + i]]; X.fillRect(i * BC, j * BC, BC + 1, BC + 1); }
  X.strokeStyle = 'rgba(0,0,0,.05)'; X.lineWidth = 1; X.beginPath();
  for (let i = i0; i <= i1 + 1; i++) { X.moveTo(i * BC, j0 * BC); X.lineTo(i * BC, (j1 + 1) * BC); }
  for (let j = j0; j <= j1 + 1; j++) { X.moveTo(i0 * BC, j * BC); X.lineTo((i1 + 1) * BC, j * BC); }
  X.stroke();
  X.strokeStyle = '#000'; X.lineWidth = 8; X.strokeRect(0, 0, MAP, MAP);
  // objets
  const gx0 = Math.floor((x0 - 60) / GS), gx1 = Math.floor((x1 + 60) / GS), gy0 = Math.floor((y0 - 60) / GS), gy1 = Math.floor((y1 + 60) / GS);
  for (let i = gx0; i <= gx1; i++) for (let j = gy0; j <= gy1; j++) { const a = G.get(i * 100 + j); if (a) for (const o of a) drawObj(o, dt); }
  // acteurs
  for (const a of animals) if (!a.dead && a.x > x0 - 60 && a.x < x1 + 60 && a.y > y0 - 60 && a.y < y1 + 60) drawActor(a);
  for (const b of bots) if (!b.dead && b.x > x0 - 60 && b.x < x1 + 60 && b.y > y0 - 60 && b.y < y1 + 60) drawActor(b);
  drawActor(me);
  X.fillStyle = '#f2e2b0';
  for (const p of shots) circle(p.x, p.y, 5);
  // nuit
  const night = nightAmt();
  if (night > .02) {
    LX.setTransform(1, 0, 0, 1, 0, 0); LX.globalCompositeOperation = 'source-over'; LX.clearRect(0, 0, VW, VH);
    LX.fillStyle = `rgba(5,8,32,${night * .72})`; LX.fillRect(0, 0, VW, VH);
    LX.setTransform(z, 0, 0, z, VW / 2 - cam.x * z, VH / 2 - cam.y * z); LX.globalCompositeOperation = 'destination-out';
    const light = (x, y, r) => { const g = LX.createRadialGradient(x, y, 10, x, y, r); g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)'); LX.fillStyle = g; LX.beginPath(); LX.arc(x, y, r, 0, 6.2832); LX.fill(); };
    if (!me.dead) light(me.x, me.y, 260);
    for (const b of blds) if (b.kind === 'fire' && b.x > x0 - 320 && b.x < x1 + 320 && b.y > y0 - 320 && b.y < y1 + 320) light(b.x, b.y, 320);
    LX.globalCompositeOperation = 'source-over';
    X.setTransform(1, 0, 0, 1, 0, 0); X.drawImage(L, 0, 0);
  }
  X.setTransform(1, 0, 0, 1, 0, 0);
  hud();
}

// ---------------------------------------------------------------------
//  Interface (HUD)
// ---------------------------------------------------------------------
function txt(s, x, y, size, col, al) { X.font = `${size}px system-ui,sans-serif`; X.fillStyle = col || '#fff'; X.textAlign = al || 'left'; X.fillText(s, x, y); }
function bar(x, y, w, h, v, col, label) {
  X.fillStyle = 'rgba(0,0,0,.5)'; X.fillRect(x, y, w, h); X.fillStyle = col; X.fillRect(x, y, w * clamp(v, 0, 1), h);
  txt(label, x + 8, y + h - 5, 13, '#fff');
}
const SLOTS = [['⚔️', 'Outil', ''], ['🏹', 'Arc', '1 bois'], ['🧱', 'Mur', costStr(BD.wall.cost)], ['🔥', 'Feu', costStr(BD.fire.cost)], ['🗼', 'Tourelle', costStr(BD.turret.cost)]];
function hud() {
  if (!running) return;
  bar(16, 16, 230, 22, me.hp / me.max, '#e5484d', `Vie ${Math.ceil(me.hp)}/${me.max}`);
  bar(16, 44, 230, 22, me.food / 100, '#f0a020', `Faim ${Math.ceil(me.food)}`);
  txt(`${ICONS.wood} ${me.inv.wood}   ${ICONS.stone} ${me.inv.stone}   ${ICONS.gold} ${me.inv.gold}   ${ICONS.food} ${me.inv.food}`, 16, 94, 20);
  txt(`${TOOLN[me.lvl]}  ·  E : ${me.lvl < 3 ? 'améliorer (' + costStr(UP[me.lvl]) + ')' : 'niveau max'}`, 16, 120, 14, '#ffe9b0');
  txt(`Score ${me.score}   ·   ${BNAME[biomeOf(me.x, me.y)]}`, 16, 142, 14);
  // barre d'objets
  const w = 128, gap = 8, x0 = VW / 2 - (5 * w + 4 * gap) / 2, y = VH - 66;
  SLOTS.forEach((s, i) => {
    const x = x0 + i * (w + gap);
    X.fillStyle = i === slot ? 'rgba(255,170,50,.85)' : 'rgba(0,0,0,.55)'; X.fillRect(x, y, w, 52);
    txt(`${i + 1}`, x + 6, y + 14, 12, '#ddd'); txt(`${s[0]} ${s[1]}`, x + 8, y + 32, 16);
    txt(s[2], x + 8, y + 47, 11, '#ccc');
  });
  // horloge
  const ph = (clock() / DAY) % 1, hh = (ph * 24 + 12) % 24;
  txt(`${nightAmt() > .5 ? '🌙' : '☀️'} ${String(Math.floor(hh)).padStart(2, '0')}:${String(Math.floor(hh % 1 * 60)).padStart(2, '0')}`, 16, VH - 18, 18);
  // classement
  const lb = [me, ...bots].filter(a => !a.dead).sort((a, b) => b.score - a.score).slice(0, 7);
  X.fillStyle = 'rgba(0,0,0,.45)'; X.fillRect(VW - 200, 12, 188, 30 + lb.length * 20);
  txt('Classement', VW - 108, 32, 15, '#ffb347', 'center');
  lb.forEach((a, i) => { txt(`${i + 1}. ${a.name}`, VW - 192, 54 + i * 20, 14, a === me ? '#ffe27a' : '#fff'); txt(String(a.score), VW - 20, 54 + i * 20, 14, '#fff', 'right'); });
  // mini-carte
  const ms = 170, mx = VW - ms - 16, my = VH - ms - 16;
  X.globalAlpha = .9; X.drawImage(mini, mx, my, ms, ms); X.globalAlpha = 1;
  X.strokeStyle = '#000'; X.lineWidth = 3; X.strokeRect(mx, my, ms, ms);
  const k = ms / MAP;
  X.fillStyle = '#ff9a2e'; for (const b of blds) if (b.kind === 'fire') X.fillRect(mx + b.x * k - 1, my + b.y * k - 1, 3, 3);
  X.fillStyle = '#e5484d'; for (const b of bots) if (!b.dead) X.fillRect(mx + b.x * k - 1.5, my + b.y * k - 1.5, 3, 3);
  X.fillStyle = '#fff'; X.beginPath(); X.arc(mx + me.x * k, my + me.y * k, 4, 0, 6.2832); X.fill();
  if (tt > 0) txt(tmsg, VW / 2, 70, 20, '#ffe9b0', 'center');
}

// ---------------------------------------------------------------------
//  Menu, début / fin de partie
// ---------------------------------------------------------------------
let best = +(localStorage.getItem('emberfall_best') || 0);
function showMenu(msg) { $('msg').textContent = msg; $('menu').style.display = 'flex'; }
function startGame() {
  const p = findFree(0);
  Object.assign(me, mkActor('me', p.x, p.y, { name: ($('name').value.trim() || 'Survivant').slice(0, 14) }));
  cam.x = me.x; cam.y = me.y; slot = 0; shots.length = 0;
  for (const b of blds) gdel(b); blds.length = 0;
  $('menu').style.display = 'none'; running = true; toast('Récolte du bois avec le clic gauche !');
}
function gameOver(by) {
  running = false; mouse.down = false;
  if (me.score > best) { best = me.score; localStorage.setItem('emberfall_best', best); }
  const who = by ? (by.name || ({ rabbit: 'un lapin', wolf: 'un loup', bear: 'un ours' }[by.type])) : 'la faim';
  showMenu(`Vaincu par ${who} — score ${me.score} (record ${best})`);
}
$('play').addEventListener('click', startGame);
$('name').addEventListener('keydown', e => { if (e.key === 'Enter') startGame(); });
showMenu('Récolte, construis, survis… et domine le classement.');

// ---------------------------------------------------------------------
//  Boucle principale
// ---------------------------------------------------------------------
let last = performance.now();
function frame(t) {
  const dt = Math.min(.05, (t - last) / 1000); last = t;
  update(dt); render(dt);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
})();
