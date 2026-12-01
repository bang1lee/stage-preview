// 순수 오디오 큐시트 파서 · 타임라인 계산 · 데모 원음 WAV 생성기 (Three.js/DOM 무의존)
import { clamp } from './optics.js';

export const DEMO_TRACK_DURATION_SEC = 48;

function round1(v) {
  return Math.round(v * 10) / 10;
}

function round2(v) {
  return Math.round(v * 100) / 100;
}

export function normalizePose(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const pan = Number(raw.panDeg);
  const tilt = Number(raw.tiltDeg);
  const focal = Number(raw.focalMm35);
  if (!Number.isFinite(pan) || !Number.isFinite(tilt) || !Number.isFinite(focal)) {
    return null;
  }
  const out = {
    panDeg: round1(clamp(pan, -165, 165)),
    tiltDeg: round1(clamp(tilt, -45, 45)),
    focalMm35: round1(clamp(focal, 16, 220)),
  };
  const fStop = Number(raw.fStop);
  if (Number.isFinite(fStop) && fStop > 0) {
    out.fStop = round1(clamp(fStop, 1.4, 16));
  }
  return out;
}

export function normalizeMotionKeyframes(rawList) {
  if (!Array.isArray(rawList) || rawList.length < 2) return null;
  const cleaned = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const dt = Number(item.dt);
    const pose = normalizePose(item);
    if (!Number.isFinite(dt) || dt < 0 || !pose) continue;
    cleaned.push({ dt: round2(dt), ...pose });
  }
  if (cleaned.length < 2) return null;
  cleaned.sort((a, b) => a.dt - b.dt);
  return cleaned.slice(0, 240);
}

export function compressMotionSamples(
  samples = [],
  { minDt = 0.08, maxGapSec = 0.45, panEps = 0.25, tiltEps = 0.15, focalEps = 0.4 } = {},
) {
  if (!Array.isArray(samples) || samples.length < 2) return null;
  const valid = [];
  for (const item of samples) {
    if (!item || typeof item !== 'object') continue;
    const dt = Number(item.dt);
    const pose = normalizePose(item);
    if (!Number.isFinite(dt) || dt < 0 || !pose) continue;
    valid.push({ dt: round2(dt), ...pose });
  }
  if (valid.length < 2) return null;
  valid.sort((a, b) => a.dt - b.dt);

  const out = [valid[0]];
  let last = valid[0];
  for (let i = 1; i < valid.length - 1; i++) {
    const s = valid[i];
    const dTime = s.dt - last.dt;
    if (dTime < minDt) continue;
    const changed =
      Math.abs(s.panDeg - last.panDeg) >= panEps
      || Math.abs(s.tiltDeg - last.tiltDeg) >= tiltEps
      || Math.abs(s.focalMm35 - last.focalMm35) >= focalEps
      || dTime >= maxGapSec;
    if (changed) {
      out.push(s);
      last = s;
    }
  }
  const tail = valid[valid.length - 1];
  if (out[out.length - 1] !== tail) out.push(tail);
  if (out.length > 240) {
    const step = (out.length - 1) / 239;
    const capped = [];
    for (let k = 0; k < 239; k++) capped.push(out[Math.round(k * step)]);
    capped.push(out[out.length - 1]);
    return normalizeMotionKeyframes(capped);
  }
  return normalizeMotionKeyframes(out);
}

function parsePoseToken(tok) {
  const s = String(tok || '').trim();
  if (!s || !/pan\s*:/i.test(s) || !/mm\s*:/i.test(s)) return null;
  const mPan = s.match(/pan\s*:\s*([+-]?\d+(?:\.\d+)?)/i);
  const mTilt = s.match(/tilt\s*:\s*([+-]?\d+(?:\.\d+)?)/i);
  const mMm = s.match(/mm\s*:\s*(\d+(?:\.\d+)?)/i);
  const mF = s.match(/f\s*:\s*(\d+(?:\.\d+)?)/i);
  if (!mPan || !mMm) return null;
  return normalizePose({
    panDeg: Number(mPan[1]),
    tiltDeg: mTilt ? Number(mTilt[1]) : -6,
    focalMm35: Number(mMm[1]),
    fStop: mF ? Number(mF[1]) : undefined,
  });
}

function serializePoseToken(pose) {
  const p = normalizePose(pose);
  if (!p) return '';
  return `pan:${p.panDeg};tilt:${p.tiltDeg};mm:${p.focalMm35}${p.fStop ? `;f:${p.fStop}` : ''}`;
}

const CAM_ALIASES = new Map([
  ['1', 'cam1'], ['cam1', 'cam1'], ['cam 1', 'cam1'], ['c1', 'cam1'], ['메인', 'cam1'], ['정면', 'cam1'], ['와이드', 'cam1'],
  ['2', 'cam2'], ['cam2', 'cam2'], ['cam 2', 'cam2'], ['c2', 'cam2'], ['좌', 'cam2'], ['좌측', 'cam2'], ['왼쪽', 'cam2'],
  ['3', 'cam3'], ['cam3', 'cam3'], ['cam 3', 'cam3'], ['c3', 'cam3'], ['우', 'cam3'], ['우측', 'cam3'], ['오른쪽', 'cam3'],
]);

const SHOT_ALIASES = new Map([
  ['wide', 'wide'], ['ews', 'wide'], ['ws', 'wide'], ['풀샷', 'wide'], ['와이드', 'wide'], ['전체', 'wide'],
  ['medium', 'medium'], ['ms', 'medium'], ['미디엄', 'medium'], ['합창', 'medium'], ['합창미디엄', 'medium'],
  ['bust', 'bust'], ['바스트', 'bust'], ['센터바스트', 'bust'],
  ['piano', 'piano'], ['피아노', 'piano'], ['반주', 'piano'],
  ['conductor', 'conductor'], ['지휘', 'conductor'], ['지휘자', 'conductor'],
  ['closeup', 'closeup'], ['cu', 'closeup'], ['tcu', 'closeup'], ['클로즈업', 'closeup'], ['솔로', 'closeup'], ['독창', 'closeup'],
]);

const LIGHTING_ALIASES = new Map([
  ['rehearsal', 'rehearsal'], ['기본', 'rehearsal'], ['리허설', 'rehearsal'], ['기본리허설', 'rehearsal'],
  ['broadcast', 'broadcast'], ['방송', 'broadcast'], ['표준', 'broadcast'], ['중계', 'broadcast'], ['방송중계표준', 'broadcast'],
  ['concert_warm', 'concert_warm'], ['warm', 'concert_warm'], ['음악회', 'concert_warm'], ['따뜻', 'concert_warm'], ['따뜻한음악회', 'concert_warm'],
  ['solo_focus', 'solo_focus'], ['solo', 'solo_focus'], ['스팟', 'solo_focus'], ['핀스팟', 'solo_focus'], ['솔로포커스스팟', 'solo_focus'],
  ['dramatic', 'dramatic'], ['콘서트', 'dramatic'], ['드라마틱', 'dramatic'], ['드라마틱콘서트', 'dramatic'],
]);

const TRANSITION_ALIASES = new Map([
  ['cut', 'cut'], ['컷', 'cut'], ['즉시', 'cut'],
  ['mix', 'mix'], ['fade', 'mix'], ['dissolve', 'mix'], ['디졸브', 'mix'], ['페이드', 'mix'], ['믹스', 'mix'],
]);

function normToken(s) {
  return String(s || '').trim().toLowerCase().replace(/\s+/g, '');
}

export function resolveCamId(token) {
  const raw = String(token || '').trim().toLowerCase();
  if (CAM_ALIASES.has(raw)) return CAM_ALIASES.get(raw);
  const compact = normToken(token);
  return CAM_ALIASES.get(compact) || null;
}

export function resolveShotId(token) {
  const compact = normToken(token);
  return SHOT_ALIASES.get(compact) || null;
}

export function resolveLightingPreset(token) {
  const raw = String(token || '').trim().toLowerCase();
  if (LIGHTING_ALIASES.has(raw)) return LIGHTING_ALIASES.get(raw);
  const compact = normToken(token);
  return LIGHTING_ALIASES.get(compact) || null;
}

export function resolveTransition(token) {
  const compact = normToken(token);
  return TRANSITION_ALIASES.get(compact) || null;
}

export function parseTimecode(input) {
  if (typeof input === 'number') {
    return Number.isFinite(input) && input >= 0 ? Math.round(input * 100) / 100 : null;
  }
  const s = String(input || '').trim();
  if (!s) return null;
  if (/^\d+(?:\.\d+)?$/.test(s)) {
    const n = Number(s);
    return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
  }
  const parts = s.split(':');
  if (parts.length < 2 || parts.length > 3) return null;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isFinite(n) || n < 0)) return null;
  if (parts.length === 2) {
    const [m, sec] = nums;
    if (sec >= 60) return null;
    return Math.round((m * 60 + sec) * 100) / 100;
  }
  const [h, m, sec] = nums;
  if (m >= 60 || sec >= 60) return null;
  return Math.round((h * 3600 + m * 60 + sec) * 100) / 100;
}

export function formatTimecode(sec, { showTenths = true } = {}) {
  const safe = Math.max(0, Number(sec) || 0);
  if (showTenths) {
    const totalTenths = Math.round(safe * 10);
    const tenths = totalTenths % 10;
    const totalSec = Math.floor(totalTenths / 10);
    const s = totalSec % 60;
    const m = Math.floor(totalSec / 60);
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${tenths}`;
  }
  const totalSec = Math.round(safe);
  const s = totalSec % 60;
  const m = Math.floor(totalSec / 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function normalizeCue(raw, idx = 0) {
  const parsedTime = parseTimecode(raw?.timeSec ?? raw?.time ?? 0);
  const timeSec = parsedTime === null ? 0 : parsedTime;
  const camId = resolveCamId(raw?.camId ?? raw?.cam) || 'cam1';
  const shotId = resolveShotId(raw?.shotId ?? raw?.shot) || '';
  const lightingPreset = resolveLightingPreset(raw?.lightingPreset ?? raw?.lighting) || '';
  const transition = resolveTransition(raw?.transition) || 'cut';
  const label = String(raw?.label || '').trim().slice(0, 48) || `${camId.toUpperCase()} 큐`;
  const note = String(raw?.note || '').trim().slice(0, 80);
  const id = String(raw?.id || `cue_${idx + 1}_${Math.round(timeSec * 10)}`);
  return { id, timeSec, label, camId, shotId, lightingPreset, transition, note };
}

export function sortCues(cues = []) {
  return [...cues]
    .map((c, idx) => normalizeCue(c, idx))
    .sort((a, b) => a.timeSec - b.timeSec || a.id.localeCompare(b.id));
}

export function defaultDemoCueSheet() {
  return sortCues([
    { id: 'demo_1', timeSec: 0, camId: 'cam1', shotId: 'wide', lightingPreset: 'concert_warm', transition: 'cut', label: '전주 · 무대 전체 오픈', note: '따뜻한 3200K 와이드' },
    { id: 'demo_2', timeSec: 7.5, camId: 'cam2', shotId: 'piano', lightingPreset: 'concert_warm', transition: 'mix', label: '피아노 도입 반주', note: '디졸브 전환' },
    { id: 'demo_3', timeSec: 14.0, camId: 'cam1', shotId: 'medium', lightingPreset: 'broadcast', transition: 'cut', label: '1절 합창 미디엄', note: '5600K 표준 중계' },
    { id: 'demo_4', timeSec: 21.5, camId: 'cam3', shotId: 'closeup', lightingPreset: 'solo_focus', transition: 'mix', label: '솔로 파트 핀스팟', note: '암전 후 중앙 집중' },
    { id: 'demo_5', timeSec: 29.0, camId: 'cam2', shotId: 'conductor', lightingPreset: 'broadcast', transition: 'cut', label: '지휘자 큐 · 전환', note: '지휘자 사인 포착' },
    { id: 'demo_6', timeSec: 35.5, camId: 'cam1', shotId: 'bust', lightingPreset: 'dramatic', transition: 'mix', label: '클라이맥스 크로스 조명', note: '시안·앰버 빔 강조' },
    { id: 'demo_7', timeSec: 42.0, camId: 'cam1', shotId: 'wide', lightingPreset: 'concert_warm', transition: 'mix', label: '엔딩 풀샷 여운', note: '마무리 전체 샷' },
  ]);
}

// ---------- 음악 기점 마커 ----------

export function normalizeMarker(raw, idx = 0) {
  const parsedTime = parseTimecode(raw?.timeSec ?? raw?.time ?? 0);
  const timeSec = parsedTime === null ? 0 : parsedTime;
  const label = String(raw?.label || '').trim().slice(0, 48) || `기점 ${idx + 1}`;
  const id = String(raw?.id || `mk_${idx + 1}_${Math.round(timeSec * 100)}`);
  return { id, timeSec, label };
}

export function sortMarkers(markers = []) {
  return [...markers]
    .map((m, idx) => normalizeMarker(m, idx))
    .sort((a, b) => a.timeSec - b.timeSec || a.id.localeCompare(b.id));
}

export function defaultDemoMarkers() {
  return sortMarkers([
    { id: 'mk_demo_1', timeSec: 0, label: '전주 오픈' },
    { id: 'mk_demo_2', timeSec: 7.5, label: '피아노 도입' },
    { id: 'mk_demo_3', timeSec: 14.0, label: '1절 합창' },
    { id: 'mk_demo_4', timeSec: 21.5, label: '솔로 파트' },
    { id: 'mk_demo_5', timeSec: 29.0, label: '지휘자 전환' },
    { id: 'mk_demo_6', timeSec: 35.5, label: '클라이맥스' },
    { id: 'mk_demo_7', timeSec: 42.0, label: '엔딩 여운' },
  ]);
}

export function findNearestMarker(markers = [], timeSec = 0, toleranceSec = 0.4) {
  const t = Number(timeSec);
  if (!Number.isFinite(t) || !Array.isArray(markers) || !markers.length) return null;
  let best = null;
  let bestDist = Infinity;
  for (const m of markers) {
    const d = Math.abs((Number(m?.timeSec) || 0) - t);
    if (d <= toleranceSec && d < bestDist) {
      bestDist = d;
      best = m;
    }
  }
  return best;
}

// ---------- 카메라 큐시트 (독립 트랙) ----------

export function normalizeCameraCue(raw, idx = 0) {
  const parsedTime = parseTimecode(raw?.timeSec ?? raw?.time ?? 0);
  const timeSec = parsedTime === null ? 0 : parsedTime;
  const camId = resolveCamId(raw?.camId ?? raw?.cam) || 'cam1';
  const shotId = resolveShotId(raw?.shotId ?? raw?.shot) || '';
  const transition = resolveTransition(raw?.transition) || 'cut';
  const label = String(raw?.label || '').trim().slice(0, 48) || `${camId.toUpperCase()} 컷`;
  const markerId = raw?.markerId ? String(raw.markerId).slice(0, 64) : null;
  const note = String(raw?.note || '').trim().slice(0, 80);
  const id = String(raw?.id || `camcue_${idx + 1}_${Math.round(timeSec * 100)}`);
  const pose = normalizePose(raw?.pose);
  const rawMove = Number(raw?.moveSec);
  const moveSec = Number.isFinite(rawMove) && rawMove > 0 ? round1(clamp(rawMove, 0, 12)) : 0;
  const motionKeyframes = normalizeMotionKeyframes(raw?.motionKeyframes);
  return { id, timeSec, camId, shotId, transition, label, markerId, note, pose, moveSec, motionKeyframes };
}

export function sortCameraCues(cues = []) {
  return [...cues]
    .map((c, idx) => normalizeCameraCue(c, idx))
    .sort((a, b) => a.timeSec - b.timeSec || a.id.localeCompare(b.id));
}

export function defaultDemoCameraCues() {
  return sortCameraCues([
    { id: 'cc_demo_1', markerId: 'mk_demo_1', timeSec: 0, camId: 'cam1', shotId: 'wide', transition: 'cut', label: '전주 · 무대 전체 오픈', note: '메인 와이드 시작' },
    { id: 'cc_demo_2', markerId: 'mk_demo_2', timeSec: 7.5, camId: 'cam2', shotId: 'piano', transition: 'mix', label: '피아노 도입 반주', note: '디졸브 전환' },
    { id: 'cc_demo_3', markerId: 'mk_demo_3', timeSec: 14.0, camId: 'cam1', shotId: 'medium', transition: 'cut', label: '1절 합창 미디엄', note: '합창 전체 밸런스' },
    { id: 'cc_demo_4', markerId: 'mk_demo_4', timeSec: 21.5, camId: 'cam3', shotId: 'closeup', transition: 'mix', label: '솔로 파트 클로즈업', note: '인물 집중' },
    { id: 'cc_demo_5', markerId: 'mk_demo_5', timeSec: 29.0, camId: 'cam2', shotId: 'conductor', transition: 'cut', label: '지휘자 큐 · 전환', note: '지휘 사인 포착' },
    { id: 'cc_demo_6', markerId: 'mk_demo_6', timeSec: 35.5, camId: 'cam1', shotId: 'bust', transition: 'mix', label: '클라이맥스 바스트', note: '센터 강조' },
    { id: 'cc_demo_7', markerId: 'mk_demo_7', timeSec: 42.0, camId: 'cam1', shotId: 'wide', transition: 'mix', label: '엔딩 풀샷 여운', note: '마무리 전체 샷' },
  ]);
}

export function upsertCameraCueAtTime(cameraCues = [], entry, { toleranceSec = 0.25 } = {}) {
  const list = sortCameraCues(cameraCues);
  const cand = normalizeCameraCue(entry, list.length);
  const idx = list.findIndex((c) => (
    (cand.markerId && c.markerId === cand.markerId)
    || Math.abs(c.timeSec - cand.timeSec) <= toleranceSec
  ));
  if (idx >= 0) {
    cand.id = entry?.id ? String(entry.id) : list[idx].id;
    list[idx] = cand;
  } else {
    list.push(cand);
  }
  return sortCameraCues(list);
}

// ---------- 조명 큐시트 (독립 트랙) ----------

export function normalizeLightingCue(raw, idx = 0) {
  const parsedTime = parseTimecode(raw?.timeSec ?? raw?.time ?? 0);
  const timeSec = parsedTime === null ? 0 : parsedTime;
  const lightingPreset = resolveLightingPreset(raw?.lightingPreset ?? raw?.lighting ?? raw?.presetId) || 'rehearsal';
  const rawHouse = raw?.houseLevel;
  const rawHaze = raw?.haze;
  const houseLevel = rawHouse !== null && rawHouse !== undefined && rawHouse !== '' && Number.isFinite(Number(rawHouse))
    ? Math.max(0, Math.min(1.4, Number(rawHouse)))
    : null;
  const haze = rawHaze !== null && rawHaze !== undefined && rawHaze !== '' && Number.isFinite(Number(rawHaze))
    ? Math.max(0, Math.min(1, Number(rawHaze)))
    : null;
  const label = String(raw?.label || '').trim().slice(0, 48) || `조명 · ${lightingPreset}`;
  const markerId = raw?.markerId ? String(raw.markerId).slice(0, 64) : null;
  const note = String(raw?.note || '').trim().slice(0, 80);
  const id = String(raw?.id || `lightcue_${idx + 1}_${Math.round(timeSec * 100)}`);
  return { id, timeSec, lightingPreset, houseLevel, haze, label, markerId, note };
}

export function sortLightingCues(cues = []) {
  return [...cues]
    .map((c, idx) => normalizeLightingCue(c, idx))
    .sort((a, b) => a.timeSec - b.timeSec || a.id.localeCompare(b.id));
}

export function defaultDemoLightingCues() {
  return sortLightingCues([
    { id: 'lc_demo_1', markerId: 'mk_demo_1', timeSec: 0, lightingPreset: 'concert_warm', label: '전주 · 따뜻한 3200K 오픈', note: '기본 음악회 톤' },
    { id: 'lc_demo_2', markerId: 'mk_demo_3', timeSec: 14.0, lightingPreset: 'broadcast', label: '1절 합창 · 5600K 표준 중계', note: '밝기 균형 확보' },
    { id: 'lc_demo_3', markerId: 'mk_demo_4', timeSec: 21.5, lightingPreset: 'solo_focus', label: '솔로 파트 · 핀스팟 집중', note: '배경 어둡게 집중' },
    { id: 'lc_demo_4', markerId: 'mk_demo_6', timeSec: 35.5, lightingPreset: 'dramatic', label: '클라이맥스 · 크로스 빔', note: '시안·앰버 드라마틱' },
    { id: 'lc_demo_5', markerId: 'mk_demo_7', timeSec: 42.0, lightingPreset: 'concert_warm', label: '엔딩 · 따뜻한 마무리', note: '여운 조명 전환' },
  ]);
}

export function upsertLightingCueAtTime(lightingCues = [], entry, { toleranceSec = 0.25 } = {}) {
  const list = sortLightingCues(lightingCues);
  const cand = normalizeLightingCue(entry, list.length);
  const idx = list.findIndex((c) => (
    (cand.markerId && c.markerId === cand.markerId)
    || Math.abs(c.timeSec - cand.timeSec) <= toleranceSec
  ));
  if (idx >= 0) {
    cand.id = entry?.id ? String(entry.id) : list[idx].id;
    list[idx] = cand;
  } else {
    list.push(cand);
  }
  return sortLightingCues(list);
}

// ---------- 기점 마커 기반 카메라/조명 자동 배치 ----------

const DEFAULT_SHOT_BY_CAM = { cam1: 'medium', cam2: 'bust', cam3: 'closeup' };

export function inferCameraForMarker(marker, idx = 0, { prevCamId = null, mode = 'smart', total = 1 } = {}) {
  const label = String(marker?.label || '').trim();
  if (mode === 'cycle123') {
    const camId = ['cam1', 'cam2', 'cam3'][idx % 3];
    const shotId = idx === 0 ? 'wide' : DEFAULT_SHOT_BY_CAM[camId];
    return { camId, shotId, transition: idx === 0 ? 'cut' : 'mix' };
  }
  if (mode === 'alternate12') {
    const camId = idx % 2 === 0 ? 'cam1' : 'cam2';
    return { camId, shotId: idx === 0 ? 'wide' : DEFAULT_SHOT_BY_CAM[camId], transition: 'cut' };
  }
  if (mode === 'alternate13') {
    const camId = idx % 2 === 0 ? 'cam1' : 'cam3';
    return { camId, shotId: idx === 0 ? 'wide' : DEFAULT_SHOT_BY_CAM[camId], transition: idx % 2 === 0 ? 'cut' : 'mix' };
  }

  // smart: 기점 라벨 의미 분석 + 직전 카메라와 겹치지 않도록 순환
  if (/피아노|반주|건반/.test(label)) {
    return { camId: 'cam2', shotId: 'piano', transition: 'mix' };
  }
  if (/지휘|사인|전환/.test(label)) {
    return { camId: 'cam2', shotId: 'conductor', transition: 'cut' };
  }
  if (/솔로|독창|클로즈|독주/.test(label)) {
    return { camId: 'cam3', shotId: 'closeup', transition: 'mix' };
  }
  if (/전주|오프닝|엔딩|마무리|아웃트로|전체|풀샷/.test(label)) {
    return { camId: 'cam1', shotId: 'wide', transition: idx === 0 ? 'cut' : 'mix' };
  }
  if (/클라이맥스|후렴|코러스|절정/.test(label)) {
    return { camId: 'cam1', shotId: 'bust', transition: 'mix' };
  }
  if (/합창|1절|2절|벌스/.test(label)) {
    return { camId: 'cam1', shotId: 'medium', transition: 'cut' };
  }

  if (idx === 0) return { camId: 'cam1', shotId: 'wide', transition: 'cut' };
  if (total >= 3 && idx === total - 1) return { camId: 'cam1', shotId: 'wide', transition: 'mix' };

  const ring = ['cam1', 'cam2', 'cam3'];
  let camId = ring[idx % ring.length];
  if (prevCamId && camId === prevCamId) {
    camId = ring[(ring.indexOf(camId) + 1) % ring.length];
  }
  return { camId, shotId: DEFAULT_SHOT_BY_CAM[camId] || 'medium', transition: camId === 'cam1' ? 'cut' : 'mix' };
}

export function autoAssignCamerasToMarkers(
  markers = [],
  existingCameraCues = [],
  { mode = 'smart', overwrite = false, toleranceSec = 0.25 } = {},
) {
  const sortedMarkers = sortMarkers(markers);
  const existing = sortCameraCues(existingCameraCues);
  const nextCues = [];

  if (!overwrite) {
    // 마커와 무관한 수동 카메라 큐 보존
    for (const c of existing) {
      const tied = sortedMarkers.some(
        (m) => c.markerId === m.id || Math.abs(c.timeSec - m.timeSec) <= toleranceSec,
      );
      if (!tied) nextCues.push(c);
    }
  }

  let prevCamId = null;
  for (let i = 0; i < sortedMarkers.length; i++) {
    const m = sortedMarkers[i];
    const match = existing.find(
      (c) => c.markerId === m.id || Math.abs(c.timeSec - m.timeSec) <= toleranceSec,
    );
    if (match && !overwrite) {
      const kept = { ...match, markerId: m.id };
      nextCues.push(kept);
      prevCamId = kept.camId;
    } else {
      const pick = inferCameraForMarker(m, i, { prevCamId, mode, total: sortedMarkers.length });
      nextCues.push(normalizeCameraCue({
        id: match?.id || `cc_mk_${m.id}`,
        markerId: m.id,
        timeSec: m.timeSec,
        camId: pick.camId,
        shotId: pick.shotId,
        transition: pick.transition,
        label: m.label,
        note: '기점 자동 배치',
      }, i));
      prevCamId = pick.camId;
    }
  }

  return sortCameraCues(nextCues);
}

function inferLightingForMarker(marker, idx = 0, prevPreset = null) {
  const label = String(marker?.label || '').trim();
  if (/솔로|독창|클로즈|독주/.test(label)) return 'solo_focus';
  if (/클라이맥스|후렴|코러스|절정/.test(label)) return 'dramatic';
  if (/전주|오프닝|피아노|반주|엔딩|마무리|아웃트로|따뜻/.test(label)) return 'concert_warm';
  if (/합창|1절|2절|벌스|지휘|중계/.test(label)) return 'broadcast';
  return prevPreset || (idx === 0 ? 'concert_warm' : null);
}

export function autoAssignLightingToMarkers(
  markers = [],
  existingLightingCues = [],
  { overwrite = false, toleranceSec = 0.25 } = {},
) {
  const sortedMarkers = sortMarkers(markers);
  const existing = sortLightingCues(existingLightingCues);
  const nextCues = [];

  if (!overwrite) {
    for (const c of existing) {
      const tied = sortedMarkers.some(
        (m) => c.markerId === m.id || Math.abs(c.timeSec - m.timeSec) <= toleranceSec,
      );
      if (!tied) nextCues.push(c);
    }
  }

  let prevPreset = null;
  for (let i = 0; i < sortedMarkers.length; i++) {
    const m = sortedMarkers[i];
    const match = existing.find(
      (c) => c.markerId === m.id || Math.abs(c.timeSec - m.timeSec) <= toleranceSec,
    );
    if (match && !overwrite) {
      const kept = { ...match, markerId: m.id };
      nextCues.push(kept);
      prevPreset = kept.lightingPreset;
    } else {
      const preset = inferLightingForMarker(m, i, prevPreset);
      if (preset && (i === 0 || preset !== prevPreset)) {
        nextCues.push(normalizeLightingCue({
          id: match?.id || `lc_mk_${m.id}`,
          markerId: m.id,
          timeSec: m.timeSec,
          lightingPreset: preset,
          label: m.label,
          note: '기점 자동 배치',
        }, i));
        prevPreset = preset;
      }
    }
  }

  return sortLightingCues(nextCues);
}

export function splitLegacyCueSheet(legacyCues = []) {
  const cues = sortCues(legacyCues);
  const markers = [];
  const cameraCues = [];
  const lightingCues = [];
  let prevPreset = '';

  cues.forEach((c, idx) => {
    const markerId = `mk_legacy_${idx + 1}`;
    markers.push(normalizeMarker({
      id: markerId,
      timeSec: c.timeSec,
      label: c.label || `기점 ${idx + 1}`,
    }, idx));
    cameraCues.push(normalizeCameraCue({
      id: c.id || `cc_legacy_${idx + 1}`,
      markerId,
      timeSec: c.timeSec,
      camId: c.camId,
      shotId: c.shotId,
      transition: c.transition,
      label: c.label,
      note: c.note,
    }, idx));
    if (c.lightingPreset && c.lightingPreset !== prevPreset) {
      lightingCues.push(normalizeLightingCue({
        id: `lc_legacy_${idx + 1}`,
        markerId,
        timeSec: c.timeSec,
        lightingPreset: c.lightingPreset,
        label: c.label,
        note: c.note,
      }, lightingCues.length));
      prevPreset = c.lightingPreset;
    }
  });

  return {
    markers: sortMarkers(markers),
    cameraCues: sortCameraCues(cameraCues),
    lightingCues: sortLightingCues(lightingCues),
  };
}

function splitCsvLine(line, sep) {
  if (sep !== ',') return line.split(sep).map((s) => s.trim());
  const out = [];
  let cur = '';
  let inQuote = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuote && line[i + 1] === '"') { cur += '"'; i++; }
      else inQuote = !inQuote;
    } else if (ch === ',' && !inQuote) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

export function parseCueSheetText(rawText) {
  const txt = String(rawText || '').trim();
  if (!txt) return { cues: [], errors: [] };

  // JSON 포맷 지원
  if (txt.startsWith('[') || txt.startsWith('{')) {
    try {
      const parsed = JSON.parse(txt);
      const arr = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.cues) ? parsed.cues : null;
      if (!arr) return { cues: [], errors: ['JSON에 cues 배열이 없습니다.'] };
      return { cues: sortCues(arr), errors: [] };
    } catch (e) {
      return { cues: [], errors: ['JSON 파싱 오류: ' + e.message] };
    }
  }

  const lines = txt.split(/\r?\n/);
  const cues = [];
  const errors = [];

  for (let li = 0; li < lines.length; li++) {
    const line = lines[li].trim();
    if (!line || line.startsWith('#') || line.startsWith('//')) continue;

    const sep = line.includes('\t') ? '\t' : line.includes('|') ? '|' : ',';
    const cols = splitCsvLine(line, sep);
    if (!cols.length) continue;

    // 헤더 행 건너뜀
    const firstNorm = normToken(cols[0]);
    if (li === 0 || ['time', 'timecode', '시간', '타임코드'].includes(firstNorm)) {
      if (parseTimecode(cols[0]) === null) continue;
    }

    const timeSec = parseTimecode(cols[0]);
    if (timeSec === null) {
      errors.push(`${li + 1}번째 줄 시간 형식 오류: "${cols[0]}"`);
      continue;
    }

    let camId = null;
    let shotId = '';
    let lightingPreset = '';
    let transition = 'cut';
    const freeTexts = [];

    for (let i = 1; i < cols.length; i++) {
      const tok = cols[i];
      if (!tok) continue;
      if (!camId) {
        const c = resolveCamId(tok);
        if (c) { camId = c; continue; }
      }
      if (!shotId) {
        const s = resolveShotId(tok);
        if (s) { shotId = s; continue; }
      }
      if (!lightingPreset) {
        const l = resolveLightingPreset(tok);
        if (l) { lightingPreset = l; continue; }
      }
      const tr = resolveTransition(tok);
      if (tr) { transition = tr; continue; }
      freeTexts.push(tok);
    }

    cues.push(normalizeCue({
      timeSec,
      camId: camId || 'cam1',
      shotId,
      lightingPreset,
      transition,
      label: freeTexts[0] || '',
      note: freeTexts.slice(1).join(' · '),
    }, cues.length));
  }

  return { cues: sortCues(cues), errors };
}

function csvCell(val) {
  const s = String(val ?? '');
  if (/[,"\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
  return s;
}

export function exportCueSheetCsv(cues = []) {
  const header = 'time,cam,shot,lighting,transition,label,note';
  const rows = sortCues(cues).map((c) => [
    formatTimecode(c.timeSec, { showTenths: true }),
    c.camId,
    c.shotId || '',
    c.lightingPreset || '',
    c.transition || 'cut',
    c.label || '',
    c.note || '',
  ].map(csvCell).join(','));
  return [header, ...rows].join('\n');
}

export function parseCameraCueText(rawText) {
  const txt = String(rawText || '').trim();
  if (!txt) return { cues: [], errors: [] };

  if (txt.startsWith('[') || txt.startsWith('{')) {
    try {
      const parsed = JSON.parse(txt);
      const arr = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.cameraCues)
        ? parsed.cameraCues
        : Array.isArray(parsed?.cues)
        ? parsed.cues
        : null;
      if (!arr) return { cues: [], errors: ['JSON에 cameraCues 배열이 없습니다.'] };
      return { cues: sortCameraCues(arr), errors: [] };
    } catch (e) {
      return { cues: [], errors: ['JSON 파싱 오류: ' + e.message] };
    }
  }

  const lines = txt.split(/\r?\n/);
  const cues = [];
  const errors = [];

  for (let li = 0; li < lines.length; li++) {
    const line = lines[li].trim();
    if (!line || line.startsWith('#') || line.startsWith('//')) continue;

    const sep = line.includes('\t') ? '\t' : line.includes('|') ? '|' : ',';
    const cols = splitCsvLine(line, sep);
    if (!cols.length) continue;

    const firstNorm = normToken(cols[0]);
    if (li === 0 || ['time', 'timecode', '시간', '타임코드'].includes(firstNorm)) {
      if (parseTimecode(cols[0]) === null) continue;
    }

    const timeSec = parseTimecode(cols[0]);
    if (timeSec === null) {
      errors.push(`${li + 1}번째 줄 시간 형식 오류: "${cols[0]}"`);
      continue;
    }

    let camId = null;
    let shotId = '';
    let ignoredLighting = '';
    let transition = 'cut';
    let pose = null;
    let moveSec = 0;
    const freeTexts = [];

    for (let i = 1; i < cols.length; i++) {
      const tok = cols[i];
      if (!tok) continue;
      if (!pose) {
        const parsedPose = parsePoseToken(tok);
        if (parsedPose) { pose = parsedPose; continue; }
      }
      if (!moveSec && /^\d+(?:\.\d+)?s$/i.test(tok)) {
        moveSec = clamp(Number(tok.slice(0, -1)) || 0, 0, 12);
        continue;
      }
      if (!moveSec && i >= 6 && /^\d+(?:\.\d+)?$/.test(tok)) {
        moveSec = clamp(Number(tok) || 0, 0, 12);
        continue;
      }
      if (!camId) {
        const c = resolveCamId(tok);
        if (c) { camId = c; continue; }
      }
      if (!shotId) {
        const s = resolveShotId(tok);
        if (s) { shotId = s; continue; }
      }
      if (!ignoredLighting) {
        const l = resolveLightingPreset(tok);
        if (l) { ignoredLighting = l; continue; }
      }
      const tr = resolveTransition(tok);
      if (tr) { transition = tr; continue; }
      freeTexts.push(tok);
    }

    cues.push(normalizeCameraCue({
      timeSec,
      camId: camId || 'cam1',
      shotId,
      transition,
      label: freeTexts[0] || '',
      note: freeTexts.slice(1).join(' · '),
      pose,
      moveSec,
    }, cues.length));
  }

  return { cues: sortCameraCues(cues), errors };
}

export function exportCameraCueCsv(cameraCues = []) {
  const header = 'time,cam,shot,transition,label,note,moveSec,pose';
  const rows = sortCameraCues(cameraCues).map((c) => [
    formatTimecode(c.timeSec, { showTenths: true }),
    c.camId,
    c.shotId || '',
    c.transition || 'cut',
    c.label || '',
    c.note || '',
    c.moveSec > 0 ? String(c.moveSec) : '',
    serializePoseToken(c.pose),
  ].map(csvCell).join(','));
  return [header, ...rows].join('\n');
}

export function parseLightingCueText(rawText) {
  const txt = String(rawText || '').trim();
  if (!txt) return { cues: [], errors: [] };

  if (txt.startsWith('[') || txt.startsWith('{')) {
    try {
      const parsed = JSON.parse(txt);
      const arr = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.lightingCues)
        ? parsed.lightingCues
        : Array.isArray(parsed?.cues)
        ? parsed.cues
        : null;
      if (!arr) return { cues: [], errors: ['JSON에 lightingCues 배열이 없습니다.'] };
      return { cues: sortLightingCues(arr), errors: [] };
    } catch (e) {
      return { cues: [], errors: ['JSON 파싱 오류: ' + e.message] };
    }
  }

  const lines = txt.split(/\r?\n/);
  const cues = [];
  const errors = [];

  for (let li = 0; li < lines.length; li++) {
    const line = lines[li].trim();
    if (!line || line.startsWith('#') || line.startsWith('//')) continue;

    const sep = line.includes('\t') ? '\t' : line.includes('|') ? '|' : ',';
    const cols = splitCsvLine(line, sep);
    if (!cols.length) continue;

    const firstNorm = normToken(cols[0]);
    if (li === 0 || ['time', 'timecode', '시간', '타임코드'].includes(firstNorm)) {
      if (parseTimecode(cols[0]) === null) continue;
    }

    const timeSec = parseTimecode(cols[0]);
    if (timeSec === null) {
      errors.push(`${li + 1}번째 줄 시간 형식 오류: "${cols[0]}"`);
      continue;
    }

    let lightingPreset = null;
    let ignoredCam = null;
    let ignoredShot = null;
    let ignoredTr = null;
    const freeTexts = [];

    for (let i = 1; i < cols.length; i++) {
      const tok = cols[i];
      if (!tok) continue;
      if (!lightingPreset) {
        const l = resolveLightingPreset(tok);
        if (l) { lightingPreset = l; continue; }
      }
      if (!ignoredCam) {
        const c = resolveCamId(tok);
        if (c) { ignoredCam = c; continue; }
      }
      if (!ignoredShot) {
        const s = resolveShotId(tok);
        if (s) { ignoredShot = s; continue; }
      }
      if (!ignoredTr) {
        const tr = resolveTransition(tok);
        if (tr) { ignoredTr = tr; continue; }
      }
      freeTexts.push(tok);
    }

    if (!lightingPreset) {
      errors.push(`${li + 1}번째 줄 조명 프리셋 인식 실패`);
      continue;
    }

    cues.push(normalizeLightingCue({
      timeSec,
      lightingPreset,
      label: freeTexts[0] || '',
      note: freeTexts.slice(1).join(' · '),
    }, cues.length));
  }

  return { cues: sortLightingCues(cues), errors };
}

export function exportLightingCueCsv(lightingCues = []) {
  const header = 'time,lighting,label,note';
  const rows = sortLightingCues(lightingCues).map((c) => [
    formatTimecode(c.timeSec, { showTenths: true }),
    c.lightingPreset || 'rehearsal',
    c.label || '',
    c.note || '',
  ].map(csvCell).join(','));
  return [header, ...rows].join('\n');
}

export function findActiveCue(sortedCues = [], currentSec = 0) {
  const t = Math.max(0, Number(currentSec) || 0) + 0.02;
  let active = null;
  for (const cue of sortedCues) {
    if (cue.timeSec <= t) active = cue;
    else break;
  }
  return active;
}

export function findNextCue(sortedCues = [], currentSec = 0) {
  const t = Math.max(0, Number(currentSec) || 0) + 0.02;
  for (const cue of sortedCues) {
    if (cue.timeSec > t) {
      return { cue, inSec: Math.max(0, cue.timeSec - (Number(currentSec) || 0)) };
    }
  }
  return null;
}

export function getCueStartPose(cue) {
  if (!cue) return null;
  if (Array.isArray(cue.motionKeyframes) && cue.motionKeyframes.length >= 2) {
    return normalizePose(cue.motionKeyframes[0]);
  }
  return normalizePose(cue.pose);
}

export function getCueEndPose(cue) {
  if (!cue) return null;
  if (Array.isArray(cue.motionKeyframes) && cue.motionKeyframes.length >= 2) {
    return normalizePose(cue.motionKeyframes[cue.motionKeyframes.length - 1]);
  }
  return normalizePose(cue.pose);
}

function lerpPose(a, b, u) {
  const t = clamp(Number(u) || 0, 0, 1);
  const out = {
    panDeg: a.panDeg + (b.panDeg - a.panDeg) * t,
    tiltDeg: a.tiltDeg + (b.tiltDeg - a.tiltDeg) * t,
    focalMm35: a.focalMm35 + (b.focalMm35 - a.focalMm35) * t,
  };
  if (Number.isFinite(a.fStop) && Number.isFinite(b.fStop)) {
    out.fStop = a.fStop + (b.fStop - a.fStop) * t;
  } else if (Number.isFinite(b.fStop)) {
    out.fStop = b.fStop;
  } else if (Number.isFinite(a.fStop)) {
    out.fStop = a.fStop;
  }
  return out;
}

export function evaluateCameraPoseAtTime(
  cameraCues = [],
  camId,
  timeSec = 0,
  { pgmCamId = null, prePositionWindowSec = 3.0, fallbackPose = null } = {},
) {
  if (!Array.isArray(cameraCues) || !cameraCues.length) return null;
  let needNormalize = false;
  for (let i = 0; i < cameraCues.length; i++) {
    const c = cameraCues[i];
    if (!c || !('pose' in c) || (i > 0 && cameraCues[i - 1].timeSec > c.timeSec)) {
      needNormalize = true;
      break;
    }
  }
  const source = needNormalize ? sortCameraCues(cameraCues) : cameraCues;
  const camList = source.filter((c) => c.camId === camId);
  if (!camList.length) return null;

  const t = Math.max(0, Number(timeSec) || 0);
  const active = findActiveCue(camList, t);
  const nextForCam = findNextCue(camList, t);
  const nextStartPose = nextForCam ? getCueStartPose(nextForCam.cue) : null;

  if (active) {
    const activeIdx = camList.findIndex((c) => c.id === active.id);
    const prevPose = (activeIdx > 0 ? getCueEndPose(camList[activeIdx - 1]) : null)
      || normalizePose(fallbackPose)
      || active.pose;

    if (Array.isArray(active.motionKeyframes) && active.motionKeyframes.length >= 2) {
      const kfs = active.motionKeyframes;
      const relT = Math.max(0, t - active.timeSec);
      const totalDt = kfs[kfs.length - 1].dt;
      if (relT <= totalDt) {
        if (relT <= kfs[0].dt) {
          return { pose: normalizePose(kfs[0]), mode: 'motion', cueId: active.id, progress: 0 };
        }
        for (let i = 0; i < kfs.length - 1; i++) {
          const k0 = kfs[i];
          const k1 = kfs[i + 1];
          if (relT <= k1.dt + 1e-6) {
            const span = Math.max(0.0001, k1.dt - k0.dt);
            const u = clamp((relT - k0.dt) / span, 0, 1);
            return {
              pose: lerpPose(k0, k1, u),
              mode: 'motion',
              cueId: active.id,
              progress: totalDt > 0 ? clamp(relT / totalDt, 0, 1) : 1,
            };
          }
        }
      }
      if (camId !== pgmCamId && nextForCam && nextStartPose && nextForCam.inSec <= prePositionWindowSec) {
        return { pose: nextStartPose, mode: 'preposition', cueId: nextForCam.cue.id, progress: 0 };
      }
      return { pose: normalizePose(kfs[kfs.length - 1]), mode: 'motion_hold', cueId: active.id, progress: 1 };
    }

    if (active.pose) {
      if (active.moveSec > 0 && prevPose) {
        const u = clamp((t - active.timeSec) / active.moveSec, 0, 1);
        if (u < 1) {
          const s = u * u * (3 - 2 * u);
          return { pose: lerpPose(prevPose, active.pose, s), mode: 'glide', cueId: active.id, progress: u };
        }
      }
      if (camId !== pgmCamId && nextForCam && nextStartPose && nextForCam.inSec <= prePositionWindowSec) {
        return { pose: nextStartPose, mode: 'preposition', cueId: nextForCam.cue.id, progress: 0 };
      }
      return { pose: normalizePose(active.pose), mode: 'pose', cueId: active.id, progress: 1 };
    }

    if (camId !== pgmCamId && nextForCam && nextStartPose && nextForCam.inSec <= prePositionWindowSec) {
      return { pose: nextStartPose, mode: 'preposition', cueId: nextForCam.cue.id, progress: 0 };
    }
    return null;
  }

  // Case B: 아직 해당 카메라 첫 큐 이전 -> 대기 카메라라면 첫 구도로 선행 포지셔닝
  if (nextForCam && camId !== pgmCamId && nextStartPose) {
    return { pose: nextStartPose, mode: 'preposition', cueId: nextForCam.cue.id, progress: 0 };
  }
  return null;
}

export function extractWaveformPeaksFromPcm(samples, bars = 160) {
  const nBars = Math.max(16, Math.round(bars));
  const peaks = new Array(nBars).fill(0.12);
  if (!samples || !samples.length) return peaks;

  const step = Math.max(1, Math.floor(samples.length / nBars));
  let globalMax = 0.001;
  const raw = new Array(nBars).fill(0);
  for (let b = 0; b < nBars; b++) {
    const start = b * step;
    const end = Math.min(samples.length, start + step);
    let maxAbs = 0;
    for (let i = start; i < end; i++) {
      const a = Math.abs(samples[i]);
      if (a > maxAbs) maxAbs = a;
    }
    raw[b] = maxAbs;
    if (maxAbs > globalMax) globalMax = maxAbs;
  }
  for (let b = 0; b < nBars; b++) {
    peaks[b] = Math.max(0.08, Math.min(1, raw[b] / globalMax));
  }
  return peaks;
}

export async function decodeAudioPeaks(arrayBuffer, bars = 160) {
  const AudioCtx = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
  if (!AudioCtx || !arrayBuffer) return extractWaveformPeaksFromPcm(null, bars);
  const ctx = new AudioCtx();
  try {
    const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
    const ch0 = decoded.getChannelData(0);
    return {
      durationSec: decoded.duration,
      peaks: extractWaveformPeaksFromPcm(ch0, bars),
    };
  } catch (e) {
    return { durationSec: 0, peaks: extractWaveformPeaksFromPcm(null, bars) };
  } finally {
    try { await ctx.close(); } catch (e) {}
  }
}

// 48초 리허설 데모 원음 (C-G-Am-F-Dm-G-C 코드 진행 + 구간 경계 차임) PCM 16-bit WAV 생성
export function createDemoTrackWavBuffer(durationSec = DEMO_TRACK_DURATION_SEC, sampleRate = 22050) {
  const dur = Math.max(1, Number(durationSec) || DEMO_TRACK_DURATION_SEC);
  const sr = Math.max(8000, Math.round(sampleRate));
  const numSamples = Math.round(dur * sr);
  const dataBytes = numSamples * 2;
  const buf = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buf);

  const writeAscii = (offset, str) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };
  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM
  view.setUint16(20, 1, true); // Linear PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sr, true);
  view.setUint32(28, sr * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(36, 'data');
  view.setUint32(40, dataBytes, true);

  // 각 큐 구간별 코드 & 아르페지오
  const sections = [
    { start: 0, root: 130.81, triad: [261.63, 329.63, 392.00], bell: 523.25 }, // C
    { start: 7.5, root: 196.00, triad: [246.94, 293.66, 392.00], bell: 587.33 }, // G
    { start: 14.0, root: 110.00, triad: [220.00, 261.63, 329.63], bell: 659.25 }, // Am
    { start: 21.5, root: 174.61, triad: [220.00, 261.63, 349.23], bell: 698.46 }, // F (솔로)
    { start: 29.0, root: 146.83, triad: [220.00, 293.66, 349.23], bell: 783.99 }, // Dm
    { start: 35.5, root: 196.00, triad: [246.94, 329.63, 392.00], bell: 880.00 }, // G6 (클라이맥스)
    { start: 42.0, root: 130.81, triad: [261.63, 329.63, 523.25], bell: 523.25 }, // C (엔딩)
  ];

  const TWO_PI = Math.PI * 2;
  let secIdx = 0;

  for (let i = 0; i < numSamples; i++) {
    const t = i / sr;
    while (secIdx + 1 < sections.length && t >= sections[secIdx + 1].start) secIdx++;
    const sec = sections[secIdx];
    const localT = t - sec.start;
    const beat = (t * 2) % 1; // 120 BPM 비트 펄스

    // 부드러운 패드 + 베이스
    let s = 0.24 * Math.sin(TWO_PI * sec.root * t);
    s += 0.12 * Math.sin(TWO_PI * sec.triad[0] * t);
    s += 0.1 * Math.sin(TWO_PI * sec.triad[1] * t);
    s += 0.1 * Math.sin(TWO_PI * sec.triad[2] * t);

    // 아르페지오 펄스
    const arpIdx = Math.floor(t * 4) % 3;
    const arpEnv = Math.exp(-((t * 4) % 1) * 5.5);
    s += 0.16 * arpEnv * Math.sin(TWO_PI * sec.triad[arpIdx] * 2 * t);

    // 구간 경계 차임 (각 큐 시작 0~1.1초)
    if (localT < 1.1) {
      const bellEnv = Math.exp(-localT * 3.8);
      s += 0.25 * bellEnv * Math.sin(TWO_PI * sec.bell * t);
    }

    // 비트에 맞춘 리듬감 + 처음/끝 페이드
    const pulse = 0.72 + 0.28 * Math.exp(-beat * 4.5);
    const fadeIn = Math.min(1, t / 0.25);
    const fadeOut = Math.min(1, (dur - t) / 1.2);
    const amp = Math.max(-0.95, Math.min(0.95, s * pulse * fadeIn * fadeOut * 0.78));
    view.setInt16(44 + i * 2, Math.round(amp * 32767), true);
  }

  return buf;
}

export function createDemoTrackBlobUrl(durationSec = DEMO_TRACK_DURATION_SEC) {
  const buf = createDemoTrackWavBuffer(durationSec, 22050);
  const blob = new Blob([buf], { type: 'audio/wav' });
  const url = URL.createObjectURL(blob);
  const view = new DataView(buf);
  const count = (buf.byteLength - 44) / 2;
  const samples = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    samples[i] = view.getInt16(44 + i * 2, true) / 32768;
  }
  const peaks = extractWaveformPeaksFromPcm(samples, 160);
  return { url, durationSec, peaks };
}
