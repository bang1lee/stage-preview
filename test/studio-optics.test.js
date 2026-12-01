import assert from 'node:assert/strict';
import {
  SENSOR_PRESETS,
  computeOptics,
  describeOptics,
  kelvinToRgb,
  kelvinToHex,
  wbShiftRgb,
  evaluateLightingImpact,
  evaluateModulation,
} from '../studio/optics.js';

// 1. 초점거리 증가에 따른 화각 단조감소 및 줌 배율 검증
{
  const wide = computeOptics({ focalMm35: 24, fStop: 2.8, subjectDistM: 12, sensorKey: 'ptz_1_18' });
  const mid = computeOptics({ focalMm35: 50, fStop: 2.8, subjectDistM: 12, sensorKey: 'ptz_1_18' });
  const tele = computeOptics({ focalMm35: 135, fStop: 2.8, subjectDistM: 12, sensorKey: 'ptz_1_18' });

  assert.ok(wide.hFovDeg > mid.hFovDeg && mid.hFovDeg > tele.hFovDeg, 'hFovDeg should decrease monotonically with focal length');
  assert.ok(wide.vFovDeg > mid.vFovDeg && mid.vFovDeg > tele.vFovDeg, 'vFovDeg should decrease monotonically with focal length');
  assert.ok(tele.zoomRatio > mid.zoomRatio && mid.zoomRatio > wide.zoomRatio, 'zoomRatio should increase with focal length');
  assert.ok(wide.frameWidthM > mid.frameWidthM && mid.frameWidthM > tele.frameWidthM, 'frame width at subject distance should narrow');
  assert.equal(wide.shotCode, 'EWS');
  assert.equal(tele.shotCode, 'MS');
}

// 2. 센서 크기와 조리개에 따른 DoF 경계 검증
{
  const ptzDof = computeOptics({ focalMm35: 85, fStop: 2.0, subjectDistM: 8, sensorKey: 'ptz_1_18' });
  const ffDof = computeOptics({ focalMm35: 85, fStop: 2.0, subjectDistM: 8, sensorKey: 'ff' });

  assert.ok(ffDof.dofM < ptzDof.dofM, 'Full frame should have shallower DoF than 1/1.8" PTZ at same 35mm eq focal length');
  assert.ok(ffDof.nearM < 8 && ffDof.farM > 8, 'Subject distance must lie between near and far focus limits');

  const wideDeep = computeOptics({ focalMm35: 16, fStop: 8, subjectDistM: 12, sensorKey: 'ptz_1_18' });
  assert.equal(wideDeep.farM, Infinity, 'Wide stopped-down lens at 12m should reach hyperfocal infinity');

  const descShallow = describeOptics(ffDof, 3.6);
  const descDeep = describeOptics(wideDeep, 3.6);
  assert.match(descShallow.dofLabel, /얕은|적정/);
  assert.match(descDeep.dofLabel, /깊은/);
}

// 3. Kelvin RGB 및 WB 편향 검증
{
  const warm = kelvinToRgb(3200);
  const neutral = kelvinToRgb(5600);
  const cool = kelvinToRgb(8000);

  assert.ok(warm.r > warm.b, '3200K must be warmer (red > blue)');
  assert.ok(cool.b >= cool.r, '8000K must be cooler (blue >= red)');
  for (const c of [warm, neutral, cool]) {
    assert.ok(c.r >= 0 && c.r <= 255 && c.g >= 0 && c.g <= 255 && c.b >= 0 && c.b <= 255);
  }
  assert.equal(typeof kelvinToHex(5600), 'number');

  const shiftWarm = wbShiftRgb(5600, 3200);
  const shiftNone = wbShiftRgb(5600, 5600);
  assert.ok(shiftWarm.alpha > 0);
  assert.equal(shiftNone.alpha, 0);
}

// 4. 조명 영향도 계산 (암전 / 적정 / 과노출 / 역광)
{
  const people = [
    { id: 1, x: 0, z: -0.3, tier: 1, height: 165 },
    { id: 2, x: -4, z: -0.9, tier: 2, height: 170 },
  ];

  // 암전 상태
  const darkRes = evaluateLightingImpact({ fixtures: [], houseLevel: 0.05, people });
  assert.equal(darkRes.counts.under, 2);

  // 과노출 정면 스팟 2대 중첩
  const hotRes = evaluateLightingImpact({
    fixtures: [
      { id: 'f1', type: 'spot', enabled: true, pos: [0, 7, 5.5], target: [0, 1.5, -0.3], dimmer: 1.0, angleDeg: 50, penumbra: 0.5, kelvin: 5600 },
      { id: 'f2', type: 'spot', enabled: true, pos: [0.5, 7, 5.5], target: [0, 1.5, -0.3], dimmer: 1.0, angleDeg: 50, penumbra: 0.5, kelvin: 5600 },
    ],
    houseLevel: 1.0,
    people: [people[0]],
  });
  assert.equal(hotRes.counts.hot, 1);

  // 역광 상태
  const backRes = evaluateLightingImpact({
    fixtures: [
      { id: 'b1', type: 'back', enabled: true, pos: [0, 6.2, -3.5], target: [0, 1.4, -0.3], dimmer: 1.0, angleDeg: 45, penumbra: 0.4, kelvin: 3200 },
    ],
    houseLevel: 0.1,
    people: [people[0]],
  });
  assert.equal(backRes.counts.backlit, 1);

  // 샘플 그리드 히트맵 출력 확인
  const gridRes = evaluateLightingImpact({
    fixtures: [
      { id: 'f1', type: 'wash', enabled: true, pos: [0, 7.2, 6], target: [0, 1.4, -1.0], dimmer: 0.85, angleDeg: 55, penumbra: 0.5, kelvin: 5200 },
    ],
    houseLevel: 0.6,
    people,
    sampleGrid: { nx: 12, nz: 8 },
  });
  assert.equal(gridRes.grid.values.length, 96);
  assert.ok(gridRes.grid.maxLux > 100);
}

// 5. PTZ 모듈레이션 커브 결정론적 검증
{
  const base = { panDeg: 10, tiltDeg: -8, focalMm35: 45 };
  const s = evaluateModulation({ enabled: true, mode: 'static', speed: 1, amount: 1 }, 2.5, base);
  assert.deepEqual(s, base);

  const sweepA = evaluateModulation({ enabled: true, mode: 'pan_sweep', speed: 1, amount: 1 }, 1.2, base);
  const sweepB = evaluateModulation({ enabled: true, mode: 'pan_sweep', speed: 1, amount: 1 }, 1.2, base);
  assert.deepEqual(sweepA, sweepB);
  assert.notEqual(sweepA.panDeg, base.panDeg);

  const zoom = evaluateModulation({ enabled: true, mode: 'slow_zoom', speed: 1, amount: 1 }, 1.5, base);
  assert.notEqual(zoom.focalMm35, base.focalMm35);

  const drift = evaluateModulation({ enabled: true, mode: 'drift', speed: 1, amount: 1 }, 2.1, base);
  assert.ok(drift.panDeg !== base.panDeg && drift.tiltDeg !== base.tiltDeg);
}

console.log('스튜디오 광학·조명 영향도·모듈레이션 테스트 통과 (' + Object.keys(SENSOR_PRESETS).length + ' sensors)');
