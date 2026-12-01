import assert from 'node:assert/strict';
import { arrange, assignParts, presetHeight, FORMATIONS, rowSeats } from '../core.js';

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
  arrange(ppl, k, 'p4');
  const half = ((f.cols[1] - f.cols[0] + 1) * 2.45) / 2;
  assert.ok(ppl.every((p) => Math.abs(p.x) < half), `${k} 폭`);
  assert.ok(ppl.every((p) => p.tier >= 1 && p.tier <= f.tiers), `${k} 단`);
}
assert.deepEqual(rowSeats(3, 1, 1), [-1, 0, 1]);
assert.deepEqual(rowSeats(2, 2, 1), [-0.5, 0.5]);
console.log('모든 테스트 통과');
