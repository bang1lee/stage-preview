// 순수 Web Gamepad API · PlayStation(DualSense/DualShock) PTZ 매핑 엔진 (DOM/Three.js 무의존)
import { clamp } from './optics.js';

export const SPEED_PRESETS = {
  fine: { key: 'fine', label: '정밀 0.45x', mult: 0.45 },
  normal: { key: 'normal', label: '표준 1.0x', mult: 1.0 },
  fast: { key: 'fast', label: '고속 1.85x', mult: 1.85 },
};

export const SPEED_ORDER = ['fine', 'normal', 'fast'];

export const PS_BUTTONS = {
  CROSS: 0,
  CIRCLE: 1,
  SQUARE: 2,
  TRIANGLE: 3,
  L1: 4,
  R1: 5,
  L2: 6,
  R2: 7,
  SHARE: 8,
  OPTIONS: 9,
  L3: 10,
  R3: 11,
  DPAD_UP: 12,
  DPAD_DOWN: 13,
  DPAD_LEFT: 14,
  DPAD_RIGHT: 15,
};

const BUTTON_ACTION_MAP = {
  [PS_BUTTONS.CROSS]: 'pgm_cut',
  [PS_BUTTONS.CIRCLE]: 'pgm_mix',
  [PS_BUTTONS.SQUARE]: 'toggle_motion_rec',
  [PS_BUTTONS.TRIANGLE]: 'mark_moment',
  [PS_BUTTONS.L1]: 'prev_cam',
  [PS_BUTTONS.R1]: 'next_cam',
  [PS_BUTTONS.SHARE]: 'cycle_run_mode',
  [PS_BUTTONS.OPTIONS]: 'toggle_play',
  [PS_BUTTONS.L3]: 'reset_cam_pose',
  [PS_BUTTONS.R3]: 'overwrite_or_focus',
  [PS_BUTTONS.DPAD_UP]: 'speed_up',
  [PS_BUTTONS.DPAD_DOWN]: 'speed_down',
  [PS_BUTTONS.DPAD_LEFT]: 'prev_moment',
  [PS_BUTTONS.DPAD_RIGHT]: 'next_moment',
};

export function defaultGamepadSettings() {
  return {
    enabled: true,
    deadzone: 0.14,
    curve: 1.85,
    speedPreset: 'normal',
    invertY: false,
    zoomCompensate: true,
    panMaxDegPerSec: 68,
    tiltMaxDegPerSec: 36,
    zoomMaxFactorPerSec: 0.78,
  };
}

export function normalizeGamepadSettings(raw) {
  const def = defaultGamepadSettings();
  if (!raw || typeof raw !== 'object') return def;
  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : def.enabled,
    deadzone: clamp(Number(raw.deadzone ?? def.deadzone), 0.02, 0.45),
    curve: clamp(Number(raw.curve ?? def.curve), 1.0, 3.2),
    speedPreset: SPEED_PRESETS[raw.speedPreset] ? raw.speedPreset : def.speedPreset,
    invertY: Boolean(raw.invertY),
    zoomCompensate: typeof raw.zoomCompensate === 'boolean' ? raw.zoomCompensate : def.zoomCompensate,
    panMaxDegPerSec: clamp(Number(raw.panMaxDegPerSec ?? def.panMaxDegPerSec), 15, 160),
    tiltMaxDegPerSec: clamp(Number(raw.tiltMaxDegPerSec ?? def.tiltMaxDegPerSec), 10, 90),
    zoomMaxFactorPerSec: clamp(Number(raw.zoomMaxFactorPerSec ?? def.zoomMaxFactorPerSec), 0.2, 2.0),
  };
}

export function applyDeadzoneCurve(raw, deadzone = 0.14, curve = 1.85) {
  const v = Number(raw);
  if (!Number.isFinite(v)) return 0;
  const dz = clamp(Number(deadzone) || 0, 0, 0.6);
  const abs = Math.abs(v);
  if (abs <= dz) return 0;
  const norm = clamp((abs - dz) / Math.max(0.001, 1 - dz), 0, 1);
  const exp = clamp(Number(curve) || 1, 1, 4);
  return Math.sign(v) * Math.pow(norm, exp);
}

export function computePtzDelta(axes = {}, options = {}) {
  const {
    focalMm35 = 35,
    dt = 0.016,
    settings = defaultGamepadSettings(),
  } = options;
  const safeDt = clamp(Number(dt) || 0, 0, 0.2);
  const cfg = settings && typeof settings === 'object' ? settings : defaultGamepadSettings();

  const lx = clamp(Number(axes?.lx) || 0, -1, 1);
  const ly = clamp(Number(axes?.ly) || 0, -1, 1);
  const rx = clamp(Number(axes?.rx) || 0, -1, 1);
  const ry = clamp(Number(axes?.ry) || 0, -1, 1);
  const l2 = clamp(Number(axes?.l2) || 0, 0, 1);
  const r2 = clamp(Number(axes?.r2) || 0, 0, 1);

  const curFocal = clamp(Number(focalMm35) || 35, 16, 220);
  const speedMult = SPEED_PRESETS[cfg.speedPreset]?.mult ?? 1.0;
  const zoomScale = cfg.zoomCompensate !== false
    ? clamp(35 / Math.max(16, curFocal), 0.2, 1.35)
    : 1.0;

  const panInput = clamp(lx + rx * 0.35, -1, 1);
  const dPanDeg = panInput * (cfg.panMaxDegPerSec ?? 68) * speedMult * zoomScale * safeDt;

  const tiltSign = cfg.invertY ? 1 : -1;
  const dTiltDeg = ly * tiltSign * (cfg.tiltMaxDegPerSec ?? 36) * speedMult * zoomScale * safeDt;

  const zoomInput = clamp((r2 - l2) + (-ry), -1, 1);
  const nextFocalMm35 = clamp(
    curFocal * Math.exp(zoomInput * (cfg.zoomMaxFactorPerSec ?? 0.78) * speedMult * safeDt),
    16,
    220,
  );

  const stickMagnitude = Math.max(Math.abs(panInput), Math.abs(ly), Math.abs(zoomInput));
  const active = stickMagnitude > 0.001 && safeDt > 0;

  return {
    dPanDeg,
    dTiltDeg,
    nextFocalMm35,
    dFocalMm35: nextFocalMm35 - curFocal,
    active,
    stickMagnitude,
    zoomScale,
  };
}

export function extractButtonEdges(buttons = [], prevMask = 0) {
  const pressedIndices = [];
  const actions = [];
  let nextMask = 0;

  for (let i = 0; i <= 15; i++) {
    // 6(L2), 7(R2)는 아날로그 줌 트리거 전용이므로 디지털 버튼 엣지에서 제외
    if (i === PS_BUTTONS.L2 || i === PS_BUTTONS.R2) continue;
    const b = buttons?.[i];
    const isPressed = Boolean(b && (b.pressed || Number(b.value) > 0.55));
    if (isPressed) {
      const bit = 1 << i;
      nextMask |= bit;
      if ((prevMask & bit) === 0) {
        pressedIndices.push(i);
        const action = BUTTON_ACTION_MAP[i];
        if (action) actions.push(action);
      }
    }
  }

  return { pressedIndices, actions, nextMask };
}

export function detectControllerLabel(idStr = '') {
  const raw = String(idStr || '').trim();
  const lower = raw.toLowerCase();
  if (!raw) return '게임패드';
  if (/dualsense|0ce6/.test(lower)) return 'PS5 DualSense';
  if (/dualshock|09cc|05c4/.test(lower)) return 'PS4 DualShock 4';
  if (/wireless controller/.test(lower) && !/xbox|microsoft|045e/.test(lower)) return 'PS4 DualShock 4';
  if (/054c/.test(lower)) return 'PlayStation 컨트롤러';
  return raw.replace(/\s*\([^)]*\)\s*/g, ' ').trim().slice(0, 28) || '게임패드';
}

function isPlayStationId(idStr = '') {
  const s = String(idStr || '').toLowerCase();
  if (/dualsense|dualshock|054c|0ce6|09cc|05c4|sony|playstation/.test(s)) return true;
  if (/wireless controller/.test(s) && !/xbox|microsoft|045e|8bitdo|switch|pro controller/.test(s)) return true;
  return false;
}

export function readActiveGamepad(nav = globalThis.navigator) {
  const empty = {
    connected: false,
    index: -1,
    id: '',
    label: '',
    axes: [0, 0, 0, 0],
    buttons: [],
    l2: 0,
    r2: 0,
  };
  if (!nav || typeof nav.getGamepads !== 'function') return empty;
  let pads = [];
  try {
    pads = nav.getGamepads() || [];
  } catch (e) {
    return empty;
  }

  let chosen = null;
  for (let i = 0; i < pads.length; i++) {
    const p = pads[i];
    if (!p || !p.connected) continue;
    if (!chosen || (isPlayStationId(p.id) && !isPlayStationId(chosen.id))) {
      chosen = p;
    }
  }
  if (!chosen) return empty;

  const ax = chosen.axes || [];
  const btns = chosen.buttons || [];
  const l2Btn = btns[PS_BUTTONS.L2];
  const r2Btn = btns[PS_BUTTONS.R2];

  return {
    connected: true,
    index: typeof chosen.index === 'number' ? chosen.index : 0,
    id: String(chosen.id || ''),
    label: detectControllerLabel(chosen.id),
    axes: [
      Number(ax[0]) || 0,
      Number(ax[1]) || 0,
      Number(ax[2]) || 0,
      Number(ax[3]) || 0,
    ],
    buttons: btns,
    l2: clamp(Number(l2Btn?.value ?? (l2Btn?.pressed ? 1 : 0)) || 0, 0, 1),
    r2: clamp(Number(r2Btn?.value ?? (r2Btn?.pressed ? 1 : 0)) || 0, 0, 1),
  };
}
