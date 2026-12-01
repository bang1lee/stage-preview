import { clamp, SENSOR_PRESETS, kelvinToRgb } from './optics.js';
import { GEL_SWATCHES, LIGHTING_PRESETS, defaultLightingState } from './lighting-engine.js';
import { DEFAULT_CAMERAS, MOUNT_PRESETS, SHOT_PRESETS, aimAnglesToTarget, defaultCamerasState } from './camera-rig.js';
import {
  DEMO_TRACK_DURATION_SEC,
  parseTimecode,
  formatTimecode,
  normalizeMarker,
  sortMarkers,
  defaultDemoMarkers,
  findNearestMarker,
  normalizePose,
  getCueEndPose,
  compressMotionSamples,
  evaluateCameraPoseAtTime,
  normalizeCameraCue,
  sortCameraCues,
  defaultDemoCameraCues,
  upsertCameraCueAtTime,
  parseCameraCueText,
  exportCameraCueCsv,
  normalizeLightingCue,
  sortLightingCues,
  defaultDemoLightingCues,
  upsertLightingCueAtTime,
  parseLightingCueText,
  exportLightingCueCsv,
  autoAssignCamerasToMarkers,
  autoAssignLightingToMarkers,
  splitLegacyCueSheet,
  findActiveCue,
  findNextCue,
  createDemoTrackBlobUrl,
  decodeAudioPeaks,
  extractWaveformPeaksFromPcm,
} from './cue-sheet.js';
import {
  SPEED_PRESETS,
  SPEED_ORDER,
  defaultGamepadSettings,
  normalizeGamepadSettings,
  applyDeadzoneCurve,
  computePtzDelta,
  extractButtonEdges,
  readActiveGamepad,
} from './gamepad-ptz.js';

const STUDIO_STORE_KEY = 'stage-studio-v1';

function escHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function defaultStudioState() {
  return {
    version: 1,
    role: 'team', // 'studio' | 'team'
    activeCam: 'cam1',
    pgmCam: 'cam1',
    monitorOpen: false,
    showFrustums: true,
    showCameraBodies: true,
    lighting: defaultLightingState(),
    cameras: defaultCamerasState(),
    ptzControl: {
      runMode: 'explore', // 'explore' | 'rehearsal' | 'auto'
      pvwSplit: false,
      glideSec: 2.0,
      gamepad: defaultGamepadSettings(),
    },
    cueSheet: {
      trackName: '',
      durationSec: DEMO_TRACK_DURATION_SEC,
      autoFollowCam: false,
      autoFollowLight: true,
      snapToMarker: true,
      markers: defaultDemoMarkers(),
      cameraCues: defaultDemoCameraCues(),
      lightingCues: defaultDemoLightingCues(),
    },
  };
}

function mergeStudioState(raw) {
  const base = defaultStudioState();
  if (!raw || typeof raw !== 'object') return base;
  const out = {
    ...base,
    role: raw.role === 'studio' ? 'studio' : 'team',
    activeCam: ['cam1', 'cam2', 'cam3'].includes(raw.activeCam) ? raw.activeCam : 'cam1',
    pgmCam: ['cam1', 'cam2', 'cam3'].includes(raw.pgmCam) ? raw.pgmCam : 'cam1',
    monitorOpen: typeof raw.monitorOpen === 'boolean' ? raw.monitorOpen : false,
    showFrustums: typeof raw.showFrustums === 'boolean' ? raw.showFrustums : true,
    showCameraBodies: typeof raw.showCameraBodies === 'boolean' ? raw.showCameraBodies : true,
  };
  if (raw.lighting && typeof raw.lighting === 'object') {
    const defL = defaultLightingState();
    out.lighting = {
      ...defL,
      presetId: raw.lighting.presetId || defL.presetId,
      houseLevel: clamp(Number(raw.lighting.houseLevel ?? defL.houseLevel), 0, 1.4),
      haze: clamp(Number(raw.lighting.haze ?? defL.haze), 0, 1),
      showTruss: typeof raw.lighting.showTruss === 'boolean' ? raw.lighting.showTruss : true,
      showHeatmap: Boolean(raw.lighting.showHeatmap),
      fixtures: Array.isArray(raw.lighting.fixtures) && raw.lighting.fixtures.length
        ? raw.lighting.fixtures.slice(0, 8).map((f, idx) => ({
            id: String(f.id || `fx${idx + 1}`),
            name: String(f.name || `조명 ${idx + 1}`).slice(0, 24),
            type: ['spot', 'wash', 'back', 'cyc'].includes(f.type) ? f.type : 'spot',
            enabled: f.enabled !== false,
            pos: Array.isArray(f.pos) && f.pos.length === 3 ? f.pos.map(Number) : [0, 7.2, 6.2],
            target: Array.isArray(f.target) && f.target.length === 3 ? f.target.map(Number) : [0, 1.3, -1.2],
            dimmer: clamp(Number(f.dimmer ?? 0.75), 0, 1.2),
            angleDeg: clamp(Number(f.angleDeg ?? 38), 10, 88),
            penumbra: clamp(Number(f.penumbra ?? 0.5), 0.05, 1),
            kelvin: clamp(Number(f.kelvin ?? 5200), 2500, 8500),
            gel: f.gel || null,
          }))
        : defL.fixtures,
    };
  }
  if (Array.isArray(raw.cameras) && raw.cameras.length === 3) {
    out.cameras = DEFAULT_CAMERAS.map((defC, idx) => {
      const c = raw.cameras[idx] || {};
      return {
        ...defC,
        pos: Array.isArray(c.pos) && c.pos.length === 3 ? c.pos.map(Number) : [...defC.pos],
        panDeg: clamp(Number(c.panDeg ?? defC.panDeg), -165, 165),
        tiltDeg: clamp(Number(c.tiltDeg ?? defC.tiltDeg), -45, 45),
        focalMm35: clamp(Number(c.focalMm35 ?? defC.focalMm35), 16, 220),
        fStop: clamp(Number(c.fStop ?? defC.fStop), 1.4, 16),
        sensor: SENSOR_PRESETS[c.sensor] ? c.sensor : defC.sensor,
        wbK: clamp(Number(c.wbK ?? defC.wbK), 2800, 8000),
        ev: clamp(Number(c.ev ?? defC.ev), -2, 2),
        guides: { ...defC.guides, ...(c.guides || {}) },
        modulation: { ...defC.modulation, ...(c.modulation || {}) },
      };
    });
  }
  if (raw.ptzControl && typeof raw.ptzControl === 'object') {
    out.ptzControl = {
      runMode: ['explore', 'rehearsal', 'auto'].includes(raw.ptzControl.runMode) ? raw.ptzControl.runMode : 'explore',
      pvwSplit: Boolean(raw.ptzControl.pvwSplit),
      glideSec: clamp(Number(raw.ptzControl.glideSec ?? 2.0), 0, 8),
      gamepad: normalizeGamepadSettings(raw.ptzControl.gamepad),
    };
  }
  if (raw.cueSheet && typeof raw.cueSheet === 'object') {
    const rawSheet = raw.cueSheet;
    const hasSeparated = Array.isArray(rawSheet.cameraCues) || Array.isArray(rawSheet.lightingCues);
    const migrated = !hasSeparated && Array.isArray(rawSheet.cues)
      ? splitLegacyCueSheet(rawSheet.cues)
      : null;
    const legacyAuto = typeof rawSheet.autoFollow === 'boolean' ? rawSheet.autoFollow : true;
    const rawAutoCam = typeof rawSheet.autoFollowCam === 'boolean' ? rawSheet.autoFollowCam : legacyAuto;
    out.cueSheet = {
      trackName: String(rawSheet.trackName || '').slice(0, 80),
      durationSec: clamp(Number(rawSheet.durationSec || DEMO_TRACK_DURATION_SEC), 4, 3600),
      autoFollowCam: out.ptzControl.runMode === 'explore' ? false : rawAutoCam,
      autoFollowLight: typeof rawSheet.autoFollowLight === 'boolean' ? rawSheet.autoFollowLight : legacyAuto,
      snapToMarker: typeof rawSheet.snapToMarker === 'boolean' ? rawSheet.snapToMarker : true,
      markers: Array.isArray(rawSheet.markers)
        ? sortMarkers(rawSheet.markers)
        : (migrated ? migrated.markers : defaultDemoMarkers()),
      cameraCues: Array.isArray(rawSheet.cameraCues)
        ? sortCameraCues(rawSheet.cameraCues)
        : (migrated ? migrated.cameraCues : defaultDemoCameraCues()),
      lightingCues: Array.isArray(rawSheet.lightingCues)
        ? sortLightingCues(rawSheet.lightingCues)
        : (migrated ? migrated.lightingCues : defaultDemoLightingCues()),
    };
  }
  return out;
}

function encodeShareHash(state) {
  try {
    const json = JSON.stringify(state);
    const bytes = new TextEncoder().encode(json);
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin);
  } catch (e) {
    return '';
  }
}

function decodeShareHash(str) {
  try {
    const bin = atob(str);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch (e) {
    return null;
  }
}

export function createStudioController({
  lightingEngine,
  cameraRig,
  multiview,
  getPeople,
  getConductor,
  onResizeRequest,
  onFocusMainCamera,
  onSwitchToStudioRole,
}) {
  let studioState = loadStudioState();
  let selectedFixtureId = studioState.lighting.fixtures[0]?.id || null;

  function loadStudioState() {
    const query = new URLSearchParams(location.search);
    const hash = new URLSearchParams(location.hash.replace(/^#/, ''));
    let loaded = null;
    if (hash.has('studioJson')) {
      loaded = decodeShareHash(hash.get('studioJson'));
    }
    if (!loaded) {
      try {
        loaded = JSON.parse(localStorage.getItem(STUDIO_STORE_KEY) || 'null');
      } catch (e) {}
    }
    const merged = mergeStudioState(loaded);
    if (query.get('role') === 'studio' || query.get('studio') === '1') {
      merged.role = 'studio';
      merged.monitorOpen = true;
    } else if (query.get('role') === 'team') {
      merged.role = 'team';
    }
    if (query.get('monitor') === '1') merged.monitorOpen = true;
    if (query.get('monitor') === '0') merged.monitorOpen = false;
    return merged;
  }

  function cleanStudioState(st = studioState) {
    return {
      ...st,
      cameras: (st.cameras || []).map((c) => {
        const { _trackTight, ...rest } = c;
        return rest;
      }),
    };
  }

  function saveStudioState() {
    try {
      localStorage.setItem(STUDIO_STORE_KEY, JSON.stringify(cleanStudioState(studioState)));
    } catch (e) {}
  }

  function scheduleSaveStudioState() {
    clearTimeout(saveDebounceTimer);
    saveDebounceTimer = setTimeout(saveStudioState, 400);
  }

  // ---------- DOM 참조 ----------
  const appEl = document.getElementById('app');
  const toolbarEl = document.getElementById('studioToolbar');
  const secStudioEl = document.getElementById('secStudio');
  const dockEl = document.getElementById('studioDock');

  let pgmCanvas = null;
  let camCanvases = new Map();
  let opticsDom = null;
  let padKnob = null;
  let padActive = false;
  let lastOpticsCardKey = '';

  // ---------- 음악 원음 & 분리 큐시트 재생 상태 (DOM 리렌더와 분리) ----------
  const audioEl = document.createElement('audio');
  audioEl.preload = 'metadata';
  let dockTab = 'ptz'; // 'ptz' | 'cam_cue' | 'light_cue'
  let audioObjectUrl = null;
  let audioLoaded = false;
  let audioTrackLabel = studioState.cueSheet.trackName || '';
  let playbackRate = 1;
  let audioMuted = false;
  let waveformPeaks = extractWaveformPeaksFromPcm(null, 160);
  let playing = false;
  let virtualTimeSec = 0;
  let useAudioClock = false;
  let recording = false;
  let autoAssignMode = 'smart';
  let punchShotId = '';
  let punchTransition = 'cut';
  let lastTriggeredCamCueId = null;
  let lastTriggeredLightCueId = null;
  let showCamPaste = false;
  let showLightPaste = false;
  let camCueIoMessage = '';
  let lightCueIoMessage = '';
  let lastWaveDrawMs = 0;
  let lastScrolledCamCueId = null;
  let lastScrolledLightCueId = null;
  let lastRenderedDockTab = dockTab;

  // ---------- PS 조이스틱 · 가상 듀얼스틱 · 모먼트/오토모드 상태 ----------
  let saveDebounceTimer = null;
  let prevGamepadMask = 0;
  let lastGamepadConnected = false;
  let gamepadInfo = { connected: false, label: '', lx: 0, ly: 0, rx: 0, ry: 0, l2: 0, r2: 0 };
  const virtualStick = { lx: 0, ly: 0, zoom: 0, draggingStick: false, draggingZoom: false };
  const keyboardPtz = { left: false, right: false, up: false, down: false, zoomIn: false, zoomOut: false, shift: false };
  let manualOverrideCamId = null;
  let livePoseMode = '';
  let momentToast = '';
  const glideAnchorPoses = new Map(); // `${cueId}` -> 시작 포즈 스냅샷
  const motionRec = { active: false, camId: null, startSec: 0, lastSampleSec: -1, samples: [] };

  const isStudio = () => studioState.role === 'studio';
  const activeCamCfg = () => studioState.cameras.find((c) => c.id === studioState.activeCam) || studioState.cameras[0];
  const selectedFixture = () => studioState.lighting.fixtures.find((f) => f.id === selectedFixtureId) || studioState.lighting.fixtures[0] || null;
  const isCueTab = (tab = dockTab) => tab === 'cam_cue' || tab === 'light_cue';

  function getCueDurationSec() {
    if (audioLoaded && Number.isFinite(audioEl.duration) && audioEl.duration > 0) {
      return audioEl.duration;
    }
    const camCues = studioState.cueSheet.cameraCues || [];
    const lightCues = studioState.cueSheet.lightingCues || [];
    const markers = studioState.cueSheet.markers || [];
    const maxTime = Math.max(
      0,
      camCues.length ? camCues[camCues.length - 1].timeSec : 0,
      lightCues.length ? lightCues[lightCues.length - 1].timeSec : 0,
      markers.length ? markers[markers.length - 1].timeSec : 0,
    );
    return Math.max(studioState.cueSheet.durationSec || DEMO_TRACK_DURATION_SEC, maxTime + 6);
  }

  function getCurrentTimeSec() {
    if (audioLoaded && useAudioClock && !audioEl.paused) {
      return Number.isFinite(audioEl.currentTime) ? audioEl.currentTime : virtualTimeSec;
    }
    return virtualTimeSec;
  }

  audioEl.addEventListener('loadedmetadata', () => {
    if (Number.isFinite(audioEl.duration) && audioEl.duration > 0) {
      studioState.cueSheet.durationSec = Math.round(audioEl.duration * 10) / 10;
      updateTransportUi();
      drawWaveformCanvas();
    }
  });

  audioEl.addEventListener('ended', () => {
    playing = false;
    useAudioClock = false;
    virtualTimeSec = getCueDurationSec();
    updateTransportUi();
    drawWaveformCanvas();
  });

  function applyLightingPresetSilent(presetId, { houseLevel = null, haze = null } = {}) {
    const p = LIGHTING_PRESETS[presetId];
    if (!p) return;
    studioState.lighting.presetId = p.id;
    studioState.lighting.houseLevel = houseLevel !== null && Number.isFinite(houseLevel) ? houseLevel : p.houseLevel;
    studioState.lighting.haze = haze !== null && Number.isFinite(haze) ? haze : p.haze;
    studioState.lighting.fixtures = p.fixtures.map((f) => ({ ...f, pos: [...f.pos], target: [...f.target] }));
    selectedFixtureId = studioState.lighting.fixtures[0]?.id || null;
    saveStudioState();
    syncEngines();
    renderLeftPanel();
  }

  function shotPoseOf(camCfg, shotId) {
    const sp = SHOT_PRESETS.find((x) => x.id === shotId);
    if (!sp || !camCfg) return null;
    const cond = getConductor ? getConductor() : { x: 0, z: 2.8 };
    const tgt = sp.target === 'conductor' ? [cond.x, 1.35, cond.z] : sp.target;
    const { panDeg, tiltDeg, dist } = aimAnglesToTarget(camCfg.pos, tgt);
    return normalizePose({
      panDeg,
      tiltDeg,
      focalMm35: clamp(Math.round((36 * dist) / sp.widthM), 16, 200),
      fStop: camCfg.fStop,
    });
  }

  function applyShotToCam(camCfg, shotId) {
    const pose = shotPoseOf(camCfg, shotId);
    if (!pose || !camCfg) return;
    camCfg.panDeg = pose.panDeg;
    camCfg.tiltDeg = pose.tiltDeg;
    camCfg.focalMm35 = pose.focalMm35;
  }

  function applyPoseToCam(camCfg, pose, { tight = true } = {}) {
    if (!camCfg || !pose) return;
    camCfg.modulation.enabled = false;
    camCfg.panDeg = clamp(Number(pose.panDeg) || 0, -165, 165);
    camCfg.tiltDeg = clamp(Number(pose.tiltDeg) || -6, -45, 45);
    camCfg.focalMm35 = clamp(Number(pose.focalMm35) || 35, 16, 220);
    if (Number.isFinite(pose.fStop)) {
      camCfg.fStop = clamp(Number(pose.fStop), 1.4, 16);
    }
    camCfg._trackTight = tight;
  }

  function snapshotCamPose(camCfg) {
    if (!camCfg) return null;
    return normalizePose({
      panDeg: camCfg.panDeg,
      tiltDeg: camCfg.tiltDeg,
      focalMm35: camCfg.focalMm35,
      fStop: camCfg.fStop,
    });
  }

  function syncDockCamClassesLite() {
    if (!dockEl) return;
    const pgmCam = studioState.cameras.find((c) => c.id === studioState.pgmCam) || studioState.cameras[0];
    const cam = activeCamCfg();
    const pgmTitle = dockEl.querySelector('.pgm-title');
    if (pgmTitle) pgmTitle.textContent = `주요 화각 · ${pgmCam.label} (${pgmCam.name})`;
    dockEl.querySelectorAll('[data-camtile]').forEach((tile) => {
      const id = tile.dataset.camtile;
      tile.classList.toggle('active', id === cam.id);
      tile.classList.toggle('pgm', id === pgmCam.id);
      const cObj = studioState.cameras.find((x) => x.id === id);
      const footZoom = tile.querySelector('.cam-tile-foot span:last-child');
      if (cObj && footZoom) footZoom.textContent = `${Math.round(cObj.focalMm35)}mm`;
    });
    const takeBtn = document.getElementById('btnTakePgm');
    if (takeBtn) {
      const isLive = cam.id === pgmCam.id;
      takeBtn.classList.toggle('on', isLive);
      takeBtn.textContent = isLive ? 'PGM 송출 중' : '주요 화각으로 전환';
    }
    if (dockTab === 'ptz') {
      const camHead = dockEl.querySelector('.ptz-panel-title');
      if (camHead) camHead.textContent = `${cam.label} (${cam.name}) PTZ 조작`;
      syncPvwSplitDom();
      const pEl = document.getElementById('camPan');
      const tEl = document.getElementById('camTilt');
      const fEl = document.getElementById('camFocal');
      const fsEl = document.getElementById('camFstop');
      if (pEl) pEl.value = cam.panDeg;
      if (tEl) tEl.value = cam.tiltDeg;
      if (fEl) fEl.value = cam.focalMm35;
      if (fsEl) fsEl.value = cam.fStop;
      const pv = document.getElementById('camPanVal');
      const tv = document.getElementById('camTiltVal');
      const fv = document.getElementById('camFocalVal');
      const fsv = document.getElementById('camFstopVal');
      if (pv) pv.textContent = `${Math.round(cam.panDeg)}°`;
      if (tv) tv.textContent = `${cam.tiltDeg.toFixed(1)}°`;
      if (fv) fv.textContent = `${Math.round(cam.focalMm35)}mm`;
      if (fsv) fsv.textContent = `F${cam.fStop.toFixed(1)}`;
      updatePadKnob();
      renderOpticsCard();
    }
  }

  function applyCameraCueAction(cue, { triggerMix = true, keepSelection = false } = {}) {
    if (!cue) return;
    const prevPgm = studioState.pgmCam;
    if (triggerMix && cue.transition === 'mix' && prevPgm !== cue.camId) {
      multiview.triggerMixTransition(450);
    }
    studioState.pgmCam = cue.camId;
    if (!keepSelection && !studioState.ptzControl.pvwSplit) {
      studioState.activeCam = cue.camId;
    }
    const camCfg = studioState.cameras.find((c) => c.id === cue.camId);
    if (camCfg) {
      const hasCustomPose = Boolean(cue.pose || (cue.motionKeyframes && cue.motionKeyframes.length >= 2));
      if (hasCustomPose) {
        if (!glideAnchorPoses.has(cue.id)) {
          glideAnchorPoses.set(cue.id, snapshotCamPose(camCfg));
        }
      } else if (cue.shotId) {
        camCfg.modulation.enabled = false;
        camCfg._trackTight = false;
        applyShotToCam(camCfg, cue.shotId);
      }
    }
    syncEngines();
    syncDockCamClassesLite();
  }

  function evaluatePoseForAllCameras(tSec, { forcePreview = false } = {}) {
    if (!forcePreview && !studioState.cueSheet.autoFollowCam) {
      livePoseMode = '';
      return;
    }
    const camCues = studioState.cueSheet.cameraCues || [];
    let anyChanged = false;
    let pgmMode = '';

    for (const c of studioState.cameras) {
      if (!forcePreview && c.id === manualOverrideCamId) continue;
      if (motionRec.active && c.id === motionRec.camId) continue;

      const camList = camCues.filter((q) => q.camId === c.id);
      const activeForCam = findActiveCue(camList, tSec);
      const activeIdx = activeForCam ? camList.findIndex((q) => q.id === activeForCam.id) : -1;
      const prevCueForCam = activeIdx > 0 ? camList[activeIdx - 1] : null;
      let fallbackPose = null;
      if (prevCueForCam && !getCueEndPose(prevCueForCam) && prevCueForCam.shotId) {
        fallbackPose = shotPoseOf(c, prevCueForCam.shotId);
      }
      if (!fallbackPose && activeForCam) {
        if (!glideAnchorPoses.has(activeForCam.id)) {
          const def = DEFAULT_CAMERAS.find((d) => d.id === c.id);
          glideAnchorPoses.set(activeForCam.id, snapshotCamPose(c) || snapshotCamPose(def));
        }
        fallbackPose = glideAnchorPoses.get(activeForCam.id);
      }
      const res = evaluateCameraPoseAtTime(camCues, c.id, tSec, {
        pgmCamId: studioState.pgmCam,
        prePositionWindowSec: 3.0,
        fallbackPose,
      });

      if (res && res.pose) {
        const isMoving = res.mode === 'glide' || res.mode === 'motion';
        applyPoseToCam(c, res.pose, { tight: isMoving || res.mode === 'pose' });
        if (c.id === studioState.pgmCam) pgmMode = res.mode;
        anyChanged = true;
      } else {
        c._trackTight = false;
      }
    }

    livePoseMode = pgmMode;
    if (anyChanged) {
      cameraRig.applyConfigs(studioState.cameras);
      if (dockTab === 'ptz') syncPtzLiveUi();
    }
  }

  function applyLightingCueAction(cue) {
    if (!cue || !cue.lightingPreset || !LIGHTING_PRESETS[cue.lightingPreset]) return;
    applyLightingPresetSilent(cue.lightingPreset, {
      houseLevel: cue.houseLevel,
      haze: cue.haze,
    });
  }

  function evaluateCueTimelines(tSec, { force = false, previewOnSeek = false } = {}) {
    if (studioState.cueSheet.autoFollowCam || previewOnSeek) {
      const camCues = studioState.cueSheet.cameraCues || [];
      const activeCam = findActiveCue(camCues, tSec);
      if (activeCam && (force || activeCam.id !== lastTriggeredCamCueId)) {
        const isNewCue = activeCam.id !== lastTriggeredCamCueId;
        lastTriggeredCamCueId = activeCam.id;
        // 새 큐 전환 시 리허설 수동 개입(Override) 자동 복귀
        if (isNewCue && manualOverrideCamId) {
          manualOverrideCamId = null;
          syncOverrideBannerDom();
        }
        applyCameraCueAction(activeCam, { triggerMix: !force });
      } else if (!activeCam && force) {
        lastTriggeredCamCueId = null;
      }
      evaluatePoseForAllCameras(tSec, { forcePreview: previewOnSeek });
    }
    if (studioState.cueSheet.autoFollowLight || previewOnSeek) {
      const lightCues = studioState.cueSheet.lightingCues || [];
      const activeLight = findActiveCue(lightCues, tSec);
      if (activeLight && (force || activeLight.id !== lastTriggeredLightCueId)) {
        lastTriggeredLightCueId = activeLight.id;
        applyLightingCueAction(activeLight);
      } else if (!activeLight && force) {
        lastTriggeredLightCueId = null;
      }
    }
  }

  function syncListActiveState(listEl, activeCue, lastScrolledId, setLastScrolled) {
    if (!listEl) return;
    let activeRow = null;
    listEl.querySelectorAll('.cue-item').forEach((row) => {
      const isAct = Boolean(activeCue && row.dataset.cueid === activeCue.id);
      row.classList.toggle('active', isAct);
      if (isAct) activeRow = row;
    });
    if (activeRow && activeCue.id !== lastScrolledId) {
      setLastScrolled(activeCue.id);
      const top = activeRow.offsetTop - listEl.offsetTop;
      const bottom = top + activeRow.offsetHeight;
      if (top < listEl.scrollTop) listEl.scrollTop = top;
      else if (bottom > listEl.scrollTop + listEl.clientHeight) listEl.scrollTop = bottom - listEl.clientHeight;
    }
  }

  function updateTransportUi() {
    if (!dockEl) return;
    const t = getCurrentTimeSec();
    const dur = getCueDurationSec();
    const camCues = studioState.cueSheet.cameraCues || [];
    const lightCues = studioState.cueSheet.lightingCues || [];
    const markers = studioState.cueSheet.markers || [];
    const activeCamCue = findActiveCue(camCues, t);
    const activeLightCue = findActiveCue(lightCues, t);
    const nextCamCue = findNextCue(camCues, t);
    const nextLightCue = findNextCue(lightCues, t);

    const playBtn = document.getElementById('cueMiniPlayBtn');
    if (playBtn) {
      playBtn.textContent = playing ? '일시정지' : '재생';
      playBtn.classList.toggle('on', playing);
    }
    const playBtnMain = document.getElementById('cuePlayBtn');
    if (playBtnMain) {
      playBtnMain.textContent = playing ? '일시정지' : '재생';
      playBtnMain.classList.toggle('on', playing);
    }
    const timeEl = document.getElementById('cueTimeText');
    if (timeEl) {
      timeEl.textContent = `${formatTimecode(t, { showTenths: true })} / ${formatTimecode(dur, { showTenths: true })}`;
    }
    const titleEl = document.getElementById('cueActiveTitle');
    if (titleEl) {
      const camTxt = activeCamCue ? `${activeCamCue.camId.toUpperCase()} ${activeCamCue.label}` : '카메라 대기';
      const lightName = activeLightCue ? (LIGHTING_PRESETS[activeLightCue.lightingPreset]?.name || activeLightCue.lightingPreset) : '조명 고정';
      titleEl.textContent = `${camTxt} · ${lightName}`;
    }
    const nextEl = document.getElementById('cueNextBadge');
    if (nextEl) {
      const nextTarget = dockTab === 'light_cue' ? nextLightCue : nextCamCue;
      if (nextTarget) {
        const tag = dockTab === 'light_cue'
          ? (LIGHTING_PRESETS[nextTarget.cue.lightingPreset]?.name || '조명')
          : nextTarget.cue.camId.toUpperCase();
        nextEl.textContent = `다음 ${tag} · ${nextTarget.inSec.toFixed(1)}s`;
        nextEl.classList.toggle('soon', nextTarget.inSec <= 3.5);
      } else {
        nextEl.textContent = '마지막 큐';
        nextEl.classList.remove('soon');
      }
    }

    syncListActiveState(
      document.getElementById('camCueList'),
      activeCamCue,
      lastScrolledCamCueId,
      (id) => { lastScrolledCamCueId = id; },
    );
    syncListActiveState(
      document.getElementById('lightCueList'),
      activeLightCue,
      lastScrolledLightCueId,
      (id) => { lastScrolledLightCueId = id; },
    );

    const markerListEl = document.getElementById('markerList');
    if (markerListEl) {
      const nearMk = findNearestMarker(markers, t, 0.4);
      markerListEl.querySelectorAll('.marker-item').forEach((row) => {
        row.classList.toggle('near', Boolean(nearMk && row.dataset.markerid === nearMk.id));
      });
    }
  }

  function drawWaveformCanvas() {
    const cv = document.getElementById('cueWaveCanvas');
    if (!cv) return;
    const w = Math.max(200, Math.round(cv.clientWidth || 320));
    const h = 88;
    if (cv.width !== w || cv.height !== h) {
      cv.width = w;
      cv.height = h;
    }
    const ctx = cv.getContext('2d');
    if (!ctx) return;

    const dur = Math.max(0.1, getCueDurationSec());
    const t = getCurrentTimeSec();
    const prog = clamp(t / dur, 0, 1);

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#0d0f12';
    ctx.fillRect(0, 0, w, h);

    // 1) 상단 레인 (y: 2..15): 카메라 큐 구간 컬러 바 + 모먼트/모션 표시
    const camColors = { cam1: '#ef4444', cam2: '#38bdf8', cam3: '#f59e0b' };
    const camCues = studioState.cueSheet.cameraCues || [];
    ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
    ctx.fillRect(0, 2, w, 12);
    for (let i = 0; i < camCues.length; i++) {
      const cue = camCues[i];
      const nextTime = i + 1 < camCues.length ? camCues[i + 1].timeSec : dur;
      const x1 = clamp((cue.timeSec / dur) * w, 0, w - 2);
      const x2 = clamp((nextTime / dur) * w, x1 + 3, w);
      const col = camColors[cue.camId] || '#ffffff';
      ctx.fillStyle = col;
      ctx.globalAlpha = 0.28;
      ctx.fillRect(x1, 3, Math.max(2, x2 - x1 - 1), 10);
      ctx.globalAlpha = 1;
      ctx.fillRect(x1, 2, 2, 13);

      // 모션 테이크 구간 하이라이트
      if (cue.motionKeyframes && cue.motionKeyframes.length >= 2) {
        const motDur = cue.motionKeyframes[cue.motionKeyframes.length - 1].dt || 0;
        const xEnd = clamp(((cue.timeSec + motDur) / dur) * w, x1 + 4, w);
        ctx.fillStyle = '#fde047';
        ctx.fillRect(x1, 2, Math.max(3, xEnd - x1), 2.5);
      } else if (cue.pose) {
        // 조이스틱 포즈 모먼트 골드 점
        ctx.fillStyle = '#fde047';
        ctx.beginPath();
        ctx.arc(x1 + 1, 5, 2.3, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 2) 중앙 영역 (y: 18..69): 오디오 파형 막대
    const peaks = waveformPeaks || [];
    const n = peaks.length || 1;
    const barW = w / n;
    const midY = 44;
    const maxAmp = 22;
    for (let i = 0; i < n; i++) {
      const x = i * barW;
      const amp = Math.max(2, peaks[i] * maxAmp);
      const played = i / n <= prog;
      ctx.fillStyle = played ? '#38bdf8' : '#2b3240';
      ctx.fillRect(x, midY - amp, Math.max(1, barW - 1), amp * 2);
    }

    // 3) 음악 기점 마커 (민트 점선 + 중앙 다이아몬드)
    for (const m of studioState.cueSheet.markers || []) {
      const mx = clamp((m.timeSec / dur) * w, 3, w - 3);
      ctx.save();
      ctx.strokeStyle = 'rgba(52, 211, 153, 0.52)';
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 2]);
      ctx.beginPath();
      ctx.moveTo(mx, 15);
      ctx.lineTo(mx, 72);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = '#34d399';
      ctx.beginPath();
      ctx.moveTo(mx, 16);
      ctx.lineTo(mx + 4, 21);
      ctx.lineTo(mx, 26);
      ctx.lineTo(mx - 4, 21);
      ctx.closePath();
      ctx.fill();
    }

    // 4) 하단 레인 (y: 74..86): 조명 큐 구간 컬러 바
    const lightColors = {
      rehearsal: '#94a3b8',
      broadcast: '#60a5fa',
      concert_warm: '#f59e0b',
      solo_focus: '#a855f7',
      dramatic: '#22d3ee',
    };
    const lightCues = studioState.cueSheet.lightingCues || [];
    ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
    ctx.fillRect(0, 74, w, 12);
    for (let i = 0; i < lightCues.length; i++) {
      const lc = lightCues[i];
      const nextTime = i + 1 < lightCues.length ? lightCues[i + 1].timeSec : dur;
      const x1 = clamp((lc.timeSec / dur) * w, 0, w - 2);
      const x2 = clamp((nextTime / dur) * w, x1 + 3, w);
      const col = lightColors[lc.lightingPreset] || '#cbd5e1';
      ctx.fillStyle = col;
      ctx.globalAlpha = 0.34;
      ctx.fillRect(x1, 75, Math.max(2, x2 - x1 - 1), 10);
      ctx.globalAlpha = 1;
      ctx.fillRect(x1, 73, 2, 13);
    }

    // 5) 현재 재생 헤드
    const px = clamp(prog * w, 1, w - 1);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(px, 0);
    ctx.lineTo(px, h);
    ctx.stroke();
  }

  function seekTo(sec, { applyCue = true, preview = applyCue } = {}) {
    const dur = getCueDurationSec();
    const t = clamp(Number(sec) || 0, 0, dur);
    virtualTimeSec = t;
    if (audioLoaded) {
      try { audioEl.currentTime = t; } catch (e) {}
    }
    lastTriggeredCamCueId = null;
    lastTriggeredLightCueId = null;
    manualOverrideCamId = null;
    glideAnchorPoses.clear();
    if (applyCue) {
      evaluateCueTimelines(t, { force: true, previewOnSeek: Boolean(preview) });
      if (preview) cameraRig.applyConfigs(studioState.cameras, { instant: true });
    }
    syncOverrideBannerDom();
    updateTransportUi();
    drawWaveformCanvas();
  }

  function startPlayback() {
    const dur = getCueDurationSec();
    if (virtualTimeSec >= dur - 0.15) {
      seekTo(0, { applyCue: studioState.cueSheet.autoFollowCam });
    }
    playing = true;
    if (audioLoaded) {
      try {
        audioEl.currentTime = virtualTimeSec;
        audioEl.playbackRate = playbackRate;
        audioEl.muted = audioMuted;
        const p = audioEl.play();
        if (p && typeof p.then === 'function') {
          useAudioClock = true;
          p.catch(() => { useAudioClock = false; });
        } else {
          useAudioClock = true;
        }
      } catch (e) {
        useAudioClock = false;
      }
    } else {
      useAudioClock = false;
    }
    if (studioState.cueSheet.autoFollowCam || studioState.cueSheet.autoFollowLight) {
      evaluateCueTimelines(getCurrentTimeSec(), { force: true });
    }
    updateTransportUi();
  }

  function pausePlayback() {
    if (audioLoaded && useAudioClock) {
      virtualTimeSec = Number.isFinite(audioEl.currentTime) ? audioEl.currentTime : virtualTimeSec;
    }
    if (motionRec.active) stopAndSaveMotionTake();
    playing = false;
    useAudioClock = false;
    try { audioEl.pause(); } catch (e) {}
    updateTransportUi();
    drawWaveformCanvas();
  }

  function togglePlayback() {
    if (playing) pausePlayback();
    else startPlayback();
    return playing;
  }

  function loadDemoAudioTrack() {
    pausePlayback();
    if (audioObjectUrl) {
      try { URL.revokeObjectURL(audioObjectUrl); } catch (e) {}
    }
    const { url, durationSec, peaks } = createDemoTrackBlobUrl(DEMO_TRACK_DURATION_SEC);
    audioObjectUrl = url;
    audioEl.src = url;
    audioLoaded = true;
    waveformPeaks = peaks;
    audioTrackLabel = '리허설 데모 원음 (48초)';
    studioState.cueSheet.trackName = audioTrackLabel;
    studioState.cueSheet.durationSec = durationSec;
    if (!studioState.cueSheet.markers.length) {
      studioState.cueSheet.markers = defaultDemoMarkers();
    }
    if (!studioState.cueSheet.cameraCues.length) {
      studioState.cueSheet.cameraCues = defaultDemoCameraCues();
    }
    if (!studioState.cueSheet.lightingCues.length) {
      studioState.cueSheet.lightingCues = defaultDemoLightingCues();
    }
    saveStudioState();
    seekTo(0, { applyCue: true });
    if (studioState.monitorOpen) renderDock();
  }

  async function loadUserAudioFile(file) {
    if (!file) return;
    pausePlayback();
    if (audioObjectUrl) {
      try { URL.revokeObjectURL(audioObjectUrl); } catch (e) {}
    }
    audioObjectUrl = URL.createObjectURL(file);
    audioEl.src = audioObjectUrl;
    audioLoaded = true;
    audioTrackLabel = file.name;
    studioState.cueSheet.trackName = file.name.slice(0, 80);
    camCueIoMessage = `원음 불러옴: ${file.name}`;
    lightCueIoMessage = `원음 불러옴: ${file.name}`;
    try {
      const buf = await file.arrayBuffer();
      const decoded = await decodeAudioPeaks(buf, 160);
      waveformPeaks = decoded.peaks;
      if (decoded.durationSec > 0) {
        studioState.cueSheet.durationSec = Math.round(decoded.durationSec * 10) / 10;
      }
    } catch (e) {
      waveformPeaks = extractWaveformPeaksFromPcm(null, 160);
    }
    saveStudioState();
    seekTo(0, { applyCue: true });
    if (studioState.monitorOpen) renderDock();
  }

  function syncEngines({ instantCam = false } = {}) {
    lightingEngine.setSelectedFixture(isStudio() ? selectedFixtureId : null);
    const impact = lightingEngine.applyState(studioState.lighting, getPeople());
    cameraRig.setShowFrustums(studioState.showFrustums);
    cameraRig.setShowBodies(studioState.showCameraBodies);
    cameraRig.setSelection(studioState.activeCam, studioState.pgmCam);
    cameraRig.applyConfigs(studioState.cameras, { instant: instantCam });
    updateImpactUi(impact);
  }

  function updateLayoutClasses() {
    appEl.classList.toggle('monitor-open', Boolean(studioState.monitorOpen));
    renderToolbar();
    if (onResizeRequest) onResizeRequest();
  }

  function renderToolbar() {
    if (!toolbarEl) return;
    toolbarEl.innerHTML = `
      <button id="btnToggleFrustum" class="${studioState.showFrustums ? 'frustum-on' : ''}">화각 범위 ${studioState.showFrustums ? '켜짐' : '꺼짐'}</button>
      <button id="btnToggleMonitor" class="${studioState.monitorOpen ? 'on' : ''}">${studioState.monitorOpen ? '모니터 닫기' : '모니터 열기'}</button>
    `;
    document.getElementById('btnToggleFrustum').addEventListener('click', () => {
      studioState.showFrustums = !studioState.showFrustums;
      saveStudioState();
      syncEngines();
      renderToolbar();
      renderLeftPanel();
    });
    document.getElementById('btnToggleMonitor').addEventListener('click', () => {
      setMonitorOpen(!studioState.monitorOpen);
    });
  }

  function updateImpactUi(impact) {
    const bar = document.getElementById('studioImpactBar');
    if (!bar || !impact) return;
    const c = impact.counts;
    bar.innerHTML = `
      <span class="impact-chip ok">적정 ${c.balanced}명</span>
      <span class="impact-chip under">어두움 ${c.under}명</span>
      <span class="impact-chip hot">과노출 ${c.hot}명</span>
      <span class="impact-chip backlit">역광 ${c.backlit}명</span>
      <span class="impact-chip">평균 ${impact.avgFrontLux}lx · ${impact.avgKelvin}K · 명암비 ${impact.keyFillRatio}:1</span>
    `;
  }

  function renderLeftPanel() {
    if (!secStudioEl) return;
    const presetName = LIGHTING_PRESETS[studioState.lighting.presetId]?.name || '사용자 설정';

    if (!isStudio()) {
      secStudioEl.innerHTML = `
        <h2>6. 카메라 화각 &amp; 조명 상태</h2>
        <div class="studio-role-badge team">참가팀 모드 · 화각/영향 확인 전용</div>
        <p class="hint">조명과 카메라 세부 조작은 <b>방송실 스튜디오팀</b> 전용이에요. 우리 팀 배치에 카메라 화각 범위(CAM 1~3)가 잘 들어오는지 확인해 보세요.</p>
        <div class="studio-subbox">
          <div style="font-size:13px;font-weight:700;margin-bottom:6px">적용 중인 조명 씬: ${presetName}</div>
          <div class="impact-bar" id="studioImpactBar"></div>
          <label class="toggle"><input type="checkbox" id="teamFrustumChk" ${studioState.showFrustums ? 'checked' : ''}> 3D 화면에 카메라 화각 범위(CAM 1~3) 표시</label>
          <label class="toggle"><input type="checkbox" id="teamHeatChk" ${studioState.lighting.showHeatmap ? 'checked' : ''}> 무대 조명 영향도(밝기 분포) 보기</label>
          <div class="row">
            <button id="teamOpenMonBtn" class="primary">${studioState.monitorOpen ? '우측 화각 모니터 닫기' : '우측 화각 모니터 열기'}</button>
            <button id="switchStudioBtn">방송실 스튜디오팀으로 전환</button>
          </div>
        </div>
      `;
      document.getElementById('teamFrustumChk').addEventListener('change', (e) => {
        studioState.showFrustums = e.target.checked;
        saveStudioState();
        syncEngines();
        renderToolbar();
      });
      document.getElementById('teamHeatChk').addEventListener('change', (e) => {
        studioState.lighting.showHeatmap = e.target.checked;
        saveStudioState();
        syncEngines();
      });
      document.getElementById('teamOpenMonBtn').addEventListener('click', () => setMonitorOpen(!studioState.monitorOpen));
      document.getElementById('switchStudioBtn').addEventListener('click', () => {
        if (onSwitchToStudioRole) onSwitchToStudioRole();
        else setRole('studio');
      });
      updateImpactUi(lightingEngine.getImpactSummary());
      return;
    }

    const fx = selectedFixture();
    if (fx && !selectedFixtureId) selectedFixtureId = fx.id;

    secStudioEl.innerHTML = `
      <h2>6. 미니 무대 조명 설계 툴</h2>
      <div class="studio-role-badge studio">방송실 스튜디오팀 · 전체 컨트롤</div>

      <div class="studio-subbox">
        <h3>조명 씬 프리셋</h3>
        <div class="studio-presets">
          ${Object.values(LIGHTING_PRESETS).map((p) => `
            <button data-lpreset="${p.id}" class="${studioState.lighting.presetId === p.id ? 'on' : ''}">${p.name}</button>
          `).join('')}
        </div>
        <div class="studio-slider-row">
          <label>하우스 밝기</label>
          <input type="range" id="lHouseSlider" min="0" max="1.2" step="0.02" value="${studioState.lighting.houseLevel}">
          <span class="val" id="lHouseVal">${Math.round(studioState.lighting.houseLevel * 100)}%</span>
        </div>
        <div class="studio-slider-row">
          <label>헤이즈 빔</label>
          <input type="range" id="lHazeSlider" min="0" max="1" step="0.02" value="${studioState.lighting.haze}">
          <span class="val" id="lHazeVal">${Math.round(studioState.lighting.haze * 100)}%</span>
        </div>
        <label class="toggle"><input type="checkbox" id="lHeatChk" ${studioState.lighting.showHeatmap ? 'checked' : ''}> 조도 영향도 히트맵 표시</label>
        <label class="toggle"><input type="checkbox" id="lTrussChk" ${studioState.lighting.showTruss !== false ? 'checked' : ''}> 무대 트러스/바 표시</label>
        <div class="impact-bar" id="studioImpactBar"></div>
      </div>

      <div class="studio-subbox">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
          <h3 style="margin:0">개별 조명 기구 (${studioState.lighting.fixtures.length}/8)</h3>
          <div style="display:flex;gap:4px">
            <button class="sm" id="fxAddBtn" ${studioState.lighting.fixtures.length >= 8 ? 'disabled' : ''}>+ 추가</button>
            <button class="sm" id="fxDelBtn" ${studioState.lighting.fixtures.length <= 1 ? 'disabled' : ''}>삭제</button>
          </div>
        </div>
        <div class="fx-list">
          ${studioState.lighting.fixtures.map((item) => {
            const c = kelvinToRgb(item.kelvin);
            const dotColor = item.gel || `rgb(${c.r},${c.g},${c.b})`;
            return `
              <button class="fx-item ${item.id === selectedFixtureId ? 'active' : ''}" data-fxid="${item.id}">
                <span class="fx-swatch" style="background:${dotColor}"></span>
                <span>${item.name}</span>
                <span class="fx-meta">${item.enabled === false ? 'OFF' : Math.round(item.dimmer * 100) + '% · ' + item.kelvin + 'K'}</span>
              </button>
            `;
          }).join('')}
        </div>

        ${fx ? `
          <div style="margin-top:9px;padding-top:8px;border-top:1px solid var(--line)">
            <div class="row" style="margin-top:0">
              <label>상태</label>
              <button class="sm ${fx.enabled !== false ? 'on' : ''}" id="fxToggleBtn">${fx.enabled !== false ? '켜짐 (ON)' : '꺼짐 (OFF)'}</button>
              <select id="fxTypeSel">
                <option value="spot" ${fx.type === 'spot' ? 'selected' : ''}>Spot (스팟)</option>
                <option value="wash" ${fx.type === 'wash' ? 'selected' : ''}>Wash (워시)</option>
                <option value="back" ${fx.type === 'back' ? 'selected' : ''}>Back (림/역광)</option>
                <option value="cyc" ${fx.type === 'cyc' ? 'selected' : ''}>Cyc (배경막)</option>
              </select>
            </div>
            <div class="studio-slider-row">
              <label>디머 밝기</label>
              <input type="range" id="fxDimmer" min="0" max="1.2" step="0.02" value="${fx.dimmer}">
              <span class="val" id="fxDimmerVal">${Math.round(fx.dimmer * 100)}%</span>
            </div>
            <div class="studio-slider-row">
              <label>빔 각도</label>
              <input type="range" id="fxAngle" min="12" max="82" step="1" value="${fx.angleDeg}">
              <span class="val" id="fxAngleVal">${Math.round(fx.angleDeg)}°</span>
            </div>
            <div class="studio-slider-row">
              <label>소프트니스</label>
              <input type="range" id="fxPenumbra" min="0.05" max="1" step="0.05" value="${fx.penumbra}">
              <span class="val" id="fxPenumbraVal">${Math.round(fx.penumbra * 100)}%</span>
            </div>
            <div class="studio-slider-row">
              <label>색온도</label>
              <input type="range" id="fxKelvin" min="2500" max="8500" step="100" value="${fx.kelvin}">
              <span class="val" id="fxKelvinVal">${fx.kelvin}K</span>
            </div>
            <div class="gel-row">
              <span style="font-size:12px;color:var(--muted);min-width:44px">컬러 젤</span>
              ${GEL_SWATCHES.map((g) => `
                <button class="gel-btn ${(fx.gel || null) === g.hex ? 'on' : ''}"
                  data-gel="${g.hex || ''}"
                  title="${g.name}"
                  style="background:${g.hex || 'linear-gradient(135deg,#ffd39b,#ffffff,#b3d8ff)'}"></button>
              `).join('')}
            </div>
            <div class="studio-slider-row">
              <label>기구 좌우 X</label>
              <input type="range" id="fxPosX" min="-10" max="10" step="0.2" value="${fx.pos[0]}">
              <span class="val" id="fxPosXVal">${fx.pos[0].toFixed(1)}m</span>
            </div>
            <div class="studio-slider-row">
              <label>기구 높이 Y</label>
              <input type="range" id="fxPosY" min="2.0" max="8.8" step="0.2" value="${fx.pos[1]}">
              <span class="val" id="fxPosYVal">${fx.pos[1].toFixed(1)}m</span>
            </div>
            <div class="studio-slider-row">
              <label>기구 앞뒤 Z</label>
              <input type="range" id="fxPosZ" min="-4.2" max="12.0" step="0.2" value="${fx.pos[2]}">
              <span class="val" id="fxPosZVal">${fx.pos[2].toFixed(1)}m</span>
            </div>
            <div class="studio-slider-row">
              <label>조준 좌우 X</label>
              <input type="range" id="fxTgtX" min="-9" max="9" step="0.2" value="${fx.target[0]}">
              <span class="val" id="fxTgtXVal">${fx.target[0].toFixed(1)}m</span>
            </div>
            <div class="studio-slider-row">
              <label>조준 앞뒤 Z</label>
              <input type="range" id="fxTgtZ" min="-4" max="5" step="0.2" value="${fx.target[2]}">
              <span class="val" id="fxTgtZVal">${fx.target[2].toFixed(1)}m</span>
            </div>
            <p class="hint">3D 화면에서 조명 기구나 노란 조준점을 직접 끌어 옮길 수도 있어요.</p>
          </div>
        ` : ''}
      </div>

      <div class="studio-subbox">
        <h3>스튜디오 프리셋 저장 / 공유</h3>
        <div class="studio-io-row">
          <button id="studioExportBtn">JSON 내보내기</button>
          <button id="studioImportBtn">JSON 불러오기</button>
          <button id="studioShareBtn">공유 링크 복사</button>
          <button id="studioResetBtn">스튜디오 초기화</button>
        </div>
        <input type="file" id="studioFileInput" accept="application/json" hidden>
        <p class="hint" id="studioIoMsg"></p>
      </div>
    `;

    // 이벤트 연결
    secStudioEl.querySelectorAll('[data-lpreset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = LIGHTING_PRESETS[btn.dataset.lpreset];
        if (!p) return;
        studioState.lighting.presetId = p.id;
        studioState.lighting.houseLevel = p.houseLevel;
        studioState.lighting.haze = p.haze;
        studioState.lighting.fixtures = p.fixtures.map((f) => ({ ...f, pos: [...f.pos], target: [...f.target] }));
        selectedFixtureId = studioState.lighting.fixtures[0]?.id || null;
        saveStudioState();
        syncEngines();
        renderLeftPanel();
      });
    });

    const bindRange = (id, valId, fmt, onChange) => {
      const el = document.getElementById(id);
      const valEl = document.getElementById(valId);
      if (!el) return;
      el.addEventListener('input', () => {
        const v = Number(el.value);
        if (valEl) valEl.textContent = fmt(v);
        onChange(v);
        saveStudioState();
        syncEngines();
      });
    };

    bindRange('lHouseSlider', 'lHouseVal', (v) => `${Math.round(v * 100)}%`, (v) => {
      studioState.lighting.houseLevel = v;
      studioState.lighting.presetId = 'custom';
    });
    bindRange('lHazeSlider', 'lHazeVal', (v) => `${Math.round(v * 100)}%`, (v) => {
      studioState.lighting.haze = v;
    });

    document.getElementById('lHeatChk').addEventListener('change', (e) => {
      studioState.lighting.showHeatmap = e.target.checked;
      saveStudioState();
      syncEngines();
    });
    document.getElementById('lTrussChk').addEventListener('change', (e) => {
      studioState.lighting.showTruss = e.target.checked;
      saveStudioState();
      syncEngines();
    });

    secStudioEl.querySelectorAll('[data-fxid]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedFixtureId = btn.dataset.fxid;
        syncEngines();
        renderLeftPanel();
      });
    });

    document.getElementById('fxAddBtn').addEventListener('click', () => {
      if (studioState.lighting.fixtures.length >= 8) return;
      const n = studioState.lighting.fixtures.length + 1;
      const id = 'fx' + Date.now().toString(36).slice(-4);
      studioState.lighting.fixtures.push({
        id,
        name: `추가 스팟 ${n}`,
        type: 'spot',
        enabled: true,
        pos: [0, 7.1, 1.0],
        target: [0, 1.3, -1.0],
        dimmer: 0.8,
        angleDeg: 34,
        penumbra: 0.5,
        kelvin: 5200,
        gel: null,
      });
      selectedFixtureId = id;
      saveStudioState();
      syncEngines();
      renderLeftPanel();
    });

    document.getElementById('fxDelBtn').addEventListener('click', () => {
      if (studioState.lighting.fixtures.length <= 1) return;
      studioState.lighting.fixtures = studioState.lighting.fixtures.filter((f) => f.id !== selectedFixtureId);
      selectedFixtureId = studioState.lighting.fixtures[0]?.id || null;
      saveStudioState();
      syncEngines();
      renderLeftPanel();
    });

    if (fx) {
      document.getElementById('fxToggleBtn').addEventListener('click', () => {
        fx.enabled = fx.enabled === false;
        saveStudioState();
        syncEngines();
        renderLeftPanel();
      });
      document.getElementById('fxTypeSel').addEventListener('change', (e) => {
        fx.type = e.target.value;
        saveStudioState();
        syncEngines();
        renderLeftPanel();
      });
      bindRange('fxDimmer', 'fxDimmerVal', (v) => `${Math.round(v * 100)}%`, (v) => { fx.dimmer = v; });
      bindRange('fxAngle', 'fxAngleVal', (v) => `${Math.round(v)}°`, (v) => { fx.angleDeg = v; });
      bindRange('fxPenumbra', 'fxPenumbraVal', (v) => `${Math.round(v * 100)}%`, (v) => { fx.penumbra = v; });
      bindRange('fxKelvin', 'fxKelvinVal', (v) => `${Math.round(v)}K`, (v) => { fx.kelvin = v; });
      bindRange('fxPosX', 'fxPosXVal', (v) => `${v.toFixed(1)}m`, (v) => { fx.pos[0] = v; });
      bindRange('fxPosY', 'fxPosYVal', (v) => `${v.toFixed(1)}m`, (v) => { fx.pos[1] = v; });
      bindRange('fxPosZ', 'fxPosZVal', (v) => `${v.toFixed(1)}m`, (v) => { fx.pos[2] = v; });
      bindRange('fxTgtX', 'fxTgtXVal', (v) => `${v.toFixed(1)}m`, (v) => { fx.target[0] = v; });
      bindRange('fxTgtZ', 'fxTgtZVal', (v) => `${v.toFixed(1)}m`, (v) => { fx.target[2] = v; });

      secStudioEl.querySelectorAll('[data-gel]').forEach((btn) => {
        btn.addEventListener('click', () => {
          fx.gel = btn.dataset.gel || null;
          saveStudioState();
          syncEngines();
          renderLeftPanel();
        });
      });
    }

    document.getElementById('studioExportBtn').addEventListener('click', () => {
      const payload = JSON.stringify(cleanStudioState(studioState), null, 2);
      const blob = new Blob([payload], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `stage-studio-preset-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
      document.getElementById('studioIoMsg').textContent = '스튜디오 JSON 프리셋 파일을 내려받았어요.';
    });

    const fileInput = document.getElementById('studioFileInput');
    document.getElementById('studioImportBtn').addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        studioState = mergeStudioState({ ...parsed, role: studioState.role, monitorOpen: studioState.monitorOpen });
        selectedFixtureId = studioState.lighting.fixtures[0]?.id || null;
        saveStudioState();
        syncEngines({ instantCam: true });
        renderLeftPanel();
        renderDock();
        document.getElementById('studioIoMsg').textContent = '스튜디오 JSON 프리셋을 불러왔어요.';
      } catch (e) {
        document.getElementById('studioIoMsg').textContent = '올바른 스튜디오 JSON 파일이 아니에요.';
      }
      fileInput.value = '';
    });

    document.getElementById('studioShareBtn').addEventListener('click', async () => {
      const encoded = encodeShareHash(cleanStudioState(studioState));
      const url = new URL(location.href);
      url.searchParams.set('role', 'studio');
      url.hash = `studioJson=${encoded}`;
      try {
        await navigator.clipboard.writeText(url.toString());
        document.getElementById('studioIoMsg').textContent = '현재 조명·카메라 프리셋 링크를 복사했어요.';
      } catch (e) {
        location.hash = `studioJson=${encoded}`;
        document.getElementById('studioIoMsg').textContent = '주소창 해시(#studioJson)에 프리셋을 담았어요. 주소를 복사해 주세요.';
      }
    });

    document.getElementById('studioResetBtn').addEventListener('click', () => {
      if (!confirm('조명과 PTZ 카메라 3대 설정을 초기 상태로 되돌릴까요?')) return;
      const role = studioState.role;
      const open = studioState.monitorOpen;
      studioState = defaultStudioState();
      studioState.role = role;
      studioState.monitorOpen = open;
      selectedFixtureId = studioState.lighting.fixtures[0]?.id || null;
      saveStudioState();
      syncEngines({ instantCam: true });
      renderLeftPanel();
      renderDock();
    });

    updateImpactUi(lightingEngine.getImpactSummary());
  }

  function renderOpticsCard() {
    if (!opticsDom) return;
    const cam = activeCamCfg();
    const snap = cameraRig.getOpticsSnapshot(cam.id);
    if (!snap) return;
    const { optics, description } = snap;
    const dofTxt = Number.isFinite(optics.dofM)
      ? `${optics.dofM.toFixed(1)}m (${optics.nearM.toFixed(1)}~${optics.farM.toFixed(1)}m)`
      : `∞ (${optics.nearM.toFixed(1)}m~)`;

    opticsDom.innerHTML = `
      <div class="shot-head">
        <span class="shot-name">${description.shotLabel}</span>
        <span class="dof-badge">${description.dofLabel}</span>
      </div>
      <div class="optics-grid">
        <div><span>초점거리 · 줌 배율</span><b>${Math.round(optics.focalMm35)}mm (${optics.zoomRatio.toFixed(1)}x)</b></div>
        <div><span>수평 / 수직 화각</span><b>${optics.hFovDeg.toFixed(1)}° / ${optics.vFovDeg.toFixed(1)}°</b></div>
        <div><span>피사계 심도 (F${optics.fStop.toFixed(1)})</span><b>${dofTxt}</b></div>
        <div><span>피사체 프레임 폭 (${optics.subjectDistM.toFixed(1)}m)</span><b>가로 ${optics.frameWidthM.toFixed(1)}m × ${optics.frameHeightM.toFixed(1)}m</b></div>
      </div>
      <p class="optics-explain">${description.perspectiveNote} ${description.dofAdvice}</p>
    `;
  }

  function updatePadKnob() {
    if (!padKnob) return;
    const cam = activeCamCfg();
    const xPct = clamp(50 + (cam.panDeg / 90) * 44, 6, 94);
    const yPct = clamp(50 - (cam.tiltDeg / 35) * 44, 6, 94);
    padKnob.style.left = `${xPct}%`;
    padKnob.style.top = `${yPct}%`;
  }

  const SHOT_NAMES = Object.fromEntries(SHOT_PRESETS.map((s) => [s.id, s.name]));
  const CAM_CYCLE = { cam1: 'cam2', cam2: 'cam3', cam3: 'cam1' };

  function syncDockTabCounts() {
    if (!dockEl) return;
    const camBtn = dockEl.querySelector('[data-docktab="cam_cue"]');
    if (camBtn) camBtn.textContent = `카메라 큐 (${studioState.cueSheet.cameraCues.length})`;
    const lightBtn = dockEl.querySelector('[data-docktab="light_cue"]');
    if (lightBtn) lightBtn.textContent = `조명 큐 (${studioState.cueSheet.lightingCues.length})`;
  }

  function findCueForMarker(marker) {
    if (!marker) return null;
    return (studioState.cueSheet.cameraCues || []).find(
      (c) => c.markerId === marker.id || Math.abs(c.timeSec - marker.timeSec) <= 0.25,
    ) || null;
  }

  function dropMusicMarker(customLabel = '') {
    const t = Math.round(getCurrentTimeSec() * 10) / 10;
    const markers = studioState.cueSheet.markers || [];
    const near = findNearestMarker(markers, t, 0.25);
    let targetMarker = near;
    if (near) {
      if (customLabel) {
        near.label = String(customLabel).trim().slice(0, 48);
        studioState.cueSheet.markers = sortMarkers(markers);
      }
      camCueIoMessage = `${formatTimecode(near.timeSec)} 기점("${near.label}")이 이미 있습니다.`;
    } else {
      targetMarker = normalizeMarker({
        id: `mk_${Date.now().toString(36)}`,
        timeSec: t,
        label: customLabel || `기점 ${markers.length + 1}`,
      }, markers.length);
      studioState.cueSheet.markers = sortMarkers([...markers, targetMarker]);
      camCueIoMessage = `${formatTimecode(t)} 음악 기점을 마킹했어요. [1/2/3]이나 자동 배치를 눌러 카메라를 지정하세요.`;
    }
    saveStudioState();
    if (studioState.monitorOpen) {
      if (dockTab === 'cam_cue') {
        refreshMarkerListDom();
        const msgEl = document.getElementById('camCueIoMsg');
        if (msgEl) msgEl.textContent = camCueIoMessage;
      }
      if (isCueTab()) drawWaveformCanvas();
      updateTransportUi();
    }
    return targetMarker;
  }

  function assignCameraToMarker(markerId, camId, { shotId = punchShotId, transition = punchTransition } = {}) {
    if (!['cam1', 'cam2', 'cam3'].includes(camId)) return null;
    const marker = (studioState.cueSheet.markers || []).find((m) => m.id === markerId);
    if (!marker) return null;

    let resolvedShot = shotId || '';
    if (!resolvedShot) {
      const label = String(marker.label || '');
      if (camId === 'cam2' && /피아노|반주|건반/.test(label)) resolvedShot = 'piano';
      else if (camId === 'cam2' && /지휘|사인/.test(label)) resolvedShot = 'conductor';
      else if (camId === 'cam3' && /솔로|독창|클로즈/.test(label)) resolvedShot = 'closeup';
      else if (camId === 'cam1' && /전주|엔딩|전체|풀샷/.test(label)) resolvedShot = 'wide';
    }

    const updated = upsertCameraCueAtTime(studioState.cueSheet.cameraCues, {
      markerId: marker.id,
      timeSec: marker.timeSec,
      camId,
      shotId: resolvedShot,
      transition: transition || 'cut',
      label: marker.label,
      note: '기점 마커 배정',
    });
    studioState.cueSheet.cameraCues = updated;
    const assignedCue = updated.find((c) => c.markerId === marker.id) || null;

    const prevPgm = studioState.pgmCam;
    if (transition === 'mix' && prevPgm !== camId) {
      multiview.triggerMixTransition(450);
    }
    studioState.pgmCam = camId;
    studioState.activeCam = camId;
    const camCfg = studioState.cameras.find((c) => c.id === camId);
    if (resolvedShot && camCfg) applyShotToCam(camCfg, resolvedShot);
    lastTriggeredCamCueId = assignedCue?.id || null;
    camCueIoMessage = `${formatTimecode(marker.timeSec)} "${marker.label}" → ${camId.toUpperCase()} 지정`;

    saveStudioState();
    syncEngines();
    syncDockCamClassesLite();
    syncDockTabCounts();
    if (dockTab === 'cam_cue') {
      refreshMarkerListDom();
      refreshCamCueListDom();
      const msgEl = document.getElementById('camCueIoMsg');
      if (msgEl) msgEl.textContent = camCueIoMessage;
    }
    if (isCueTab()) drawWaveformCanvas();
    updateTransportUi();
    return assignedCue;
  }

  function autoAssignMarkerCameras({ mode = autoAssignMode, overwrite = false } = {}) {
    studioState.cueSheet.cameraCues = autoAssignCamerasToMarkers(
      studioState.cueSheet.markers,
      studioState.cueSheet.cameraCues,
      { mode, overwrite },
    );
    camCueIoMessage = overwrite
      ? `전체 기점(${studioState.cueSheet.markers.length}개) 기준으로 카메라 큐를 새로 배치했어요.`
      : `비어 있는 기점에 카메라(${mode === 'smart' ? '스마트 추천' : mode})를 자동 배치했어요.`;
    lastTriggeredCamCueId = null;
    if (studioState.cueSheet.autoFollowCam) {
      evaluateCueTimelines(getCurrentTimeSec(), { force: true });
    }
    saveStudioState();
    syncDockTabCounts();
    if (dockTab === 'cam_cue') {
      refreshMarkerListDom();
      refreshCamCueListDom();
      const msgEl = document.getElementById('camCueIoMsg');
      if (msgEl) msgEl.textContent = camCueIoMessage;
    }
    if (isCueTab()) drawWaveformCanvas();
    updateTransportUi();
    return studioState.cueSheet.cameraCues;
  }

  function autoAssignMarkerLighting({ overwrite = false } = {}) {
    studioState.cueSheet.lightingCues = autoAssignLightingToMarkers(
      studioState.cueSheet.markers,
      studioState.cueSheet.lightingCues,
      { overwrite },
    );
    lightCueIoMessage = overwrite
      ? '음악 기점 기준으로 조명 큐를 새로 배치했어요.'
      : '음악 기점을 참고해 조명 큐를 보충했어요.';
    lastTriggeredLightCueId = null;
    if (studioState.cueSheet.autoFollowLight) {
      evaluateCueTimelines(getCurrentTimeSec(), { force: true });
    }
    saveStudioState();
    syncDockTabCounts();
    if (dockTab === 'light_cue') {
      refreshLightCueListDom();
      const msgEl = document.getElementById('lightCueIoMsg');
      if (msgEl) msgEl.textContent = lightCueIoMessage;
    }
    if (isCueTab()) drawWaveformCanvas();
    updateTransportUi();
    return studioState.cueSheet.lightingCues;
  }

  function recordCameraCue(camId, { shotId = punchShotId, transition = punchTransition, label = '', note = '카메라 기록' } = {}) {
    if (!['cam1', 'cam2', 'cam3'].includes(camId)) return null;
    const rawT = Math.round(getCurrentTimeSec() * 10) / 10;
    const snapMk = studioState.cueSheet.snapToMarker
      ? findNearestMarker(studioState.cueSheet.markers, rawT, 0.4)
      : null;
    const timeSec = snapMk ? snapMk.timeSec : rawT;
    const resolvedLabel = String(label || '').trim()
      || (snapMk ? snapMk.label : `라이브 전환 · ${camId.toUpperCase()}`);

    const updated = upsertCameraCueAtTime(studioState.cueSheet.cameraCues, {
      markerId: snapMk ? snapMk.id : null,
      timeSec,
      camId,
      shotId: shotId || '',
      transition: transition || 'cut',
      label: resolvedLabel,
      note: snapMk ? `${note} (기점 스냅)` : note,
    });
    studioState.cueSheet.cameraCues = updated;
    const savedCue = updated.find(
      (c) => (snapMk && c.markerId === snapMk.id) || Math.abs(c.timeSec - timeSec) <= 0.25,
    ) || null;

    const prevPgm = studioState.pgmCam;
    if (transition === 'mix' && prevPgm !== camId) {
      multiview.triggerMixTransition(450);
    }
    studioState.pgmCam = camId;
    studioState.activeCam = camId;
    const camCfg = studioState.cameras.find((c) => c.id === camId);
    if (shotId && camCfg) applyShotToCam(camCfg, shotId);
    lastTriggeredCamCueId = savedCue?.id || null;
    camCueIoMessage = `${formatTimecode(timeSec)} ${camId.toUpperCase()} 카메라 큐 기록${snapMk ? ' (기점 스냅)' : ''}`;

    saveStudioState();
    syncEngines();
    syncDockCamClassesLite();
    syncDockTabCounts();
    if (dockTab === 'cam_cue') {
      refreshMarkerListDom();
      refreshCamCueListDom();
      const msgEl = document.getElementById('camCueIoMsg');
      if (msgEl) msgEl.textContent = camCueIoMessage;
    }
    if (isCueTab()) drawWaveformCanvas();
    updateTransportUi();
    return savedCue;
  }

  function recordLightingCue(presetId = null, { label = '', houseLevel = null, haze = null, applyNow = true } = {}) {
    const fallbackPreset = studioState.lighting.presetId && LIGHTING_PRESETS[studioState.lighting.presetId]
      ? studioState.lighting.presetId
      : 'rehearsal';
    const resolvedPreset = presetId && LIGHTING_PRESETS[presetId] ? presetId : fallbackPreset;
    const rawT = Math.round(getCurrentTimeSec() * 10) / 10;
    const snapMk = studioState.cueSheet.snapToMarker
      ? findNearestMarker(studioState.cueSheet.markers, rawT, 0.4)
      : null;
    const timeSec = snapMk ? snapMk.timeSec : rawT;
    const presetTitle = LIGHTING_PRESETS[resolvedPreset]?.name || resolvedPreset;
    const resolvedLabel = String(label || '').trim()
      || (snapMk ? `${snapMk.label} · ${presetTitle}` : presetTitle);

    const updated = upsertLightingCueAtTime(studioState.cueSheet.lightingCues, {
      markerId: snapMk ? snapMk.id : null,
      timeSec,
      lightingPreset: resolvedPreset,
      houseLevel,
      haze,
      label: resolvedLabel,
      note: snapMk ? '조명 기록 (기점 스냅)' : '조명 기록',
    });
    studioState.cueSheet.lightingCues = updated;
    const savedCue = updated.find(
      (c) => (snapMk && c.markerId === snapMk.id) || Math.abs(c.timeSec - timeSec) <= 0.25,
    ) || null;

    if (applyNow) {
      applyLightingPresetSilent(resolvedPreset, { houseLevel, haze });
    } else {
      saveStudioState();
    }
    lastTriggeredLightCueId = savedCue?.id || null;
    lightCueIoMessage = `${formatTimecode(timeSec)} "${presetTitle}" 조명 큐 기록`;

    saveStudioState();
    syncDockTabCounts();
    if (dockTab === 'light_cue') {
      refreshLightCueListDom();
      const msgEl = document.getElementById('lightCueIoMsg');
      if (msgEl) msgEl.textContent = lightCueIoMessage;
    }
    if (isCueTab()) drawWaveformCanvas();
    updateTransportUi();
    return savedCue;
  }

  function renderMarkerListMarkup() {
    const markers = studioState.cueSheet.markers || [];
    const curT = getCurrentTimeSec();
    const near = findNearestMarker(markers, curT, 0.4);
    const studioMode = isStudio();
    if (!markers.length) {
      return '<div style="font-size:11.5px;color:#8f98a8;padding:6px">마킹된 기점이 없습니다. 재생 중 <b>M</b> 키 또는 <b>+ 기점</b>을 눌러 구간을 찍어 보세요.</div>';
    }
    return markers.map((m) => {
      const assigned = findCueForMarker(m);
      const activeCam = assigned?.camId || '';
      return `
        <div class="marker-item ${near && near.id === m.id ? 'near' : ''}" data-markerid="${m.id}">
          <button class="marker-time-btn" data-mkseek="${m.id}" title="해당 기점으로 이동">${formatTimecode(m.timeSec, { showTenths: true })}</button>
          <input type="text" class="marker-label-input" data-mklabel="${m.id}" value="${escHtml(m.label)}" maxlength="40" ${studioMode ? '' : 'readonly'}>
          <div class="marker-cam-btns">
            ${studioMode ? `
              <button class="marker-cam-chip cam1 ${activeCam === 'cam1' ? 'assigned' : ''}" data-mkcam="${m.id}:cam1" title="CAM 1 지정">1</button>
              <button class="marker-cam-chip cam2 ${activeCam === 'cam2' ? 'assigned' : ''}" data-mkcam="${m.id}:cam2" title="CAM 2 지정">2</button>
              <button class="marker-cam-chip cam3 ${activeCam === 'cam3' ? 'assigned' : ''}" data-mkcam="${m.id}:cam3" title="CAM 3 지정">3</button>
            ` : `<span class="cue-cam-pill ${activeCam || 'cam1'}" style="opacity:${activeCam ? 1 : 0.35}">${activeCam ? activeCam.toUpperCase() : '-'}</span>`}
          </div>
          ${studioMode ? `<button class="cue-del-btn" data-mkdel="${m.id}" title="기점 삭제">×</button>` : '<span></span>'}
        </div>
      `;
    }).join('');
  }

  function bindMarkerListEvents() {
    const listEl = document.getElementById('markerList');
    if (!listEl) return;
    listEl.querySelectorAll('[data-mkseek]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mk = studioState.cueSheet.markers.find((x) => x.id === btn.dataset.mkseek);
        if (mk) seekTo(mk.timeSec, { applyCue: true });
      });
    });
    listEl.querySelectorAll('[data-mklabel]').forEach((inp) => {
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') inp.blur();
      });
      inp.addEventListener('change', () => {
        const mk = studioState.cueSheet.markers.find((x) => x.id === inp.dataset.mklabel);
        if (!mk) return;
        const oldLabel = mk.label;
        const nextLabel = inp.value.trim().slice(0, 40) || oldLabel;
        mk.label = nextLabel;
        inp.value = nextLabel;
        studioState.cueSheet.cameraCues.forEach((c) => {
          if (c.markerId === mk.id && c.label === oldLabel) c.label = nextLabel;
        });
        saveStudioState();
        refreshCamCueListDom();
        updateTransportUi();
      });
    });
    listEl.querySelectorAll('[data-mkcam]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [markerId, camId] = btn.dataset.mkcam.split(':');
        assignCameraToMarker(markerId, camId);
      });
    });
    listEl.querySelectorAll('[data-mkdel]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.mkdel;
        studioState.cueSheet.markers = studioState.cueSheet.markers.filter((m) => m.id !== id);
        studioState.cueSheet.cameraCues.forEach((c) => { if (c.markerId === id) c.markerId = null; });
        saveStudioState();
        refreshMarkerListDom();
        drawWaveformCanvas();
        updateTransportUi();
      });
    });
  }

  function refreshMarkerListDom() {
    const listEl = document.getElementById('markerList');
    if (!listEl) return;
    listEl.innerHTML = renderMarkerListMarkup();
    bindMarkerListEvents();
    const countEl = document.getElementById('markerCountBadge');
    if (countEl) countEl.textContent = `${studioState.cueSheet.markers.length}개`;
    const legendEl = document.getElementById('waveMarkerLegendCount');
    if (legendEl) legendEl.textContent = `◆ 음악 기점 (${studioState.cueSheet.markers.length})`;
  }

  function renderCamCueListMarkup() {
    const cues = studioState.cueSheet.cameraCues || [];
    const curT = getCurrentTimeSec();
    const active = findActiveCue(cues, curT);
    const studioMode = isStudio();
    if (!cues.length) {
      return '<div style="font-size:12px;color:#8f98a8;padding:8px">카메라 큐가 없습니다. 위 기점 버튼 [1][2][3]이나 빠른 기록을 눌러 추가하세요.</div>';
    }
    return cues.map((c) => {
      const motDur = c.motionKeyframes && c.motionKeyframes.length >= 2
        ? c.motionKeyframes[c.motionKeyframes.length - 1].dt
        : 0;
      const tags = [
        c.shotId ? (SHOT_NAMES[c.shotId] || c.shotId) : '',
        c.motionKeyframes ? `모션 ${motDur.toFixed(1)}s` : (c.pose ? `${Math.round(c.pose.focalMm35)}mm 포즈` : ''),
        c.moveSec > 0 ? `Glide ${c.moveSec.toFixed(1)}s` : '',
        c.transition === 'mix' ? '디졸브' : '컷',
        c.note || '',
      ].filter(Boolean).join(' · ');
      return `
        <div class="cue-item ${active && active.id === c.id ? 'active' : ''}" data-cueid="${c.id}">
          <span class="cue-item-time">${formatTimecode(c.timeSec, { showTenths: true })}</span>
          <button class="cue-cam-pill ${c.camId}" data-camcycle="${c.id}" ${studioMode ? '' : 'disabled'} title="${studioMode ? '클릭하여 카메라 1→2→3 변경' : ''}">${c.camId.toUpperCase()}</button>
          <div class="cue-item-body">
            <span class="cue-item-label">${escHtml(c.label)}</span>
            <span class="cue-item-sub">${escHtml(tags)}</span>
          </div>
          ${studioMode ? `<button class="cue-del-btn" data-camcuedel="${c.id}" title="카메라 큐 삭제">×</button>` : '<span></span>'}
        </div>
      `;
    }).join('');
  }

  function bindCamCueListEvents() {
    const listEl = document.getElementById('camCueList');
    if (!listEl) return;
    listEl.querySelectorAll('.cue-item').forEach((row) => {
      row.addEventListener('click', (e) => {
        if (e.target.closest('[data-camcuedel]') || e.target.closest('[data-camcycle]')) return;
        const cue = studioState.cueSheet.cameraCues.find((x) => x.id === row.dataset.cueid);
        if (cue) seekTo(cue.timeSec, { applyCue: true });
      });
    });
    listEl.querySelectorAll('[data-camcycle]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!isStudio()) return;
        const cue = studioState.cueSheet.cameraCues.find((x) => x.id === btn.dataset.camcycle);
        if (!cue) return;
        cue.camId = CAM_CYCLE[cue.camId] || 'cam1';
        saveStudioState();
        applyCameraCueAction(cue, { triggerMix: false });
        refreshCamCueListDom();
        refreshMarkerListDom();
        drawWaveformCanvas();
        updateTransportUi();
      });
    });
    listEl.querySelectorAll('[data-camcuedel]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        studioState.cueSheet.cameraCues = studioState.cueSheet.cameraCues.filter((x) => x.id !== btn.dataset.camcuedel);
        saveStudioState();
        syncDockTabCounts();
        refreshCamCueListDom();
        refreshMarkerListDom();
        drawWaveformCanvas();
        updateTransportUi();
      });
    });
  }

  function refreshCamCueListDom() {
    const listEl = document.getElementById('camCueList');
    if (!listEl) return;
    listEl.innerHTML = renderCamCueListMarkup();
    bindCamCueListEvents();
    const countEl = document.getElementById('camCueCount');
    if (countEl) countEl.textContent = `${studioState.cueSheet.cameraCues.length}개`;
  }

  function renderLightCueListMarkup() {
    const cues = studioState.cueSheet.lightingCues || [];
    const curT = getCurrentTimeSec();
    const active = findActiveCue(cues, curT);
    const studioMode = isStudio();
    if (!cues.length) {
      return '<div style="font-size:12px;color:#8f98a8;padding:8px">조명 큐가 없습니다. 위 조명 씬 버튼이나 아래 추가 폼으로 등록하세요.</div>';
    }
    return cues.map((c) => {
      const presetName = LIGHTING_PRESETS[c.lightingPreset]?.name || c.lightingPreset;
      const tags = [
        c.houseLevel !== null ? `하우스 ${Math.round(c.houseLevel * 100)}%` : '',
        c.haze !== null ? `헤이즈 ${Math.round(c.haze * 100)}%` : '',
        c.note || '',
      ].filter(Boolean).join(' · ') || '조명 씬 프리셋 전환';
      return `
        <div class="cue-item light-row ${active && active.id === c.id ? 'active' : ''}" data-cueid="${c.id}">
          <span class="cue-item-time">${formatTimecode(c.timeSec, { showTenths: true })}</span>
          <span class="cue-light-pill ${c.lightingPreset}">${escHtml(presetName)}</span>
          <div class="cue-item-body">
            <span class="cue-item-label">${escHtml(c.label)}</span>
            <span class="cue-item-sub">${escHtml(tags)}</span>
          </div>
          ${studioMode ? `<button class="cue-del-btn" data-lightcuedel="${c.id}" title="조명 큐 삭제">×</button>` : '<span></span>'}
        </div>
      `;
    }).join('');
  }

  function bindLightCueListEvents() {
    const listEl = document.getElementById('lightCueList');
    if (!listEl) return;
    listEl.querySelectorAll('.cue-item').forEach((row) => {
      row.addEventListener('click', (e) => {
        if (e.target.closest('[data-lightcuedel]')) return;
        const cue = studioState.cueSheet.lightingCues.find((x) => x.id === row.dataset.cueid);
        if (cue) seekTo(cue.timeSec, { applyCue: true });
      });
    });
    listEl.querySelectorAll('[data-lightcuedel]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        studioState.cueSheet.lightingCues = studioState.cueSheet.lightingCues.filter((x) => x.id !== btn.dataset.lightcuedel);
        saveStudioState();
        syncDockTabCounts();
        refreshLightCueListDom();
        drawWaveformCanvas();
        updateTransportUi();
      });
    });
  }

  function refreshLightCueListDom() {
    const listEl = document.getElementById('lightCueList');
    if (!listEl) return;
    listEl.innerHTML = renderLightCueListMarkup();
    bindLightCueListEvents();
    const countEl = document.getElementById('lightCueCount');
    if (countEl) countEl.textContent = `${studioState.cueSheet.lightingCues.length}개`;
  }

  function renderCueAudioHeaderMarkup({ tabKind }) {
    const autoCam = studioState.cueSheet.autoFollowCam;
    const autoLight = studioState.cueSheet.autoFollowLight;
    return `
      <h3>원음 트랙 · 3트랙 파형 (카메라 / 기점 / 조명)</h3>
      <div class="cue-row">
        <button id="cueUploadAudioBtn">원음 파일 올리기</button>
        <button id="cueDemoAudioBtn" class="sec-on">데모 원음(48초)</button>
        <select id="cueRateSel" title="재생 속도">
          <option value="0.75" ${playbackRate === 0.75 ? 'selected' : ''}>0.75x</option>
          <option value="1" ${playbackRate === 1 ? 'selected' : ''}>1.0x</option>
          <option value="1.25" ${playbackRate === 1.25 ? 'selected' : ''}>1.25x</option>
        </select>
        <button id="cueMuteBtn" class="${audioMuted ? 'on' : ''}">${audioMuted ? '음소거됨' : '소리 켜짐'}</button>
        <input type="file" id="cueAudioFileInput" accept="audio/*" hidden>
      </div>
      <div class="cue-track-name" id="cueTrackName">${audioLoaded ? escHtml(audioTrackLabel) : '원음 없음 · 가상 타이머로 시뮬레이션 가능'}</div>

      <div class="cue-wave-wrap">
        <canvas id="cueWaveCanvas" title="클릭하거나 끌어서 재생 위치 이동"></canvas>
        <div class="cue-wave-legend">
          <span>상단: 카메라</span>
          <span id="waveMarkerLegendCount" style="color:#6ee7b7">◆ 음악 기점 (${studioState.cueSheet.markers.length})</span>
          <span>하단: 조명</span>
        </div>
      </div>

      <div class="cue-row">
        <button id="cuePlayBtn" class="${playing ? 'on' : ''}">${playing ? '일시정지' : '재생'}</button>
        <button id="cueRewindBtn">처음</button>
        ${tabKind === 'cam_cue' ? `
          <label style="display:inline-flex;align-items:center;gap:5px;font-size:11.5px;color:#cbd2df;cursor:pointer">
            <input type="checkbox" id="cueAutoFollowCamChk" ${autoCam ? 'checked' : ''}> 카메라 자동 추적
          </label>
        ` : `
          <label style="display:inline-flex;align-items:center;gap:5px;font-size:11.5px;color:#cbd2df;cursor:pointer">
            <input type="checkbox" id="cueAutoFollowLightChk" ${autoLight ? 'checked' : ''}> 조명 자동 추적
          </label>
        `}
      </div>
    `;
  }

  function bindCueAudioHeaderEvents({ tabKind }) {
    const audioInp = document.getElementById('cueAudioFileInput');
    document.getElementById('cueUploadAudioBtn').addEventListener('click', () => audioInp.click());
    audioInp.addEventListener('change', () => {
      const f = audioInp.files?.[0];
      if (f) loadUserAudioFile(f);
      audioInp.value = '';
    });
    document.getElementById('cueDemoAudioBtn').addEventListener('click', () => loadDemoAudioTrack());
    document.getElementById('cueRateSel').addEventListener('change', (e) => {
      playbackRate = Number(e.target.value) || 1;
      audioEl.playbackRate = playbackRate;
    });
    document.getElementById('cueMuteBtn').addEventListener('click', () => {
      audioMuted = !audioMuted;
      audioEl.muted = audioMuted;
      renderDock();
    });
    document.getElementById('cuePlayBtn').addEventListener('click', () => togglePlayback());
    document.getElementById('cueRewindBtn').addEventListener('click', () => {
      pausePlayback();
      seekTo(0, { applyCue: true });
    });
    if (tabKind === 'cam_cue') {
      document.getElementById('cueAutoFollowCamChk').addEventListener('change', (e) => {
        if (e.target.checked) {
          setRunMode(studioState.ptzControl.runMode === 'auto' ? 'auto' : 'rehearsal', { rerender: false });
        } else {
          setRunMode('explore', { rerender: false });
        }
      });
    } else {
      document.getElementById('cueAutoFollowLightChk').addEventListener('change', (e) => {
        studioState.cueSheet.autoFollowLight = e.target.checked;
        saveStudioState();
      });
    }

    const waveCanvas = document.getElementById('cueWaveCanvas');
    let waveScrub = false;
    const seekFromPointer = (ev) => {
      const r = waveCanvas.getBoundingClientRect();
      const ratio = clamp((ev.clientX - r.left) / Math.max(1, r.width), 0, 1);
      seekTo(ratio * getCueDurationSec(), { applyCue: true });
    };
    waveCanvas.addEventListener('pointerdown', (ev) => {
      waveScrub = true;
      waveCanvas.setPointerCapture(ev.pointerId);
      seekFromPointer(ev);
    });
    waveCanvas.addEventListener('pointermove', (ev) => {
      if (waveScrub) seekFromPointer(ev);
    });
    waveCanvas.addEventListener('pointerup', () => { waveScrub = false; });
  }

  // ---------- PS 조이스틱 · 가상 듀얼스틱 · 모먼트 마킹 · 모션 녹화 · 리허설/오토 제어 ----------

  function setMomentToast(msg) {
    momentToast = String(msg || '');
    const el = document.getElementById('ptzMomentMsg');
    if (el) el.textContent = momentToast;
  }

  function syncGamepadStatusDom() {
    const dot = document.getElementById('gpStatusDot');
    const txt = document.getElementById('gpStatusText');
    if (dot) dot.classList.toggle('connected', Boolean(gamepadInfo.connected));
    if (txt) {
      txt.textContent = gamepadInfo.connected
        ? `${gamepadInfo.label || '컨트롤러'} 연결됨`
        : 'PS 패드 대기 (연결 후 버튼 1회 누름 · 가상 스틱/키보드 사용 가능)';
    }
  }

  function syncOverrideBannerDom() {
    const banner = document.getElementById('overrideBanner');
    if (!banner) return;
    const active = studioState.ptzControl.runMode === 'rehearsal' && Boolean(manualOverrideCamId);
    banner.hidden = !active;
    const labelEl = document.getElementById('overrideBannerText');
    if (labelEl && active) {
      labelEl.textContent = `${manualOverrideCamId.toUpperCase()} 수동 개입 중`;
    }
  }

  function syncStickIndicatorsDom() {
    const dotL = document.getElementById('gpLiveDotL');
    if (dotL) {
      const mx = clamp(gamepadInfo.lx, -1, 1);
      const my = clamp(gamepadInfo.ly, -1, 1);
      dotL.style.left = `${50 + mx * 40}%`;
      dotL.style.top = `${50 + my * 40}%`;
    }
    const zoomFill = document.getElementById('gpZoomBarFill');
    if (zoomFill) {
      const z = clamp((gamepadInfo.r2 - gamepadInfo.l2) + (-gamepadInfo.ry), -1, 1);
      const hPct = Math.min(50, Math.abs(z) * 50);
      zoomFill.style.height = `${hPct}%`;
      zoomFill.style.top = z >= 0 ? `${50 - hPct}%` : '50%';
    }
  }

  function syncPvwSplitDom() {
    const chk = document.getElementById('chkPvwSplit');
    if (chk) chk.checked = Boolean(studioState.ptzControl.pvwSplit);
    const ready = Boolean(studioState.ptzControl.pvwSplit && studioState.activeCam !== studioState.pgmCam);
    const cutBtn = document.getElementById('btnPgmCut');
    const mixBtn = document.getElementById('btnPgmMix');
    if (cutBtn) cutBtn.classList.toggle('ready', ready);
    if (mixBtn) mixBtn.classList.toggle('ready', ready);
  }

  function syncPtzLiveUi() {
    const cam = activeCamCfg();
    if (!cam) return;
    const panEl = document.getElementById('camPan');
    const tiltEl = document.getElementById('camTilt');
    const focalEl = document.getElementById('camFocal');
    if (panEl) panEl.value = cam.panDeg;
    if (tiltEl) tiltEl.value = cam.tiltDeg;
    if (focalEl) focalEl.value = cam.focalMm35;
    const panV = document.getElementById('camPanVal');
    const tiltV = document.getElementById('camTiltVal');
    const focalV = document.getElementById('camFocalVal');
    if (panV) panV.textContent = `${Math.round(cam.panDeg)}°`;
    if (tiltV) tiltV.textContent = `${cam.tiltDeg.toFixed(1)}°`;
    if (focalV) focalV.textContent = `${Math.round(cam.focalMm35)}mm`;

    updatePadKnob();
    if (dockEl) {
      const footZoom = dockEl.querySelector(`[data-camtile="${cam.id}"] .cam-tile-foot span:last-child`);
      if (footZoom) footZoom.textContent = `${Math.round(cam.focalMm35)}mm`;
    }

    syncStickIndicatorsDom();
    syncPvwSplitDom();
    syncOverrideBannerDom();
    if (dockTab === 'ptz') renderOpticsCard();
  }

  function setRunMode(mode, { rerender = true } = {}) {
    const next = ['explore', 'rehearsal', 'auto'].includes(mode) ? mode : 'explore';
    studioState.ptzControl.runMode = next;
    if (next === 'explore') {
      studioState.cueSheet.autoFollowCam = false;
      manualOverrideCamId = null;
      setMomentToast('탐색 모드: 조이스틱으로 자유롭게 구도를 잡고 △ 모먼트를 마킹하세요.');
    } else if (next === 'rehearsal') {
      studioState.cueSheet.autoFollowCam = true;
      manualOverrideCamId = null;
      setMomentToast('리허설 모드: 큐시트를 따라가며 스틱 입력 시 즉시 수동 개입합니다.');
    } else {
      studioState.cueSheet.autoFollowCam = true;
      studioState.cueSheet.autoFollowLight = true;
      manualOverrideCamId = null;
      if (motionRec.active) stopAndSaveMotionTake();
      setMomentToast('오토 쇼런 모드: 마킹된 모먼트·Glide·조명을 무인 완주합니다 (스틱 잠금).');
    }
    lastTriggeredCamCueId = null;
    if (next !== 'explore') {
      evaluateCueTimelines(getCurrentTimeSec(), { force: true });
    }
    saveStudioState();
    syncEngines();
    if (rerender && studioState.monitorOpen) renderDock();
    else {
      syncOverrideBannerDom();
      updateTransportUi();
    }
  }

  function setPvwSplit(on) {
    studioState.ptzControl.pvwSplit = Boolean(on);
    setMomentToast(
      studioState.ptzControl.pvwSplit
        ? 'PVW/PGM 분리 켜짐: 대기 카메라 구도를 잡고 CUT(×)/MIX(○)로 송출하세요.'
        : '직관 모드: 선택한 카메라가 즉시 PGM으로 조작됩니다.',
    );
    saveStudioState();
    syncEngines();
    syncPvwSplitDom();
  }

  function takeActiveToPgm(transition = 'cut') {
    if (!isStudio()) return;
    const camId = studioState.activeCam;
    const prevPgm = studioState.pgmCam;
    if (transition === 'mix' && prevPgm !== camId) {
      multiview.triggerMixTransition(450);
    }
    studioState.pgmCam = camId;
    if (recording) {
      recordCameraCue(camId, { transition, note: '라이브 송출 기록' });
      return;
    }
    saveStudioState();
    syncEngines();
    syncDockCamClassesLite();
    setMomentToast(`${camId.toUpperCase()} → PGM ${transition === 'mix' ? 'MIX(디졸브)' : 'CUT'} 송출`);
  }

  function markMoment({ label = '', transition = punchTransition, moveSec = studioState.ptzControl.glideSec } = {}) {
    if (!isStudio()) return null;
    const cam = activeCamCfg();
    if (!cam) return null;
    const pose = snapshotCamPose(cam);
    const rawT = Math.round(getCurrentTimeSec() * 10) / 10;
    const near = findNearestMarker(studioState.cueSheet.markers, rawT, 0.25);
    let marker = near;
    if (!marker) {
      const mCount = studioState.cueSheet.markers.length + 1;
      const mLabel = String(label || '').trim().slice(0, 40) || `모먼트 ${mCount} (${cam.label})`;
      marker = normalizeMarker({
        id: `mk_ptz_${Date.now().toString(36)}`,
        timeSec: rawT,
        label: mLabel,
      }, studioState.cueSheet.markers.length);
      studioState.cueSheet.markers = sortMarkers([...studioState.cueSheet.markers, marker]);
    } else if (label) {
      marker.label = String(label).trim().slice(0, 40);
      studioState.cueSheet.markers = sortMarkers(studioState.cueSheet.markers);
    }

    const glideVal = Math.max(0, Math.min(12, Math.round((Number(moveSec) || 0) * 10) / 10));
    const updated = upsertCameraCueAtTime(studioState.cueSheet.cameraCues, {
      markerId: marker.id,
      timeSec: marker.timeSec,
      camId: cam.id,
      shotId: '',
      transition: transition || 'cut',
      label: marker.label,
      note: glideVal > 0 ? '조이스틱 모먼트 (Glide)' : '조이스틱 모먼트',
      pose,
      moveSec: glideVal,
      motionKeyframes: null,
    });
    studioState.cueSheet.cameraCues = updated;
    const saved = updated.find((c) => c.markerId === marker.id || Math.abs(c.timeSec - marker.timeSec) <= 0.25) || null;
    if (saved) {
      lastTriggeredCamCueId = saved.id;
      glideAnchorPoses.set(saved.id, pose);
    }
    manualOverrideCamId = null;

    camCueIoMessage = `${formatTimecode(marker.timeSec)} ${cam.label} 모먼트 마킹 (${Math.round(pose.focalMm35)}mm · Glide ${glideVal}s)`;
    setMomentToast(camCueIoMessage);
    saveStudioState();
    syncDockTabCounts();
    syncOverrideBannerDom();
    if (dockTab === 'cam_cue') {
      refreshMarkerListDom();
      refreshCamCueListDom();
      const msgEl = document.getElementById('camCueIoMsg');
      if (msgEl) msgEl.textContent = camCueIoMessage;
    }
    if (isCueTab()) drawWaveformCanvas();
    updateTransportUi();
    return saved;
  }

  function overwriteActiveMomentPose() {
    if (!isStudio()) return null;
    const cam = activeCamCfg();
    if (!cam) return null;
    const curT = getCurrentTimeSec();
    const camCues = studioState.cueSheet.cameraCues || [];
    const activeAll = findActiveCue(camCues, curT);
    const activeForCam = findActiveCue(camCues.filter((c) => c.camId === cam.id), curT);
    const targetCue = (activeAll && activeAll.camId === cam.id ? activeAll : activeForCam) || activeAll;

    if (!targetCue) {
      return markMoment({ label: `${cam.label} 보정 모먼트` });
    }
    const nextPose = snapshotCamPose(cam);
    targetCue.camId = cam.id;
    targetCue.pose = nextPose;
    targetCue.motionKeyframes = null;
    targetCue.shotId = '';
    if (!targetCue.note) targetCue.note = '리허설 구도 보정';
    studioState.cueSheet.cameraCues = sortCameraCues(camCues);
    glideAnchorPoses.set(targetCue.id, nextPose);
    manualOverrideCamId = null;

    const msg = `${formatTimecode(targetCue.timeSec)} ${cam.label} "${targetCue.label}" 구도 덮어쓰기 완료`;
    camCueIoMessage = msg;
    setMomentToast(msg);
    saveStudioState();
    syncOverrideBannerDom();
    if (dockTab === 'cam_cue') {
      refreshCamCueListDom();
      const msgEl = document.getElementById('camCueIoMsg');
      if (msgEl) msgEl.textContent = msg;
    }
    if (isCueTab()) drawWaveformCanvas();
    updateTransportUi();
    return targetCue;
  }

  function stopAndSaveMotionTake() {
    if (!motionRec.active) return null;
    const cam = studioState.cameras.find((c) => c.id === motionRec.camId) || activeCamCfg();
    const curT = getCurrentTimeSec();
    const finalDt = Math.max(0.05, Math.round((curT - motionRec.startSec) * 100) / 100);
    if (cam) {
      motionRec.samples.push({
        dt: finalDt,
        panDeg: cam.panDeg,
        tiltDeg: cam.tiltDeg,
        focalMm35: cam.focalMm35,
        fStop: cam.fStop,
      });
    }
    const recCamId = cam?.id || motionRec.camId || 'cam1';
    const startSec = motionRec.startSec;
    const rawSamples = motionRec.samples;
    motionRec.active = false;
    motionRec.camId = null;
    motionRec.samples = [];

    const compressed = compressMotionSamples(rawSamples);
    const btnRec = document.getElementById('btnMotionRec');
    if (btnRec) {
      btnRec.classList.remove('on');
      btnRec.textContent = '● 모션 녹화 (□)';
    }

    if (!compressed || compressed.length < 2) {
      return markMoment({ moveSec: 0 });
    }

    const near = findNearestMarker(studioState.cueSheet.markers, startSec, 0.25);
    let marker = near;
    if (!marker) {
      marker = normalizeMarker({
        id: `mk_mot_${Date.now().toString(36)}`,
        timeSec: startSec,
        label: `모션 · ${recCamId.toUpperCase()}`,
      }, studioState.cueSheet.markers.length);
      studioState.cueSheet.markers = sortMarkers([...studioState.cueSheet.markers, marker]);
    }
    const motDur = compressed[compressed.length - 1].dt;
    const updated = upsertCameraCueAtTime(studioState.cueSheet.cameraCues, {
      markerId: marker.id,
      timeSec: marker.timeSec,
      camId: recCamId,
      shotId: '',
      transition: punchTransition || 'mix',
      label: marker.label,
      note: `모션 테이크 (${motDur.toFixed(1)}s · ${compressed.length}키)`,
      pose: normalizePose(compressed[0]),
      moveSec: 0,
      motionKeyframes: compressed,
    });
    studioState.cueSheet.cameraCues = updated;
    const saved = updated.find((c) => c.markerId === marker.id || Math.abs(c.timeSec - marker.timeSec) <= 0.25) || null;
    if (saved) lastTriggeredCamCueId = saved.id;

    camCueIoMessage = `${formatTimecode(startSec)} ${recCamId.toUpperCase()} 모션 테이크 저장 (${motDur.toFixed(1)}s · ${compressed.length}키프레임)`;
    setMomentToast(camCueIoMessage);
    saveStudioState();
    syncDockTabCounts();
    if (dockTab === 'cam_cue') {
      refreshMarkerListDom();
      refreshCamCueListDom();
      const msgEl = document.getElementById('camCueIoMsg');
      if (msgEl) msgEl.textContent = camCueIoMessage;
    }
    if (isCueTab()) drawWaveformCanvas();
    updateTransportUi();
    return saved;
  }

  function toggleMotionTakeRecording() {
    if (!isStudio()) return false;
    if (motionRec.active) {
      stopAndSaveMotionTake();
      return false;
    }
    if (studioState.ptzControl.runMode === 'auto') {
      setRunMode('rehearsal', { rerender: false });
    }
    if (!playing) startPlayback();
    const cam = activeCamCfg();
    const startSec = Math.round(getCurrentTimeSec() * 10) / 10;
    motionRec.active = true;
    motionRec.camId = cam.id;
    motionRec.startSec = startSec;
    motionRec.lastSampleSec = 0;
    motionRec.samples = [{
      dt: 0,
      panDeg: cam.panDeg,
      tiltDeg: cam.tiltDeg,
      focalMm35: cam.focalMm35,
      fStop: cam.fStop,
    }];
    const btnRec = document.getElementById('btnMotionRec');
    if (btnRec) {
      btnRec.classList.add('on');
      btnRec.textContent = '■ 녹화 중지 (□)';
    }
    setMomentToast(`${cam.label} 모션 테이크 녹화 시작 — 스틱으로 움직인 뒤 □를 다시 누르세요.`);
    return true;
  }

  function jumpToMoment(dir = 1) {
    const cues = studioState.cueSheet.cameraCues || [];
    const list = cues.length ? cues : (studioState.cueSheet.markers || []);
    if (!list.length) return null;
    const curT = getCurrentTimeSec();
    let target = null;
    if (dir < 0) {
      for (let i = list.length - 1; i >= 0; i--) {
        if (list[i].timeSec < curT - 0.25) { target = list[i]; break; }
      }
      if (!target) target = list[0];
    } else {
      for (let i = 0; i < list.length; i++) {
        if (list[i].timeSec > curT + 0.15) { target = list[i]; break; }
      }
      if (!target) target = list[list.length - 1];
    }
    if (target) {
      seekTo(target.timeSec, { applyCue: true, preview: true });
      setMomentToast(`${formatTimecode(target.timeSec)} "${target.label}" 모먼트로 이동`);
    }
    return target;
  }

  function resetActiveCameraPose() {
    if (!isStudio()) return;
    const cam = activeCamCfg();
    const def = DEFAULT_CAMERAS.find((d) => d.id === cam.id) || DEFAULT_CAMERAS[0];
    cam.modulation.enabled = false;
    cam.panDeg = def.panDeg;
    cam.tiltDeg = def.tiltDeg;
    cam.focalMm35 = def.focalMm35;
    cam._trackTight = true;
    cameraRig.applyConfigs(studioState.cameras);
    syncPtzLiveUi();
    scheduleSaveStudioState();
    setMomentToast(`${cam.label} 기본 화각으로 복원`);
  }

  function cycleSpeedPreset(dir = 1) {
    const gpCfg = studioState.ptzControl.gamepad;
    const idx = Math.max(0, SPEED_ORDER.indexOf(gpCfg.speedPreset));
    const nextIdx = clamp(idx + dir, 0, SPEED_ORDER.length - 1);
    gpCfg.speedPreset = SPEED_ORDER[nextIdx];
    saveStudioState();
    dockEl?.querySelectorAll('[data-gpspeed]').forEach((b) => {
      b.classList.toggle('sec-on', b.dataset.gpspeed === gpCfg.speedPreset);
    });
    setMomentToast(`스틱 감도: ${SPEED_PRESETS[gpCfg.speedPreset]?.label || gpCfg.speedPreset}`);
  }

  function cycleActiveCamera(dir = 1) {
    const ids = ['cam1', 'cam2', 'cam3'];
    const idx = Math.max(0, ids.indexOf(studioState.activeCam));
    const nextId = ids[(idx + dir + ids.length) % ids.length];
    selectCamera(nextId, { setPgm: !studioState.ptzControl.pvwSplit });
  }

  function setKeyboardPtz(key, down) {
    const k = String(key || '').toLowerCase();
    const on = Boolean(down);
    if (k === 'arrowleft') keyboardPtz.left = on;
    else if (k === 'arrowright') keyboardPtz.right = on;
    else if (k === 'arrowup') keyboardPtz.up = on;
    else if (k === 'arrowdown') keyboardPtz.down = on;
    else if (k === ']' || k === '=') keyboardPtz.zoomIn = on;
    else if (k === '[' || k === '-') keyboardPtz.zoomOut = on;
    else if (k === 'shift') keyboardPtz.shift = on;
    else if (k === 'clear') {
      keyboardPtz.left = keyboardPtz.right = keyboardPtz.up = keyboardPtz.down = false;
      keyboardPtz.zoomIn = keyboardPtz.zoomOut = keyboardPtz.shift = false;
    }
  }

  function readCombinedManualAxes() {
    const gpCfg = studioState.ptzControl.gamepad;
    let lx = virtualStick.lx;
    let ly = virtualStick.ly;
    let rx = 0;
    let ry = 0;
    let l2 = virtualStick.zoom < 0 ? Math.abs(virtualStick.zoom) : 0;
    let r2 = virtualStick.zoom > 0 ? Math.abs(virtualStick.zoom) : 0;

    if (gpCfg.enabled) {
      const gp = readActiveGamepad();
      if (gp.connected !== lastGamepadConnected || gp.label !== gamepadInfo.label) {
        lastGamepadConnected = gp.connected;
        gamepadInfo.connected = gp.connected;
        gamepadInfo.label = gp.label;
        syncGamepadStatusDom();
      }
      if (gp.connected) {
        const dz = gpCfg.deadzone;
        const cv = gpCfg.curve;
        lx = clamp(lx + applyDeadzoneCurve(gp.axes[0], dz, cv), -1, 1);
        ly = clamp(ly + applyDeadzoneCurve(gp.axes[1], dz, cv), -1, 1);
        rx = clamp(rx + applyDeadzoneCurve(gp.axes[2], dz, cv), -1, 1);
        ry = clamp(ry + applyDeadzoneCurve(gp.axes[3], dz, cv), -1, 1);
        l2 = clamp(l2 + (gp.l2 > dz ? gp.l2 : 0), 0, 1);
        r2 = clamp(r2 + (gp.r2 > dz ? gp.r2 : 0), 0, 1);

        const edges = extractButtonEdges(gp.buttons, prevGamepadMask);
        prevGamepadMask = edges.nextMask;
        for (const action of edges.actions) handleGamepadAction(action);
      } else {
        prevGamepadMask = 0;
      }
    }

    const kScale = keyboardPtz.shift ? 1.0 : 0.65;
    const kx = (keyboardPtz.right ? 1 : 0) - (keyboardPtz.left ? 1 : 0);
    const ky = (keyboardPtz.down ? 1 : 0) - (keyboardPtz.up ? 1 : 0);
    const kz = (keyboardPtz.zoomIn ? 1 : 0) - (keyboardPtz.zoomOut ? 1 : 0);
    lx = clamp(lx + kx * kScale, -1, 1);
    ly = clamp(ly + ky * kScale, -1, 1);
    if (kz > 0) r2 = clamp(r2 + kScale, 0, 1);
    if (kz < 0) l2 = clamp(l2 + kScale, 0, 1);

    const wasNonZero = Math.abs(gamepadInfo.lx) > 0.001
      || Math.abs(gamepadInfo.ly) > 0.001
      || Math.abs(gamepadInfo.l2) > 0.001
      || Math.abs(gamepadInfo.r2) > 0.001
      || Math.abs(gamepadInfo.ry) > 0.001;
    const isNowZero = Math.abs(lx) <= 0.001
      && Math.abs(ly) <= 0.001
      && Math.abs(l2) <= 0.001
      && Math.abs(r2) <= 0.001
      && Math.abs(ry) <= 0.001;

    gamepadInfo.lx = lx;
    gamepadInfo.ly = ly;
    gamepadInfo.rx = rx;
    gamepadInfo.ry = ry;
    gamepadInfo.l2 = l2;
    gamepadInfo.r2 = r2;

    if (wasNonZero && isNowZero) {
      syncStickIndicatorsDom();
    }

    return { lx, ly, rx, ry, l2, r2 };
  }

  function applyManualPtzAxes(axes, dt) {
    if (!isStudio()) return false;
    if (studioState.ptzControl.runMode === 'auto') return false;
    const cam = activeCamCfg();
    if (!cam) return false;

    const delta = computePtzDelta(axes, {
      focalMm35: cam.focalMm35,
      dt,
      settings: studioState.ptzControl.gamepad,
    });
    if (!delta.active) return false;

    if (studioState.ptzControl.runMode === 'rehearsal' && studioState.cueSheet.autoFollowCam) {
      if (manualOverrideCamId !== cam.id) {
        manualOverrideCamId = cam.id;
        syncOverrideBannerDom();
      }
    }

    cam.modulation.enabled = false;
    cam.panDeg = clamp(cam.panDeg + delta.dPanDeg, -165, 165);
    cam.tiltDeg = clamp(cam.tiltDeg + delta.dTiltDeg, -45, 45);
    cam.focalMm35 = delta.nextFocalMm35;
    cam._trackTight = true;
    cameraRig.applyConfigs(studioState.cameras);
    syncPtzLiveUi();
    scheduleSaveStudioState();
    return true;
  }

  function handleGamepadAction(action) {
    if (!isStudio()) return;
    if (action === 'toggle_play') togglePlayback();
    else if (action === 'cycle_run_mode') {
      const order = ['explore', 'rehearsal', 'auto'];
      const next = order[(order.indexOf(studioState.ptzControl.runMode) + 1) % order.length];
      setRunMode(next);
    } else if (action === 'prev_cam') cycleActiveCamera(-1);
    else if (action === 'next_cam') cycleActiveCamera(1);
    else if (action === 'pgm_cut') takeActiveToPgm('cut');
    else if (action === 'pgm_mix') takeActiveToPgm('mix');
    else if (action === 'mark_moment') markMoment();
    else if (action === 'toggle_motion_rec') toggleMotionTakeRecording();
    else if (action === 'prev_moment') jumpToMoment(-1);
    else if (action === 'next_moment') jumpToMoment(1);
    else if (action === 'speed_up') cycleSpeedPreset(1);
    else if (action === 'speed_down') cycleSpeedPreset(-1);
    else if (action === 'reset_cam_pose') resetActiveCameraPose();
    else if (action === 'overwrite_or_focus') {
      if (manualOverrideCamId) overwriteActiveMomentPose();
      else if (onFocusMainCamera) onFocusMainCamera(studioState.cameras.find((c) => c.id === studioState.pgmCam) || activeCamCfg());
    }
  }
  function renderDock() {
    if (!dockEl) return;
    virtualStick.lx = 0;
    virtualStick.ly = 0;
    virtualStick.zoom = 0;
    virtualStick.draggingStick = false;
    virtualStick.draggingZoom = false;
    const prevScrollEl = document.getElementById('dockScrollArea');
    const prevScrollTop = prevScrollEl && lastRenderedDockTab === dockTab ? prevScrollEl.scrollTop : 0;
    lastRenderedDockTab = dockTab;

    const cam = activeCamCfg();
    const pgmCam = studioState.cameras.find((c) => c.id === studioState.pgmCam) || studioState.cameras[0];
    const studioMode = isStudio();
    const mountList = MOUNT_PRESETS[cam.id] || [];
    const curT = getCurrentTimeSec();
    const durT = getCueDurationSec();
    const runMode = studioState.ptzControl.runMode;
    const pvwSplit = studioState.ptzControl.pvwSplit;
    const gpCfg = studioState.ptzControl.gamepad;
    const glideSec = studioState.ptzControl.glideSec;

    dockEl.innerHTML = `
      <div class="dock-top-fixed">
        <div class="dock-head">
          <div style="display:flex;align-items:center;gap:8px">
            <h2>멀티뷰 모니터</h2>
            <span class="dock-role ${studioMode ? 'studio' : 'team'}">${studioMode ? '방송실 컨트롤' : '화각 확인 전용'}</span>
          </div>
          <button id="dockCloseBtn">닫기</button>
        </div>

        <div class="pgm-wrap">
          <div class="pgm-head">
            <span class="pgm-title">주요 화각 · ${pgmCam.label} (${pgmCam.name})</span>
            <button id="btnFocusMainCam" class="sec-on">메인 뷰로 이동</button>
          </div>
          <canvas id="pgmMonitorCanvas" class="pgm-canvas"></canvas>
          <div class="guide-chips">
            <button data-guide="thirds" class="${cam.guides.thirds ? 'sec-on' : ''}">삼분할</button>
            <button data-guide="safe" class="${cam.guides.safe ? 'sec-on' : ''}">세이프존</button>
            <button data-guide="center" class="${cam.guides.center ? 'sec-on' : ''}">센터</button>
            <button data-guide="headroom" class="${cam.guides.headroom ? 'sec-on' : ''}">헤드룸</button>
          </div>
        </div>

        <div class="cam-strip">
          ${studioState.cameras.map((c, idx) => `
            <div class="cam-tile ${c.id === cam.id ? 'active' : ''} ${c.id === pgmCam.id ? 'pgm' : ''}" data-camtile="${c.id}">
              <canvas id="camCanvas_${c.id}"></canvas>
              <div class="cam-tile-foot">
                <span><b>${idx + 1}. ${c.label}</b></span>
                <span>${Math.round(c.focalMm35)}mm</span>
              </div>
            </div>
          `).join('')}
        </div>

        <div class="cue-transport">
          <button id="cueMiniPlayBtn" class="cue-transport-play ${playing ? 'on' : ''}">${playing ? '일시정지' : '재생'}</button>
          <div class="cue-transport-meta">
            <span class="cue-time" id="cueTimeText">${formatTimecode(curT, { showTenths: true })} / ${formatTimecode(durT, { showTenths: true })}</span>
            <span class="cue-active-title" id="cueActiveTitle">대기 중</span>
          </div>
          ${studioMode ? `<button id="cueMiniMarkerBtn" class="cue-mini-marker-btn" title="현재 시점에 음악 기점 마킹 (M)">+ 기점(M)</button>` : ''}
          <span class="cue-next-badge" id="cueNextBadge">다음 큐</span>
        </div>

        <div class="dock-tabs">
          <button data-docktab="ptz" class="${dockTab === 'ptz' ? 'tab-on' : ''}">PTZ · 화각</button>
          <button data-docktab="cam_cue" class="${dockTab === 'cam_cue' ? 'tab-on' : ''}">카메라 큐 (${studioState.cueSheet.cameraCues.length})</button>
          <button data-docktab="light_cue" class="${dockTab === 'light_cue' ? 'tab-on' : ''}">조명 큐 (${studioState.cueSheet.lightingCues.length})</button>
        </div>
      </div>

      <div class="dock-scroll-area" id="dockScrollArea">

        ${dockTab === 'ptz' ? `
          ${studioMode ? `
            <div class="ptz-panel joystick-deck">
              <div class="cue-subhead">
                <h3 style="margin:0">리허설 · PS 조이스틱 PTZ</h3>
                <label style="display:inline-flex;align-items:center;gap:4px;font-size:11px;color:#cbd2df;cursor:pointer" title="켜면 대기(PVW) 카메라 구도를 맞춘 뒤 CUT/MIX로 송출">
                  <input type="checkbox" id="chkPvwSplit" ${pvwSplit ? 'checked' : ''}> PVW/PGM 분리
                </label>
              </div>

              <div class="run-mode-bar" role="group" aria-label="운용 모드">
                <button data-runmode="explore" class="${runMode === 'explore' ? 'mode-on explore' : ''}">탐색 · 마킹</button>
                <button data-runmode="rehearsal" class="${runMode === 'rehearsal' ? 'mode-on rehearsal' : ''}">리허설 (개입)</button>
                <button data-runmode="auto" class="${runMode === 'auto' ? 'mode-on auto' : ''}">오토 쇼런</button>
              </div>

              <div class="gp-status-bar">
                <span class="gp-dot ${gamepadInfo.connected ? 'connected' : ''}" id="gpStatusDot"></span>
                <span class="gp-status-text" id="gpStatusText">${gamepadInfo.connected ? `${escHtml(gamepadInfo.label)} 연결됨` : 'PS 패드 대기 (버튼 1회 입력 · 가상 스틱/키보드 지원)'}</span>
              </div>

              <div class="override-banner" id="overrideBanner" ${(runMode === 'rehearsal' && manualOverrideCamId) ? '' : 'hidden'}>
                <span id="overrideBannerText">${manualOverrideCamId ? `${manualOverrideCamId.toUpperCase()} 수동 개입 중` : '수동 개입 중'}</span>
                <div class="override-banner-actions">
                  <button id="btnOverwriteMoment" class="sec-on">현재 모먼트 덮어쓰기</button>
                  <button id="btnResumeAuto">오토 복귀</button>
                </div>
              </div>

              <div class="vstick-row">
                <div class="vstick-col">
                  <div class="vstick-pad" id="vStickPad" title="가상 아날로그 L스틱 (끌어서 팬·틸트, 놓으면 중앙 복귀)">
                    <div class="vstick-live-dot" id="gpLiveDotL"></div>
                    <div class="vstick-knob" id="vStickKnob"></div>
                  </div>
                  <span class="vstick-cap">Pan · Tilt (L)</span>
                </div>

                <div class="vstick-col zoom-col">
                  <div class="vzoom-pad" id="vZoomPad" title="가상 줌 시소 (위로 줌인 R2 / 아래로 줌아웃 L2)">
                    <div class="vzoom-fill" id="gpZoomBarFill"></div>
                    <div class="vzoom-knob" id="vZoomKnob"></div>
                  </div>
                  <span class="vstick-cap">Zoom (L2/R2)</span>
                </div>

                <div class="vstick-controls">
                  <div class="gp-speed-row">
                    ${SPEED_ORDER.map((k) => `
                      <button data-gpspeed="${k}" class="${gpCfg.speedPreset === k ? 'sec-on' : ''}">${k === 'fine' ? '정밀' : k === 'normal' ? '표준' : '고속'}</button>
                    `).join('')}
                  </div>
                  <div class="gp-toggle-row">
                    <label style="display:inline-flex;align-items:center;gap:4px;font-size:11px;color:#cbd2df;cursor:pointer">
                      <input type="checkbox" id="chkGpInvertY" ${gpCfg.invertY ? 'checked' : ''}> Y반전
                    </label>
                    <button id="btnResetCamPose" title="L3: 기본 화각 복원">앵글 리셋</button>
                  </div>
                  <div class="pvw-cut-row">
                    <button id="btnPgmCut" class="cut-btn ${pvwSplit && cam.id !== pgmCam.id ? 'ready' : ''}" title="선택 카메라 PGM CUT (×)">CUT (×)</button>
                    <button id="btnPgmMix" class="mix-btn ${pvwSplit && cam.id !== pgmCam.id ? 'ready' : ''}" title="선택 카메라 450ms 디졸브 송출 (○)">MIX (○)</button>
                  </div>
                </div>
              </div>

              <div class="moment-action-bar">
                <button id="btnMarkMoment" class="moment-mark-btn" title="현재 구도와 타임코드를 모먼트로 저장 (△ / K)">✨ 모먼트 마킹 (△)</button>
                <button id="btnMotionRec" class="${motionRec.active ? 'on' : ''}" title="조이스틱 이동 궤적을 모션 테이크로 녹화 (□)">${motionRec.active ? '■ 녹화 중지 (□)' : '● 모션 녹화 (□)'}</button>
              </div>

              <div class="cue-row" style="justify-content:space-between;margin-top:4px">
                <div style="display:flex;align-items:center;gap:4px">
                  <span style="font-size:11px;color:#9ba3b2">이동(Glide)</span>
                  <select id="selGlideSec" title="모먼트 전환 시 부드럽게 이동할 시간">
                    <option value="0" ${glideSec === 0 ? 'selected' : ''}>즉시(고정)</option>
                    <option value="1.5" ${glideSec === 1.5 ? 'selected' : ''}>1.5초</option>
                    <option value="2" ${glideSec === 2 ? 'selected' : ''}>2.0초</option>
                    <option value="3" ${glideSec === 3 ? 'selected' : ''}>3.0초</option>
                    <option value="4" ${glideSec === 4 ? 'selected' : ''}>4.0초</option>
                  </select>
                </div>
                <div style="display:flex;gap:4px">
                  <button id="btnPrevMoment" title="이전 마킹 모먼트로 점프 (◀)">◀ 이전</button>
                  <button id="btnNextMoment" title="다음 마킹 모먼트로 점프 (▶)">다음 ▶</button>
                </div>
              </div>

              <details class="gp-map-details">
                <summary>PS 조이스틱 &amp; 키보드 단축키 안내</summary>
                <div class="gp-map-body">
                  <div><b>L스틱 / 방향키</b>: 팬·틸트 (망원 시 자동 감속)</div>
                  <div><b>L2·R2 / R스틱 / [ ]</b>: 가변 줌 아웃·인</div>
                  <div><b>L1·R1 / 1·2·3키</b>: 카메라 선택 · <b>×/○/Enter</b>: CUT/MIX 송출</div>
                  <div><b>△ / K키</b>: 연출 모먼트 마킹 · <b>□</b>: 모션 테이크 녹화</div>
                  <div><b>◀▶</b>: 모먼트 앞뒤 점프 · <b>▲▼</b>: 감도 · <b>Options/Space</b>: 재생</div>
                </div>
              </details>
              <div id="ptzMomentMsg" style="font-size:11px;color:#6ee7b7;min-height:14px">${escHtml(momentToast)}</div>
            </div>
          ` : ''}

          <div class="optics-card" id="opticsExplainCard"></div>

          ${studioMode ? `
            <div class="ptz-panel">
              <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
                <h3 class="ptz-panel-title" style="margin:0">${cam.label} (${cam.name}) PTZ 조작</h3>
                <button id="btnTakePgm" class="${cam.id === pgmCam.id ? 'on' : ''}">${cam.id === pgmCam.id ? 'PGM 송출 중' : '주요 화각으로 전환'}</button>
              </div>

              <div class="ptz-pad-row">
                <div class="ptz-pad" id="ptzPad" title="끌어서 팬·틸트 조작">
                  <div class="ptz-knob" id="ptzKnob"></div>
                </div>
                <div>
                  <div class="dock-slider">
                    <label>팬(Pan)</label>
                    <input type="range" id="camPan" min="-90" max="90" step="1" value="${cam.panDeg}">
                    <span class="val" id="camPanVal">${Math.round(cam.panDeg)}°</span>
                  </div>
                  <div class="dock-slider">
                    <label>틸트(Tilt)</label>
                    <input type="range" id="camTilt" min="-35" max="35" step="0.5" value="${cam.tiltDeg}">
                    <span class="val" id="camTiltVal">${cam.tiltDeg.toFixed(1)}°</span>
                  </div>
                  <div class="dock-slider">
                    <label>줌(mm)</label>
                    <input type="range" id="camFocal" min="16" max="200" step="1" value="${cam.focalMm35}">
                    <span class="val" id="camFocalVal">${Math.round(cam.focalMm35)}mm</span>
                  </div>
                  <div class="dock-slider">
                    <label>조리개</label>
                    <input type="range" id="camFstop" min="1.4" max="11" step="0.1" value="${cam.fStop}">
                    <span class="val" id="camFstopVal">F${cam.fStop.toFixed(1)}</span>
                  </div>
                </div>
              </div>

              <div class="shot-grid">
                ${SHOT_PRESETS.map((sp) => `<button data-shot="${sp.id}">${sp.name}</button>`).join('')}
              </div>

              <div class="mod-box">
                <h3>카메라 설치 위치 · 센서</h3>
                <div class="shot-grid" style="margin-top:4px;margin-bottom:6px">
                  ${mountList.map((mp, i) => `<button data-mount="${i}">${mp.name}</button>`).join('')}
                </div>
                <div class="dock-slider">
                  <label>위치 X</label>
                  <input type="range" id="camPosX" min="-11" max="11" step="0.2" value="${cam.pos[0]}">
                  <span class="val" id="camPosXVal">${cam.pos[0].toFixed(1)}m</span>
                </div>
                <div class="dock-slider">
                  <label>높이 Y</label>
                  <input type="range" id="camPosY" min="0.2" max="6.5" step="0.1" value="${cam.pos[1]}">
                  <span class="val" id="camPosYVal">${cam.pos[1].toFixed(1)}m</span>
                </div>
                <div class="dock-slider">
                  <label>거리 Z</label>
                  <input type="range" id="camPosZ" min="1.5" max="24" step="0.2" value="${cam.pos[2]}">
                  <span class="val" id="camPosZVal">${cam.pos[2].toFixed(1)}m</span>
                </div>
                <div class="dock-slider">
                  <label>센서</label>
                  <select id="camSensor" style="grid-column:span 2;padding:4px 6px">
                    ${Object.values(SENSOR_PRESETS).map((s) => `<option value="${s.key}" ${cam.sensor === s.key ? 'selected' : ''}>${s.name}</option>`).join('')}
                  </select>
                </div>
              </div>

              <div class="mod-box">
                <div style="display:flex;align-items:center;justify-content:space-between">
                  <h3 style="margin:0">카메라뷰 모듈레이팅</h3>
                  <button id="modToggleBtn" class="${cam.modulation.enabled ? 'sec-on' : ''}">${cam.modulation.enabled ? '모션 ON' : '정지 (OFF)'}</button>
                </div>
                <div class="dock-slider">
                  <label>모션</label>
                  <select id="modMode" style="grid-column:span 2;padding:4px 6px">
                    <option value="static" ${cam.modulation.mode === 'static' ? 'selected' : ''}>정지 (고정 앵글)</option>
                    <option value="pan_sweep" ${cam.modulation.mode === 'pan_sweep' ? 'selected' : ''}>패닝 스윕 (좌우 훑기)</option>
                    <option value="slow_zoom" ${cam.modulation.mode === 'slow_zoom' ? 'selected' : ''}>슬로우 줌 (서서히 주밍)</option>
                    <option value="drift" ${cam.modulation.mode === 'drift' ? 'selected' : ''}>시네마틱 드리프트</option>
                    <option value="cue_pingpong" ${cam.modulation.mode === 'cue_pingpong' ? 'selected' : ''}>A↔B 큐 왕복</option>
                  </select>
                </div>
                <div class="dock-slider">
                  <label>속도</label>
                  <input type="range" id="modSpeed" min="0.1" max="1.5" step="0.05" value="${cam.modulation.speed}">
                  <span class="val" id="modSpeedVal">${cam.modulation.speed.toFixed(2)}x</span>
                </div>
                <div class="dock-slider">
                  <label>폭(진폭)</label>
                  <input type="range" id="modAmount" min="0.2" max="1.8" step="0.1" value="${cam.modulation.amount}">
                  <span class="val" id="modAmountVal">${Math.round(cam.modulation.amount * 100)}%</span>
                </div>
                <div class="dock-slider">
                  <label>노출 EV</label>
                  <input type="range" id="camEv" min="-1.5" max="1.5" step="0.1" value="${cam.ev}">
                  <span class="val" id="camEvVal">${cam.ev > 0 ? '+' : ''}${cam.ev.toFixed(1)}</span>
                </div>
                <div class="dock-slider">
                  <label>WB (K)</label>
                  <input type="range" id="camWb" min="3000" max="7500" step="100" value="${cam.wbK}">
                  <span class="val" id="camWbVal">${cam.wbK}K</span>
                </div>
              </div>
            </div>
          ` : `
            <div class="ptz-locked">
              <b>카메라·조명 조작은 방송실 스튜디오팀 전용이에요.</b><br>
              위 CAM 1·2·3 타일을 눌러 각 카메라의 화각, 프레이밍 가이드, 심도 안내를 확인할 수 있어요.
              <div style="margin-top:8px">
                <button id="dockSwitchStudioBtn">방송실 스튜디오팀으로 전환</button>
              </div>
            </div>
          `}
        ` : dockTab === 'cam_cue' ? `
          <div class="cue-panel">
            ${renderCueAudioHeaderMarkup({ tabKind: 'cam_cue' })}

            ${studioMode ? `
              <div class="cue-subbox">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
                  <h3 style="margin:0">빠른 카메라 기록</h3>
                  <div style="display:flex;align-items:center;gap:6px">
                    <label style="display:inline-flex;align-items:center;gap:4px;font-size:11px;color:#cbd2df;cursor:pointer">
                      <input type="checkbox" id="cueSnapMarkerChk" ${studioState.cueSheet.snapToMarker ? 'checked' : ''}> 기점 스냅
                    </label>
                    <button id="cueRecBtn" class="${recording ? 'on' : ''}">${recording ? '● REC 중' : 'REC (1·2·3키)'}</button>
                  </div>
                </div>
                <div class="cue-row">
                  <button id="btnDropMarker" class="sec-on">◆ 지금 기점 마킹 (M)</button>
                  <button id="btnCamCueMarkMoment" class="moment-mark-btn">✨ PTZ 모먼트 저장</button>
                  <select id="punchTransSel" title="전환 방식">
                    <option value="cut" ${punchTransition === 'cut' ? 'selected' : ''}>컷 (Cut)</option>
                    <option value="mix" ${punchTransition === 'mix' ? 'selected' : ''}>디졸브 (Mix)</option>
                  </select>
                  <select id="punchShotSel" title="기본 샷">
                    <option value="">샷 유지</option>
                    ${SHOT_PRESETS.map((sp) => `<option value="${sp.id}" ${punchShotId === sp.id ? 'selected' : ''}>${sp.name}</option>`).join('')}
                  </select>
                </div>
                <div class="cam-punch-grid">
                  <button class="cam-punch-btn cam1" data-punchcam="cam1">[1] CAM 1 기록</button>
                  <button class="cam-punch-btn cam2" data-punchcam="cam2">[2] CAM 2 기록</button>
                  <button class="cam-punch-btn cam3" data-punchcam="cam3">[3] CAM 3 기록</button>
                </div>
              </div>
            ` : ''}

            <div class="cue-subbox">
              <div class="cue-subhead">
                <h3>음악 기점 마커 <span id="markerCountBadge" style="color:#6ee7b7;font-size:11px">${studioState.cueSheet.markers.length}개</span></h3>
                ${studioMode ? `
                  <div class="cue-subhead-actions">
                    <select id="markerPatternSel" title="자동 카메라 배치 패턴">
                      <option value="smart" ${autoAssignMode === 'smart' ? 'selected' : ''}>스마트 추천</option>
                      <option value="cycle123" ${autoAssignMode === 'cycle123' ? 'selected' : ''}>1→2→3 순환</option>
                      <option value="alternate12" ${autoAssignMode === 'alternate12' ? 'selected' : ''}>1↔2 교대</option>
                      <option value="alternate13" ${autoAssignMode === 'alternate13' ? 'selected' : ''}>1↔3 교대</option>
                    </select>
                    <button id="btnAutoCamAssign" class="sec-on" title="미지정 기점에만 자동 카메라 배치">자동 배치</button>
                    <button id="btnAutoCamOverwrite" title="모든 기점을 새 패턴으로 다시 배치">재배치</button>
                  </div>
                ` : ''}
              </div>
              <div class="marker-list" id="markerList">${renderMarkerListMarkup()}</div>
            </div>

            <div class="cue-subbox">
              <div style="display:flex;align-items:center;justify-content:space-between">
                <h3 style="margin:0">카메라 큐시트 <span id="camCueCount" style="color:#93c5fd;font-size:11px">${studioState.cueSheet.cameraCues.length}개</span></h3>
                <span style="font-size:10.5px;color:#8f98a8">행: 이동 · 배지: 캠 순환</span>
              </div>
              <div class="cue-list" id="camCueList">${renderCamCueListMarkup()}</div>
            </div>

            ${studioMode ? `
              <div class="cue-subbox">
                <h3 style="margin:0">수동 카메라 큐 추가 / 가져오기</h3>
                <div class="cue-add-grid">
                  <input type="text" id="camCueAddTime" value="${formatTimecode(curT, { showTenths: true })}" placeholder="00:12.5">
                  <select id="camCueAddCam">
                    <option value="cam1" ${studioState.pgmCam === 'cam1' ? 'selected' : ''}>CAM 1 (메인)</option>
                    <option value="cam2" ${studioState.pgmCam === 'cam2' ? 'selected' : ''}>CAM 2 (좌측)</option>
                    <option value="cam3" ${studioState.pgmCam === 'cam3' ? 'selected' : ''}>CAM 3 (우측)</option>
                  </select>
                  <select id="camCueAddShot">
                    <option value="">샷 유지</option>
                    ${SHOT_PRESETS.map((sp) => `<option value="${sp.id}">${sp.name}</option>`).join('')}
                  </select>
                  <select id="camCueAddTrans">
                    <option value="cut">컷 전환 (Cut)</option>
                    <option value="mix">디졸브 (Mix)</option>
                  </select>
                  <input type="text" id="camCueAddLabel" style="grid-column:span 2" maxlength="40" placeholder="카메라 큐 이름 (예: 2절 솔로)">
                </div>
                <div class="cue-row">
                  <button id="camCueAddSubmit" class="sec-on">카메라 큐 추가</button>
                  <button id="camCuePasteToggleBtn">${showCamPaste ? '붙여넣기 닫기' : '텍스트/CSV 붙여넣기'}</button>
                  <button id="camCueFileImportBtn">파일(.csv/.json)</button>
                  <button id="camCueCsvExportBtn">카메라 CSV 저장</button>
                  <button id="camCueSampleResetBtn">샘플 복원</button>
                  <input type="file" id="camCueFileInput" accept=".csv,.txt,.json,text/csv,application/json" hidden>
                </div>
                ${showCamPaste ? `
                  <div class="cue-paste-box">
                    <div style="font-size:11px;color:#9ba3b2">형식: <code>시간, 카메라, 샷, 전환(cut/mix), 제목</code></div>
                    <textarea id="camCuePasteArea" placeholder="00:00, CAM1, 풀샷, cut, 전주 오픈&#10;00:07.5, CAM2, 피아노, mix, 피아노 반주"></textarea>
                    <div class="cue-row">
                      <button id="camCuePasteApplyBtn" class="sec-on">카메라 큐 적용</button>
                    </div>
                  </div>
                ` : ''}
                ${camCueIoMessage ? `<div id="camCueIoMsg" style="font-size:11.5px;color:#93c5fd">${escHtml(camCueIoMessage)}</div>` : '<div id="camCueIoMsg" style="font-size:11.5px;color:#93c5fd"></div>'}
              </div>
            ` : `
              <div class="ptz-locked">
                <b>카메라 큐 편집은 방송실 스튜디오팀 전용이에요.</b><br>
                재생 버튼을 눌러 음악 기점에 맞춰 카메라 화각이 어떻게 바뀌는지 확인해 보세요.
              </div>
            `}
          </div>
        ` : `
          <div class="cue-panel">
            ${renderCueAudioHeaderMarkup({ tabKind: 'light_cue' })}

            ${studioMode ? `
              <div class="cue-subbox">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
                  <h3 style="margin:0">빠른 조명 큐 기록</h3>
                  <button id="btnAutoLightAssign" title="음악 기점 이름 기준으로 조명 큐 자동 보충">기점 조명 자동 배치</button>
                </div>
                <div class="cue-row">
                  <button id="btnRecordCurrentLight" class="sec-on">현재 조명 상태 기록</button>
                </div>
                <div class="light-preset-grid">
                  ${Object.values(LIGHTING_PRESETS).map((lp) => `
                    <button data-punchlight="${lp.id}">${lp.name} 기록</button>
                  `).join('')}
                </div>
              </div>
            ` : ''}

            <div class="cue-subbox">
              <div style="display:flex;align-items:center;justify-content:space-between">
                <h3 style="margin:0">조명 큐시트 <span id="lightCueCount" style="color:#fbbf24;font-size:11px">${studioState.cueSheet.lightingCues.length}개</span></h3>
                <span style="font-size:10.5px;color:#8f98a8">카메라 큐와 독립 실행</span>
              </div>
              <div class="cue-list" id="lightCueList">${renderLightCueListMarkup()}</div>
            </div>

            ${studioMode ? `
              <div class="cue-subbox">
                <h3 style="margin:0">수동 조명 큐 추가 / 가져오기</h3>
                <div class="cue-add-grid">
                  <input type="text" id="lightCueAddTime" value="${formatTimecode(curT, { showTenths: true })}" placeholder="00:14.0">
                  <select id="lightCueAddPreset">
                    ${Object.values(LIGHTING_PRESETS).map((lp) => `<option value="${lp.id}" ${studioState.lighting.presetId === lp.id ? 'selected' : ''}>${lp.name}</option>`).join('')}
                  </select>
                  <input type="text" id="lightCueAddLabel" style="grid-column:span 2" maxlength="40" placeholder="조명 큐 이름 (예: 솔로 스팟 집중)">
                </div>
                <div class="cue-row">
                  <button id="lightCueAddSubmit" class="sec-on">조명 큐 추가</button>
                  <button id="lightCuePasteToggleBtn">${showLightPaste ? '붙여넣기 닫기' : '텍스트/CSV 붙여넣기'}</button>
                  <button id="lightCueFileImportBtn">파일(.csv/.json)</button>
                  <button id="lightCueCsvExportBtn">조명 CSV 저장</button>
                  <button id="lightCueSampleResetBtn">샘플 복원</button>
                  <input type="file" id="lightCueFileInput" accept=".csv,.txt,.json,text/csv,application/json" hidden>
                </div>
                ${showLightPaste ? `
                  <div class="cue-paste-box">
                    <div style="font-size:11px;color:#9ba3b2">형식: <code>시간, 조명프리셋, 제목</code></div>
                    <textarea id="lightCuePasteArea" placeholder="00:00, 따뜻한 음악회, 전주 오픈&#10;00:14, 방송 중계 표준, 합창 밝기 전환&#10;00:21.5, 솔로 포커스 스팟, 솔로 핀스팟"></textarea>
                    <div class="cue-row">
                      <button id="lightCuePasteApplyBtn" class="sec-on">조명 큐 적용</button>
                    </div>
                  </div>
                ` : ''}
                ${lightCueIoMessage ? `<div id="lightCueIoMsg" style="font-size:11.5px;color:#fcd34d">${escHtml(lightCueIoMessage)}</div>` : '<div id="lightCueIoMsg" style="font-size:11.5px;color:#fcd34d"></div>'}
              </div>
            ` : `
              <div class="ptz-locked">
                <b>조명 큐 편집은 방송실 스튜디오팀 전용이에요.</b><br>
                재생 버튼을 눌러 음악 구간별 조명 변화를 미리 확인해 보세요.
              </div>
            `}
          </div>
        `}
      </div>
    `;

    pgmCanvas = document.getElementById('pgmMonitorCanvas');
    camCanvases = new Map();
    for (const c of studioState.cameras) {
      camCanvases.set(c.id, document.getElementById(`camCanvas_${c.id}`));
    }
    opticsDom = document.getElementById('opticsExplainCard');
    padKnob = document.getElementById('ptzKnob');

    if (dockTab === 'ptz') {
      renderOpticsCard();
      updatePadKnob();
    }
    updateTransportUi();
    if (isCueTab()) {
      drawWaveformCanvas();
    }
    const scrollArea = document.getElementById('dockScrollArea');
    if (scrollArea && prevScrollTop > 0) {
      scrollArea.scrollTop = prevScrollTop;
    }

    document.getElementById('dockCloseBtn').addEventListener('click', () => setMonitorOpen(false));
    document.getElementById('btnFocusMainCam').addEventListener('click', () => {
      if (onFocusMainCamera) onFocusMainCamera(pgmCam);
    });

    dockEl.querySelectorAll('[data-docktab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        dockTab = btn.dataset.docktab;
        renderDock();
      });
    });

    document.getElementById('cueMiniPlayBtn').addEventListener('click', () => togglePlayback());
    const miniMarkerBtn = document.getElementById('cueMiniMarkerBtn');
    if (miniMarkerBtn) {
      miniMarkerBtn.addEventListener('click', () => dropMusicMarker());
    }

    dockEl.querySelectorAll('[data-guide]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const g = btn.dataset.guide;
        cam.guides[g] = !cam.guides[g];
        saveStudioState();
        renderDock();
      });
    });

    dockEl.querySelectorAll('[data-camtile]').forEach((tile) => {
      tile.addEventListener('click', () => {
        selectCamera(tile.dataset.camtile, { setPgm: !studioState.ptzControl.pvwSplit });
      });
    });

    if (dockTab === 'cam_cue') {
      bindCueAudioHeaderEvents({ tabKind: 'cam_cue' });
      bindMarkerListEvents();
      bindCamCueListEvents();

      if (studioMode) {
        document.getElementById('cueSnapMarkerChk').addEventListener('change', (e) => {
          studioState.cueSheet.snapToMarker = e.target.checked;
          saveStudioState();
        });
        document.getElementById('cueRecBtn').addEventListener('click', () => {
          recording = !recording;
          if (recording && !playing) startPlayback();
          renderDock();
        });
        document.getElementById('btnDropMarker').addEventListener('click', () => dropMusicMarker());
        document.getElementById('btnCamCueMarkMoment').addEventListener('click', () => markMoment());
        document.getElementById('punchTransSel').addEventListener('change', (e) => { punchTransition = e.target.value; });
        document.getElementById('punchShotSel').addEventListener('change', (e) => { punchShotId = e.target.value; });
        dockEl.querySelectorAll('[data-punchcam]').forEach((btn) => {
          btn.addEventListener('click', () => recordCameraCue(btn.dataset.punchcam));
        });

        document.getElementById('markerPatternSel').addEventListener('change', (e) => { autoAssignMode = e.target.value; });
        document.getElementById('btnAutoCamAssign').addEventListener('click', () => autoAssignMarkerCameras({ overwrite: false }));
        document.getElementById('btnAutoCamOverwrite').addEventListener('click', () => autoAssignMarkerCameras({ overwrite: true }));

        document.getElementById('camCueAddSubmit').addEventListener('click', () => {
          const parsedT = parseTimecode(document.getElementById('camCueAddTime').value);
          const timeSec = parsedT === null ? Math.round(getCurrentTimeSec() * 10) / 10 : parsedT;
          const nextCue = normalizeCameraCue({
            id: `camcue_${Date.now().toString(36)}`,
            timeSec,
            camId: document.getElementById('camCueAddCam').value,
            shotId: document.getElementById('camCueAddShot').value,
            transition: document.getElementById('camCueAddTrans').value,
            label: document.getElementById('camCueAddLabel').value.trim(),
          }, studioState.cueSheet.cameraCues.length);
          studioState.cueSheet.cameraCues = sortCameraCues([...studioState.cueSheet.cameraCues, nextCue]);
          camCueIoMessage = `${formatTimecode(timeSec)} 카메라 큐를 추가했어요.`;
          saveStudioState();
          renderDock();
        });

        document.getElementById('camCuePasteToggleBtn').addEventListener('click', () => {
          showCamPaste = !showCamPaste;
          renderDock();
        });
        const pasteApply = document.getElementById('camCuePasteApplyBtn');
        if (pasteApply) {
          pasteApply.addEventListener('click', () => {
            const res = parseCameraCueText(document.getElementById('camCuePasteArea').value);
            if (!res.cues.length) {
              camCueIoMessage = res.errors[0] || '인식된 카메라 큐가 없습니다.';
              renderDock();
              return;
            }
            studioState.cueSheet.cameraCues = res.cues;
            camCueIoMessage = `${res.cues.length}개 카메라 큐를 적용했어요.`;
            showCamPaste = false;
            saveStudioState();
            seekTo(0, { applyCue: true });
            renderDock();
          });
        }

        const camFileInp = document.getElementById('camCueFileInput');
        document.getElementById('camCueFileImportBtn').addEventListener('click', () => camFileInp.click());
        camFileInp.addEventListener('change', async () => {
          const file = camFileInp.files?.[0];
          if (!file) return;
          const res = parseCameraCueText(await file.text());
          if (res.cues.length) {
            studioState.cueSheet.cameraCues = res.cues;
            camCueIoMessage = `${file.name}에서 ${res.cues.length}개 카메라 큐를 불러왔어요.`;
            saveStudioState();
            seekTo(0, { applyCue: true });
          } else {
            camCueIoMessage = res.errors[0] || '파일에서 카메라 큐를 찾지 못했어요.';
          }
          camFileInp.value = '';
          renderDock();
        });

        document.getElementById('camCueCsvExportBtn').addEventListener('click', () => {
          const csv = exportCameraCueCsv(studioState.cueSheet.cameraCues);
          const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
          const a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = `stage-camera-cues-${new Date().toISOString().slice(0, 10)}.csv`;
          a.click();
          URL.revokeObjectURL(a.href);
          camCueIoMessage = '카메라 큐시트 CSV를 저장했어요.';
          renderDock();
        });

        document.getElementById('camCueSampleResetBtn').addEventListener('click', () => {
          studioState.cueSheet.markers = defaultDemoMarkers();
          studioState.cueSheet.cameraCues = defaultDemoCameraCues();
          camCueIoMessage = '기본 기점(7개) 및 카메라 큐 샘플을 복원했어요.';
          saveStudioState();
          seekTo(0, { applyCue: true });
          renderDock();
        });
      }
      return;
    }

    if (dockTab === 'light_cue') {
      bindCueAudioHeaderEvents({ tabKind: 'light_cue' });
      bindLightCueListEvents();

      if (studioMode) {
        document.getElementById('btnAutoLightAssign').addEventListener('click', () => autoAssignMarkerLighting({ overwrite: false }));
        document.getElementById('btnRecordCurrentLight').addEventListener('click', () => {
          recordLightingCue(studioState.lighting.presetId, {
            houseLevel: studioState.lighting.houseLevel,
            haze: studioState.lighting.haze,
            applyNow: false,
          });
        });
        dockEl.querySelectorAll('[data-punchlight]').forEach((btn) => {
          btn.addEventListener('click', () => recordLightingCue(btn.dataset.punchlight, { applyNow: true }));
        });

        document.getElementById('lightCueAddSubmit').addEventListener('click', () => {
          const parsedT = parseTimecode(document.getElementById('lightCueAddTime').value);
          const timeSec = parsedT === null ? Math.round(getCurrentTimeSec() * 10) / 10 : parsedT;
          const preset = document.getElementById('lightCueAddPreset').value;
          const nextCue = normalizeLightingCue({
            id: `lightcue_${Date.now().toString(36)}`,
            timeSec,
            lightingPreset: preset,
            label: document.getElementById('lightCueAddLabel').value.trim() || (LIGHTING_PRESETS[preset]?.name || preset),
          }, studioState.cueSheet.lightingCues.length);
          studioState.cueSheet.lightingCues = sortLightingCues([...studioState.cueSheet.lightingCues, nextCue]);
          lightCueIoMessage = `${formatTimecode(timeSec)} 조명 큐를 추가했어요.`;
          saveStudioState();
          renderDock();
        });

        document.getElementById('lightCuePasteToggleBtn').addEventListener('click', () => {
          showLightPaste = !showLightPaste;
          renderDock();
        });
        const pasteApply = document.getElementById('lightCuePasteApplyBtn');
        if (pasteApply) {
          pasteApply.addEventListener('click', () => {
            const res = parseLightingCueText(document.getElementById('lightCuePasteArea').value);
            if (!res.cues.length) {
              lightCueIoMessage = res.errors[0] || '인식된 조명 큐가 없습니다.';
              renderDock();
              return;
            }
            studioState.cueSheet.lightingCues = res.cues;
            lightCueIoMessage = `${res.cues.length}개 조명 큐를 적용했어요.`;
            showLightPaste = false;
            saveStudioState();
            seekTo(0, { applyCue: true });
            renderDock();
          });
        }

        const lightFileInp = document.getElementById('lightCueFileInput');
        document.getElementById('lightCueFileImportBtn').addEventListener('click', () => lightFileInp.click());
        lightFileInp.addEventListener('change', async () => {
          const file = lightFileInp.files?.[0];
          if (!file) return;
          const res = parseLightingCueText(await file.text());
          if (res.cues.length) {
            studioState.cueSheet.lightingCues = res.cues;
            lightCueIoMessage = `${file.name}에서 ${res.cues.length}개 조명 큐를 불러왔어요.`;
            saveStudioState();
            seekTo(0, { applyCue: true });
          } else {
            lightCueIoMessage = res.errors[0] || '파일에서 조명 큐를 찾지 못했어요.';
          }
          lightFileInp.value = '';
          renderDock();
        });

        document.getElementById('lightCueCsvExportBtn').addEventListener('click', () => {
          const csv = exportLightingCueCsv(studioState.cueSheet.lightingCues);
          const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
          const a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = `stage-lighting-cues-${new Date().toISOString().slice(0, 10)}.csv`;
          a.click();
          URL.revokeObjectURL(a.href);
          lightCueIoMessage = '조명 큐시트 CSV를 저장했어요.';
          renderDock();
        });

        document.getElementById('lightCueSampleResetBtn').addEventListener('click', () => {
          studioState.cueSheet.lightingCues = defaultDemoLightingCues();
          lightCueIoMessage = '기본 조명 큐 샘플(5개)을 복원했어요.';
          saveStudioState();
          seekTo(0, { applyCue: true });
          renderDock();
        });
      }
      return;
    }

    if (!studioMode) {
      document.getElementById('dockSwitchStudioBtn').addEventListener('click', () => {
        if (onSwitchToStudioRole) onSwitchToStudioRole();
        else setRole('studio');
      });
      return;
    }

    // ---------- PTZ · PS 조이스틱 데크 이벤트 바인딩 ----------
    dockEl.querySelectorAll('[data-runmode]').forEach((btn) => {
      btn.addEventListener('click', () => setRunMode(btn.dataset.runmode));
    });
    document.getElementById('chkPvwSplit').addEventListener('change', (e) => setPvwSplit(e.target.checked));
    dockEl.querySelectorAll('[data-gpspeed]').forEach((btn) => {
      btn.addEventListener('click', () => {
        studioState.ptzControl.gamepad.speedPreset = btn.dataset.gpspeed;
        saveStudioState();
        dockEl.querySelectorAll('[data-gpspeed]').forEach((b) => {
          b.classList.toggle('sec-on', b.dataset.gpspeed === studioState.ptzControl.gamepad.speedPreset);
        });
        setMomentToast(`스틱 감도: ${SPEED_PRESETS[studioState.ptzControl.gamepad.speedPreset]?.label || ''}`);
      });
    });
    document.getElementById('chkGpInvertY').addEventListener('change', (e) => {
      studioState.ptzControl.gamepad.invertY = e.target.checked;
      saveStudioState();
    });
    document.getElementById('btnResetCamPose').addEventListener('click', () => resetActiveCameraPose());
    document.getElementById('btnPgmCut').addEventListener('click', () => takeActiveToPgm('cut'));
    document.getElementById('btnPgmMix').addEventListener('click', () => takeActiveToPgm('mix'));
    document.getElementById('btnMarkMoment').addEventListener('click', () => markMoment());
    document.getElementById('btnMotionRec').addEventListener('click', () => toggleMotionTakeRecording());
    document.getElementById('selGlideSec').addEventListener('change', (e) => {
      studioState.ptzControl.glideSec = Number(e.target.value) || 0;
      saveStudioState();
    });
    document.getElementById('btnPrevMoment').addEventListener('click', () => jumpToMoment(-1));
    document.getElementById('btnNextMoment').addEventListener('click', () => jumpToMoment(1));
    document.getElementById('btnOverwriteMoment').addEventListener('click', () => overwriteActiveMomentPose());
    document.getElementById('btnResumeAuto').addEventListener('click', () => {
      manualOverrideCamId = null;
      syncOverrideBannerDom();
      evaluateCueTimelines(getCurrentTimeSec(), { force: true });
      setMomentToast('리허설 오토 추적으로 복귀했습니다.');
    });

    // 스프링 복귀형 가상 L스틱
    const vStickPad = document.getElementById('vStickPad');
    const vStickKnob = document.getElementById('vStickKnob');
    const updateVirtualStickFromPointer = (ev) => {
      const r = vStickPad.getBoundingClientRect();
      const rawX = clamp(((ev.clientX - r.left) / Math.max(1, r.width)) * 2 - 1, -1, 1);
      const rawY = clamp(((ev.clientY - r.top) / Math.max(1, r.height)) * 2 - 1, -1, 1);
      const mag = Math.hypot(rawX, rawY);
      const nx = mag > 1 ? rawX / mag : rawX;
      const ny = mag > 1 ? rawY / mag : rawY;
      virtualStick.lx = nx;
      virtualStick.ly = ny;
      if (vStickKnob) {
        vStickKnob.style.left = `${50 + nx * 38}%`;
        vStickKnob.style.top = `${50 + ny * 38}%`;
      }
    };
    const releaseVirtualStick = () => {
      if (!virtualStick.draggingStick) return;
      virtualStick.draggingStick = false;
      virtualStick.lx = 0;
      virtualStick.ly = 0;
      if (vStickKnob) {
        vStickKnob.style.left = '50%';
        vStickKnob.style.top = '50%';
      }
    };
    vStickPad.addEventListener('pointerdown', (ev) => {
      virtualStick.draggingStick = true;
      vStickPad.setPointerCapture(ev.pointerId);
      updateVirtualStickFromPointer(ev);
    });
    vStickPad.addEventListener('pointermove', (ev) => {
      if (virtualStick.draggingStick) updateVirtualStickFromPointer(ev);
    });
    vStickPad.addEventListener('pointerup', releaseVirtualStick);
    vStickPad.addEventListener('pointercancel', releaseVirtualStick);

    // 스프링 복귀형 가상 줌 레버
    const vZoomPad = document.getElementById('vZoomPad');
    const vZoomKnob = document.getElementById('vZoomKnob');
    const updateVirtualZoomFromPointer = (ev) => {
      const r = vZoomPad.getBoundingClientRect();
      const ratio = clamp((ev.clientY - r.top) / Math.max(1, r.height), 0, 1);
      // 위쪽(ratio=0) -> +1 (줌인 R2), 아래쪽(ratio=1) -> -1 (줌아웃 L2)
      virtualStick.zoom = clamp(1 - ratio * 2, -1, 1);
      if (vZoomKnob) {
        vZoomKnob.style.top = `${clamp(ratio * 100, 10, 90)}%`;
      }
    };
    const releaseVirtualZoom = () => {
      if (!virtualStick.draggingZoom) return;
      virtualStick.draggingZoom = false;
      virtualStick.zoom = 0;
      if (vZoomKnob) vZoomKnob.style.top = '50%';
    };
    vZoomPad.addEventListener('pointerdown', (ev) => {
      virtualStick.draggingZoom = true;
      vZoomPad.setPointerCapture(ev.pointerId);
      updateVirtualZoomFromPointer(ev);
    });
    vZoomPad.addEventListener('pointermove', (ev) => {
      if (virtualStick.draggingZoom) updateVirtualZoomFromPointer(ev);
    });
    vZoomPad.addEventListener('pointerup', releaseVirtualZoom);
    vZoomPad.addEventListener('pointercancel', releaseVirtualZoom);

    document.getElementById('btnTakePgm').addEventListener('click', () => {
      takeActiveToPgm('cut');
    });

    const bindDockRange = (id, valId, fmt, fn) => {
      const el = document.getElementById(id);
      const valEl = document.getElementById(valId);
      if (!el) return;
      el.addEventListener('input', () => {
        const v = Number(el.value);
        if (valEl) valEl.textContent = fmt(v);
        fn(v);
        saveStudioState();
        syncEngines();
        renderOpticsCard();
        updatePadKnob();
      });
    };

    const markOverrideFromUi = () => {
      if (studioState.ptzControl.runMode === 'rehearsal' && studioState.cueSheet.autoFollowCam) {
        if (manualOverrideCamId !== cam.id) {
          manualOverrideCamId = cam.id;
          syncOverrideBannerDom();
        }
      }
    };

    bindDockRange('camPan', 'camPanVal', (v) => `${Math.round(v)}°`, (v) => { markOverrideFromUi(); cam.panDeg = v; });
    bindDockRange('camTilt', 'camTiltVal', (v) => `${v.toFixed(1)}°`, (v) => { markOverrideFromUi(); cam.tiltDeg = v; });
    bindDockRange('camFocal', 'camFocalVal', (v) => `${Math.round(v)}mm`, (v) => {
      markOverrideFromUi();
      cam.focalMm35 = v;
      const footZoom = dockEl.querySelector(`[data-camtile="${cam.id}"] .cam-tile-foot span:last-child`);
      if (footZoom) footZoom.textContent = `${Math.round(v)}mm`;
    });
    bindDockRange('camFstop', 'camFstopVal', (v) => `F${v.toFixed(1)}`, (v) => { cam.fStop = v; });
    bindDockRange('camPosX', 'camPosXVal', (v) => `${v.toFixed(1)}m`, (v) => { cam.pos[0] = v; });
    bindDockRange('camPosY', 'camPosYVal', (v) => `${v.toFixed(1)}m`, (v) => { cam.pos[1] = v; });
    bindDockRange('camPosZ', 'camPosZVal', (v) => `${v.toFixed(1)}m`, (v) => { cam.pos[2] = v; });
    bindDockRange('modSpeed', 'modSpeedVal', (v) => `${v.toFixed(2)}x`, (v) => { cam.modulation.speed = v; });
    bindDockRange('modAmount', 'modAmountVal', (v) => `${Math.round(v * 100)}%`, (v) => { cam.modulation.amount = v; });
    bindDockRange('camEv', 'camEvVal', (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)}`, (v) => { cam.ev = v; });
    bindDockRange('camWb', 'camWbVal', (v) => `${Math.round(v)}K`, (v) => { cam.wbK = v; });

    document.getElementById('camSensor').addEventListener('change', (e) => {
      cam.sensor = e.target.value;
      saveStudioState();
      syncEngines();
      renderOpticsCard();
    });

    document.getElementById('modToggleBtn').addEventListener('click', () => {
      cam.modulation.enabled = !cam.modulation.enabled;
      if (cam.modulation.enabled && cam.modulation.mode === 'static') cam.modulation.mode = 'pan_sweep';
      saveStudioState();
      syncEngines();
      renderDock();
    });

    document.getElementById('modMode').addEventListener('change', (e) => {
      cam.modulation.mode = e.target.value;
      cam.modulation.enabled = e.target.value !== 'static';
      saveStudioState();
      syncEngines();
      renderDock();
    });

    dockEl.querySelectorAll('[data-shot]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sp = SHOT_PRESETS.find((x) => x.id === btn.dataset.shot);
        if (!sp) return;
        const cond = getConductor ? getConductor() : { x: 0, z: 2.8 };
        const tgt = sp.target === 'conductor' ? [cond.x, 1.35, cond.z] : sp.target;
        const { panDeg, tiltDeg, dist } = aimAnglesToTarget(cam.pos, tgt);
        cam.panDeg = panDeg;
        cam.tiltDeg = tiltDeg;
        cam.focalMm35 = clamp(Math.round((36 * dist) / sp.widthM), 16, 200);
        saveStudioState();
        syncEngines();
        renderDock();
      });
    });

    dockEl.querySelectorAll('[data-mount]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mp = mountList[+btn.dataset.mount];
        if (!mp) return;
        cam.pos = [...mp.pos];
        const { panDeg, tiltDeg } = aimAnglesToTarget(cam.pos, [0, 1.35, -1.2]);
        cam.panDeg = panDeg;
        cam.tiltDeg = tiltDeg;
        saveStudioState();
        syncEngines();
        renderDock();
      });
    });

    // 2D PTZ 조이스틱 패드 드래그
    const pad = document.getElementById('ptzPad');
    const applyPadPointer = (ev) => {
      markOverrideFromUi();
      const r = pad.getBoundingClientRect();
      const nx = clamp((ev.clientX - r.left) / r.width, 0, 1);
      const ny = clamp((ev.clientY - r.top) / r.height, 0, 1);
      cam.panDeg = Math.round((nx - 0.5) * 180);
      cam.tiltDeg = Math.round(((0.5 - ny) * 70) * 2) / 2;
      const pEl = document.getElementById('camPan'), tEl = document.getElementById('camTilt');
      if (pEl) pEl.value = cam.panDeg;
      if (tEl) tEl.value = cam.tiltDeg;
      const pv = document.getElementById('camPanVal'), tv = document.getElementById('camTiltVal');
      if (pv) pv.textContent = `${cam.panDeg}°`;
      if (tv) tv.textContent = `${cam.tiltDeg.toFixed(1)}°`;
      updatePadKnob();
      syncEngines();
      renderOpticsCard();
    };
    pad.addEventListener('pointerdown', (ev) => {
      padActive = true;
      pad.setPointerCapture(ev.pointerId);
      applyPadPointer(ev);
    });
    pad.addEventListener('pointermove', (ev) => {
      if (padActive) applyPadPointer(ev);
    });
    pad.addEventListener('pointerup', () => {
      if (!padActive) return;
      padActive = false;
      saveStudioState();
    });
  }

  function setRole(role) {
    const next = role === 'studio' ? 'studio' : 'team';
    studioState.role = next;
    if (next === 'studio') studioState.monitorOpen = true;
    else studioState.lighting.showHeatmap = false;
    saveStudioState();
    syncEngines();
    renderLeftPanel();
    renderDock();
    updateLayoutClasses();
  }

  function setMonitorOpen(open) {
    studioState.monitorOpen = Boolean(open);
    saveStudioState();
    updateLayoutClasses();
    if (studioState.monitorOpen) renderDock();
  }

  function selectCamera(camId, { setPgm = true } = {}) {
    if (!['cam1', 'cam2', 'cam3'].includes(camId)) return;
    if (setPgm && recording && isStudio()) {
      recordCameraCue(camId, { note: 'REC 라이브 기록' });
      return;
    }
    studioState.activeCam = camId;
    if (setPgm) studioState.pgmCam = camId;
    saveStudioState();
    syncEngines();
    if (studioState.monitorOpen) {
      if (dockTab === 'ptz') {
        syncDockCamClassesLite();
        updatePadKnob();
      } else if (isCueTab()) {
        syncDockCamClassesLite();
      } else {
        renderDock();
      }
    }
  }

  function setLightingPreset(presetId) {
    const p = LIGHTING_PRESETS[presetId];
    if (!p) return;
    studioState.lighting.presetId = p.id;
    studioState.lighting.houseLevel = p.houseLevel;
    studioState.lighting.haze = p.haze;
    studioState.lighting.fixtures = p.fixtures.map((f) => ({ ...f, pos: [...f.pos], target: [...f.target] }));
    selectedFixtureId = studioState.lighting.fixtures[0]?.id || null;
    saveStudioState();
    syncEngines();
    renderLeftPanel();
  }

  function stepFrame(dt, nowSec, { renderer, scene, onBeforeCapture, onAfterCapture }) {
    if (playing) {
      if (!audioLoaded || !useAudioClock || audioEl.paused) {
        virtualTimeSec += dt * playbackRate;
      } else {
        virtualTimeSec = Number.isFinite(audioEl.currentTime) ? audioEl.currentTime : virtualTimeSec;
      }
      const dur = getCueDurationSec();
      if (virtualTimeSec >= dur) {
        virtualTimeSec = dur;
        if (motionRec.active) stopAndSaveMotionTake();
        pausePlayback();
      }
    }

    if (isStudio()) {
      const axes = readCombinedManualAxes();
      applyManualPtzAxes(axes, dt);

      if (motionRec.active && playing) {
        const curT = getCurrentTimeSec();
        const relT = Math.max(0, curT - motionRec.startSec);
        if (relT >= 20.0) {
          stopAndSaveMotionTake();
        } else if (relT - motionRec.lastSampleSec >= 0.065) {
          const recCam = studioState.cameras.find((c) => c.id === motionRec.camId) || activeCamCfg();
          if (recCam) {
            motionRec.samples.push({
              dt: relT,
              panDeg: recCam.panDeg,
              tiltDeg: recCam.tiltDeg,
              focalMm35: recCam.focalMm35,
              fStop: recCam.fStop,
            });
            motionRec.lastSampleSec = relT;
          }
        }
      }
    }

    if (playing) {
      const curT = getCurrentTimeSec();
      evaluateCueTimelines(curT);
      if (studioState.monitorOpen) {
        updateTransportUi();
        if (isCueTab() && nowSec * 1000 - lastWaveDrawMs > 45) {
          lastWaveDrawMs = nowSec * 1000;
          drawWaveformCanvas();
        }
      }
    }

    cameraRig.update(dt, nowSec);
    if (studioState.monitorOpen) {
      const tNow = getCurrentTimeSec();
      const camCues = studioState.cueSheet.cameraCues || [];
      const activeCamCue = findActiveCue(camCues, tNow);
      const nextInfo = findNextCue(camCues, tNow);
      const cueHud = {
        recording,
        motionRecording: motionRec.active,
        pvwSplit: studioState.ptzControl.pvwSplit,
        runMode: studioState.ptzControl.runMode,
        overrideActive: studioState.ptzControl.runMode === 'rehearsal' && Boolean(manualOverrideCamId),
        poseMode: livePoseMode,
        activeLabel: activeCamCue ? activeCamCue.label : '',
        nextCamLabel: nextInfo ? nextInfo.cue.camId.toUpperCase() : '',
        countdownSec: nextInfo ? nextInfo.inSec : Infinity,
      };
      const targets = [
        { canvas: pgmCanvas, camId: studioState.pgmCam, isPgm: true, isMainPgm: true },
        ...studioState.cameras.map((c) => ({
          canvas: camCanvases.get(c.id),
          camId: c.id,
          isPgm: c.id === studioState.pgmCam,
          isMainPgm: false,
        })),
      ];
      multiview.render({
        enabled: true,
        renderer,
        scene,
        cameraRig,
        lightingEngine,
        camConfigs: studioState.cameras,
        activeCamId: studioState.activeCam,
        pgmCamId: studioState.pgmCam,
        targets,
        cueHud,
        onBeforeCapture,
        onAfterCapture,
      });
      if (dockTab === 'ptz') {
        const snap = cameraRig.getOpticsSnapshot(studioState.activeCam);
        if (snap) {
          const cardKey = `${studioState.activeCam}:${Math.round(snap.optics.focalMm35)}:${snap.optics.fStop.toFixed(1)}:${snap.optics.subjectDistM.toFixed(1)}`;
          if (cardKey !== lastOpticsCardKey) {
            lastOpticsCardKey = cardKey;
            renderOpticsCard();
          }
        }
      }
    }
  }

  // 3D 뷰포트에서 스튜디오 기구/카메라 직접 드래그 지원
  function getPickables() {
    if (!isStudio()) return [];
    return [...cameraRig.pickables(), ...lightingEngine.pickables()];
  }

  function getObjectPos(studioKind, studioId) {
    if (studioKind === 'camera') {
      const c = studioState.cameras.find((x) => x.id === studioId);
      return c ? c.pos : null;
    }
    const fx = studioState.lighting.fixtures.find((x) => x.id === studioId);
    if (!fx) return null;
    return studioKind === 'fixtureTarget' ? fx.target : fx.pos;
  }

  function selectStudioObject(studioKind, studioId) {
    if (studioKind === 'camera') {
      selectCamera(studioId, { setPgm: false });
    } else {
      selectedFixtureId = studioId;
      syncEngines();
      renderLeftPanel();
    }
  }

  function moveStudioObjectDelta(studioKind, studioId, dx, dz) {
    if (studioKind === 'camera') {
      const c = studioState.cameras.find((x) => x.id === studioId);
      if (!c) return;
      c.pos[0] = clamp(c.pos[0] + dx, -12, 12);
      c.pos[2] = clamp(c.pos[2] + dz, -2, 26);
      syncEngines();
      if (studioState.monitorOpen) renderDock();
      return;
    }
    const fx = studioState.lighting.fixtures.find((x) => x.id === studioId);
    if (!fx) return;
    const arr = studioKind === 'fixtureTarget' ? fx.target : fx.pos;
    arr[0] = clamp(arr[0] + dx, -11, 11);
    arr[2] = clamp(arr[2] + dz, -5, 13);
    syncEngines();
    renderLeftPanel();
  }

  function finishStudioDrag() {
    saveStudioState();
  }

  // 초기 렌더
  syncEngines({ instantCam: true });
  renderToolbar();
  renderLeftPanel();
  renderDock();
  updateLayoutClasses();

  return {
    get state() { return studioState; },
    isStudio,
    setRole,
    setMonitorOpen,
    selectCamera,
    setLightingPreset,
    refreshImpact: () => syncEngines(),
    stepFrame,
    togglePlayback,
    seekTo,
    loadDemoAudioTrack,
    getCurrentTimeSec,
    dropMusicMarker,
    assignCameraToMarker,
    autoAssignMarkerCameras,
    autoAssignMarkerLighting,
    recordCameraCue,
    recordLightingCue,
    setRunMode,
    setPvwSplit,
    takeActiveToPgm,
    markMoment,
    overwriteActiveMomentPose,
    toggleMotionTakeRecording,
    jumpToMoment,
    resetActiveCameraPose,
    setKeyboardPtz,
    get manualOverrideCamId() { return manualOverrideCamId; },
    get motionRecording() { return motionRec.active; },
    get gamepadConnected() { return gamepadInfo.connected; },
    setDockTab: (tab) => {
      dockTab = tab === 'light_cue' ? 'light_cue' : (tab === 'cam_cue' || tab === 'cue') ? 'cam_cue' : 'ptz';
      if (studioState.monitorOpen) renderDock();
    },
    setRecording: (on) => { recording = Boolean(on); if (recording && !playing) startPlayback(); if (studioState.monitorOpen) renderDock(); },
    get recording() { return recording; },
    get playing() { return playing; },
    get audioLoaded() { return audioLoaded; },
    getPickables,
    getObjectPos,
    selectStudioObject,
    moveStudioObjectDelta,
    finishStudioDrag,
    exportJson: () => JSON.stringify(cleanStudioState(studioState)),
    importJson: (jsonStr) => {
      const parsed = typeof jsonStr === 'string' ? JSON.parse(jsonStr) : jsonStr;
      studioState = mergeStudioState(parsed);
      selectedFixtureId = studioState.lighting.fixtures[0]?.id || null;
      saveStudioState();
      syncEngines({ instantCam: true });
      renderLeftPanel();
      renderDock();
      updateLayoutClasses();
    },
  };
}
