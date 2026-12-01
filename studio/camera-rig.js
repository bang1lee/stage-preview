import { clamp, computeOptics, describeOptics, evaluateModulation } from './optics.js';

export const DEFAULT_CAMERAS = [
  {
    id: 'cam1',
    label: 'CAM 1',
    name: '메인 와이드',
    color: '#ef4444',
    pos: [0, 2.3, 14.2],
    panDeg: 0,
    tiltDeg: -5.5,
    focalMm35: 32,
    fStop: 2.8,
    sensor: 'ptz_1_18',
    wbK: 5600,
    ev: 0,
    guides: { thirds: true, safe: true, center: false, headroom: false },
    modulation: { enabled: false, mode: 'static', speed: 0.35, amount: 1.0 },
  },
  {
    id: 'cam2',
    label: 'CAM 2',
    name: '좌측 크로스',
    color: '#38bdf8',
    pos: [-7.2, 2.5, 11.4],
    panDeg: 27,
    tiltDeg: -6.5,
    focalMm35: 55,
    fStop: 2.8,
    sensor: 'ptz_1_18',
    wbK: 5600,
    ev: 0,
    guides: { thirds: true, safe: false, center: false, headroom: true },
    modulation: { enabled: false, mode: 'static', speed: 0.35, amount: 1.0 },
  },
  {
    id: 'cam3',
    label: 'CAM 3',
    name: '우측 타이트',
    color: '#f59e0b',
    pos: [7.2, 2.5, 11.4],
    panDeg: -27,
    tiltDeg: -6.5,
    focalMm35: 85,
    fStop: 2.4,
    sensor: 'ptz_1_18',
    wbK: 5600,
    ev: 0,
    guides: { thirds: true, safe: false, center: true, headroom: true },
    modulation: { enabled: false, mode: 'static', speed: 0.35, amount: 1.0 },
  },
];

export const MOUNT_PRESETS = {
  cam1: [
    { name: '객석 중앙 (FOH)', pos: [0, 2.3, 14.2] },
    { name: '객석 뒤 2층', pos: [0, 4.2, 22.0] },
    { name: '무대 앞 로우앵글', pos: [0, 0.35, 5.2] },
  ],
  cam2: [
    { name: '객석 좌측 트라이포드', pos: [-7.2, 2.5, 11.4] },
    { name: '무대 좌측 윙', pos: [-9.2, 1.9, 3.4] },
    { name: '좌측 하이 앵글', pos: [-6.4, 4.8, 9.5] },
  ],
  cam3: [
    { name: '객석 우측 트라이포드', pos: [7.2, 2.5, 11.4] },
    { name: '무대 우측 윙', pos: [9.2, 1.9, 3.4] },
    { name: '우측 하이 앵글', pos: [6.4, 4.8, 9.5] },
  ],
};

export const SHOT_PRESETS = [
  { id: 'wide', name: '풀샷', widthM: 14.0, target: [0, 1.35, -1.2] },
  { id: 'medium', name: '합창 미디엄', widthM: 6.8, target: [0, 1.4, -1.2] },
  { id: 'bust', name: '센터 바스트', widthM: 3.1, target: [0, 1.5, -0.9] },
  { id: 'piano', name: '피아노', widthM: 3.0, target: [-7.8, 0.9, 1.8] },
  { id: 'conductor', name: '지휘자', widthM: 2.2, target: 'conductor' },
  { id: 'closeup', name: '솔로 클로즈업', widthM: 1.35, target: [0, 1.55, -0.5] },
];

export function defaultCamerasState() {
  return DEFAULT_CAMERAS.map((c) => ({
    ...c,
    pos: [...c.pos],
    guides: { ...c.guides },
    modulation: { ...c.modulation },
  }));
}

function makeBadgeSprite(THREE, text, bgHex) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(16, 18, 22, 0.88)';
  g.beginPath();
  g.roundRect(12, 14, 232, 68, 18);
  g.fill();
  g.strokeStyle = bgHex;
  g.lineWidth = 6;
  g.stroke();
  g.fillStyle = '#ffffff';
  g.font = '800 38px "Noto Sans KR", system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 128, 49);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sp = new THREE.Sprite(mat);
  sp.scale.set(1.25, 0.47, 1);
  return sp;
}

export function poseDirection(panDeg, tiltDeg) {
  const rp = (panDeg * Math.PI) / 180;
  const rt = (tiltDeg * Math.PI) / 180;
  const cosT = Math.cos(rt);
  return {
    x: Math.sin(rp) * cosT,
    y: Math.sin(rt),
    z: -Math.cos(rp) * cosT,
  };
}

export function aimAnglesToTarget(pos, target) {
  const dx = target[0] - pos[0];
  const dy = target[1] - pos[1];
  const dz = target[2] - pos[2];
  const horiz = Math.hypot(dx, dz) || 0.001;
  const panDeg = (Math.atan2(dx, -dz) * 180) / Math.PI;
  const tiltDeg = (Math.atan2(dy, horiz) * 180) / Math.PI;
  const dist = Math.hypot(dx, dy, dz) || 1;
  return {
    panDeg: clamp(panDeg, -165, 165),
    tiltDeg: clamp(tiltDeg, -45, 45),
    dist,
  };
}

export function createCameraRig({ THREE, scene, cfg }) {
  const root = new THREE.Group();
  root.name = 'studioCameraRigRoot';
  scene.add(root);

  const bodiesGroup = new THREE.Group();
  root.add(bodiesGroup);

  const frustumGroup = new THREE.Group();
  root.add(frustumGroup);

  const entries = new Map();
  let camConfigs = defaultCamerasState();
  let activeCamId = 'cam1';
  let pgmCamId = 'cam1';
  let showBodies = true;
  let showFrustums = true;
  let helpersAllowed = true;

  const standMat = new THREE.MeshStandardMaterial({ color: 0x22262e, metalness: 0.72, roughness: 0.35 });
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x181a20, metalness: 0.55, roughness: 0.38 });
  const lensGlassMat = new THREE.MeshStandardMaterial({ color: 0x101c2e, metalness: 0.9, roughness: 0.12 });

  function buildCameraEntry(camCfg) {
    const cam = new THREE.PerspectiveCamera(36, 16 / 9, 0.2, 120);

    // 3D PTZ 카메라 바디
    const group = new THREE.Group();
    const mount = new THREE.Group();
    group.add(mount);

    // 스탠드 기둥 (객석/무대 바닥까지 이어지는 삼각대 중심 폴)
    const poleMat = standMat;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.04, 1, 10), poleMat);
    group.add(pole);

    const basePlate = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.08, 16), standMat);
    basePlate.userData = { studioKind: 'camera', studioId: camCfg.id };
    mount.add(basePlate);

    const panHead = new THREE.Group();
    panHead.position.y = 0.08;
    mount.add(panHead);

    const yoke = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.18, 0.14), standMat);
    yoke.position.y = 0.09;
    yoke.userData = { studioKind: 'camera', studioId: camCfg.id };
    panHead.add(yoke);

    const tiltHead = new THREE.Group();
    tiltHead.position.y = 0.16;
    panHead.add(tiltHead);

    const body = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.17, 0.28), bodyMat);
    body.userData = { studioKind: 'camera', studioId: camCfg.id };
    tiltHead.add(body);

    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.075, 0.14, 16), bodyMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.z = -0.17; // 모델 내부 -Z가 앞
    barrel.userData = { studioKind: 'camera', studioId: camCfg.id };
    tiltHead.add(barrel);

    const glass = new THREE.Mesh(new THREE.CircleGeometry(0.058, 16), lensGlassMat);
    glass.rotation.y = Math.PI;
    glass.position.z = -0.242;
    tiltHead.add(glass);

    const tallyMat = new THREE.MeshBasicMaterial({ color: 0x2ea06b });
    const tally = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.032, 0.03), tallyMat);
    tally.position.set(0, 0.105, -0.12);
    tiltHead.add(tally);

    const badge = makeBadgeSprite(THREE, camCfg.label, camCfg.color);
    badge.position.set(0, 0.52, 0);
    mount.add(badge);

    const selRingMat = new THREE.MeshBasicMaterial({ color: 0xffd23f, side: THREE.DoubleSide, transparent: true, opacity: 0.9 });
    const selRing = new THREE.Mesh(new THREE.RingGeometry(0.24, 0.31, 24), selRingMat);
    selRing.rotation.x = -Math.PI / 2;
    selRing.position.y = 0.02;
    mount.add(selRing);

    bodiesGroup.add(group);

    // 화각 프러스텀 & 커버리지 라인 (8개 모서리: 원점->4코너 + 4코너 사각형)
    const frustumPos = new Float32Array(24 * 3); // 12 lines = 24 vertices
    const frustumGeo = new THREE.BufferGeometry();
    frustumGeo.setAttribute('position', new THREE.BufferAttribute(frustumPos, 3));
    const frustumColor = new THREE.Color(camCfg.color);
    const frustumMat = new THREE.LineBasicMaterial({
      color: frustumColor,
      transparent: true,
      opacity: 0.72,
    });
    const frustumLines = new THREE.LineSegments(frustumGeo, frustumMat);
    frustumGroup.add(frustumLines);

    // 무대 커버리지 타겟 사각형 면 (반투명)
    const planeGeo = new THREE.BufferGeometry();
    const planeVerts = new Float32Array(6 * 3); // 2 triangles
    planeGeo.setAttribute('position', new THREE.BufferAttribute(planeVerts, 3));
    const planeMat = new THREE.MeshBasicMaterial({
      color: frustumColor,
      transparent: true,
      opacity: 0.08,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const coverageQuad = new THREE.Mesh(planeGeo, planeMat);
    frustumGroup.add(coverageQuad);

    return {
      id: camCfg.id,
      cam,
      group,
      mount,
      pole,
      panHead,
      tiltHead,
      tallyMat,
      selRing,
      pickMeshes: [basePlate, yoke, body, barrel],
      frustumLines,
      frustumMat,
      coverageQuad,
      planeMat,
      pose: {
        pos: [...camCfg.pos],
        panDeg: camCfg.panDeg,
        tiltDeg: camCfg.tiltDeg,
        focalMm35: camCfg.focalMm35,
      },
      lastOptics: computeOptics({ focalMm35: camCfg.focalMm35, fStop: camCfg.fStop, subjectDistM: 12, sensorKey: camCfg.sensor }),
    };
  }

  for (const c of camConfigs) {
    entries.set(c.id, buildCameraEntry(c));
  }

  function subjectDistanceFromPose(pos, dir) {
    // 무대 중앙 평면(z = -1.2) 또는 원점 기준 거리 추정
    const stageCenter = { x: 0, y: 1.35, z: -1.2 };
    const vx = stageCenter.x - pos[0];
    const vy = stageCenter.y - pos[1];
    const vz = stageCenter.z - pos[2];
    const proj = vx * dir.x + vy * dir.y + vz * dir.z;
    return clamp(proj > 2 ? proj : Math.hypot(vx, vy, vz), 2.5, 40);
  }

  function updateEntryVisuals(entry, camCfg) {
    const { pose } = entry;
    const dir = poseDirection(pose.panDeg, pose.tiltDeg);
    const distM = subjectDistanceFromPose(pose.pos, dir);
    const optics = computeOptics({
      focalMm35: pose.focalMm35,
      fStop: camCfg.fStop,
      subjectDistM: distM,
      sensorKey: camCfg.sensor,
      aspect: 16 / 9,
    });
    entry.lastOptics = optics;

    // Three.js Camera 동기화
    entry.cam.fov = optics.vFovDeg;
    entry.cam.aspect = 16 / 9;
    entry.cam.updateProjectionMatrix();
    entry.cam.position.set(pose.pos[0], pose.pos[1], pose.pos[2]);
    entry.cam.lookAt(
      pose.pos[0] + dir.x * 10,
      pose.pos[1] + dir.y * 10,
      pose.pos[2] + dir.z * 10
    );
    entry.cam.updateMatrixWorld();

    // 3D PTZ 바디 동기화
    entry.mount.position.set(pose.pos[0], pose.pos[1], pose.pos[2]);
    // 바닥 높이 (무대 위 z <= FLOOR_D면 0, 객석이면 -STAGE_H)
    const onStage = pose.pos[2] <= cfg.FLOOR_D && Math.abs(pose.pos[0]) <= cfg.STAGE_W / 2;
    const floorY = onStage ? 0 : -cfg.STAGE_H;
    const poleH = Math.max(0.15, pose.pos[1] - floorY);
    entry.pole.scale.set(1, poleH, 1);
    entry.pole.position.set(pose.pos[0], floorY + poleH / 2, pose.pos[2]);

    entry.panHead.rotation.y = (-pose.panDeg * Math.PI) / 180;
    entry.tiltHead.rotation.x = (pose.tiltDeg * Math.PI) / 180;

    const isPgm = camCfg.id === pgmCamId;
    const isSel = camCfg.id === activeCamId;
    entry.tallyMat.color.setHex(isPgm ? 0xe5484d : isSel ? 0xf5c542 : 0x2ea06b);
    entry.selRing.visible = isSel;

    // 프러스텀 지오메트리 업데이트 (near=0.3m, far=distM)
    const halfV = ((optics.vFovDeg * Math.PI) / 180) * 0.5;
    const halfH = Math.atan(Math.tan(halfV) * (16 / 9));
    const fDist = distM;
    const nDist = 0.35;

    // 카메라 로컬 공간 코너 계산 -> 월드 변환
    const localToWorld = (lx, ly, lz) => {
      const v = new THREE.Vector3(lx, ly, lz);
      return v.applyMatrix4(entry.cam.matrixWorld);
    };

    const nh = Math.tan(halfV) * nDist;
    const nw = Math.tan(halfH) * nDist;
    const fh = Math.tan(halfV) * fDist;
    const fw = Math.tan(halfH) * fDist;

    const nTL = localToWorld(-nw, nh, -nDist);
    const nTR = localToWorld(nw, nh, -nDist);
    const nBR = localToWorld(nw, -nh, -nDist);
    const nBL = localToWorld(-nw, -nh, -nDist);

    const fTL = localToWorld(-fw, fh, -fDist);
    const fTR = localToWorld(fw, fh, -fDist);
    const fBR = localToWorld(fw, -fh, -fDist);
    const fBL = localToWorld(-fw, -fh, -fDist);

    const arr = entry.frustumLines.geometry.attributes.position.array;
    const segs = [
      nTL, fTL, nTR, fTR, nBR, fBR, nBL, fBL,
      fTL, fTR, fTR, fBR, fBR, fBL, fBL, fTL,
      nTL, nTR, nTR, nBR, nBR, nBL, nBL, nTL,
    ];
    for (let i = 0; i < segs.length; i++) {
      arr[i * 3] = segs[i].x;
      arr[i * 3 + 1] = segs[i].y;
      arr[i * 3 + 2] = segs[i].z;
    }
    entry.frustumLines.geometry.attributes.position.needsUpdate = true;
    entry.frustumMat.opacity = isPgm ? 0.92 : isSel ? 0.78 : 0.42;

    const qArr = entry.coverageQuad.geometry.attributes.position.array;
    const quadPts = [fTL, fTR, fBR, fTL, fBR, fBL];
    for (let i = 0; i < quadPts.length; i++) {
      qArr[i * 3] = quadPts[i].x;
      qArr[i * 3 + 1] = quadPts[i].y;
      qArr[i * 3 + 2] = quadPts[i].z;
    }
    entry.coverageQuad.geometry.attributes.position.needsUpdate = true;
    entry.planeMat.opacity = isPgm ? 0.1 : isSel ? 0.08 : 0.04;
  }

  function applyConfigs(nextConfigs, { instant = false } = {}) {
    camConfigs = nextConfigs;
    for (const c of camConfigs) {
      const entry = entries.get(c.id);
      if (!entry) continue;
      if (instant) {
        entry.pose.pos = [...c.pos];
        entry.pose.panDeg = c.panDeg;
        entry.pose.tiltDeg = c.tiltDeg;
        entry.pose.focalMm35 = c.focalMm35;
      }
      updateEntryVisuals(entry, c);
    }
  }

  function update(dt, nowSec) {
    const safeDt = Math.max(0.001, dt);
    for (const c of camConfigs) {
      const entry = entries.get(c.id);
      if (!entry) continue;

      const dampRate = c._trackTight ? 28 : 11;
      const alpha = 1 - Math.exp(-safeDt * dampRate);

      const targetPose = evaluateModulation(c.modulation, nowSec, {
        panDeg: c.panDeg,
        tiltDeg: c.tiltDeg,
        focalMm35: c.focalMm35,
      });

      entry.pose.pos[0] += (c.pos[0] - entry.pose.pos[0]) * alpha;
      entry.pose.pos[1] += (c.pos[1] - entry.pose.pos[1]) * alpha;
      entry.pose.pos[2] += (c.pos[2] - entry.pose.pos[2]) * alpha;
      entry.pose.panDeg += (targetPose.panDeg - entry.pose.panDeg) * alpha;
      entry.pose.tiltDeg += (targetPose.tiltDeg - entry.pose.tiltDeg) * alpha;
      entry.pose.focalMm35 += (targetPose.focalMm35 - entry.pose.focalMm35) * alpha;

      updateEntryVisuals(entry, c);
    }
  }

  function setSelection(activeId, pgmId) {
    if (activeId) activeCamId = activeId;
    if (pgmId) pgmCamId = pgmId;
    for (const c of camConfigs) {
      const entry = entries.get(c.id);
      if (entry) updateEntryVisuals(entry, c);
    }
  }

  function setShowFrustums(on) {
    showFrustums = Boolean(on);
    frustumGroup.visible = helpersAllowed && showFrustums;
  }

  function setShowBodies(on) {
    showBodies = Boolean(on);
    bodiesGroup.visible = helpersAllowed && showBodies;
  }

  function setHelpersVisible(visible) {
    helpersAllowed = Boolean(visible);
    bodiesGroup.visible = helpersAllowed && showBodies;
    frustumGroup.visible = helpersAllowed && showFrustums;
  }

  function getCamera(id) {
    return entries.get(id)?.cam || null;
  }

  function getEntry(id) {
    return entries.get(id) || null;
  }

  function getOpticsSnapshot(id) {
    const entry = entries.get(id);
    const camCfg = camConfigs.find((c) => c.id === id);
    if (!entry || !camCfg) return null;
    const optics = entry.lastOptics;
    return {
      optics,
      description: describeOptics(optics, cfg.TIER_D * cfg.NTIER),
      pose: { ...entry.pose, pos: [...entry.pose.pos] },
    };
  }

  function pickables() {
    const out = [];
    for (const entry of entries.values()) {
      out.push(...entry.pickMeshes);
    }
    return out;
  }

  // 초기 시각화 동기화
  applyConfigs(camConfigs, { instant: true });

  return {
    applyConfigs,
    update,
    setSelection,
    setShowFrustums,
    setShowBodies,
    setHelpersVisible,
    getCamera,
    getEntry,
    getOpticsSnapshot,
    pickables,
  };
}
