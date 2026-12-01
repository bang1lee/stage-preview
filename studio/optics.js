// 순수 광학·피사계 심도·조명 영향도·카메라 모듈레이션 계산 (DOM/Three.js 무의존)

export const SENSOR_PRESETS = {
  ptz_1_18: {
    key: 'ptz_1_18',
    name: '1/1.8" PTZ (방송 표준)',
    w: 7.2,
    h: 4.05,
    crop: 5.0,
    baseWideMm: 16,
  },
  broadcast_1in: {
    key: 'broadcast_1in',
    name: '1" 방송용 센서',
    w: 13.2,
    h: 7.4,
    crop: 2.727,
    baseWideMm: 24,
  },
  s35: {
    key: 's35',
    name: 'Super35 시네마',
    w: 24.89,
    h: 14.0,
    crop: 1.446,
    baseWideMm: 24,
  },
  ff: {
    key: 'ff',
    name: 'Full Frame (35mm)',
    w: 36.0,
    h: 20.25,
    crop: 1.0,
    baseWideMm: 24,
  },
};

export function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export function classifyShot(hFovDeg, subjectDistM, frameWidthM) {
  if (frameWidthM >= 16 || hFovDeg >= 65) {
    return { code: 'EWS', label: '초광각 전체 무대 (Extreme Wide)' };
  }
  if (frameWidthM >= 9) {
    return { code: 'WS', label: '와이드 풀샷 (Full Stage Wide)' };
  }
  if (frameWidthM >= 5) {
    return { code: 'MS_G', label: '그룹 미디엄 (Group Medium)' };
  }
  if (frameWidthM >= 2.4) {
    return { code: 'MS', label: '미디엄 / 바스트 (Medium / Bust)' };
  }
  if (frameWidthM >= 1.1) {
    return { code: 'CU', label: '클로즈업 (Close-Up)' };
  }
  return { code: 'TCU', label: '타이트 클로즈업 (Tight CU)' };
}

export function computeOptics({
  focalMm35 = 35,
  fStop = 2.8,
  subjectDistM = 12,
  sensorKey = 'ptz_1_18',
  aspect = 16 / 9,
} = {}) {
  const sensor = SENSOR_PRESETS[sensorKey] || SENSOR_PRESETS.ptz_1_18;
  const f35 = clamp(Number(focalMm35) || 35, 12, 300);
  const N = clamp(Number(fStop) || 2.8, 1.2, 22);
  const distM = clamp(Number(subjectDistM) || 12, 0.5, 80);
  const ar = clamp(Number(aspect) || 16 / 9, 0.5, 3);

  const actualFocalMm = f35 / sensor.crop;
  const sensorH = sensor.w / ar;
  const diagMm = Math.hypot(sensor.w, sensorH);
  const cocMm = diagMm / 1500;

  const hFovRad = 2 * Math.atan(sensor.w / (2 * actualFocalMm));
  const vFovRad = 2 * Math.atan(sensorH / (2 * actualFocalMm));
  const hFovDeg = (hFovRad * 180) / Math.PI;
  const vFovDeg = (vFovRad * 180) / Math.PI;

  const zoomRatio = f35 / (sensor.baseWideMm || 24);
  const hyperfocalMm = (actualFocalMm * actualFocalMm) / (N * cocMm) + actualFocalMm;
  const hyperfocalM = hyperfocalMm / 1000;

  const sMm = Math.max(actualFocalMm + 10, distM * 1000);
  const nearMm = (hyperfocalMm * sMm) / (hyperfocalMm + (sMm - actualFocalMm));
  const nearM = nearMm / 1000;
  const farDenom = hyperfocalMm - (sMm - actualFocalMm);
  const farM = farDenom <= 0 ? Infinity : (hyperfocalMm * sMm) / farDenom / 1000;
  const dofM = Number.isFinite(farM) ? Math.max(0, farM - nearM) : Infinity;

  const frameWidthM = 2 * distM * Math.tan(hFovRad / 2);
  const frameHeightM = 2 * distM * Math.tan(vFovRad / 2);
  const shot = classifyShot(hFovDeg, distM, frameWidthM);

  return {
    sensor,
    focalMm35: f35,
    actualFocalMm,
    fStop: N,
    subjectDistM: distM,
    aspect: ar,
    cocMm,
    hFovDeg,
    vFovDeg,
    zoomRatio,
    hyperfocalM,
    nearM,
    farM,
    dofM,
    frameWidthM,
    frameHeightM,
    shotCode: shot.code,
    shotLabel: shot.label,
  };
}

export function describeOptics(optics, stageDepthM = 3.6) {
  let perspectiveNote;
  if (optics.focalMm35 < 28) {
    perspectiveNote = '광각 화각이라 무대 공간감이 넓어지고 앞뒤 거리감이 과장됩니다.';
  } else if (optics.focalMm35 <= 60) {
    perspectiveNote = '표준 화각대로 사람의 눈과 가장 비슷한 자연스러운 원근감입니다.';
  } else {
    perspectiveNote = '망원 화각이라 계단 앞뒤 줄 간격이 압축되어 밀도 높게 보입니다.';
  }

  let dofLabel;
  let dofAdvice;
  if (!Number.isFinite(optics.dofM) || optics.dofM >= stageDepthM * 1.5) {
    dofLabel = '깊은 심도 (팬포커스)';
    dofAdvice = `선명 구간이 ${Number.isFinite(optics.dofM) ? optics.dofM.toFixed(1) + 'm' : '무한대'}로 무대 계단 전체(${stageDepthM.toFixed(1)}m)가 고르게 또렷합니다.`;
  } else if (optics.dofM >= stageDepthM * 0.75) {
    dofLabel = '적정 심도';
    dofAdvice = `심도 ${optics.dofM.toFixed(1)}m로 중심 합창 줄은 선명하며, 조리개를 조금 조이면 앞뒤 줄까지 여유가 생깁니다.`;
  } else {
    dofLabel = '얕은 심도 (배경 분리)';
    dofAdvice = `심도가 ${optics.dofM.toFixed(2)}m로 매우 얕습니다. 솔로/지휘자 포커스에 유리하며 전체 합창에는 F값을 높이세요.`;
  }

  return {
    shotLabel: optics.shotLabel,
    perspectiveNote,
    dofLabel,
    dofAdvice,
  };
}

export function kelvinToRgb(kelvin = 5600) {
  const k = clamp(Number(kelvin) || 5600, 1500, 12000) / 100;
  let r, g, b;
  if (k <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(k) - 161.1195681661;
    b = k <= 19 ? 0 : 138.5177312231 * Math.log(k - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(k - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(k - 60, -0.0755148492);
    b = 255;
  }
  return {
    r: Math.round(clamp(r, 0, 255)),
    g: Math.round(clamp(g, 0, 255)),
    b: Math.round(clamp(b, 0, 255)),
  };
}

export function kelvinToHex(kelvin = 5600) {
  const { r, g, b } = kelvinToRgb(kelvin);
  return (r << 16) | (g << 8) | b;
}

export function hexToRgb(hex) {
  if (typeof hex === 'number') {
    return { r: (hex >> 16) & 255, g: (hex >> 8) & 255, b: hex & 255 };
  }
  const clean = String(hex || '#ffffff').replace('#', '');
  const full = clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean.padEnd(6, 'f');
  const num = parseInt(full.slice(0, 6), 16);
  if (!Number.isFinite(num)) return { r: 255, g: 255, b: 255 };
  return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
}

export function fixtureColorHex(kelvin = 5600, gel = null) {
  if (!gel) return kelvinToHex(kelvin);
  const gRgb = hexToRgb(gel);
  return (gRgb.r << 16) | (gRgb.g << 8) | gRgb.b;
}

// 카메라 WB(K)와 조명 색온도(K) 차이로 인한 화면 색편향 추정
export function wbShiftRgb(camWbK = 5600, sceneK = 5600) {
  const cam = kelvinToRgb(camWbK);
  const scn = kelvinToRgb(sceneK);
  // 씬이 카메라 WB보다 낮으면(따뜻함) 오렌지 편향, 높으면(차가움) 블루 편향
  const diff = clamp((camWbK - sceneK) / 3000, -1, 1);
  if (Math.abs(diff) < 0.04) return { r: 255, g: 255, b: 255, alpha: 0, label: '중립' };
  if (diff > 0) {
    return {
      r: scn.r,
      g: Math.round((scn.g + 210) / 2),
      b: Math.min(180, scn.b),
      alpha: clamp(diff * 0.24, 0, 0.24),
      label: '따뜻함(Warm)',
    };
  }
  return {
    r: Math.min(200, cam.r),
    g: Math.round((cam.g + 225) / 2),
    b: 255,
    alpha: clamp(-diff * 0.24, 0, 0.24),
    label: '차가움(Cool)',
  };
}

function tierTopLocal(t) {
  return t <= 0 ? 0 : 0.2 + (t - 1) * 0.1;
}

function computePointIlluminance(pt, fixtures, houseLevel) {
  const houseLux = clamp(houseLevel, 0, 1.5) * 210;
  let frontLux = houseLux * 0.72;
  let backLux = houseLux * 0.28;
  let weightedK = 5000 * houseLux;
  let totalWeight = houseLux;

  for (const fx of fixtures || []) {
    if (!fx || fx.enabled === false || (fx.dimmer || 0) <= 0.001) continue;
    const [fxX, fxY, fxZ] = fx.pos || [0, 7, 5];
    const [tx, ty, tz] = fx.target || [0, 1.2, -1.2];

    const dirX = tx - fxX, dirY = ty - fxY, dirZ = tz - fxZ;
    const dirLen = Math.hypot(dirX, dirY, dirZ) || 1;
    const ux = dirX / dirLen, uy = dirY / dirLen, uz = dirZ / dirLen;

    const px = pt.x - fxX, py = pt.y - fxY, pz = pt.z - fxZ;
    const dist = Math.hypot(px, py, pz) || 0.5;
    const vx = px / dist, vy = py / dist, vz = pz / dist;

    const cosTheta = clamp(ux * vx + uy * vy + uz * vz, -1, 1);
    const thetaDeg = (Math.acos(cosTheta) * 180) / Math.PI;
    const halfCone = clamp((fx.angleDeg || 36) / 2, 4, 80);
    const innerCone = halfCone * (1 - clamp(fx.penumbra ?? 0.45, 0.05, 0.95) * 0.7);

    let coneAtten = 0;
    if (thetaDeg <= innerCone) coneAtten = 1;
    else if (thetaDeg < halfCone) {
      const u = (halfCone - thetaDeg) / Math.max(0.1, halfCone - innerCone);
      coneAtten = u * u * (3 - 2 * u);
    }
    if (coneAtten <= 0.001) continue;

    // 7m 거리에서 dimmer=1.0일 때 약 550~700 lux 스케일
    const typeGain = fx.type === 'wash' ? 1.15 : fx.type === 'cyc' ? 0.85 : 1.3;
    const distFactor = 49 / (dist * dist + 14);
    const lux = fx.dimmer * 540 * typeGain * coneAtten * distFactor;

    // 기구가 피사체보다 객석 쪽(fxZ > pt.z)에 있으면 정면 기여, 뒤쪽이면 역광 기여
    const zDelta = fxZ - pt.z;
    if (fx.type === 'back' || zDelta < -0.6) {
      backLux += lux;
    } else if (fx.type === 'cyc') {
      backLux += lux * 0.55;
      frontLux += lux * 0.15;
    } else {
      frontLux += lux;
    }

    const k = fx.kelvin || 5200;
    weightedK += k * lux;
    totalWeight += lux;
  }

  const totalLux = frontLux + backLux * 0.45;
  const effectiveKelvin = totalWeight > 1 ? Math.round(weightedK / totalWeight) : 5200;
  return { frontLux, backLux, totalLux, effectiveKelvin };
}

export function evaluateLightingImpact({
  fixtures = [],
  houseLevel = 0.7,
  people = [],
  sampleGrid = null,
} = {}) {
  const personResults = [];
  const counts = { under: 0, balanced: 0, hot: 0, backlit: 0 };
  let sumFront = 0;
  let sumBack = 0;
  let sumKelvin = 0;

  for (const p of people) {
    const baseY = p.z < 0 ? tierTopLocal(p.tier || 1) : 0;
    const faceY = baseY + ((p.height || 165) / 100) * 0.88;
    const ill = computePointIlluminance({ x: p.x || 0, y: faceY, z: p.z || 0 }, fixtures, houseLevel);
    let status = 'balanced';
    if (ill.frontLux < 110 && ill.backLux < 120) status = 'under';
    else if (ill.backLux > Math.max(180, ill.frontLux * 1.45) && ill.frontLux < 230) status = 'backlit';
    else if (ill.frontLux > 880 || ill.totalLux > 1050) status = 'hot';

    counts[status]++;
    sumFront += ill.frontLux;
    sumBack += ill.backLux;
    sumKelvin += ill.effectiveKelvin;
    personResults.push({ id: p.id, ...ill, status });
  }

  const n = people.length;
  const avgFrontLux = n ? Math.round(sumFront / n) : Math.round(houseLevel * 150);
  const avgBackLux = n ? Math.round(sumBack / n) : Math.round(houseLevel * 60);
  const avgKelvin = n ? Math.round(sumKelvin / n) : 5200;
  const keyFillRatio = avgBackLux > 0 ? +(avgFrontLux / avgBackLux).toFixed(2) : avgFrontLux > 0 ? 9.9 : 1;

  let grid = null;
  if (sampleGrid) {
    const {
      minX = -10.5,
      maxX = 10.5,
      minZ = -3.8,
      maxZ = 4.0,
      nx = 44,
      nz = 20,
      y = 1.4,
    } = sampleGrid;
    const values = new Float32Array(nx * nz);
    let maxLux = 1;
    for (let iz = 0; iz < nz; iz++) {
      const z = minZ + ((maxZ - minZ) * iz) / Math.max(1, nz - 1);
      for (let ix = 0; ix < nx; ix++) {
        const x = minX + ((maxX - minX) * ix) / Math.max(1, nx - 1);
        const ill = computePointIlluminance({ x, y, z }, fixtures, houseLevel);
        const val = ill.frontLux + ill.backLux * 0.35;
        values[iz * nx + ix] = val;
        if (val > maxLux) maxLux = val;
      }
    }
    grid = { nx, nz, minX, maxX, minZ, maxZ, values, maxLux };
  }

  return {
    people: personResults,
    counts,
    avgFrontLux,
    avgBackLux,
    avgKelvin,
    keyFillRatio,
    grid,
  };
}

export function evaluateModulation(mod, tSec, basePose = {}) {
  const basePan = Number(basePose.panDeg) || 0;
  const baseTilt = Number(basePose.tiltDeg) || -6;
  const baseFocal = Number(basePose.focalMm35) || 35;

  if (!mod || !mod.enabled || !mod.mode || mod.mode === 'static') {
    return { panDeg: basePan, tiltDeg: baseTilt, focalMm35: baseFocal };
  }

  const speed = clamp(Number(mod.speed) || 0.35, 0.05, 3);
  const amount = clamp(Number(mod.amount) || 1, 0, 2);
  const t = Number(tSec) || 0;

  if (mod.mode === 'pan_sweep') {
    return {
      panDeg: clamp(basePan + Math.sin(t * speed * 1.1) * 16 * amount, -165, 165),
      tiltDeg: baseTilt,
      focalMm35: baseFocal,
    };
  }
  if (mod.mode === 'slow_zoom') {
    const zoomSpan = 1 + 0.36 * amount * Math.sin(t * speed * 0.9);
    return {
      panDeg: basePan,
      tiltDeg: baseTilt,
      focalMm35: clamp(baseFocal * zoomSpan, 16, 220),
    };
  }
  if (mod.mode === 'drift') {
    return {
      panDeg: clamp(basePan + Math.sin(t * speed * 0.85) * 9 * amount, -165, 165),
      tiltDeg: clamp(baseTilt + Math.cos(t * speed * 0.62) * 3.5 * amount, -45, 45),
      focalMm35: clamp(baseFocal * (1 + 0.14 * amount * Math.sin(t * speed * 0.48)), 16, 220),
    };
  }
  if (mod.mode === 'cue_pingpong') {
    // 0 -> 1 -> 0 smoothstep 왕복 (A <-> B)
    const phase = (t * speed * 0.35) % 2;
    const raw = phase <= 1 ? phase : 2 - phase;
    const u = raw * raw * (3 - 2 * raw);
    const targetB = mod.cueB || {
      panDeg: clamp(basePan + (basePan >= 0 ? -18 : 18) * amount, -165, 165),
      tiltDeg: clamp(baseTilt + 2 * amount, -45, 45),
      focalMm35: clamp(baseFocal * (1 + 0.45 * amount), 16, 220),
    };
    return {
      panDeg: basePan + (targetB.panDeg - basePan) * u,
      tiltDeg: baseTilt + (targetB.tiltDeg - baseTilt) * u,
      focalMm35: baseFocal + (targetB.focalMm35 - baseFocal) * u,
    };
  }

  return { panDeg: basePan, tiltDeg: baseTilt, focalMm35: baseFocal };
}
