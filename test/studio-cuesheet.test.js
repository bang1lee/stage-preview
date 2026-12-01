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
  defaultDemoMarkers,
  defaultDemoCameraCues,
  defaultDemoLightingCues,
  findNearestMarker,
  upsertCameraCueAtTime,
  upsertLightingCueAtTime,
  autoAssignCamerasToMarkers,
  autoAssignLightingToMarkers,
  parseCameraCueText,
  exportCameraCueCsv,
  parseLightingCueText,
  exportLightingCueCsv,
  splitLegacyCueSheet,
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

// 6. 분리된 카메라/조명 큐시트 & 음악 기점 마킹·자동 배치 검증
{
  const markers = defaultDemoMarkers();
  const camCues = defaultDemoCameraCues();
  const lightCues = defaultDemoLightingCues();
  assert.equal(markers.length, 7);
  assert.equal(camCues.length, 7);
  assert.equal(lightCues.length, 5);
  assert.equal('lightingPreset' in camCues[0], false);
  assert.equal('camId' in lightCues[0], false);

  // 기점 스냅 탐색 (±0.4s)
  const near = findNearestMarker(markers, 7.75, 0.4);
  assert.equal(near?.id, 'mk_demo_2');
  assert.equal(findNearestMarker(markers, 10.0, 0.4), null);

  // 기존 큐 보존 (overwrite: false) vs 전면 재배치 (overwrite: true)
  const customMarkers = [
    { id: 'm1', timeSec: 0, label: '전주 오픈' },
    { id: 'm2', timeSec: 5.0, label: '피아노 도입' },
    { id: 'm3', timeSec: 12.0, label: '솔로 파트' },
    { id: 'm4', timeSec: 18.0, label: '구간 전환' },
  ];
  const seedCam = [{ id: 'keep1', markerId: 'm2', timeSec: 5.0, camId: 'cam3', shotId: 'closeup', transition: 'cut', label: '수동 고정' }];
  const merged = autoAssignCamerasToMarkers(customMarkers, seedCam, { mode: 'smart', overwrite: false });
  assert.equal(merged.length, 4);
  assert.equal(merged.find((c) => c.timeSec === 5.0)?.camId, 'cam3'); // 기존 유지
  assert.equal(merged.find((c) => c.timeSec === 0)?.camId, 'cam1'); // 전주 -> cam1 wide
  assert.equal(merged.find((c) => c.timeSec === 12.0)?.camId, 'cam3'); // 솔로 -> cam3 closeup

  const overwritten = autoAssignCamerasToMarkers(customMarkers, seedCam, { mode: 'smart', overwrite: true });
  assert.equal(overwritten.find((c) => c.timeSec === 5.0)?.camId, 'cam2'); // 피아노 -> cam2

  const cycled = autoAssignCamerasToMarkers(customMarkers, [], { mode: 'cycle123', overwrite: true });
  assert.deepEqual(cycled.map((c) => c.camId), ['cam1', 'cam2', 'cam3', 'cam1']);

  // 기점 기반 조명 자동 배치 (프리셋 바뀌는 지점만 생성)
  const autoLight = autoAssignLightingToMarkers(customMarkers, [], { overwrite: true });
  assert.equal(autoLight[0].lightingPreset, 'concert_warm');
  assert.equal(autoLight.some((c) => c.lightingPreset === 'solo_focus' && c.timeSec === 12.0), true);
  assert.equal(autoLight.some((c) => c.timeSec === 5.0), false); // 같은 concert_warm 반복 안 함

  // Upsert 동작 확인 (같은 기점/시점 덮어쓰기)
  const up1 = upsertCameraCueAtTime(camCues, { markerId: 'mk_demo_2', timeSec: 7.5, camId: 'cam3', label: '수정됨' });
  assert.equal(up1.length, 7);
  assert.equal(up1.find((c) => c.markerId === 'mk_demo_2')?.camId, 'cam3');

  const upLight = upsertLightingCueAtTime(lightCues, { timeSec: 14.1, lightingPreset: 'dramatic', label: '강조' });
  assert.equal(upLight.length, 5);
  assert.equal(upLight.find((c) => Math.abs(c.timeSec - 14.1) < 0.01)?.lightingPreset, 'dramatic');

  // 카메라 / 조명 CSV 왕복 및 통합 CSV에서 분리 추출
  const camCsv = exportCameraCueCsv(camCues);
  const camBack = parseCameraCueText(camCsv);
  assert.equal(camBack.errors.length, 0);
  assert.equal(camBack.cues.length, 7);
  assert.equal(camBack.cues[1].camId, 'cam2');
  assert.equal(camBack.cues[1].shotId, 'piano');

  const lightCsv = exportLightingCueCsv(lightCues);
  const lightBack = parseLightingCueText(lightCsv);
  assert.equal(lightBack.errors.length, 0);
  assert.equal(lightBack.cues.length, 5);
  assert.equal(lightBack.cues[2].lightingPreset, 'solo_focus');

  // 레거시 통합 큐시트 자동 분리
  const split = splitLegacyCueSheet(defaultDemoCueSheet());
  assert.equal(split.markers.length, 7);
  assert.equal(split.cameraCues.length, 7);
  assert.equal(split.lightingCues.length, 6); // 동일한 concert_warm(0s -> 7.5s) 연속 중복 생략됨
}

console.log('스튜디오 음악·큐시트 파서, 분리 트랙, 기점 마킹 및 데모 WAV 테스트 통과');
