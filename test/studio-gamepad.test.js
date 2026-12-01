import assert from 'node:assert/strict';
import {
  SPEED_PRESETS,
  SPEED_ORDER,
  PS_BUTTONS,
  defaultGamepadSettings,
  applyDeadzoneCurve,
  computePtzDelta,
  extractButtonEdges,
  detectControllerLabel,
  readActiveGamepad,
} from '../studio/gamepad-ptz.js';

// 1. 데드존 및 지수 응답 커브 검증
{
  assert.equal(applyDeadzoneCurve(0.1, 0.14, 1.85), 0);
  assert.equal(applyDeadzoneCurve(-0.14, 0.14, 1.85), 0);
  const small = applyDeadzoneCurve(0.3, 0.14, 1.85);
  const full = applyDeadzoneCurve(1.0, 0.14, 1.85);
  assert.ok(small > 0 && small < 0.15, `expected gentle start, got ${small}`);
  assert.equal(full, 1);
  assert.equal(applyDeadzoneCurve(-1.0, 0.14, 1.85), -1);
}

// 2. 줌 연동 감속, Y축 반전, R2/L2 줌인·아웃 검증
{
  const wide = computePtzDelta({ lx: 1, ly: -1, r2: 1 }, { focalMm35: 35, dt: 0.1 });
  const tele = computePtzDelta({ lx: 1, ly: -1, r2: 1 }, { focalMm35: 140, dt: 0.1 });
  assert.ok(wide.active);
  assert.ok(wide.dPanDeg > tele.dPanDeg * 2.5, '망원 줌일수록 팬 속도가 자동 감속되어야 함');
  assert.ok(wide.dTiltDeg > 0, '스틱 위(-ly) 입력 시 기본 틸트는 위로(+) 증가');
  assert.ok(wide.nextFocalMm35 > 35, 'R2 트리거 입력 시 줌 인');

  const invSettings = { ...defaultGamepadSettings(), invertY: true };
  const inv = computePtzDelta({ ly: -1 }, { focalMm35: 35, dt: 0.1, settings: invSettings });
  assert.ok(inv.dTiltDeg < 0, 'Y축 반전 시 -ly가 아래(-) 틸트');

  const zoomOut = computePtzDelta({ l2: 1 }, { focalMm35: 70, dt: 0.2 });
  assert.ok(zoomOut.nextFocalMm35 < 70, 'L2 트리거 입력 시 줌 아웃');
  assert.equal(SPEED_ORDER.length, 3);
  assert.ok(SPEED_PRESETS.fast.mult > SPEED_PRESETS.normal.mult);
}

// 3. 버튼 상승 엣지(rising edge) 및 L2/R2 디지털 제외 검증
{
  const mkBtns = (activeIdxList) =>
    Array.from({ length: 16 }, (_, i) => ({
      pressed: activeIdxList.includes(i),
      value: activeIdxList.includes(i) ? 1 : 0,
    }));

  const frame1 = extractButtonEdges(mkBtns([PS_BUTTONS.TRIANGLE, PS_BUTTONS.L2, PS_BUTTONS.R1]), 0);
  assert.deepEqual(frame1.actions, ['mark_moment', 'next_cam']);
  assert.equal(frame1.pressedIndices.includes(PS_BUTTONS.L2), false);

  // 같은 버튼을 계속 누르고 있으면 재발화하지 않아야 함
  const frame2 = extractButtonEdges(mkBtns([PS_BUTTONS.TRIANGLE, PS_BUTTONS.R1]), frame1.nextMask);
  assert.deepEqual(frame2.actions, []);

  // 새 버튼(CROSS, SQUARE) 누르면 해당 액션만 발생
  const frame3 = extractButtonEdges(mkBtns([PS_BUTTONS.CROSS, PS_BUTTONS.SQUARE]), frame2.nextMask);
  assert.deepEqual(frame3.actions, ['pgm_cut', 'toggle_motion_rec']);
}

// 4. DualSense / DualShock 식별 및 다중 패드 우선순위 검증
{
  assert.equal(detectControllerLabel('DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)'), 'PS5 DualSense');
  assert.equal(detectControllerLabel('Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)'), 'PS4 DualShock 4');

  const mockNav = {
    getGamepads: () => [
      { connected: true, index: 0, id: 'Xbox Wireless Controller', axes: [0, 0, 0, 0], buttons: [] },
      {
        connected: true,
        index: 1,
        id: 'DualSense Wireless Controller (Vendor: 054c Product: 0ce6)',
        axes: [0.5, -0.25, 0, 0],
        buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: false, value: i === 7 ? 0.65 : 0 })),
      },
    ],
  };
  const gp = readActiveGamepad(mockNav);
  assert.equal(gp.connected, true);
  assert.equal(gp.index, 1);
  assert.equal(gp.label, 'PS5 DualSense');
  assert.equal(gp.r2, 0.65);
  assert.equal(gp.axes[0], 0.5);
}

console.log('PS 조이스틱 PTZ 입력 엔진 테스트 통과');
