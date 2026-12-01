import assert from 'node:assert/strict';
import { arrange, assignParts, presetHeight, FORMATIONS, rowSeats, snapToGrid, gridKeyOf, GRID_S, gridPoints, planSwap, tierZ, isChild, visibility, reduceHidden } from '../core.js';

function team(spec) {
  // spec: [[presetKey, gender, count], ...]
  const ppl = []; let id = 1;
  for (const [k, g, n] of spec) for (let i = 0; i < n; i++, id++) {
    ppl.push({ id, preset: k, gender: g, height: presetHeight(k, g, id) });
  }
  return ppl;
}
const row = (ppl, t) => ppl.filter((p) => p.tier === t).sort((a, b) => a.x - b.x);
const show = (ppl, t) => row(ppl, t).map((p) => `${p.part}${p.height}`).join(' ');

// 1. 제창 15명 B: 키 작은 사람이 1단, 가운데가 가장 작음
{
  const ppl = team([['k1', 'F', 4], ['k1', 'M', 3], ['k2', 'F', 5], ['k2', 'M', 3]]);
  assignParts(ppl, 'unison');
  const r = arrange(ppl, 'B', 'unison', 'small');
  assert.equal(r.warnings.length, 0);
  const r1 = row(ppl, 1), r2 = row(ppl, 2);
  assert.equal(r1.length + r2.length, 15);
  assert.ok(Math.max(...r1.map((p) => p.height)) <= Math.min(...r2.map((p) => p.height)));
  const center = r1.reduce((a, b) => (Math.abs(a.x) < Math.abs(b.x) ? a : b));
  assert.equal(center.height, Math.min(...r1.map((p) => p.height)));
  // 엇갈림: 1단과 2단 x 좌표가 겹치지 않음
  const xs1 = new Set(r1.map((p) => p.x.toFixed(3)));
  assert.ok(r2.every((p) => !xs1.has(p.x.toFixed(3))));
  console.log('제창 B\n 2단:', show(ppl, 2), '\n 1단:', show(ppl, 1));
}

// 2. 4부 성인 40명 E: 앞 S|A, 뒤 T|B, 왼쪽 S·T
{
  const ppl = team([['k4', 'F', 24], ['k4', 'M', 16]]);
  assignParts(ppl, 'p4');
  arrange(ppl, 'E', 'p4', 'small');
  for (const t of [1, 2, 3]) console.log(` ${t}단:`, show(ppl, t));
  const front = ppl.filter((p) => p.part === 'S' || p.part === 'A');
  const back = ppl.filter((p) => p.part === 'T' || p.part === 'B');
  assert.ok(Math.max(...front.map((p) => p.tier)) < Math.min(...back.map((p) => p.tier)));
  for (const t of [1, 2, 3]) {
    const r = row(ppl, t).map((p) => p.part);
    const firstLow = r.findIndex((x) => x === 'A' || x === 'B');
    assert.ok(r.slice(firstLow).every((x) => x === 'A' || x === 'B'), `단 ${t} 성부 순서`);
  }
}

// 3. 3부 25명 D, 가운데 크게
{
  const ppl = team([['k3', 'F', 15], ['k3', 'M', 10]]);
  assignParts(ppl, 'p3');
  arrange(ppl, 'D', 'p3', 'tall');
  for (const t of [1, 2, 3]) console.log(` 3부 ${t}단:`, show(ppl, t));
  assert.equal(ppl.filter((p) => p.tier).length, 25);
}

// 4. 4부 + A → 경고, 인원 범위 경고
{
  const ppl = team([['k4', 'F', 4], ['k4', 'M', 4]]);
  assignParts(ppl, 'p4');
  const r = arrange(ppl, 'A', 'p4');
  assert.ok(r.warnings.some((w) => w.includes('4부')));
  console.log(' 4부 A:', show(ppl, 1));
  const r2 = arrange(ppl, 'E', 'p4');
  assert.ok(r2.warnings.some((w) => w.includes('A 배치')));
}

// 5. 모든 배치, 범위 끝 인원으로 칸 밖으로 나가지 않음
for (const [k, f] of Object.entries(FORMATIONS)) {
  const n = f.range[1];
  const ppl = team([['k4', 'F', Math.ceil(n / 2)], ['k4', 'M', Math.floor(n / 2)]]);
  assignParts(ppl, 'p4');
  const r = arrange(ppl, k, 'p4');
  const half = ((f.cols[1] - f.cols[0] + 1) * 2.45) / 2;
  const over = r.warnings.some((w) => w.includes('좁아요'));
  if (over) console.log(` ${k} ${n}명 4부: 넘침 경고`);
  assert.ok(over || ppl.every((p) => Math.abs(p.x) <= half + 1e-6), `${k} 폭`);
  assert.ok(ppl.every((p) => p.tier >= 1 && p.tier <= f.tiers), `${k} 단`);
}
assert.deepEqual(rowSeats(3, 1, 1), [-1, 0, 1]);
assert.deepEqual(rowSeats(2, 2, 1), [-0.5, 0.5]);
// 6. 바둑판 자리: 1단은 센터에 자리, 2단은 반 칸 밀림, 자동 배치도 자리 위에 섬
{
  const pts = gridPoints();
  assert.ok(pts.some((p) => p.t === 1 && p.x === 0));
  assert.ok(!pts.some((p) => p.t === 2 && Math.abs(p.x) < 1e-9));
  const ppl = team([['k4', 'F', 20], ['k4', 'M', 20]]);
  assignParts(ppl, 'p4'); arrange(ppl, 'E', 'p4');
  const keys = new Set(pts.map((p) => p.key));
  assert.ok(ppl.every((p) => keys.has(gridKeyOf(p.x, p.tier))), '자동 배치가 자리 위');
  assert.equal(new Set(ppl.map((p) => gridKeyOf(p.x, p.tier))).size, 40, '겹침 없음');
  // 끌기: 차지된 자리 피함, 바닥은 그대로
  const taken = [gridKeyOf(0, 1)];
  const [a, b, c] = snapToGrid([{ x: 0.05, z: -0.3 }, { x: 0.02, z: -0.31 }, { x: 1, z: 2 }], taken);
  assert.equal(a.tier, 1); assert.ok(Math.abs(Math.abs(a.x) - GRID_S) < 1e-9);
  assert.notEqual(a.key, b.key);
  assert.equal(c.key, null); assert.equal(c.x, 1);
}
// 7. 자리 바꾸기: A를 B 자리로 끌면 B가 A 자리로
{
  const ppl = team([['k4', 'F', 6]]);
  assignParts(ppl, 'unison'); arrange(ppl, 'A', 'unison');
  const [A, B] = [ppl[0], ppl[1]];
  const base = new Map(ppl.map((p) => [p.id, { x: p.x, z: p.z, tier: p.tier }]));
  const { targets, displaced } = planSwap(ppl, [A.id], [{ x: B.x + 0.05, z: B.z }], base);
  assert.deepEqual(displaced, [B.id]);
  assert.equal(targets.get(A.id).x, B.x);
  assert.equal(targets.get(B.id).x, A.x);
  // 빈 자리로 끌면 아무도 안 움직임
  const empty = planSwap(ppl, [A.id], [{ x: 0, z: tierZ(3) }], base);
  assert.equal(empty.displaced.length, 0);
  assert.equal(empty.targets.get(A.id).tier, 3);
  // 두 명을 한 칸씩 옆으로: 겹치는 사람은 비게 된 자리로
  const row = ppl.slice().sort((a, b) => a.x - b.x);
  const [p1, p2, p3] = row;
  const r = planSwap(ppl, [p1.id, p2.id], [{ x: p2.x, z: p2.z }, { x: p3.x, z: p3.z }], base);
  assert.deepEqual(r.displaced, [p3.id]);
  assert.equal(r.targets.get(p3.id).x, p1.x);
}
console.log('모든 테스트 통과');

// 8. 아이들 앞으로: 키 큰 초등 고학년도 성인보다 앞줄, 줄 안에서는 가운데
{
  const mk = (id, preset, gender, height) => ({ id, preset, gender, height });
  const ppl = [
    mk(1, 'k4', 'F', 150), mk(2, 'k4', 'F', 151), mk(3, 'k4', 'M', 170), mk(4, 'k4', 'F', 160),
    mk(5, 'k2', 'F', 163), mk(6, 'k2', 'M', 164), mk(7, 'k0', 'F', 108), mk(8, 'k1', 'M', 125),
    mk(9, 'k4', 'M', 175), mk(10, 'k4', 'F', 158), mk(11, 'k4', 'F', 162), mk(12, 'k4', 'M', 168),
  ];
  assignParts(ppl, 'unison');
  arrange(ppl, 'B', 'unison', 'small');
  assert.ok(ppl.filter((p) => p.preset === 'k2').some((p) => p.tier === 2), '옵션 없으면 키 순서');
  arrange(ppl, 'B', 'unison', 'small', { kidsFront: true });
  assert.ok(ppl.filter(isChild).every((p) => p.tier === 1), '아이들 모두 1단');
  const r1 = ppl.filter((p) => p.tier === 1).sort((a, b) => Math.abs(a.x) - Math.abs(b.x));
  assert.ok(Math.max(...r1.filter(isChild).map((p) => Math.abs(p.x))) <= Math.min(...r1.filter((p) => !isChild(p)).map((p) => Math.abs(p.x))) + 1e-9, '아이들이 가운데');
  console.log(' 아이들 앞으로 1단:', r1.sort((a, b) => a.x - b.x).map((p) => (isChild(p) ? '아' : '어') + p.height).join(' '));
}
console.log('아이들 앞으로 테스트 통과');

// 9. 성인과 아이(남자아이 포함)가 섞인 팀: 모든 합창 형태·배치에서 아이들이 1단
{
  for (const c of ['unison', 'p2', 'p3', 'p4']) for (const f of ['B', 'D']) {
    const ppl = team([['k0', 'F', 3], ['k1', 'M', 3], ['k4', 'F', 8], ['k4', 'M', 6]]);
    assignParts(ppl, c, true);
    arrange(ppl, f, c, 'small', { kidsFront: true });
    assert.ok(ppl.filter(isChild).every((p) => p.tier === 1), `${c} ${f} 아이들 1단`);
    if (c === 'p4') assert.ok(ppl.filter(isChild).every((p) => p.part === 'S' || p.part === 'A'), '4부 아이들은 S·A');
  }
}
console.log('섞인 팀 아이들 앞줄 테스트 통과');

// 10. 가려지는 사람이 없게: 자리 바꾸기로 가려짐이 0이 되고, 파트·아이 규칙은 지킴
{
  const run = (spec, f, c) => {
    const ppl = team(spec);
    assignParts(ppl, c, true);
    arrange(ppl, f, c, 'small', { kidsFront: true });
    const parts = new Map(ppl.map((p) => [p.id, p.part]));
    const { vis } = reduceHidden(ppl, f, [], { kidsFront: true });
    assert.ok(ppl.every((p) => p.part === parts.get(p.id)), '파트는 그대로');
    const keys = new Set(ppl.map((p) => gridKeyOf(p.x, p.tier)));
    assert.equal(keys.size, ppl.length, '겹침 없음');
    return [...vis.values()];
  };
  for (const [spec, f, c] of [
    [[['k3', 'F', 15], ['k3', 'M', 10]], 'D', 'p3'],
    [[['k4', 'F', 24], ['k4', 'M', 16]], 'E', 'p4'],
    [[['k1', 'F', 4], ['k1', 'M', 3], ['k2', 'F', 5], ['k2', 'M', 3]], 'B', 'unison'],
    [[['k0', 'F', 3], ['k1', 'M', 3], ['k4', 'F', 8], ['k4', 'M', 6]], 'B', 'p2'],
  ]) {
    const v = run(spec, f, c);
    assert.equal(v.filter((x) => x.level > 0).length, 0, `${f} ${c} 가려짐 0`);
  }
  // 키 큰 사람이 바로 앞에 서면 가려짐으로 잡힘
  const ppl = [
    { id: 1, preset: 'k4', gender: 'M', height: 185, part: 'U', x: 0, z: tierZ(1), tier: 1 },
    { id: 2, preset: 'k0', gender: 'F', height: 105, part: 'U', x: 0, z: tierZ(2), tier: 2 },
  ];
  assert.equal(visibility(ppl).get(2).level, 2, '바로 뒤 작은 아이는 가려짐');
}
console.log('가려짐 줄이기 테스트 통과');

// 11. 고정하기: 자동 배치·가려짐 줄이기·끌어 바꾸기에서 고정된 사람은 그대로
{
  const ppl = team([['k4', 'F', 12], ['k4', 'M', 8]]);
  assignParts(ppl, 'p4', true);
  arrange(ppl, 'B', 'p4');
  const pin = ppl[3];
  pin.pinned = true; pin.x = 1.8375; pin.z = tierZ(2); pin.tier = 2; // 일부러 다른 자리에
  const at = { x: pin.x, z: pin.z, tier: pin.tier };
  arrange(ppl, 'C', 'p4');
  reduceHidden(ppl, 'C', [], {});
  assert.deepEqual({ x: pin.x, z: pin.z, tier: pin.tier }, at, '자동 배치에도 그대로');
  const keys = ppl.map((p) => gridKeyOf(p.x, p.tier));
  assert.equal(new Set(keys).size, ppl.length, '고정 자리와 겹치지 않음');
  // 다른 사람을 고정된 자리로 끌어도 밀려나지 않음
  const other = ppl.find((p) => p !== pin && p.tier === 1);
  const base = new Map(ppl.map((p) => [p.id, { x: p.x, z: p.z, tier: p.tier }]));
  const r = planSwap(ppl, [other.id], [{ x: pin.x, z: pin.z }], base);
  assert.ok(!r.displaced.includes(pin.id));
  assert.notEqual(gridKeyOf(r.targets.get(other.id).x, r.targets.get(other.id).tier), gridKeyOf(pin.x, pin.tier));
}
// 12. 답이 없으면 포기: 시간 제한 안에서 멈춤
{
  const ppl = team([['k4', 'F', 50], ['k4', 'M', 40]]);
  assignParts(ppl, 'p4', true); arrange(ppl, 'G', 'p4');
  const t0 = Date.now();
  const r = reduceHidden(ppl, 'G', [], { budgetMs: 200 });
  assert.ok(Date.now() - t0 < 1500, '오래 걸리지 않음');
  assert.equal(typeof r.gaveUp, 'boolean');
}
console.log('고정·포기 테스트 통과');
