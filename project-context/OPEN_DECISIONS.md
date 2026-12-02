# AI Creator Studio — Open Decisions Register

> **Source of Truth:** PRD Draft v1.0 (Section 19: `OD01`–`OD20`), plus additional open questions surfaced during PRD Gap Analysis.  
> **Rule:** None of these decisions may be assumed or locked during implementation without explicit stakeholder approval.

---

## 1. PRD Open Decisions Register (`OD01`–`OD20` — `PRD-DEFINED`)

| ID | Decision Required | PRD Status / Next Action | Priority Impact |
| :--- | :--- | :--- | :--- |
| **`OD01`** | **Exact MVP content formats** | Confirm Instagram single-image post (`S02`) and Reel (`S04`); decide whether carousel (`S03`/`I06`) remains deferred (`P1`). | **Resolve First** (blocks Social Studio scope) |
| **`OD02`** | **Video duration presets and maximum** | **RESOLVED (`APPROVED`):** Min **15s**, presets **15s / 30s / 60s / 90s** (30s & 60s typical average), Max **90s**. | Locked (`V04`, `P1`–`P3`, `P9`) |
| **`OD03`** | **Initial narration / UI languages** | **RESOLVED (`APPROVED`):** **English only** for MVP. | Locked (`P3`, `OD07`, `OD08`) |
| **`OD04`** | **LLM provider** | **RESOLVED (`APPROVED`):** **Gemini API (Pro)** for brief planning, script, storyboard, and captions. | Locked (`P2`–`P4`, `S05`) |
| **`OD05`** | **Image provider** | **RESOLVED (`APPROVED`):** **Gemini Image Generation** for scene stills & social post backgrounds. | Locked (`V09`, `S02`) |
| **`OD06`** | **AI video provider** | Decide whether any paid moving-clip API belongs in MVP; optional `P1` by default (`V10`). | **P1 / Optional** |
| **`OD07`** | **TTS provider** | Select commercially permitted provider; evaluate ElevenLabs paid plans and alternatives (free tier disallowed for commercial defaults). | **Resolve First** (`V12`) |
| **`OD08`** | **STT / subtitle alignment** | Select approach (TTS-native timestamps vs. Whisper / Groq transcription / forced alignment) and define accuracy target. | **Resolve Early** (`V16`, `P7`) |
| **`OD09`** | **Remotion license** | **IN PROGRESS (Free Build Context):** Building initially for free/individual project; verify Remotion free/individual license boundaries before any commercial SaaS deployment. | **Validate before prod** (`V17`, `P9`) |
| **`OD10`** | **Python worker timing** | **RESOLVED (`APPROVED`):** **Node.js worker primary**; introduce Python **FastAPI** only selectively if a specific task requires Python. | Locked (`M7`/`M8` architecture) |
| **`OD11`** | **ORM** | **RESOLVED (`APPROVED`):** **Raw SQL** (`pg` parameterized queries + SQL migrations; no Prisma/Drizzle). | Locked (Phase 1 DB) |
| **`OD12`** | **Redis / queue hosting** | Validate hosting cost, persistence, and worker connectivity for BullMQ + Redis. | **Resolve before async worker phase** |
| **`OD13`** | **Object storage** | Select private object storage provider and signed/expiring URL access strategy (critical for Meta media fetch). | **Resolve before direct IG publishing** |
| **`OD14`** | **Meta authorization path** | **DEFERRED TO FINAL PHASE:** User does not have a Meta Business Account yet and will create it after the core app is built. | Final Phase (`M5`) |
| **`OD15`** | **Direct publishing scope** | **RESOLVED (`APPROVED`):** Build the entire core application first (**download-first**); implement Meta/Instagram publishing & automations as the **last phase**. | Locked (`M5` sequencing) |
| **`OD16`** | **Scheduled publishing** | **DEFERRED TO FINAL/LATER PHASE:** Keep scheduling and automations aside until the core application is complete. | Final/P1 Phase |
| **`OD17`** | **Usage limits** | Set max duration, scenes, regenerations, quotas, storage limits, and budget thresholds after prototype cost measurements. | **Resolve after prototype benchmark** |
| **`OD18`** | **Brand Kit** | Decide whether `BrandKit` (logo, colors, fonts, tone) is included in MVP or deferred to `P1`. | **Scope Confirmation** (`S01`, `BrandKit`) |
| **`OD19`** | **Hosting and deployment** | Choose hosting (Vercel/Render or equivalent) after validating background workers, FFmpeg/Remotion resources, storage, and outbound media needs. | **Resolve before staging/prod** |
| **`OD20`** | **Deletion and retention** | Define exact account/media deletion windows, backup retention, and Meta data-deletion callback obligations (`A05`). | **Resolve before production / Meta Review** |

---

## 2. Recommended Resolution Sequence (`PRD-DEFINED` — Section 19.1)

1. Lock MVP content types (`OD01`) and confirm the image-motion video baseline (`OD06` optional).
2. Choose video duration presets (`OD02`) and initial supported languages (`OD03`).
3. Run a small provider evaluation for LLM (`OD04`), Image (`OD05`), commercial TTS (`OD07`), and STT/alignment (`OD08`).
4. Validate Remotion licensing (`OD09`) and Meta publishing eligibility/login path (`OD14`, `OD15`) early.
5. Select private object storage and define controlled/signed media URL strategy (`OD13`) before implementing direct publishing.
6. Set initial usage, storage, and regeneration limits (`OD17`) and numerical NFR targets after prototype cost/latency benchmarking.

---

## 3. Additional Decisions Surfaced by Gap Analysis (`RESOLVED` vs. `PENDING`)

- **GAP-01 (`Q01`–`Q08`):** `PENDING` — Approve adding explicit `Q`-prefixed functional requirements in PRD Section 5.6 to restore traceability with Section 20.
- **GAP-03 (`A04` Settings):** **RESOLVED (`APPROVED`):** MVP Settings covers **only Connected Instagram + Account Deletion (`A05`)**; no extra profile settings page in MVP.
- **GAP-04 (Admin Usage Reports):** **RESOLVED (`APPROVED`):** **No admin usage UI and no roles** in MVP; strictly a single-user workflow workspace.
- **GAP-05 (Approval Gates):** **RESOLVED (`APPROVED`):** At Script Approval (`V07`), prompt user to choose **either** (a) **Immediate Auto-Generation** (`P4` Storyboard → `P5` Visuals → `P6` TTS → `P9` Render) **or** (b) **Generate Storyboard & Review/Edit Before Media Generation**.
- **GAP-07 (`S02` Template Rendering):** **RESOLVED (`APPROVED`):** Proper Instagram post composed of **AI-generated background + structured text & headline overlay + caption**.
- **Email Verification Provider (`A01`):** **RESOLVED (`APPROVED`):** **Email OTP** delivered via a **user-provided microservice** (called behind a clean service client/env URL).
