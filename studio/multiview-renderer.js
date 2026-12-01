import { clamp, wbShiftRgb } from './optics.js';

function drawFramingOverlay(ctx, w, h, { camCfg, optics, isPgm, isSelected, avgKelvin, isMainPgm, cueHud }) {
  const guides = camCfg.guides || {};
  const padX = Math.round(w * 0.05);
  const padY = Math.round(h * 0.05);

  ctx.save();

  // 카메라 WB와 무대 평균 색온도 차이로 인한 미세 룩(틴트)
  const shift = wbShiftRgb(camCfg.wbK || 5600, avgKelvin || 5200);
  if (shift.alpha > 0.01) {
    ctx.fillStyle = `rgba(${shift.r}, ${shift.g}, ${shift.b}, ${shift.alpha.toFixed(3)})`;
    ctx.fillRect(0, 0, w, h);
  }

  // 얕은 심도일 때 주변부 미세 보케/비네팅 힌트
  if (optics && Number.isFinite(optics.dofM) && optics.dofM < 2.8) {
    const strength = clamp((2.8 - optics.dofM) / 2.8, 0, 1) * 0.35;
    const grd = ctx.createRadialGradient(w / 2, h / 2, h * 0.25, w / 2, h / 2, w * 0.72);
    grd.addColorStop(0, 'rgba(0,0,0,0)');
    grd.addColorStop(1, `rgba(6,8,12,${strength.toFixed(3)})`);
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, w, h);
  }

  // 삼분할선
  if (guides.thirds) {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.lineWidth = Math.max(1, w * 0.002);
    ctx.beginPath();
    ctx.moveTo(w / 3, 0); ctx.lineTo(w / 3, h);
    ctx.moveTo((w * 2) / 3, 0); ctx.lineTo((w * 2) / 3, h);
    ctx.moveTo(0, h / 3); ctx.lineTo(w, h / 3);
    ctx.moveTo(0, (h * 2) / 3); ctx.lineTo(w, (h * 2) / 3);
    ctx.stroke();
  }

  // 방송 세이프존 (90% Action Safe / 80% Title Safe)
  if (guides.safe) {
    ctx.strokeStyle = 'rgba(130, 210, 255, 0.45)';
    ctx.lineWidth = Math.max(1, w * 0.002);
    ctx.setLineDash([Math.max(4, w * 0.015), Math.max(3, w * 0.012)]);
    ctx.strokeRect(padX, padY, w - padX * 2, h - padY * 2);

    ctx.strokeStyle = 'rgba(255, 210, 80, 0.42)';
    ctx.strokeRect(padX * 2, padY * 2, w - padX * 4, h - padY * 4);
    ctx.setLineDash([]);
  }

  // 헤드룸 / 아이레벨 가이드 (상단 14% 헤드룸, 33% 아이레벨)
  if (guides.headroom) {
    ctx.strokeStyle = 'rgba(62, 224, 208, 0.55)';
    ctx.lineWidth = Math.max(1, w * 0.0025);
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.moveTo(w * 0.15, h * 0.15);
    ctx.lineTo(w * 0.85, h * 0.15);
    ctx.moveTo(w * 0.2, h * 0.34);
    ctx.lineTo(w * 0.8, h * 0.34);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // 센터 크로스
  if (guides.center) {
    const arm = Math.max(8, w * 0.028);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.lineWidth = Math.max(1, w * 0.003);
    ctx.beginPath();
    ctx.moveTo(w / 2 - arm, h / 2); ctx.lineTo(w / 2 + arm, h / 2);
    ctx.moveTo(w / 2, h / 2 - arm); ctx.lineTo(w / 2, h / 2 + arm);
    ctx.stroke();
  }

  // 상단 HUD 바
  const barH = Math.max(20, Math.round(h * 0.11));
  ctx.fillStyle = 'rgba(10, 12, 16, 0.62)';
  ctx.fillRect(0, 0, w, barH);

  const fontSize = Math.max(10, Math.round(h * 0.056));
  ctx.font = `700 ${fontSize}px "Noto Sans KR", ui-sans-serif, sans-serif`;
  ctx.textBaseline = 'middle';

  // 탈리 점
  const dotR = Math.max(3.5, barH * 0.2);
  ctx.fillStyle = isPgm ? '#ef4444' : isSelected ? '#f5c542' : '#2ea06b';
  ctx.beginPath();
  ctx.arc(barH * 0.55, barH / 2, dotR, 0, Math.PI * 2);
  ctx.fill();

  const compact = w < 340;
  ctx.fillStyle = '#f3f5f8';
  ctx.textAlign = 'left';
  const statusTag = isPgm ? 'PGM' : (cueHud?.pvwSplit && isSelected ? 'PVW' : isSelected ? 'SEL' : 'STBY');
  const titleTxt = compact
    ? `${camCfg.label} · ${statusTag}`
    : `${camCfg.label} · ${camCfg.name} [${statusTag}]`;
  ctx.fillText(titleTxt, barH * 1.05, barH / 2 + 0.5);

  let rightCursor = w - 8;
  const drawHudPill = (txt, bg, fg = '#ffffff') => {
    ctx.font = `800 ${Math.max(9, Math.round(fontSize * 0.88))}px "Noto Sans KR", ui-sans-serif, sans-serif`;
    const tw = ctx.measureText(txt).width + 11;
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.roundRect(rightCursor - tw, barH * 0.16, tw, barH * 0.68, 4);
    ctx.fill();
    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.fillText(txt, rightCursor - tw / 2, barH / 2 + 0.5);
    rightCursor -= tw + 5;
  };

  if (isMainPgm && cueHud) {
    if (cueHud.motionRecording) {
      drawHudPill('● MOTION REC', 'rgba(229, 72, 77, 0.94)', '#ffffff');
    } else if (cueHud.recording) {
      drawHudPill('● REC', 'rgba(229, 72, 77, 0.92)', '#ffffff');
    } else if (cueHud.nextCamLabel && Number.isFinite(cueHud.countdownSec) && cueHud.countdownSec <= 4.0) {
      ctx.font = `700 ${Math.max(9, Math.round(fontSize * 0.88))}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      const txt = `NEXT ${cueHud.nextCamLabel} · ${cueHud.countdownSec.toFixed(1)}s`;
      const tw = ctx.measureText(txt).width + 12;
      ctx.fillStyle = 'rgba(224, 159, 62, 0.9)';
      ctx.beginPath();
      ctx.roundRect(rightCursor - tw, barH * 0.16, tw, barH * 0.68, 4);
      ctx.fill();
      ctx.fillStyle = '#131519';
      ctx.textAlign = 'center';
      ctx.fillText(txt, rightCursor - tw / 2, barH / 2 + 0.5);
      rightCursor -= tw + 6;
    }

    if (cueHud.overrideActive) {
      drawHudPill('OVERRIDE', 'rgba(245, 158, 11, 0.92)', '#131519');
    } else if (cueHud.runMode === 'auto') {
      const autoLabel = cueHud.poseMode === 'glide'
        ? 'AUTO · GLIDE'
        : cueHud.poseMode === 'motion'
        ? 'AUTO · TAKE'
        : 'AUTO';
      drawHudPill(autoLabel, 'rgba(16, 185, 129, 0.9)', '#071a13');
    } else if (cueHud.runMode === 'rehearsal') {
      drawHudPill('REHEARSAL', 'rgba(56, 189, 248, 0.88)', '#081826');
    }
  }

  if (camCfg.modulation?.enabled && camCfg.modulation.mode !== 'static') {
    ctx.font = `700 ${fontSize}px "Noto Sans KR", ui-sans-serif, sans-serif`;
    const modText = 'MOD';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#3ee0d0';
    ctx.fillText(modText, rightCursor, barH / 2 + 0.5);
  }

  // 하단 광학/심도 계측 바
  if (optics) {
    const footH = Math.max(18, Math.round(h * 0.1));
    ctx.fillStyle = 'rgba(10, 12, 16, 0.68)';
    ctx.fillRect(0, h - footH, w, footH);
    const smFont = Math.max(9, Math.round(h * 0.048));
    ctx.font = `600 ${smFont}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.fillStyle = '#d9dee7';
    ctx.textAlign = 'left';
    const dofTxt = Number.isFinite(optics.dofM) ? `${optics.dofM.toFixed(1)}m` : '∞';
    const tele = compact
      ? `${Math.round(optics.focalMm35)}mm · H${optics.hFovDeg.toFixed(0)}° · DoF ${dofTxt}`
      : `${Math.round(optics.focalMm35)}mm (${optics.zoomRatio.toFixed(1)}x) · H${optics.hFovDeg.toFixed(0)}° · F${optics.fStop.toFixed(1)} · DoF ${dofTxt}`;
    ctx.fillText(tele, 8, h - footH / 2 + 0.5);
  }

  // 외곽 탈리 테두리
  ctx.strokeStyle = isPgm ? '#e5484d' : isSelected ? '#f5c542' : camCfg.color || '#3b404a';
  ctx.lineWidth = isPgm ? Math.max(3, w * 0.01) : Math.max(2, w * 0.006);
  ctx.strokeRect(ctx.lineWidth / 2, ctx.lineWidth / 2, w - ctx.lineWidth, h - ctx.lineWidth);

  ctx.restore();
}

export function createMultiviewRenderer({ THREE }) {
  const prevViewport = new THREE.Vector4();
  const prevScissor = new THREE.Vector4();
  const viewSize = new THREE.Vector2();

  // PGM 디졸브(mix) 전환용 오프스크린 버퍼
  const prevPgmRaw = document.createElement('canvas');
  const mixFreeze = document.createElement('canvas');
  let mixActive = false;
  let mixStartMs = 0;
  let mixDurMs = 450;

  function triggerMixTransition(durationMs = 450) {
    if (prevPgmRaw.width < 16 || prevPgmRaw.height < 16) return;
    mixFreeze.width = prevPgmRaw.width;
    mixFreeze.height = prevPgmRaw.height;
    const fctx = mixFreeze.getContext('2d');
    if (fctx) {
      fctx.clearRect(0, 0, mixFreeze.width, mixFreeze.height);
      fctx.drawImage(prevPgmRaw, 0, 0);
      mixActive = true;
      mixStartMs = performance.now();
      mixDurMs = clamp(durationMs, 120, 2000);
    }
  }

  function render({
    enabled,
    renderer,
    scene,
    cameraRig,
    lightingEngine,
    camConfigs,
    activeCamId,
    pgmCamId,
    targets, // [{ canvas, camId, isPgm }]
    cueHud = null,
    baseExposure = 0.88,
    onBeforeCapture = null,
    onAfterCapture = null,
  }) {
    if (!enabled || !targets || !targets.length) return;
    if (document.visibilityState === 'hidden') return;

    renderer.getSize(viewSize);
    const viewW = Math.floor(viewSize.x);
    const viewH = Math.floor(viewSize.y);
    if (viewW < 80 || viewH < 60) return;

    const dpr = renderer.getPixelRatio();

    // 에디터 전용 3D 헬퍼 일시 숨김
    cameraRig.setHelpersVisible(false);
    lightingEngine.setEditorHelpersVisible(false);
    if (onBeforeCapture) onBeforeCapture();

    renderer.getViewport(prevViewport);
    renderer.getScissor(prevScissor);
    const prevScissorTest = renderer.getScissorTest();
    const prevExposure = renderer.toneMappingExposure;

    const { kelvin: avgKelvin } = lightingEngine.getSceneColorSummary();

    try {
      for (const item of targets) {
        const canvas = item.canvas;
        if (!canvas) continue;
        const camCfg = camConfigs.find((c) => c.id === item.camId);
        const threeCam = cameraRig.getCamera(item.camId);
        if (!camCfg || !threeCam) continue;

        const isPgm = Boolean(item.isPgm || item.camId === pgmCamId);
        const isSelected = item.camId === activeCamId;

        // 캔버스 실제 CSS 폭 기준 픽셀 크기 맞추기
        const cssW = Math.max(160, Math.round(canvas.clientWidth || (item.isPgm ? 360 : 120)));
        const cssH = Math.round((cssW * 9) / 16);
        const destW = Math.min(item.isPgm ? 640 : 320, cssW * (item.isPgm ? 1.5 : 1.25));
        const destH = Math.round((destW * 9) / 16);
        if (canvas.width !== Math.round(destW) || canvas.height !== Math.round(destH)) {
          canvas.width = Math.round(destW);
          canvas.height = Math.round(destH);
        }

        // 메인 뷰포트 크기를 초과하지 않도록 안전 클램핑
        let rw = Math.min(viewW, Math.round(destW));
        let rh = Math.round((rw * 9) / 16);
        if (rh > viewH) {
          rh = viewH;
          rw = Math.round((rh * 16) / 9);
        }
        if (rw < 32 || rh < 18) continue;

        renderer.setViewport(0, viewH - rh, rw, rh);
        renderer.setScissor(0, viewH - rh, rw, rh);
        renderer.setScissorTest(true);
        renderer.toneMappingExposure = clamp(baseExposure * Math.pow(2, camCfg.ev || 0), 0.25, 3.2);
        renderer.render(scene, threeCam);

        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(
            renderer.domElement,
            0,
            0,
            Math.round(rw * dpr),
            Math.round(rh * dpr),
            0,
            0,
            canvas.width,
            canvas.height
          );

          const isMainPgm = Boolean(item.isMainPgm);
          if (isMainPgm) {
            if (mixActive) {
              const progress = (performance.now() - mixStartMs) / mixDurMs;
              if (progress >= 1) {
                mixActive = false;
              } else {
                ctx.save();
                ctx.globalAlpha = clamp(1 - progress, 0, 1);
                ctx.drawImage(mixFreeze, 0, 0, canvas.width, canvas.height);
                ctx.restore();
              }
            }
            // 다음 mix 전환을 위해 현재 합성 전 raw 또는 최신 프레임을 보존하려면:
            if (!mixActive) {
              if (prevPgmRaw.width !== canvas.width || prevPgmRaw.height !== canvas.height) {
                prevPgmRaw.width = canvas.width;
                prevPgmRaw.height = canvas.height;
              }
              const pctx = prevPgmRaw.getContext('2d');
              if (pctx) {
                pctx.clearRect(0, 0, prevPgmRaw.width, prevPgmRaw.height);
                pctx.drawImage(canvas, 0, 0);
              }
            }
          }

          const snap = cameraRig.getOpticsSnapshot(item.camId);
          drawFramingOverlay(ctx, canvas.width, canvas.height, {
            camCfg,
            optics: snap ? snap.optics : null,
            isPgm,
            isSelected,
            avgKelvin,
            isMainPgm,
            cueHud,
          });
        }
      }
    } finally {
      renderer.toneMappingExposure = prevExposure;
      renderer.setViewport(prevViewport);
      renderer.setScissor(prevScissor);
      renderer.setScissorTest(prevScissorTest);
      cameraRig.setHelpersVisible(true);
      lightingEngine.setEditorHelpersVisible(true);
      if (onAfterCapture) onAfterCapture();
    }
  }

  return { render, triggerMixTransition };
}
