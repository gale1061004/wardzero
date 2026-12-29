# 제0병동: 사일런스 — 아키텍처 및 비주얼 설계 (Architecture & Design)

## 1. 비주얼 디자인 방향 (Design)
승인된 블루프린트의 **실사풍 1인칭 심리 공포 폐병원** 컨셉을 따르며, 스팀 인디 호러(Outlast / P.T. / Phasmophobia 계열)에 필적하는 차갑고 습한 임상 공포 미학을 구축한다.

- **Design Movement**: **Clinical Decay Realism (임상 붕괴 리얼리즘)** — 1990년대 한국 폐쇄 정신병동·응급실의 눅눅한 타일, 부식된 스테인리스, 깨진 형광등과 캠코더/바디캠의 날것 같은 광학 질감을 결합한다.
- **Core Principles**:
  1. *어둠의 계층화*: 완전한 암흑이 아니라 차가운 청록 월광, 깜빡이는 병동 형광등, 좁은 손전등 빔이 만드는 극단적 명암 대비.
  2. *질감의 촉각적 대비*: 물기가 고인 타일·얼음웅덩이(거울 같은 반사)와 매트한 고무 바닥·부식 콘크리트·젖은 피부의 Roughness 대비를 과감히 강조.
  3. *정보의 절제*: 플레이 중 PC UI는 시야를 가리지 않도록 투명/유령화하고, 세계 내부 조명·소리·화면 왜곡으로 위험을 전달.
  4. *예측 파괴*: 안전하게 느껴지던 따뜻한 간호사실 조명이 붕괴하는 순간의 색온도 반전.
- **Color Philosophy**: 병동 기본 팔레트는 **부패한 청록-흑요석(`#070c0f` ~ `#142126`)**, 형광등의 병든 황록빛(`#a8c4a0`), 간호사실의 위태로운 온백색(`#ffe2b8`), 그리고 감염·추격·반갈죽·비상경보의 **동맥혈 진홍(`#b81122` / `#ff1e38`)**으로 심리적 긴장과 경고의 위계를 명확히 나눈다.
- **Layout Paradigm**: 타이틀·로비는 3D 폐병원 복도를 실시간으로 비추는 어두운 시네마틱 뷰포트 위에 비대칭 좌측 지시형 패널과 우측 방 목록/상태 카드를 배치하는 전술 임상 터미널 구성을 사용한다.
- **Signature Elements**: (1) 미세한 캠코더 스캔라인·REC 타임코드·마이크 파형 바, (2) 젖은 복도 바닥의 실시간 평면 반사와 손전등 볼류메트릭 콘, (3) 시야 투시 아이템 작동 시 나타나는 노이즈 낀 CCTV PiP 렌즈 프레임.
- **Interaction Philosophy**: 모든 상호작용(문 열기, 사물함 숨기, 발전기 기동, 시야 투시, 펜스 넘기)은 1인칭 시점의 시선 맞춤과 미세한 카메라 흔들림, 촉각적 사운드로 반응한다. PC 플레이 중 키 가이드와 버튼은 기본 투명(호버 시에만 표시)하여 완벽한 몰입을 유지한다.
- **Animation**: 로비 전환은 형광등 점멸과 짧은 노이즈 글리치로 연출하고, 1인칭 이동은 보행·전력질주·숨참기 심박수에 연동된 절차적 헤드밥과 손전등 지연을 적용한다.
- **Typography System**: 프로젝트 내장 폰트(`ManusCC0` + `ManusCC0 Sans CJK SC` + 시스템 한국어 고딕 폴백 `Noto Sans KR` / `Malgun Gothic` / `Apple SD Gothic Neo`)를 유지하며, 디스플레이 타이틀은 넓은 자간과 날카로운 대비로 임상 기록표 느낌을 준다.
- **Brand Essence**: 소리 내는 순간 사냥당하고, 잡히는 순간 거대 괴물로 변이해 동료에게 달려드는 폐병원 심리 공포 생존 체험 — *질식할 듯한, 촉각적인, 예측 불가능한*.
- **Brand Voice**: 차갑고 건조한 병원 경보와 다급한 생존자 무전이 교차한다.
  - 예: *"비상 전원 2구역 차단됨 — 마이크 호흡을 멈추십시오."*
  - 예: *"간호사실 불이 꺼졌습니다. 문 뒤에서 절대 움직이지 마세요."*
- **Wordmark & Logo**: 깨진 심전도(ECG) 펄스가 `0`의 중앙을 관통하는 스텐실 스타일의 **제0병동 : 사일런스** 마크.
- **Signature Brand Color**: **동맥경보 크림슨(`#c81d2c`)** — 평소 차가운 병동 청록 속에서 위험·감염·탈출 경보를 단번에 각인시키는 상징색.

## 2. 렌더링 파이프라인 (`src/engine/renderer.ts` & `src/game/materials.ts`)
- **WebGL2 + ACESFilmicToneMapping + PCFSoftShadowMap** (고품질 2048 그림자, 중간 1024, 낮음 512).
- **HDRI 야간 환경광**: 절차적 HDR 야간 폭풍·월광 스카이돔을 생성하고 `THREE.PMREMGenerator`로 환경맵(`scene.environment` 및 `scene.background`) 생성.
- **절차적 고해상도 PBR 텍스처(`src/game/materials.ts`)**:
  - 깨진 병원 타일 + 젖은 얼음물 웅덩이 (Normal + Roughness [0.05~0.75] + AO)
  - 고무 안전 매트 / 방수 바닥 (Normal + Roughness [0.82~0.96] + AO) — 얼음/물과 극명한 반사율 차이
  - 곰팡이·균열 콘크리트 벽 & 하부 타일 웨인스코팅 (Normal + Roughness + 바닥 접지 AO 그라데이션)
  - 녹슨 철제 문 / 사물함 / 펜스 (Normal + Roughness + Metalness + AO)
  - 반투명 병실 커튼 및 괴물 변이 피부 (`MeshPhysicalMaterial` with `sheen`, `transmission`/`thickness`, 전방 투과 에미시브/SSS 셰이더 훅)
- **Planar Reflection**: Three.js `Reflector` (`three/examples/jsm/objects/Reflector.js`)를 젖은 중앙 복도 물웅덩이와 로비 바닥에 배치(중·고품질 활성화, 저품질 비활성화)해 괴물 실루엣과 비상등이 바닥에 실시간으로 반사되도록 구현.
- **Volumetric Light**: 커스텀 프레넬 감쇠(Fresnel falloff) + 깊이 부드러움(soft-edge) GLSL `ShaderMaterial`로 손전등 원뿔 광선, 창문 월광 샤프트, 적색 비상 회전등 체적광 구현(모든 셰이더에서 0 나눗셈·음수 `pow`/`sqrt`·비유한값 엄격 방지).
- **포스트프로세싱 체인 (`EffectComposer`)**:
  1. `RenderPass(scene, camera)`
  2. **Sanitize HDR Pass** (`ShaderPass` — NaN/Inf 픽셀을 0으로 치환하고 상한 `6.0`으로 클램프하여 블룸/블러 오염 및 검은 사각형 방지, `game-threejs-assets.md` 필수 규칙 준수)
  3. `UnrealBloomPass` (절제된 임계값 `1.35`, 강도 `0.32`로 비상등·손전등·스파크만 은은하게 발광)
  4. **Horror Color Grade + Motion Blur Pass** (커스텀 `ShaderPass`: 카메라 각속도·전력질주 속도 연동 방향성 모션 블러, 공포 색보정 LUT 곡선, 공포도 연동 색수차·비네팅·필름 그레인·미세한 스캔라인)
  5. `OutputPass`

## 3. 폐병원 월드 레이아웃 (`src/game/world.ts`)
단층이지만 입체적 깊이감과 긴장된 동선을 가진 **폐쇄 제0병동 + 외곽 탈출 마당** 맵 (약 64m × 52m):
- **남쪽 중앙 로비 & 접수처**: 스폰 지점, 깨진 유리창, 젖은 로비 바닥(평면 반사), 초기 안내.
- **중앙 주 복도 (젖은 타일 & 물웅덩이)**: 긴 시야선, 깜빡이는 형광등 4기, 복도 끝 그림자 스침 트리거 구역, 좌우 병실 문과 숨을 수 있는 철제 사물함 6개.
- **서쪽 간호사실 (초반 안전지대 → 후반 붕괴 구역)**: 초반 따뜻한 조명과 안정된 환경음 제공. 발전기 1개 가동 또는 75초 경과 시 불이 갑자기 꺼지고 적색 점멸 + 내부 기괴음 + 점프스케어 트리거.
- **북서쪽 발전실 (비상 발전기 #1)** & **동쪽 수술실/영안실 (비상 발전기 #2)**: 부식된 발전기 3D 모델 배치, 수리 상호작용 시 큰 기계 소음이 발생해 괴물 유인.
- **북동쪽 원장실/기록실**: 출구 마스터 열쇠 + 시야 투시 단말기 아이템 + 손전등 예비 배터리 스폰.
- **북쪽 철제 출구 게이트 → 외곽 폭풍 마당 → 철조망 펜스 → 탈출 차량(구급차/밴)**:
  - 전원 2개 복구 + 열쇠 확보 시 출구 게이트 개방 → **탈출 클라이맥스 페이즈** 진입.
  - 마당 철조망 펜스 도달 시 넘기(`E`/`Space`) 상호작용 → **괴물 용해 + 차량 사이드 미러 엔딩 시네마틱** 실행.

## 4. 게임 시스템 구조 (`src/game/`)
- `src/game/config.ts` & `src/game/tuning.ts`: 기존 Tweak 카탈로그 및 `unranked` 랭크 보호 규칙 보존 + 폐병원 1인칭 이동·카메라·괴물 파라미터 관리.
- `src/game/rules.ts`: 순수 규칙 엔진(단위 테스트 대상) — 생존자/술래 역할, 발전기/열쇠 진행도, 감염된 AI 수, 탈출 페이즈, 생존 시간·점수·별점·승패 판정.
- `src/game/assets-manifest.ts`: `assets.lock.json`에 등록된 `/manus-storage/game/sha256/...` 스테이지드 CDN 주소 테이블(부팅 필수 에셋 vs 백그라운드 프리패치 분리, 오프라인/로드 실패 시 안전한 폴백).
- `src/game/materials.ts`: Normal/Roughness(얼음 vs 고무 대비)/AO 절차적 PBR 텍스처 및 HDRI 야간 환경맵 생성기.
- `src/game/world.ts`: 폐병원 건축, Rapier 충돌체, 문(열고 닫기 + 괴물 문손잡이 회전 애니메이션), 사물함 숨기 스팟, 평면 반사, 볼류메트릭 광원, 3D 프롭 배치, 외곽 펜스 및 탈출 차량.
- `src/game/player.ts`: 1인칭 캡슐 물리 컨트롤러(Rapier), 보행/전력질주/웅크림/숨기/숨참기, 손전등(배터리 소모·깜빡임·볼류메트릭 콘), 1인칭 스태미나·심박수.
- `src/game/camera.ts`: 1인칭 카메라(`effectiveFov` 세로 화면 보정 유지), 헤드밥, 공포 흔들림, 문/사물함 숨기 틈새 시점, 컷신(반갈죽·용해·차량 사이드미러) 카메라 디렉팅.
- `src/game/actors.ts`:
  - **AI 괴물(원조 술래 + 감염 변이 술래들)**: `SkeletonUtils.clone()`으로 리깅 GLB 인스턴싱, 각자 `AnimationMixer` 보유, 루트 핀 고정 및 이동 방향 요(yaw) 정렬.
  - 심리 공포 상태 머신: `stalk_shadow`(초반 복도 끝 그림자 스침 & 벽 너머 숨소리) → `patrol` → `investigate`(마이크/이동/발전기 소음 추적) → `door_prowl`(숨은 문 앞에서 서성이다 문 손잡이를 천천히 돌림) → `chase` → `escape_frenzy`(탈출 시 2.2배 거대화·기괴한 떨림·속도 급증) → `melting`(펜스 돌파 후 용해 붕괴).
  - **AI 생존자 봇들**: 병동을 탐색하며 숨고, 무전 채팅을 보내며, 괴물에게 잡히면 반갈죽 이펙트 후 거대 변이 술래로 감염 전환.
- `src/game/cinematics.ts`:
  - **반갈죽 포획 컷신**: 잡힌 순간 강렬한 3D 카메라 전환, 상·하체 분리 실루엣 및 혈흔 파티클 폭발, 끔찍한 찢김/비명 사운드, 변이 거대화 시퀀스.
  - **탈출 엔딩 컷신**: 펜스 넘기 애니메이션 → 펜스 너머 괴물이 끔찍하게 녹아내리는 셰이더/정점/스케일 붕괴 + 점액 파티클 → 탈출 차량 운전석 시점 전환 + 차량 **사이드 미러(실시간 `WebGLRenderTarget` 후방 카메라)**에 비친 폐병원이 어둠과 안개 속으로 사라져 가는 엔딩 영상.
- `src/game/vision.ts`: **참가자 시야 투시 아이템** — `WebGLRenderTarget`로 선택된 AI 참가자(생존자 또는 술래)의 1인칭 시야를 실시간 렌더링해 화면 우측 상단 노이즈 낀 CCTV PiP 캔버스에 출력하고, 괴물 위치/역추적 경보를 연동.
- `src/game/mic.ts`: Web Audio API 실제 마이크 입력 감지(RMS 음량 분석, 감도 조절, 권한 거부 시 안전한 숨 참기 모드 전환).
- `src/game/jumpscares.ts`: 다채로운 깜짝 공포 이벤트 디렉터(창문 얼굴 스침, 형광등 파열 + 순간 실루엣, 간호사실 붕괴 암전, 사물함 환영, 시야 투시 렌즈 돌진, 문손잡이 회전).
- `src/game/fx.ts`: GPU Instanced / Points 파티클 시스템(공기 먼지, 스파크, 혈흔 비산, 괴물 용해 점액·증기, 빗방울).
- `src/ui/lobby.ts` & `src/ui/ui.ts` & `src/ui/touch.ts`:
  - 한국어 전용 로비(방 목록, 방 생성, 방 참가, 역할·AI 수·난이도·마이크 감도), 인게임 텍스트 채팅창, PC 플레이 중 투명 HUD/버튼 모드, 모바일 숨김-후-터치 가상 조이스틱 및 액션 버튼, 온라인/로컬 리더보드.

## 5. 최고 품질 3D 에셋 및 오디오 계획
- **3D 모델 (`gpt-image-2.5` `quality: "high"` 레퍼런스 → `image/P2-20260801` `texture_quality: "extreme"`, `pbr: true`, `delight: true`, `texture_version: "v3.5-20260815"`)**:
  1. `assets/models/stalker.glb` (High tier, `face_limit: 50000`, T-pose 빈 손) → `rig_3d_model` (`assets/models/stalker_rigged.glb`) → `animate_3d_model` (`assets/models/stalker_anim.glb`, `idle`/`walk`/`run`).
  2. `assets/models/survivor.glb` (High tier, `face_limit: 50000`, T-pose 빈 손) → `rig_3d_model` (`assets/models/survivor_rigged.glb`) → `animate_3d_model` (`assets/models/survivor_anim.glb`, `idle`/`walk`/`run`).
  3. `assets/models/generator.glb` (Standard tier, 비상 발전기).
  4. `assets/models/escape_van.glb` (Standard tier, 녹슨 90년대 폐병원 탈출 구급차/밴).
  5. `assets/models/vision_device.glb` (Standard tier, 참가자 시야 투시 영매 CCTV 단말기).
  6. `assets/models/hospital_bed.glb` (Light tier but P2 for Highest quality, 녹슨 폐병원 철제 침대/들것).
- **오디오 (`assets/audio/`, 일관된 dark industrial clinical horror 스타일)**:
  - `bgm_horror.mp3` (`generate_music`, instrumental looping — 탈출 페이즈 시 Web Audio `playbackRate` 가속 및 긴장 필터 오픈)
  - `ambience_hospital.mp3` (`generate_sound_effect`, looping — 형광등 지지직 + 먼 물방울, 괴물 근접 정적 시 뚝 끊김)
  - `sfx_footsteps_wet.mp3`, `sfx_monster_breath.mp3`, `sfx_door_handle.mp3`, `sfx_jumpscare.mp3`, `sfx_bisect_gore.mp3`, `sfx_monster_melt.mp3`, `sfx_car_escape.mp3`, `sfx_generator.mp3`, `sfx_flashlight.mp3`, `sfx_ui.mp3`
- **공유 아트워크 (`assets/share/`)**:
  - `assets/share/favicon.png` (게임 전용 아이콘)
  - `assets/share/og.png` (1200×630 `제0병동: 사일런스` 한국어 타이틀 레터링 포함 홍보 커버)

## 6. 온라인 공유 리더보드 백엔드 (`server/`)
- `install-leaderboard.mjs` (guest identity, board `wardzero-escape-v1`, `rulesVersion: "v1"`).
- `server/leaderboard/migrations/004_wardzero_board.sql` 추가 후 `npm --prefix server run db:migrate:leaderboard`로 마이그레이션 적용.
- `webdev.config`에 하이브리드 배포 설정(`features.server: true`, `features.database: true`, `deploy.dockerfilePath: "server/Dockerfile"`, `deploy.healthPath: "/api/health"`, `routes: [{"path":"/api/*","target":"server"},{"path":"/*","target":"static"}]`) 적용.


## 7. 관리자 시뮬레이션 콘솔 아키텍처
`/admin`은 게임 부트와 분리된 정적 클라이언트 화면이다. `src/admin-bridge.ts`가 입력값을 길이·문자·URL 형식으로 정규화하고, `BroadcastChannel('wardzero-admin-v1')` 및 `localStorage` 이벤트 폴백으로 열려 있는 게임 탭에만 테스트 이벤트를 전달한다. 게임 HUD는 모든 알림을 `테스트 후원`으로 명시하며 링크를 재생하거나 결제를 처리하지 않는다.

관리자 디버그 상태는 게임 런타임 메모리에만 적용된다. 비행·투과·맵 경계 해제 이동은 Rapier 이동을 우회하는 별도 클라이언트 이동이며, 상태가 하나라도 활성화된 런은 `unranked`로 강제되어 로컬·온라인 리더보드에 기록되지 않는다. 꽉 찬 방 입장 허용은 현재 싱글/AI 구조에서 권한 상태를 시뮬레이션하는 토글로 유지하고, 실제 멀티플레이 서버 권한이나 인증을 추가하지 않는다.
