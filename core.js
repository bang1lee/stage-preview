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
  MAX_SPACING: 0.8, // 사람 사이 최대 간격
  PER_COL_MAX: 4,   // 한 칸 한 줄 최대 인원
};

export const tierTop = (t) => (t <= 0 ? 0 : CFG.TIER1_H + (t - 1) * CFG.RISE);
export const colX = (c) => (c - 4) * CFG.COL_W;
export const tierZ = (t) => -(t - 0.5) * CFG.TIER_D;
export const STAIR_W = CFG.COL_W * CFG.NCOL;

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

// 성부 기본값. force = true면 직접 고친 성부도 다시 나눔
export function assignParts(people, choir, force = false) {
  const order = CHOIRS[choir].parts;
  const auto = people.filter((p) => force || !p.partManual || !order.includes(p.part));
  auto.forEach((p) => { p.partManual = false; });
  if (order.length === 1) { auto.forEach((p) => { p.part = 'U'; }); return; }
  const byId = (a, b) => a.id - b.id;
  const F = auto.filter((p) => p.gender === 'F').sort(byId);
  const M = auto.filter((p) => p.gender === 'M').sort(byId);
  if (choir === 'p4') {
    F.forEach((p, i) => { p.part = i < Math.ceil(F.length / 2) ? 'S' : 'A'; });
    M.forEach((p, i) => { p.part = i < Math.ceil(M.length / 2) ? 'T' : 'B'; });
  } else {
    const list = [...F, ...M];
    const n = list.length, k = order.length;
    list.forEach((p, i) => { p.part = order[Math.min(k - 1, Math.floor((i * k) / n))]; });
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
export function rowSeats(k, tier, s) {
  const off = tier % 2 === 0 ? 0.5 : 0;
  const cand = [];
  for (let j = -k - 2; j <= k + 2; j++) cand.push((j + off) * s);
  cand.sort((a, b) => Math.abs(a) - Math.abs(b) || a - b);
  return cand.slice(0, k).sort((a, b) => a - b);
}

// 자동 배치. 각 사람에게 x, tier, z를 넣고 경고 목록을 돌려줌
export function arrange(people, formation, choir, centerMode = 'small') {
  const f = FORMATIONS[formation];
  const R = f.tiers;
  const ncols = f.cols[1] - f.cols[0] + 1;
  const width = ncols * CFG.COL_W;
  const order = CHOIRS[choir].parts;
  const warnings = [];

  let zones;
  if (choir === 'p4' && R >= 2) {
    const nSA = people.filter((p) => p.part === 'S' || p.part === 'A').length;
    const nTB = people.length - nSA;
    let Fr;
    if (nTB === 0) Fr = R;
    else if (nSA === 0) Fr = 0;
    else Fr = Math.min(R - 1, Math.max(1, Math.round((R * nSA) / people.length)));
    zones = [
      { tiers: range(1, Fr), parts: ['S', 'A'] },
      { tiers: range(Fr + 1, R), parts: ['T', 'B'] },
    ].filter((z) => z.tiers.length);
  } else {
    zones = [{ tiers: range(1, R), parts: order }];
  }

  // 줄별 인원
  const plan = zones.map((z) => {
    const members = people.filter((p) => z.parts.includes(p.part));
    return { ...z, members, sizes: evenSizes(members.length, z.tiers.length) };
  });
  const maxK = Math.max(1, ...plan.flatMap((z) => z.sizes));
  const s = Math.min(CFG.MAX_SPACING, width / (maxK + 0.6));
  if (maxK > CFG.PER_COL_MAX * ncols) {
    warnings.push(`한 줄에 ${maxK}명이 서요. 한 칸에 ${CFG.PER_COL_MAX}명이 넘어 좁아요. 더 큰 배치를 골라 보세요.`);
  }

  const byH = (a, b) => a.height - b.height || a.id - b.id;
  for (const z of plan) {
    const byPart = {};
    z.parts.forEach((pt) => { byPart[pt] = z.members.filter((p) => p.part === pt).sort(byH); });
    let rem = z.parts.map((pt) => byPart[pt].length);
    const ptr = z.parts.map(() => 0);
    z.tiers.forEach((t, ri) => {
      const k = z.sizes[ri];
      const last = ri === z.tiers.length - 1;
      const counts = last ? rem.slice() : splitRow(k, rem);
      const seats = rowSeats(k, t, s);
      let si = 0;
      z.parts.forEach((pt, i) => {
        const block = seats.slice(si, si + counts[i]).sort((a, b) => Math.abs(a) - Math.abs(b) || a - b);
        si += counts[i];
        const mem = byPart[pt].slice(ptr[i], ptr[i] + counts[i]);
        ptr[i] += counts[i];
        if (centerMode === 'tall') mem.reverse();
        mem.forEach((p, j) => {
          p.x = block[j];
          p.tier = t;
          p.z = tierZ(t);
          p.manual = false;
        });
      });
      rem = rem.map((r, i) => r - counts[i]);
    });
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
