import assert from 'node:assert/strict';
import {
  parseTimecode,
  formatTimecode,
  resolveCamId,
  resolveShotId,
  resolveLightingPreset,
  parseCueSheetText,
  exportCueSheetCsv,
  findActiveCue,
  findNextCue,
  defaultDemoCueSheet,
  createDemoTrackWavBuffer,
  extractWaveformPeaksFromPcm,
} from '../studio/cue-sheet.js';

// 1. 타임코드 파싱/포맷 테스트
{
  assert.equal(parseTimecode('00:00'), 0);
  assert.equal(parseTimecode('01:14.5'), 74.5);
  assert.equal(parseTimecode('1:02:03'), 3723);
  assert.equal(parseTimecode('12.5'), 12.5);
  assert.equal(parseTimecode(30), 30);
  assert.equal(parseTimecode('01:75'), null);
  assert.equal(parseTimecode('abc'), null);

  assert.equal(formatTimecode(0), '00:00.0');
  assert.equal(formatTimecode(74.5), '01:14.5');
  assert.equal(formatTimecode(59.99), '01:00.0');
  assert.equal(formatTimecode(74.5, { showTenths: false }), '01:15');
}

// 2. 별칭 매핑 테스트
{
  assert.equal(resolveCamId('CAM 2'), 'cam2');
  assert.equal(resolveCamId('좌측'), 'cam2');
  assert.equal(resolveCamId('3'), 'cam3');
  assert.equal(resolveShotId('클로즈업'), 'closeup');
  assert.equal(resolveShotId('피아노'), 'piano');
  assert.equal(resolveLightingPreset('따뜻한 음악회'), 'concert_warm');
  assert.equal(resolveLightingPreset('solo_focus'), 'solo_focus');
}

// 3. 텍스트 / CSV / 파이프 / JSON 파싱 및 왕복 테스트
{
  const textInput = `
# 코멘트 줄 무시
time, cam, shot, lighting, transition, label, note
00:00, CAM1, 풀샷, 기본 리허설, 전주 시작
00:07.5 | 2 | 피아노 | 따뜻한 음악회 | mix | 피아노 반주 | 디졸브
00:20, cam3, 클로즈업, 솔로 포커스 스팟, 솔로 파트
`;
  const parsed = parseCueSheetText(textInput);
  assert.equal(parsed.errors.length, 0);
  assert.equal(parsed.cues.length, 3);
  assert.equal(parsed.cues[0].camId, 'cam1');
  assert.equal(parsed.cues[0].shotId, 'wide');
  assert.equal(parsed.cues[0].lightingPreset, 'rehearsal');
  assert.equal(parsed.cues[1].camId, 'cam2');
  assert.equal(parsed.cues[1].transition, 'mix');
  assert.equal(parsed.cues[1].label, '피아노 반주');
  assert.equal(parsed.cues[2].camId, 'cam3');
  assert.equal(parsed.cues[2].lightingPreset, 'solo_focus');

  const csv = exportCueSheetCsv(parsed.cues);
  const roundtrip = parseCueSheetText(csv);
  assert.equal(roundtrip.cues.length, 3);
  assert.equal(roundtrip.cues[1].timeSec, 7.5);
  assert.equal(roundtrip.cues[1].camId, 'cam2');

  const jsonParsed = parseCueSheetText(JSON.stringify([{ timeSec: 5, camId: 'cam3', label: '테스트' }]));
  assert.equal(jsonParsed.cues.length, 1);
  assert.equal(jsonParsed.cues[0].camId, 'cam3');
}

// 4. 타임라인 활성 큐 / 다음 큐 경계 테스트
{
  const cues = defaultDemoCueSheet();
  assert.equal(cues.length, 7);
  assert.equal(findActiveCue(cues, 0)?.camId, 'cam1');
  assert.equal(findActiveCue(cues, 8.0)?.camId, 'cam2');
  assert.equal(findActiveCue(cues, 22.0)?.camId, 'cam3');

  const nextAt8 = findNextCue(cues, 8.0);
  assert.equal(nextAt8?.cue.timeSec, 14.0);
  assert.ok(Math.abs(nextAt8.inSec - 6.0) < 0.01);
  assert.equal(findNextCue(cues, 45.0), null);
}

// 5. 데모 WAV 바이너리 헤더 및 비무음 파형 검증
{
  const buf = createDemoTrackWavBuffer(4, 8000);
  const bytes = new Uint8Array(buf);
  const riff = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  const wave = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
  assert.equal(riff, 'RIFF');
  assert.equal(wave, 'WAVE');
  assert.equal(buf.byteLength, 44 + 4 * 8000 * 2);

  const view = new DataView(buf);
  let nonZero = 0;
  const samples = new Float32Array(4 * 8000);
  for (let i = 0; i < samples.length; i++) {
    const v = view.getInt16(44 + i * 2, true);
    if (v !== 0) nonZero++;
    samples[i] = v / 32768;
  }
  assert.ok(nonZero > 1000, 'Demo WAV must contain synthesized audio samples');
  const peaks = extractWaveformPeaksFromPcm(samples, 64);
  assert.equal(peaks.length, 64);
  assert.ok(peaks.some((p) => p > 0.5));
}

console.log('스튜디오 음악·큐시트 파서 및 데모 WAV 테스트 통과');
