// 순수 오디오 큐시트 파서 · 타임라인 계산 · 데모 원음 WAV 생성기 (Three.js/DOM 무의존)

export const DEMO_TRACK_DURATION_SEC = 48;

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
