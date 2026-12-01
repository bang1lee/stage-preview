// 무대 치수·배치 규칙·자동 배치 (화면과 무관한 순수 계산)
// 단위: 미터. 좌표: x = 관객석에서 볼 때 오른쪽(+), y = 위, z = 객석 쪽(+).
// 1단 앞 모서리가 z = 0, 4칸(센터) 가운데가 x = 0.

export const CFG = {
  COL_W: 2.45,      // 칸 너비 (실측)
  NCOL: 7,
  TIER_D: 0.6,      // 단 깊이 (실측)
  NTIER: 6,
  TIER1_H: 0.20,    // 바닥 → 1단 (실측)
  RISE: 0.10,       // 단차 (실측)
  FLOOR_D: 4.0,     // 임시값: 1단 앞 ~ 무대 끝
  STAGE_H: 1.0,     // 사진 추정(12/1): 객석 바닥 → 무대 바닥
  STAGE_W: 22.5,    // 사진 추정(12/1): 무대 전체 폭 (계단 양옆 약 2.7m씩)
  BACKDROP_W: 18.5, // 사진 추정(12/1): 크림색 배경막
  BACKDROP_H: 5.5,
  PIANO: { x0: -9.4, z: 1.8, w: 1.58, l: 2.75 }, // 사진 추정(12/1): 영창 콘서트 그랜드, 건반이 바깥쪽, 꼬리가 1칸 앞
  EYE: { x: 0, y: 1.15, z: 12 },               // 객석 가운데 앉은 눈높이 (객석 바닥 기준)
  PER_COL_MAX: 4,   // 한 칸 한 줄 최대 인원 = 바둑판 자리 수
};

export const tierTop = (t) => (t <= 0 ? 0 : CFG.TIER1_H + (t - 1) * CFG.RISE);
export const colX = (c) => (c - 4) * CFG.COL_W;
export const tierZ = (t) => -(t - 0.5) * CFG.TIER_D;
export const STAIR_W = CFG.COL_W * CFG.NCOL;

// 바둑판 자리: 한 칸 한 줄에 4자리. 홀수 단은 센터(★)에 자리, 짝수 단은 반 칸 밀림 → 지그재그
export const GRID_S = CFG.COL_W / CFG.PER_COL_MAX;
export const gridOffset = (t) => (t % 2 === 0 ? 0.5 : 0);
export function gridPoints() {
  const pts = [];
  const lim = STAIR_W / 2 - GRID_S / 2 + 1e-6;
  for (let t = 1; t <= CFG.NTIER; t++) {
    for (let j = -30; j <= 30; j++) {
      const x = (j + gridOffset(t)) * GRID_S;
      if (Math.abs(x) <= lim) pts.push({ x, t, z: tierZ(t), key: `${t}:${j}` });
    }
  }
  return pts;
}

export const FORMATIONS = {
  A: { cols: [3, 5], tiers: 1, range: [1, 10], desc: '3칸 · 1줄' },
  B: { cols: [3, 5], tiers: 2, range: [11, 20], desc: '3칸 · 2줄' },
  C: { cols: [2, 6], tiers: 2, range: [21, 30], desc: '5칸 · 2줄' },
  D: { cols: [3, 5], tiers: 3, range: [21, 30], desc: '3칸 · 3줄' },
  E: { cols: [2, 6], tiers: 3, range: [31, 45], desc: '5칸 · 3줄' },
  F: { cols: [2, 6], tiers: 4, range: [46, 70], desc: '5칸 · 4줄' },
  G: { cols: [2, 6], tiers: 5, range: [71, 100], desc: '5칸 · 5줄' },
};

export function recommendFormation(n) {
  if (n <= 10) return 'A';
  if (n <= 20) return 'B';
  if (n <= 30) return 'C';
  if (n <= 45) return 'E';
  if (n <= 70) return 'F';
  return 'G';
}

export const CHOIRS = {
  unison: { name: '제창·중창', parts: ['U'] },
  p2: { name: '2부', parts: ['P1', 'P2'] },
  p3: { name: '3부', parts: ['P1', 'P2', 'P3'] },
  p4: { name: '4부', parts: ['S', 'A', 'T', 'B'] },
  none: { name: '해당 없음', parts: ['U'] },
};

export const PART_NAMES = {
  U: '함께', P1: '1파트(높은)', P2: '2파트', P3: '3파트',
  S: '소프라노', A: '알토', T: '테너', B: '베이스',
};

// 키 범위(cm): 대략적인 평균 구간
export const PRESETS = [
  { key: 'k0', name: '유치부', F: [100, 118], M: [102, 120] },
  { key: 'k1', name: '초등 저학년', F: [115, 134], M: [116, 136] },
  { key: 'k2', name: '초등 고학년', F: [130, 155], M: [130, 155] },
  { key: 'k3', name: '중고등', F: [150, 166], M: [158, 180] },
  { key: 'k4', name: '성인', F: [152, 168], M: [165, 182] },
];
export const presetByKey = (k) => PRESETS.find((p) => p.key === k);

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function presetHeight(presetKey, gender, seed) {
  const [lo, hi] = presetByKey(presetKey)[gender];
  const r = mulberry32(seed * 7919 + 13)();
  return Math.round(lo + (hi - lo) * r);
}

// 끌어서 옮기기: 계단 위(z<0)면 가장 가까운 빈 자리에 붙임. 바닥(z>=0)은 그대로.
// raws: [{x, z}] 끈 위치, taken: 다른 사람이 차지한 자리 key 집합. 결과: [{x, z, tier, key}]
const GRID = gridPoints();
export const gridKeyOf = (x, t) => `${t}:${Math.round(x / GRID_S - gridOffset(t))}`;
export function snapToGrid(raws, taken) {
  const used = new Set(taken);
  return raws.map((r) => {
    if (r.z >= 0) return { x: r.x, z: r.z, tier: 0, key: null };
    let best = null, bd = Infinity;
    for (const p of GRID) {
      if (used.has(p.key)) continue;
      const d = (p.x - r.x) ** 2 + ((p.z - r.z) * 1.5) ** 2;
      if (d < bd) { bd = d; best = p; }
    }
    if (!best) return { x: r.x, z: r.z, tier: 0, key: null };
    used.add(best.key);
    return { x: best.x, z: best.z, tier: best.t, key: best.key };
  });
}

// 끌어서 옮기기 + 자리 바꾸기.
// moverIds: 끄는 사람들, raws: 각자 끈 위치, base: 끌기 시작할 때 모두의 위치 Map(id → {x, z, tier})
// 끄는 사람이 다른 사람 자리에 놓이면, 그 사람은 비게 된 원래 자리(가장 가까운 곳)로 감.
export function planSwap(people, moverIds, raws, base) {
  const snaps = snapToGrid(raws, []);
  const keyOf = (b) => (b.z < 0 ? gridKeyOf(b.x, b.tier) : null);
  const targetKeys = new Set(snaps.filter((s) => s.key).map((s) => s.key));
  const moverSet = new Set(moverIds);
  const targets = new Map();
  for (const p of people) if (!moverSet.has(p.id)) targets.set(p.id, { ...base.get(p.id) });
  moverIds.forEach((id, i) => {
    const s = snaps[i];
    targets.set(id, { x: s.x, z: s.z, tier: s.tier || base.get(id).tier });
  });
  const free = moverIds.map((id) => base.get(id)).filter((b) => { const k = keyOf(b); return !k || !targetKeys.has(k); }).map((b) => ({ ...b }));
  const displaced = [];
  for (const p of people) {
    if (moverSet.has(p.id)) continue;
    const b = base.get(p.id), k = keyOf(b);
    if (!k || !targetKeys.has(k)) continue;
    let bi = -1, bd = Infinity;
    free.forEach((o, i) => { const d = (o.x - b.x) ** 2 + (o.z - b.z) ** 2; if (d < bd) { bd = d; bi = i; } });
    if (bi < 0) continue;
    targets.set(p.id, free.splice(bi, 1)[0]);
    displaced.push(p.id);
  }
  return { targets, displaced };
}

// 성부 기본값. force = true면 직접 고친 성부도 다시 나눔
export function assignParts(people, choir, force = false) {
  const order = CHOIRS[choir].parts;
  const auto = people.filter((p) => force || !p.partManual || !order.includes(p.part));
  auto.forEach((p) => { p.partManual = false; });
  if (order.length === 1) { auto.forEach((p) => { p.part = 'U'; }); return; }
  const byId = (a, b) => a.id - b.id;
  // 높은 소리: 여성과 아이들(남자아이 포함), 낮은 소리: 성인·중고등 남성.
  // 아이들은 파트마다 고르게 나눔 → 파트마다 센터 쪽에 아이들이 서서 앞줄 가운데에 모임
  const hi = auto.filter((p) => p.gender === 'F' || isChild(p)).sort(byId);
  const lo = auto.filter((p) => p.gender === 'M' && !isChild(p)).sort(byId);
  const fill = (list, parts, targets) => {
    const left = targets.slice();
    const kids = list.filter(isChild), adults = list.filter((p) => !isChild(p));
    let rr = 0;
    for (const p of kids) {
      for (let tries = 0; tries < parts.length; tries++, rr++) {
        const i = rr % parts.length;
        if (left[i] > 0) { p.part = parts[i]; left[i]--; rr++; break; }
      }
    }
    let i = 0;
    for (const p of adults) {
      while (i < parts.length - 1 && left[i] <= 0) i++;
      p.part = parts[i]; left[i]--;
    }
  };
  const even = (n, k) => Array.from({ length: k }, (_, i) => Math.floor(((i + 1) * n) / k) - Math.floor((i * n) / k));
  if (choir === 'p4') {
    fill(hi, ['S', 'A'], even(hi.length, 2).reverse()); // 남는 한 명은 S
    fill(lo, ['T', 'B'], even(lo.length, 2).reverse());
  } else {
    fill([...hi, ...lo], order, even(hi.length + lo.length, order.length));
  }
}

const range = (a, b) => { const r = []; for (let i = a; i <= b; i++) r.push(i); return r; };

function evenSizes(total, rows) {
  if (rows <= 0) return [];
  const base = Math.floor(total / rows), extra = total % rows;
  return range(0, rows - 1).map((i) => base + (i < extra ? 1 : 0));
}

// 한 줄 k석을 성부별로 나눔 (남은 인원 비율대로)
function splitRow(k, rem) {
  const tot = rem.reduce((a, b) => a + b, 0);
  if (tot === 0) return rem.map(() => 0);
  const q = rem.map((r) => (k * r) / tot);
  const out = q.map(Math.floor);
  let left = k - out.reduce((a, b) => a + b, 0);
  const idx = q.map((v, i) => [v - Math.floor(v), i]).sort((a, b) => b[0] - a[0]);
  while (left > 0) {
    let moved = false;
    for (const [, i] of idx) {
      if (left <= 0) break;
      if (out[i] < rem[i]) { out[i]++; left--; moved = true; }
    }
    if (!moved) break;
  }
  return out;
}

// 엇갈려 서기: 홀수 단은 정수 격자, 짝수 단은 반 칸 밀린 격자
export function rowSeats(k, tier, s = GRID_S) {
  const off = gridOffset(tier);
  const cand = [];
  for (let j = -k - 2; j <= k + 2; j++) cand.push((j + off) * s);
  cand.sort((a, b) => Math.abs(a) - Math.abs(b) || a - b);
  return cand.slice(0, k).sort((a, b) => a - b);
}

// 자동 배치. 각 사람에게 x, tier, z를 넣고 경고 목록을 돌려줌
// 아이들 = 유치부·초등 (k0~k2)
export const isChild = (p) => p.preset === 'k0' || p.preset === 'k1' || p.preset === 'k2';

// opts.kidsFront: 아이들을 키와 상관없이 앞줄·가운데로 (성인과 함께 서는 팀)
export function arrange(people, formation, choir, centerMode = 'small', opts = {}) {
  const kidsFront = !!opts.kidsFront;
  const f = FORMATIONS[formation];
  const R = f.tiers;
  const ncols = f.cols[1] - f.cols[0] + 1;
  const order = CHOIRS[choir].parts;
  const warnings = [];

  let zones;
  if (choir === 'p4' && R >= 2) {
    const nSA = people.filter((p) => p.part === 'S' || p.part === 'A').length;
    const nTB = people.length - nSA;
    let Fr;
    if (nTB === 0) Fr = R;
    else if (nSA === 0) Fr = 0;
    else {
      // 한 줄 인원이 가장 적어지는 앞쪽 단 수 (같으면 인원 비율에 가까운 쪽)
      const ideal = (R * nSA) / people.length;
      let bestScore = Infinity;
      for (let fr = 1; fr <= R - 1; fr++) {
        const score = Math.max(Math.ceil(nSA / fr), Math.ceil(nTB / (R - fr))) * 100 + Math.abs(fr - ideal);
        if (score < bestScore) { bestScore = score; Fr = fr; }
      }
    }
    zones = [
      { tiers: range(1, Fr), parts: ['S', 'A'] },
      { tiers: range(Fr + 1, R), parts: ['T', 'B'] },
    ].filter((z) => z.tiers.length);
  } else {
    zones = [{ tiers: range(1, R), parts: order }];
  }

  // 줄별 인원 → rows: [{ t, k, blocks: [[파트, 인원], ...] (왼쪽→오른쪽) }]
  const cap = CFG.PER_COL_MAX * ncols;
  const count = (pt) => people.filter((p) => p.part === pt).length;
  // 아이들 앞으로: 줄마다 아이들 자리를 먼저 나누고 남는 자리를 어른에게
  const kidsOf = (pt) => (kidsFront ? people.filter((p) => p.part === pt && isChild(p)).length : 0);
  const adultsOf = (pt) => count(pt) - kidsOf(pt);
  const sub = (a, b) => a.map((v, i) => v - b[i]);
  function rowCounts(k, remK, remA) {
    const w = Math.min(k, remK.reduce((a, b) => a + b, 0));
    const ck = splitRow(w, remK), ca = splitRow(k - w, remA);
    return { c: ck.map((v, i) => v + ca[i]), ck, ca };
  }
  let rows = [];
  for (const z of zones) {
    const sizes = evenSizes(people.filter((p) => z.parts.includes(p.part)).length, z.tiers.length);
    let remK = z.parts.map(kidsOf), remA = z.parts.map(adultsOf);
    z.tiers.forEach((t, ri) => {
      const { c, ck, ca } = rowCounts(sizes[ri], remK, remA);
      rows.push({ t, k: sizes[ri], blocks: z.parts.map((pt, i) => [pt, c[i]]) });
      remK = sub(remK, ck); remA = sub(remA, ca);
    });
  }
  // 4부인데 한 구역이 넘치면: 줄 인원을 고르게 하고 경계 줄을 나눠 씀 (S·T | B·A)
  if (choir === 'p4' && R >= 2 && Math.max(...rows.map((r) => r.k)) > cap) {
    const sizes = evenSizes(people.length, R);
    let remWK = ['S', 'A'].map(kidsOf), remWA = ['S', 'A'].map(adultsOf);
    let remMK = ['T', 'B'].map(kidsOf), remMA = ['T', 'B'].map(adultsOf);
    let womenLeft = count('S') + count('A');
    rows = sizes.map((k, ri) => {
      const w = Math.min(k, womenLeft); womenLeft -= w;
      const W = rowCounts(w, remWK, remWA), M = rowCounts(k - w, remMK, remMA);
      remWK = sub(remWK, W.ck); remWA = sub(remWA, W.ca); remMK = sub(remMK, M.ck); remMA = sub(remMA, M.ca);
      return { t: ri + 1, k, blocks: [['S', W.c[0]], ['T', M.c[0]], ['B', M.c[1]], ['A', W.c[1]]] };
    });
    if (rows.some((r) => r.blocks.filter(([, n]) => n > 0).length > 2)) {
      warnings.push('4부 인원이 앞뒤 구역에 다 들어가지 않아, 경계 줄은 남는 소프라노·알토가 양 끝에, 테너·베이스가 가운데에 섭니다.');
    }
  }
  const maxK = Math.max(1, ...rows.map((r) => r.k));
  const s = GRID_S; // 끌어서 옮길 때와 같은 바둑판 자리
  if (maxK > cap) {
    warnings.push(`한 줄에 ${maxK}명이 서요. 한 칸에 ${CFG.PER_COL_MAX}명이 넘어 좁아요. 더 큰 배치를 골라 보세요.`);
  }

  // 파트마다 키 작은 사람부터 앞줄로, 줄 안에서는 센터에 가까운 자리부터
  const byH = (a, b) => (kidsFront ? (isChild(b) ? 1 : 0) - (isChild(a) ? 1 : 0) : 0) || a.height - b.height || a.id - b.id;
  const byPart = {}, ptr = {};
  for (const p of people) (byPart[p.part] ||= []).push(p);
  for (const pt in byPart) { byPart[pt].sort(byH); ptr[pt] = 0; }
  for (const { t, k, blocks } of rows) {
    const seats = rowSeats(k, t, s);
    let si = 0;
    for (const [pt, n] of blocks) {
      if (!n) continue;
      const block = seats.slice(si, si + n).sort((a, b) => Math.abs(a) - Math.abs(b) || a - b);
      si += n;
      const mem = byPart[pt].slice(ptr[pt], ptr[pt] + n);
      ptr[pt] += n;
      if (centerMode === 'tall') mem.reverse();
      if (kidsFront) { // 아이들이 센터에 가까운 자리부터
        const kids = mem.filter(isChild).sort((a, b) => a.height - b.height || a.id - b.id);
        mem.splice(0, mem.length, ...kids, ...mem.filter((p) => !isChild(p)));
      }
      mem.forEach((p, j) => { p.x = block[j]; p.tier = t; p.z = tierZ(t); p.manual = false; });
    }
  }

  if (choir === 'p4' && R === 1) {
    warnings.push('4부는 앞뒤 두 줄로 서는 것을 추천해요.');
  }
  const [lo, hi] = f.range;
  const n = people.length;
  if (n < lo || n > hi) {
    warnings.push(`${n}명은 ${recommendFormation(n)} 배치가 맞아요. (${formation} 배치는 ${lo}~${hi}명)`);
  }
  return { warnings, spacing: s };
}
