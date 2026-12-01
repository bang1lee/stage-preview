# Architecture & Future Extension Roadmap (`feat/studio-lighting-ptz`)

이 문서는 `tpwns432-maker/stage-preview`의 기존 합창 무대 시뮬레이터 스켈레톤 위에 **방송실 스튜디오용 조명 설계 & 3채널 PTZ 멀티뷰**를 얹은 확장 아키텍처와, 추후 `main` 머지 및 후속 서비스 개발 시 참고할 경계·데이터 규격을 정의합니다.

---

## 1. 모듈 경계 (Module Boundaries)

기존 스켈레톤의 순수성(`core.js` 및 `test/core.test.js`)을 침범하지 않도록 스튜디오 기능을 `studio/` 하위로 완전히 분리합니다.

| 경로 | 책임 | 의존성 |
| :--- | :--- | :--- |
| `core.js` (보존) | 무대 치수(`CFG`), 그리드/배치 규칙, 자동 배치·가려짐(`visibility`) | 없음 (순수 JS) |
| `studio/optics.js` | 센서 프리셋, 초점거리→화각/배율, DoF(과초점·근/원거리), 샷 분류 및 한국어 설명, Kelvin→RGB, WB 색편향, 2D/인물별 조도·역광 영향도 계산, PTZ 모듈레이션 커브 | 없음 (순수 JS, Node 테스트 가능) |
| `studio/lighting-engine.js` | 트러스 바, 최대 8개 조명 기구(Spot/Wash/Back/Cyc), 커스텀 GLSL 볼류메트릭 빔 콘, 스마트 섀도우 버짓(최대 3개), 조도 히트맵 오버레이, 씬 프리셋 | `three`, `studio/optics.js` |
| `studio/camera-rig.js` | PTZ 3채널(`cam1`, `cam2`, `cam3`) 3D 바디, 화각 프러스텀 & 바닥 커버리지, 부드러운 PTZ 댐핑(`_trackTight`), 원클릭 샷 프리셋, 뷰 모듈레이팅 루프 | `three`, `studio/optics.js` |
| `studio/gamepad-ptz.js` | Web Gamepad API(PS5 DualSense / PS4 DualShock 4) 데드존·지수 응답 커브, 줌 연동 감속, L2/R2 가변 줌, 버튼 엣지 액션 매퍼 | `studio/optics.js` |
| `studio/multiview-renderer.js` | 단일 `WebGLRenderer` Scissor/Viewport 재사용 멀티뷰 캡처(PGM + CAM 1~3), 디졸브(`mix`) 전환, 에디터 헬퍼 자동 숨김/복구, 2D 벡터 프레이밍 가이드 & PVW/OVERRIDE/AUTO HUD | `studio/optics.js` |
| `studio/cue-sheet.js` | 타임코드 파싱/포맷, 음악 기점 마커(`markers`), 포즈 스냅샷(`pose`)·Glide(`moveSec`)·모션 테이크(`motionKeyframes`) 평가, 독립 카메라·조명 큐 파서·내보내기, 파형 피크 및 48초 데모 WAV | `studio/optics.js` |
| `studio/studio-ui.js` | 우측 멀티뷰 모니터 도크(상단 고정 모니터 + `PTZ · 화각` / `카메라 큐` / `조명 큐` 3탭, PS 패드/가상 듀얼스틱/키보드 PTZ, 탐색·리허설 Override·오토 쇼런), 좌측 조명 패널, JSON/URL 공유 | `studio/*` |
| `studio/studio.css` | 풀-블리드 3D 무대 위 보더리스 반투명 글래스 플로팅 UI, 좌측 패널 접기(`left-collapsed`), 상단 고정 모니터 + 하단 독립 스크롤 도크 | 없음 |
| `index.html` | 기존 합창 무대 UI/3D 씬/Apps Script 팀 흐름 + WebGL 톤매핑/안개 + `studio/*` 연결 브리지 | `core.js`, `studio/*` |

---

## 2. 데이터 스키마 (`stage-studio-v1`)

정적 웹앱 저장소(`localStorage['stage-studio-v1']`), JSON 내보내기/불러오기, URL 해시 공유에 공통으로 사용하는 버전화된 스키마입니다.

```json
{
  "version": 1,
  "role": "studio",
  "activeCam": "cam1",
  "pgmCam": "cam1",
  "monitorOpen": true,
  "showFrustums": true,
  "showLightingImpact": false,
  "lighting": {
    "presetId": "rehearsal",
    "houseLevel": 0.72,
    "haze": 0.25,
    "showTruss": true,
    "showHeatmap": false,
    "fixtures": [
      {
        "id": "fx1",
        "name": "키 좌 (Key L)",
        "type": "spot",
        "enabled": true,
        "pos": [-5.5, 7.2, 6.2],
        "target": [0, 1.4, -1.2],
        "dimmer": 0.85,
        "angleDeg": 34,
        "penumbra": 0.45,
        "kelvin": 5200,
        "gel": null
      }
    ]
  },
  "cameras": [
    {
      "id": "cam1",
      "label": "CAM 1",
      "name": "메인 와이드",
      "color": "#ef4444",
      "pos": [0, 2.3, 14.2],
      "panDeg": 0,
      "tiltDeg": -6,
      "focalMm35": 32,
      "fStop": 2.8,
      "sensor": "ptz_1_18",
      "wbK": 5600,
      "ev": 0,
      "guides": { "thirds": true, "safe": true, "center": false, "headroom": false },
      "modulation": { "enabled": false, "mode": "static", "speed": 0.35, "amount": 1.0 }
    }
  ],
  "ptzControl": {
    "runMode": "explore",
    "pvwSplit": false,
    "glideSec": 2.0,
    "gamepad": { "enabled": true, "deadzone": 0.14, "curve": 1.85, "speedPreset": "normal", "invertY": false, "zoomCompensate": true }
  },
  "cueSheet": {
    "trackName": "리허설 데모 원음 (48초)",
    "durationSec": 48,
    "autoFollowCam": false,
    "autoFollowLight": true,
    "snapToMarker": true,
    "markers": [
      { "id": "mk_demo_1", "timeSec": 0, "label": "전주 오픈" }
    ],
    "cameraCues": [
      {
        "id": "cc_demo_1",
        "markerId": "mk_demo_1",
        "timeSec": 0,
        "camId": "cam1",
        "shotId": "wide",
        "transition": "cut",
        "label": "전주 · 무대 전체 오픈",
        "note": "",
        "pose": { "panDeg": 0, "tiltDeg": -5.5, "focalMm35": 32, "fStop": 2.8 },
        "moveSec": 2.0,
        "motionKeyframes": null
      }
    ],
    "lightingCues": [
      { "id": "lc_demo_1", "markerId": "mk_demo_1", "timeSec": 0, "lightingPreset": "concert_warm", "houseLevel": null, "haze": null, "label": "전주 · 따뜻한 3200K 오픈", "note": "" }
    ]
  }
}
```

---

## 3. 보안·운영 경계 (Upstream Protection)

- **Apps Script (`APP_URL_PROD`) 무간섭**: `방송실 스튜디오팀`(`role === 'studio'`) 모드에서는 기존 구글 시트 웹앱으로 `open`, `save`, `track`, `flushLog` 요청을 일절 보내지 않습니다.
- **일반 참가팀(1부/2부) 보호**: 참가팀은 기존처럼 설문/팀 저장 흐름을 그대로 타며, 스튜디오 패널은 읽기 전용(화각 범위 3D 표시, 조명 영향 요약, 우측 모니터 화각/심도 확인)으로만 동작해 의도치 않은 조명/카메라 변경이 발생하지 않습니다.

---

## 4. 향후 확장 포인트 (Next Milestones)

1. **커스텀 무대·venue 프리셋**: `core.js`의 `CFG`를 프리셋 레지스트리로 추상화해 다목적 홀/야외 무대/스튜디오 등 여러 공간 지원.
2. **큐(Cue) 시퀀서 & 타임라인**: 조명 씬과 PTZ 샷 프리셋(A↔B)을 묶어 순서별 큐 리스트로 저장하고 리허설 스텝별로 재생.
3. **실시간 방송실-참가팀 공유 동기화**: 정적 JSON/URL 공유를 넘어 선택적 WebSocket/Supabase/Apps Script 어댑터로 스튜디오 세팅을 참가팀 화면에 브로드캐스트.
4. **하드웨어 브리지 어댑터**: `camera-rig.js`와 `lighting-engine.js`의 정규화 상태(`panDeg/tiltDeg/focalMm35`, `dimmer/kelvin/gel`)를 외부 로컬 브리지(VISCA-over-IP, Art-Net/sACN)로 송출하는 옵션 플러그인 연결.
5. **실측 DoF 보케 & LUT 미리보기**: WebGL 포스트프로세싱(`EffectComposer` + `BokehPass`) 옵션을 성능 모드별로 선택 적용.
