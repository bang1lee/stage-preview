import {
  clamp,
  fixtureColorHex,
  evaluateLightingImpact,
  kelvinToRgb,
} from './optics.js';

export const GEL_SWATCHES = [
  { name: '색온도 그대로', hex: null },
  { name: '텅스텐 3200K', hex: '#ffb56b' },
  { name: '웜 앰버', hex: '#ff8a3d' },
  { name: '로즈 핑크', hex: '#ff6f9c' },
  { name: '라벤더', hex: '#b68dff' },
  { name: '스틸 블루', hex: '#6fb6ff' },
  { name: '딥 블루', hex: '#2864ff' },
  { name: '시안/틸', hex: '#3ee0d0' },
];

export const LIGHTING_PRESETS = {
  rehearsal: {
    id: 'rehearsal',
    name: '기본 리허설',
    desc: '얼굴과 배치를 정확히 확인하는 밝고 균일한 조명',
    houseLevel: 0.58,
    haze: 0.08,
    fixtures: [
      { id: 'fx1', name: '키 좌 (Key L)', type: 'spot', enabled: true, pos: [-5.5, 7.2, 6.2], target: [-0.8, 1.3, -1.0], dimmer: 0.58, angleDeg: 38, penumbra: 0.55, kelvin: 5200, gel: null },
      { id: 'fx2', name: '키 우 (Key R)', type: 'spot', enabled: true, pos: [5.5, 7.2, 6.2], target: [0.8, 1.3, -1.0], dimmer: 0.54, angleDeg: 38, penumbra: 0.55, kelvin: 5200, gel: null },
      { id: 'fx3', name: '센터 워시 (Wash)', type: 'wash', enabled: true, pos: [0, 7.4, 6.4], target: [0, 1.2, -1.2], dimmer: 0.45, angleDeg: 58, penumbra: 0.75, kelvin: 5400, gel: null },
      { id: 'fx4', name: '백/림 좌 (Back L)', type: 'back', enabled: true, pos: [-4.8, 6.6, -3.3], target: [-1.5, 1.3, -0.6], dimmer: 0.38, angleDeg: 40, penumbra: 0.6, kelvin: 5600, gel: null },
      { id: 'fx5', name: '백/림 우 (Back R)', type: 'back', enabled: true, pos: [4.8, 6.6, -3.3], target: [1.5, 1.3, -0.6], dimmer: 0.38, angleDeg: 40, penumbra: 0.6, kelvin: 5600, gel: null },
      { id: 'fx6', name: '배경막 워시 (Cyc)', type: 'cyc', enabled: true, pos: [0, 6.4, -2.5], target: [0, 2.4, -3.65], dimmer: 0.28, angleDeg: 70, penumbra: 0.85, kelvin: 4800, gel: null },
    ],
  },
  broadcast: {
    id: 'broadcast',
    name: '방송 중계 표준',
    desc: '카메라 피부톤(5600K)과 입체감 있는 백 림라이트 밸런스',
    houseLevel: 0.26,
    haze: 0.15,
    fixtures: [
      { id: 'fx1', name: '키 좌 (Key L)', type: 'spot', enabled: true, pos: [-5.2, 7.2, 6.2], target: [-0.5, 1.4, -1.0], dimmer: 0.78, angleDeg: 36, penumbra: 0.48, kelvin: 5600, gel: null },
      { id: 'fx2', name: '키 우 (Key R)', type: 'spot', enabled: true, pos: [5.2, 7.2, 6.2], target: [0.5, 1.4, -1.0], dimmer: 0.56, angleDeg: 36, penumbra: 0.48, kelvin: 5600, gel: null },
      { id: 'fx3', name: '센터 워시 (Wash)', type: 'wash', enabled: true, pos: [0, 7.4, 6.4], target: [0, 1.2, -1.1], dimmer: 0.34, angleDeg: 56, penumbra: 0.72, kelvin: 5600, gel: null },
      { id: 'fx4', name: '백/림 좌 (Back L)', type: 'back', enabled: true, pos: [-4.5, 6.6, -3.3], target: [-1.2, 1.4, -0.5], dimmer: 0.72, angleDeg: 38, penumbra: 0.5, kelvin: 5800, gel: null },
      { id: 'fx5', name: '백/림 우 (Back R)', type: 'back', enabled: true, pos: [4.5, 6.6, -3.3], target: [1.2, 1.4, -0.5], dimmer: 0.72, angleDeg: 38, penumbra: 0.5, kelvin: 5800, gel: null },
      { id: 'fx6', name: '배경막 워시 (Cyc)', type: 'cyc', enabled: true, pos: [0, 6.4, -2.5], target: [0, 2.3, -3.65], dimmer: 0.5, angleDeg: 74, penumbra: 0.85, kelvin: 6200, gel: '#6fb6ff' },
    ],
  },
  concert_warm: {
    id: 'concert_warm',
    name: '따뜻한 음악회',
    desc: '3200K 텅스텐 프론트와 골드 림 + 딥블루 배경막',
    houseLevel: 0.16,
    haze: 0.24,
    fixtures: [
      { id: 'fx1', name: '키 좌 (Key L)', type: 'spot', enabled: true, pos: [-5.5, 7.2, 6.2], target: [-0.9, 1.3, -1.0], dimmer: 0.76, angleDeg: 38, penumbra: 0.5, kelvin: 3200, gel: null },
      { id: 'fx2', name: '키 우 (Key R)', type: 'spot', enabled: true, pos: [5.5, 7.2, 6.2], target: [0.9, 1.3, -1.0], dimmer: 0.6, angleDeg: 38, penumbra: 0.5, kelvin: 3200, gel: null },
      { id: 'fx3', name: '센터 워시 (Wash)', type: 'wash', enabled: true, pos: [0, 7.4, 6.4], target: [0, 1.2, -1.2], dimmer: 0.26, angleDeg: 58, penumbra: 0.78, kelvin: 3400, gel: null },
      { id: 'fx4', name: '백/림 좌 (Back L)', type: 'back', enabled: true, pos: [-4.6, 6.6, -3.3], target: [-1.4, 1.4, -0.6], dimmer: 0.74, angleDeg: 36, penumbra: 0.45, kelvin: 2900, gel: '#ffb56b' },
      { id: 'fx5', name: '백/림 우 (Back R)', type: 'back', enabled: true, pos: [4.6, 6.6, -3.3], target: [1.4, 1.4, -0.6], dimmer: 0.74, angleDeg: 36, penumbra: 0.45, kelvin: 2900, gel: '#ffb56b' },
      { id: 'fx6', name: '배경막 워시 (Cyc)', type: 'cyc', enabled: true, pos: [0, 6.4, -2.5], target: [0, 2.3, -3.65], dimmer: 0.64, angleDeg: 78, penumbra: 0.85, kelvin: 6500, gel: '#2864ff' },
    ],
  },
  solo_focus: {
    id: 'solo_focus',
    name: '솔로 포커스 스팟',
    desc: '주변 암전 후 중앙 독창자/지휘자에게 좁은 핀스팟 집중',
    houseLevel: 0.07,
    haze: 0.34,
    fixtures: [
      { id: 'fx1', name: '센터 핀스팟 (Solo)', type: 'spot', enabled: true, pos: [-2.8, 7.2, 6.2], target: [0, 1.3, 0.2], dimmer: 0.86, angleDeg: 20, penumbra: 0.35, kelvin: 4800, gel: null },
      { id: 'fx2', name: '보조 필 (Fill)', type: 'spot', enabled: true, pos: [4.5, 7.2, 6.2], target: [0, 1.3, 0.2], dimmer: 0.3, angleDeg: 26, penumbra: 0.55, kelvin: 5400, gel: null },
      { id: 'fx3', name: '센터 워시 (Wash)', type: 'wash', enabled: false, pos: [0, 7.4, 6.4], target: [0, 1.2, -1.2], dimmer: 0.1, angleDeg: 54, penumbra: 0.8, kelvin: 5200, gel: null },
      { id: 'fx4', name: '백/림 좌 (Back L)', type: 'back', enabled: true, pos: [-3.5, 6.6, -3.3], target: [0, 1.4, 0.0], dimmer: 0.76, angleDeg: 28, penumbra: 0.45, kelvin: 6000, gel: '#6fb6ff' },
      { id: 'fx5', name: '백/림 우 (Back R)', type: 'back', enabled: true, pos: [3.5, 6.6, -3.3], target: [0, 1.4, 0.0], dimmer: 0.6, angleDeg: 30, penumbra: 0.45, kelvin: 3200, gel: '#ffb56b' },
      { id: 'fx6', name: '배경막 워시 (Cyc)', type: 'cyc', enabled: true, pos: [0, 6.4, -2.5], target: [0, 2.3, -3.65], dimmer: 0.4, angleDeg: 72, penumbra: 0.85, kelvin: 6800, gel: '#2864ff' },
    ],
  },
  dramatic: {
    id: 'dramatic',
    name: '드라마틱 콘서트',
    desc: '시안·앰버 크로스 스팟과 강한 헤이즈 빔 연출',
    houseLevel: 0.09,
    haze: 0.4,
    fixtures: [
      { id: 'fx1', name: '키 좌 (Amber)', type: 'spot', enabled: true, pos: [-6.0, 7.2, 6.2], target: [0.8, 1.3, -0.8], dimmer: 0.8, angleDeg: 32, penumbra: 0.42, kelvin: 3200, gel: '#ff8a3d' },
      { id: 'fx2', name: '키 우 (Teal)', type: 'spot', enabled: true, pos: [6.0, 7.2, 6.2], target: [-0.8, 1.3, -0.8], dimmer: 0.74, angleDeg: 32, penumbra: 0.42, kelvin: 6500, gel: '#3ee0d0' },
      { id: 'fx3', name: '센터 워시 (Face)', type: 'wash', enabled: true, pos: [0, 7.4, 6.4], target: [0, 1.3, -0.9], dimmer: 0.22, angleDeg: 46, penumbra: 0.7, kelvin: 5200, gel: null },
      { id: 'fx4', name: '백/림 좌 (Violet)', type: 'back', enabled: true, pos: [-4.8, 6.6, -3.3], target: [-1.2, 1.3, -0.6], dimmer: 0.8, angleDeg: 34, penumbra: 0.4, kelvin: 6500, gel: '#b68dff' },
      { id: 'fx5', name: '백/림 우 (Rose)', type: 'back', enabled: true, pos: [4.8, 6.6, -3.3], target: [1.2, 1.3, -0.6], dimmer: 0.8, angleDeg: 34, penumbra: 0.4, kelvin: 4000, gel: '#ff6f9c' },
      { id: 'fx6', name: '배경막 워시 (Cyc)', type: 'cyc', enabled: true, pos: [0, 6.4, -2.5], target: [0, 2.3, -3.65], dimmer: 0.56, angleDeg: 76, penumbra: 0.85, kelvin: 6800, gel: '#2864ff' },
    ],
  },
};

export function defaultLightingState() {
  const p = LIGHTING_PRESETS.rehearsal;
  return {
    presetId: p.id,
    houseLevel: p.houseLevel,
    haze: p.haze,
    showTruss: true,
    showHeatmap: false,
    fixtures: p.fixtures.map((f) => ({ ...f, pos: [...f.pos], target: [...f.target] })),
  };
}

function createVolumetricBeamMaterial(THREE) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Color(0xfff1d6) },
      uOpacity: { value: 0.08 },
    },
    vertexShader: `
      varying float vY;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      void main() {
        vY = uv.y;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalV = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying float vY;
      varying vec3 vNormalV;
      varying vec3 vViewDir;
      void main() {
        // 원뿔 y=1이 상단(렌즈), y=0이 바닥 타겟쪽
        float axial = pow(clamp(vY, 0.0, 1.0), 1.35);
        float edge = pow(abs(dot(normalize(vNormalV), normalize(vViewDir))), 1.75);
        float alpha = uOpacity * axial * edge;
        if (alpha < 0.002) discard;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });
}

function heatmapColor(lux) {
  // 0..1100 lux -> 어두운 파랑 -> 초록(적정) -> 노랑 -> 빨강(과노출)
  const t = clamp(lux / 950, 0, 1);
  if (t < 0.15) {
    const u = t / 0.15;
    return [24, Math.round(50 + u * 80), Math.round(140 + u * 70), 0.72];
  }
  if (t < 0.55) {
    const u = (t - 0.15) / 0.4;
    return [Math.round(30 + u * 30), Math.round(180 + u * 45), Math.round(190 - u * 110), 0.68];
  }
  if (t < 0.82) {
    const u = (t - 0.55) / 0.27;
    return [Math.round(60 + u * 195), Math.round(225 - u * 40), Math.round(80 - u * 60), 0.72];
  }
  const u = (t - 0.82) / 0.18;
  return [255, Math.round(185 - u * 125), Math.round(20 + u * 20), 0.82];
}

export function createLightingEngine({ THREE, scene, houseLights, cfg }) {
  const root = new THREE.Group();
  root.name = 'studioLightingRoot';
  scene.add(root);

  const trussGroup = new THREE.Group();
  root.add(trussGroup);

  const fixturesGroup = new THREE.Group();
  root.add(fixturesGroup);

  const helperGroup = new THREE.Group();
  root.add(helperGroup);

  const heatmapGroup = new THREE.Group();
  heatmapGroup.visible = false;
  root.add(heatmapGroup);

  // ---------- 트러스 바 3열 ----------
  const trussMat = new THREE.MeshStandardMaterial({ color: 0x262930, metalness: 0.72, roughness: 0.38 });
  const barMat = new THREE.MeshStandardMaterial({ color: 0x3b404a, metalness: 0.68, roughness: 0.42 });
  const trussSpecs = [
    { z: 6.2, y: 7.45, w: 18 },
    { z: 1.0, y: 7.15, w: 18 },
    { z: -3.3, y: 6.75, w: 17.5 },
  ];
  for (const sp of trussSpecs) {
    const pipeTop = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, sp.w, 10), trussMat);
    pipeTop.rotation.z = Math.PI / 2;
    pipeTop.position.set(0, sp.y + 0.16, sp.z);
    trussGroup.add(pipeTop);

    const pipeBot = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, sp.w, 10), barMat);
    pipeBot.rotation.z = Math.PI / 2;
    pipeBot.position.set(0, sp.y - 0.12, sp.z);
    trussGroup.add(pipeBot);

    const braceCount = 12;
    for (let i = 0; i <= braceCount; i++) {
      const bx = -sp.w / 2 + (sp.w * i) / braceCount;
      const v = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.28, 0.035), trussMat);
      v.position.set(bx, sp.y + 0.02, sp.z);
      trussGroup.add(v);
    }
  }

  // ---------- 조도 히트맵 오버레이 ----------
  const heatCanvas = document.createElement('canvas');
  heatCanvas.width = 176;
  heatCanvas.height = 80;
  const heatCtx = heatCanvas.getContext('2d');
  const heatTex = new THREE.CanvasTexture(heatCanvas);
  heatTex.colorSpace = THREE.SRGBColorSpace;
  const heatMat = new THREE.MeshBasicMaterial({
    map: heatTex,
    transparent: true,
    opacity: 0.75,
    depthWrite: false,
  });

  // 무대 바닥(z=0..4) + 계단 6단(z=-3.6..0)에 맞춘 세그먼트
  const tierTopFn = (t) => (t <= 0 ? 0 : cfg.TIER1_H + (t - 1) * cfg.RISE);
  const heatW = cfg.STAGE_W * 0.94;
  // 무대 바닥 앞부분
  {
    const g = new THREE.PlaneGeometry(heatW, cfg.FLOOR_D);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      const v = uv.getY(i); // 0=앞, 1=뒤(계단경계)
      // heatCanvas Y: 0=뒤(-3.8), 1=앞(+4.0) -> uv.y=1이 위쪽
      const zWorld = cfg.FLOOR_D - v * cfg.FLOOR_D;
      const vNorm = 1 - (zWorld - (-3.8)) / (4.0 - (-3.8));
      uv.setY(i, clamp(vNorm, 0, 1));
    }
    const m = new THREE.Mesh(g, heatMat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(0, 0.018, cfg.FLOOR_D / 2);
    heatmapGroup.add(m);
  }
  for (let t = 1; t <= cfg.NTIER; t++) {
    const g = new THREE.PlaneGeometry(cfg.COL_W * cfg.NCOL, cfg.TIER_D);
    const uv = g.attributes.uv;
    const zCenter = -(t - 0.5) * cfg.TIER_D;
    for (let i = 0; i < uv.count; i++) {
      const xLocal = g.attributes.position.getX(i);
      const yLocal = g.attributes.position.getY(i);
      const zWorld = zCenter - yLocal;
      const uNorm = (xLocal - (-heatW / 2)) / heatW;
      const vNorm = 1 - (zWorld - (-3.8)) / (4.0 - (-3.8));
      uv.setXY(i, clamp(uNorm, 0, 1), clamp(vNorm, 0, 1));
    }
    const m = new THREE.Mesh(g, heatMat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(0, tierTopFn(t) + 0.018, zCenter);
    heatmapGroup.add(m);
  }

  // ---------- 조명 기구 인스턴스 풀 ----------
  const bodyMatDark = new THREE.MeshStandardMaterial({ color: 0x1a1c22, metalness: 0.65, roughness: 0.35 });
  const yokeMat = new THREE.MeshStandardMaterial({ color: 0x343842, metalness: 0.7, roughness: 0.4 });
  const ringSelectMat = new THREE.MeshBasicMaterial({ color: 0xffd23f, side: THREE.DoubleSide, transparent: true, opacity: 0.9 });
  const spotRingMat = new THREE.MeshBasicMaterial({ color: 0xf6c453, side: THREE.DoubleSide, transparent: true, opacity: 0.5 });

  // 원뿔 밑면이 -Y 방향, 꼭짓점이 y=0에 오도록 geometry 생성
  const beamUnitGeo = new THREE.CylinderGeometry(0.06, 1.0, 1.0, 28, 1, true);
  beamUnitGeo.translate(0, -0.5, 0);

  const rigMap = new Map();
  let currentState = defaultLightingState();
  let selectedFixtureId = null;
  let helpersAllowed = true;
  let lastImpact = { counts: { under: 0, balanced: 0, hot: 0, backlit: 0 }, avgFrontLux: 0, avgBackLux: 0, avgKelvin: 5200, keyFillRatio: 1, people: [] };

  function ensureFixtureRig(fx) {
    if (rigMap.has(fx.id)) return rigMap.get(fx.id);

    const light = new THREE.SpotLight(0xffffff, 0, 28, Math.PI / 6, 0.5, 1.55);
    light.shadow.mapSize.set(1024, 1024);
    light.shadow.bias = -0.0005;
    light.shadow.normalBias = 0.02;
    light.shadow.camera.near = 1.0;
    light.shadow.camera.far = 28;
    fixturesGroup.add(light);
    fixturesGroup.add(light.target);

    // 기구 3D 바디
    const housingGroup = new THREE.Group();
    const clampMesh = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 0.14), yokeMat);
    clampMesh.position.set(0, 0.18, 0);
    housingGroup.add(clampMesh);

    const headGroup = new THREE.Group();
    housingGroup.add(headGroup);

    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.34, 16), bodyMatDark);
    barrel.rotation.x = Math.PI / 2;
    barrel.userData = { studioKind: 'fixture', studioId: fx.id };
    headGroup.add(barrel);

    const lensMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.115, 16), lensMat);
    lens.position.set(0, 0, 0.175);
    lens.userData = { studioKind: 'fixture', studioId: fx.id };
    headGroup.add(lens);

    const beamMat = createVolumetricBeamMaterial(THREE);
    const beamMesh = new THREE.Mesh(beamUnitGeo, beamMat);
    beamMesh.rotation.x = -Math.PI / 2; // +Z 축으로 뻗게 회전
    beamMesh.position.set(0, 0, 0.17);
    headGroup.add(beamMesh);

    fixturesGroup.add(housingGroup);

    // 에디터 헬퍼 (선택 링, 조준선, 타겟 구슬, 바닥 스팟 링)
    const fxHelper = new THREE.Group();
    const selRing = new THREE.Mesh(new THREE.RingGeometry(0.24, 0.31, 24), ringSelectMat);
    selRing.rotation.x = Math.PI / 2;
    fxHelper.add(selRing);

    const aimGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]);
    const aimMat = new THREE.LineBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.72 });
    const aimLine = new THREE.Line(aimGeo, aimMat);
    fxHelper.add(aimLine);

    const targetKnob = new THREE.Mesh(
      new THREE.SphereGeometry(0.14, 12, 10),
      new THREE.MeshBasicMaterial({ color: 0xffd23f })
    );
    targetKnob.userData = { studioKind: 'fixtureTarget', studioId: fx.id };
    fxHelper.add(targetKnob);

    const footRing = new THREE.Mesh(new THREE.RingGeometry(0.92, 1.0, 32), spotRingMat);
    footRing.rotation.x = -Math.PI / 2;
    fxHelper.add(footRing);

    helperGroup.add(fxHelper);

    const entry = {
      id: fx.id,
      light,
      housingGroup,
      headGroup,
      barrel,
      lens,
      lensMat,
      beamMesh,
      beamMat,
      fxHelper,
      selRing,
      aimLine,
      targetKnob,
      footRing,
    };
    rigMap.set(fx.id, entry);
    return entry;
  }

  function applyState(nextState, people = []) {
    currentState = nextState;
    trussGroup.visible = currentState.showTruss !== false;
    heatmapGroup.visible = Boolean(currentState.showHeatmap) && helpersAllowed;

    const houseLevel = clamp(Number(currentState.houseLevel ?? 0.75), 0, 1.4);
    const haze = clamp(Number(currentState.haze ?? 0.2), 0, 1);

    // 하우스 조명 보정 (과노출 없이 입체감을 살리는 차분한 기본 조도)
    if (houseLights) {
      houseLights.hemi.intensity = 0.14 + houseLevel * 0.48;
      houseLights.sun.intensity = 0.04 + houseLevel * 1.05;
      houseLights.fill.intensity = 0.02 + houseLevel * 0.26;
    }

    // 배경/안개 톤 계산
    const bgTone = Math.round(16 + houseLevel * 42);
    const bgHex = (bgTone << 16) | (Math.max(14, bgTone - 2) << 8) | Math.max(14, bgTone - 4);
    scene.background.setHex(bgHex);
    if (scene.fog) scene.fog.color.setHex(bgHex);

    const activeIds = new Set(currentState.fixtures.map((f) => f.id));
    for (const [id, rig] of rigMap.entries()) {
      if (!activeIds.has(id)) {
        fixturesGroup.remove(rig.light);
        fixturesGroup.remove(rig.light.target);
        fixturesGroup.remove(rig.housingGroup);
        helperGroup.remove(rig.fxHelper);
        rig.beamMat.dispose();
        rig.lensMat.dispose();
        rigMap.delete(id);
      }
    }

    // 스마트 섀도우 버짓: 활성 Spot/Back 중 dimmer 상위 최대 2개만 그림자 활성화
    const shadowCandidates = currentState.fixtures
      .filter((f) => f.enabled !== false && (f.dimmer || 0) > 0.05 && f.type !== 'cyc')
      .sort((a, b) => (b.dimmer || 0) - (a.dimmer || 0))
      .slice(0, 2)
      .map((f) => f.id);
    const shadowSet = new Set(shadowCandidates);

    for (const fx of currentState.fixtures) {
      const rig = ensureFixtureRig(fx);
      const pos = fx.pos || [0, 7, 5];
      const tgt = fx.target || [0, 1.3, -1];
      const enabled = fx.enabled !== false && (fx.dimmer || 0) > 0.005;
      const dimmer = enabled ? clamp(fx.dimmer, 0, 1.2) : 0;
      const angleDeg = clamp(fx.angleDeg || 36, 10, 88);
      const angleRad = (angleDeg * Math.PI) / 180;
      const penumbra = clamp(fx.penumbra ?? 0.5, 0.05, 1);
      const colorHex = fixtureColorHex(fx.kelvin || 5200, fx.gel || null);

      rig.light.position.set(pos[0], pos[1], pos[2]);
      rig.light.target.position.set(tgt[0], tgt[1], tgt[2]);
      rig.light.target.updateMatrixWorld();

      const typeScale = fx.type === 'wash' ? 62 : fx.type === 'cyc' ? 68 : fx.type === 'back' ? 105 : 95;
      rig.light.color.setHex(colorHex);
      rig.light.intensity = enabled ? dimmer * typeScale : 0;
      rig.light.angle = angleRad * 0.5;
      rig.light.penumbra = penumbra;
      rig.light.distance = 30;
      rig.light.decay = 1.65;
      rig.light.shadow.normalBias = 0.03;
      rig.light.castShadow = enabled && shadowSet.has(fx.id);

      rig.housingGroup.position.set(pos[0], pos[1], pos[2]);
      rig.housingGroup.updateMatrixWorld(true);
      rig.headGroup.lookAt(tgt[0], tgt[1], tgt[2]);

      if (enabled) {
        rig.lensMat.color.setHex(colorHex).multiplyScalar(0.55 + dimmer * 0.7);
      } else {
        rig.lensMat.color.setHex(0x1f2228);
      }

      const dist = Math.hypot(tgt[0] - pos[0], tgt[1] - pos[1], tgt[2] - pos[2]) || 4;
      const coneLen = Math.max(1.5, dist * 0.96);
      const coneRadius = Math.max(0.2, coneLen * Math.tan(angleRad * 0.5));
      rig.beamMesh.visible = enabled && haze > 0.02;
      rig.beamMesh.scale.set(coneRadius, coneLen, coneRadius);
      rig.beamMat.uniforms.uColor.value.setHex(colorHex);
      rig.beamMat.uniforms.uOpacity.value = clamp(dimmer * (0.018 + haze * 0.11), 0, 0.14);

      // 에디터 헬퍼
      const isSelected = fx.id === selectedFixtureId;
      rig.fxHelper.visible = helpersAllowed && isSelected;
      if (isSelected) {
        rig.selRing.position.set(pos[0], pos[1], pos[2]);
        rig.targetKnob.position.set(tgt[0], tgt[1], tgt[2]);
        const posArr = rig.aimLine.geometry.attributes.position;
        posArr.setXYZ(0, pos[0], pos[1], pos[2]);
        posArr.setXYZ(1, tgt[0], tgt[1], tgt[2]);
        posArr.needsUpdate = true;
        const footR = clamp(dist * Math.tan(angleRad * 0.5), 0.35, 7);
        rig.footRing.position.set(tgt[0], Math.max(0.03, tgt[1] - 1.1), tgt[2]);
        rig.footRing.scale.setScalar(footR);
      }
    }

    // 영향도 계산 + 히트맵 텍스처 갱신
    const needGrid = Boolean(currentState.showHeatmap);
    lastImpact = evaluateLightingImpact({
      fixtures: currentState.fixtures,
      houseLevel,
      people,
      sampleGrid: needGrid
        ? { minX: -heatW / 2, maxX: heatW / 2, minZ: -3.8, maxZ: 4.0, nx: 44, nz: 20, y: 1.4 }
        : null,
    });

    if (needGrid && lastImpact.grid) {
      const { nx, nz, values } = lastImpact.grid;
      const img = heatCtx.createImageData(heatCanvas.width, heatCanvas.height);
      const cw = heatCanvas.width, ch = heatCanvas.height;
      for (let py = 0; py < ch; py++) {
        const gz = clamp(((ch - 1 - py) / (ch - 1)) * (nz - 1), 0, nz - 1);
        const z0 = Math.floor(gz), z1 = Math.min(nz - 1, z0 + 1), fz = gz - z0;
        for (let px = 0; px < cw; px++) {
          const gx = clamp((px / (cw - 1)) * (nx - 1), 0, nx - 1);
          const x0 = Math.floor(gx), x1 = Math.min(nx - 1, x0 + 1), fx = gx - x0;
          const v00 = values[z0 * nx + x0];
          const v10 = values[z0 * nx + x1];
          const v01 = values[z1 * nx + x0];
          const v11 = values[z1 * nx + x1];
          const lux = (v00 * (1 - fx) + v10 * fx) * (1 - fz) + (v01 * (1 - fx) + v11 * fx) * fz;
          const [r, g, b, a] = heatmapColor(lux);
          const idx = (py * cw + px) * 4;
          img.data[idx] = r;
          img.data[idx + 1] = g;
          img.data[idx + 2] = b;
          img.data[idx + 3] = Math.round(a * 255);
        }
      }
      heatCtx.putImageData(img, 0, 0);
      heatTex.needsUpdate = true;
    }

    return lastImpact;
  }

  function setSelectedFixture(id) {
    selectedFixtureId = id;
    for (const [fid, rig] of rigMap.entries()) {
      rig.fxHelper.visible = helpersAllowed && fid === id;
    }
  }

  function setEditorHelpersVisible(visible) {
    helpersAllowed = Boolean(visible);
    helperGroup.visible = helpersAllowed;
    heatmapGroup.visible = helpersAllowed && Boolean(currentState.showHeatmap);
    for (const [fid, rig] of rigMap.entries()) {
      rig.fxHelper.visible = helpersAllowed && fid === selectedFixtureId;
    }
  }

  function pickables() {
    const out = [];
    for (const rig of rigMap.values()) {
      out.push(rig.barrel, rig.lens);
      if (rig.fxHelper.visible) out.push(rig.targetKnob);
    }
    return out;
  }

  function getImpactSummary() {
    return lastImpact;
  }

  function getSceneColorSummary() {
    const k = lastImpact.avgKelvin || 5200;
    return { kelvin: k, rgb: kelvinToRgb(k) };
  }

  return {
    applyState,
    setSelectedFixture,
    setEditorHelpersVisible,
    pickables,
    getImpactSummary,
    getSceneColorSummary,
  };
}
