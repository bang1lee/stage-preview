import { clamp, SENSOR_PRESETS, kelvinToRgb } from './optics.js';
import { GEL_SWATCHES, LIGHTING_PRESETS, defaultLightingState } from './lighting-engine.js';
import { DEFAULT_CAMERAS, MOUNT_PRESETS, SHOT_PRESETS, aimAnglesToTarget, defaultCamerasState } from './camera-rig.js';

const STUDIO_STORE_KEY = 'stage-studio-v1';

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

  function saveStudioState() {
    try {
      localStorage.setItem(STUDIO_STORE_KEY, JSON.stringify(studioState));
    } catch (e) {}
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

  const isStudio = () => studioState.role === 'studio';
  const activeCamCfg = () => studioState.cameras.find((c) => c.id === studioState.activeCam) || studioState.cameras[0];
  const selectedFixture = () => studioState.lighting.fixtures.find((f) => f.id === selectedFixtureId) || studioState.lighting.fixtures[0] || null;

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
      const payload = JSON.stringify(studioState, null, 2);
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
      const encoded = encodeShareHash(studioState);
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

  function renderDock() {
    if (!dockEl) return;
    const cam = activeCamCfg();
    const pgmCam = studioState.cameras.find((c) => c.id === studioState.pgmCam) || studioState.cameras[0];
    const studioMode = isStudio();
    const mountList = MOUNT_PRESETS[cam.id] || [];

    dockEl.innerHTML = `
      <div class="dock-head">
        <div style="display:flex;align-items:center;gap:8px">
          <h2>멀티뷰 모니터</h2>
          <span class="dock-role ${studioMode ? 'studio' : 'team'}">${studioMode ? '방송실 컨트롤' : '화각 확인 전용'}</span>
        </div>
        <button id="dockCloseBtn">닫기</button>
      </div>

      <div class="dock-body">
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

        <div class="optics-card" id="opticsExplainCard"></div>

        ${studioMode ? `
          <div class="ptz-panel">
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
              <h3 style="margin:0">${cam.label} (${cam.name}) PTZ 조작</h3>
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
      </div>
    `;

    pgmCanvas = document.getElementById('pgmMonitorCanvas');
    camCanvases = new Map();
    for (const c of studioState.cameras) {
      camCanvases.set(c.id, document.getElementById(`camCanvas_${c.id}`));
    }
    opticsDom = document.getElementById('opticsExplainCard');
    padKnob = document.getElementById('ptzKnob');

    renderOpticsCard();
    updatePadKnob();

    document.getElementById('dockCloseBtn').addEventListener('click', () => setMonitorOpen(false));
    document.getElementById('btnFocusMainCam').addEventListener('click', () => {
      if (onFocusMainCamera) onFocusMainCamera(pgmCam);
    });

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
        const id = tile.dataset.camtile;
        studioState.activeCam = id;
        studioState.pgmCam = id;
        saveStudioState();
        syncEngines();
        renderDock();
      });
    });

    if (!studioMode) {
      document.getElementById('dockSwitchStudioBtn').addEventListener('click', () => {
        if (onSwitchToStudioRole) onSwitchToStudioRole();
        else setRole('studio');
      });
      return;
    }

    document.getElementById('btnTakePgm').addEventListener('click', () => {
      studioState.pgmCam = cam.id;
      saveStudioState();
      syncEngines();
      renderDock();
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

    bindDockRange('camPan', 'camPanVal', (v) => `${Math.round(v)}°`, (v) => { cam.panDeg = v; });
    bindDockRange('camTilt', 'camTiltVal', (v) => `${v.toFixed(1)}°`, (v) => { cam.tiltDeg = v; });
    bindDockRange('camFocal', 'camFocalVal', (v) => `${Math.round(v)}mm`, (v) => {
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
    studioState.activeCam = camId;
    if (setPgm) studioState.pgmCam = camId;
    saveStudioState();
    syncEngines();
    if (studioState.monitorOpen) renderDock();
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
    cameraRig.update(dt, nowSec);
    if (studioState.monitorOpen) {
      const targets = [
        { canvas: pgmCanvas, camId: studioState.pgmCam, isPgm: true },
        ...studioState.cameras.map((c) => ({
          canvas: camCanvases.get(c.id),
          camId: c.id,
          isPgm: c.id === studioState.pgmCam,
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
        onBeforeCapture,
        onAfterCapture,
      });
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
    getPickables,
    getObjectPos,
    selectStudioObject,
    moveStudioObjectDelta,
    finishStudioDrag,
    exportJson: () => JSON.stringify(studioState),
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
