# AI Creator Studio — Open Decisions Register

> **Source of Truth:** [PRD.md](../PRD.md) (v1.2 Finalized PRD Baseline, 16 December 2026).  
> **Rule:** Product-level PRD decisions are locked. Only SADD technical choices, post-prototype benchmark numbers, and Phase 10 Meta/hosting items remain open by design.

---

## 1. PRD Open Decisions Register (`OD01`–`OD20`)

| ID | Decision Required | Current Status | Notes / Scope Impact |
| :--- | :--- | :--- | :--- |
| **`OD01`** | **Exact MVP content formats** | **RESOLVED (`APPROVED`):** Single-image post (`S02`) + 9:16 Reel (`S04`) only; Carousel (`S03`/`I06`) deferred to `P1`. | Locked |
| **`OD02`** | **Video duration presets and maximum** | **RESOLVED (`APPROVED`):** Min **15s**, presets **15s / 30s / 60s / 90s** (30s & 60s typical), Max **90s**. | Locked |
| **`OD03`** | **Initial narration / UI languages** | **RESOLVED (`APPROVED`):** **English only** for MVP. | Locked |
| **`OD04`** | **LLM provider** | **RESOLVED (`APPROVED`):** **Gemini API (Pro)** for brief planning, script, storyboard, and captions. | Locked |
| **`OD05`** | **Image provider** | **RESOLVED (`APPROVED`):** **Gemini Image Generation** for scene stills & social post backgrounds. | Locked |
| **`OD06`** | **AI video provider** | **RESOLVED (`APPROVED`):** Optional `P1` enhancement (`V10`); MVP uses animated stills only. | Deferred to `P1` |
| **`OD07`** | **TTS provider** | **RESOLVED (`APPROVED`):** **Free local TTS** option (Python FastAPI invoked selectively only if needed). | Exact local engine (`Edge-TTS`/`Kokoro`/`Piper`) chosen in **SADD** |
| **`OD08`** | **STT / subtitle alignment** | **RESOLVED (`APPROVED`):** **Deferred out of current MVP** (`V16`/`P7`/`Q04` deferred for minimal complexity). | Deferred to `P2` |
| **`OD09`** | **Remotion license** | **IN PROGRESS (Free Build Context):** Free/individual project build; verify boundaries before any commercial SaaS launch. | Validate before prod |
| **`OD10`** | **Python worker timing** | **RESOLVED (`APPROVED`):** **Node.js worker primary**; Python **FastAPI** only selectively where needed (e.g., local TTS). | Locked |
| **`OD11`** | **ORM** | **RESOLVED (`APPROVED`):** **Raw SQL** (`pg` parameterized queries + SQL migrations; no Prisma/Drizzle). | Locked |
| **`OD12`** | **Redis / queue hosting** | Local Redis/BullMQ for dev; hosted Redis deferred until deployment (`OD19`). | SADD / Hosting |
| **`OD13`** | **Object storage** | **RESOLVED (`APPROVED`):** **Cloudinary (`type: "authenticated"`)** with originals only, Express backend proxy streaming (`Range` supported), zero URLs leaked to browsers, and `local` allowed only in non-production dev. | Locked (`Phase 3A`) |
| **`OD14`** | **Meta authorization path** | **DEFERRED TO FINAL PHASE:** Stakeholder will create Meta Business Account after core app is built. | Phase 10 |
| **`OD15`** | **Direct publishing scope** | **RESOLVED (`APPROVED`):** Build entire core standalone app first (**download + copy-caption export**); Meta publishing in Phase 10. | Locked |
| **`OD16`** | **Scheduled publishing** | **DEFERRED TO FINAL/LATER PHASE:** Scheduling & automations aside until core app is complete. | Phase 10 / `P1` |
| **`OD17`** | **Usage limits** | Configurable env/config defaults during SADD; exact numerical limits calibrated after prototype benchmarking. | Tune post-prototype |
| **`OD18`** | **Brand Kit** | **RESOLVED (`APPROVED`):** **Excluded from MVP**; deferred to `P1`. | Deferred to `P1` |
| **`OD19`** | **Hosting and deployment** | Deferred until standalone core app & worker benchmarks are validated. | Hosting phase |
| **`OD20`** | **Deletion and retention** | **RESOLVED (`APPROVED` for Core MVP):** Immediate **hard delete** of owned projects, local media files, and sessions on user request (`A05`). *(Meta deletion callback evaluated in Phase 10.)* | Locked for Core MVP |

---

## 2. Gap-Analysis Decisions (`RESOLVED` vs. Deferred to SADD)

- **GAP-01 (`Q01`–`Q08`):** `Q01`–`Q03`, `Q05`–`Q08` carried in PRD (`Q03` simplified without music ducking; `Q04` subtitles deferred with `V16`).
- **GAP-02 (`S12`):** Kept as `P2` deferred Content Repurposing.
- **GAP-03 (`A04` Settings):** **RESOLVED (`APPROVED`):** MVP Settings = Connected Instagram (`I01`–`I03`) + Account Deletion (`A05`) only.
- **GAP-04 (Admin UI / Notifications / Progress):** **RESOLVED (`APPROVED`):** Single-user workspace with **no roles and no admin UI**; **no SSE streaming or in-app notification bell**; email notifications & OTPs handled via user's **Email OTP & Notification microservice**.
- **GAP-05 (Script → Storyboard Gate `V07`):** **RESOLVED (`APPROVED`):** User chooses **either** immediate auto-generation (`P4`→`P10`) **or** generate storyboard & pause to review/edit before media generation.
- **GAP-06 (`A02` Forgot/Reset Password):** **RESOLVED (`APPROVED`):** Included in MVP (`P0`) via Email OTP microservice.
- **GAP-07 (`S02` Overlay Renderer & Ratio):** Concept **APPROVED** (Gemini AI background + structured text/headline overlay + caption); exact renderer (`Remotion renderStill` vs. `Sharp/Canvas`) and dimensions (`1:1`/`4:5`) **explicitly deferred to SADD**.
- **GAP-08 (`V14` Background Music):** **RESOLVED (`APPROVED`):** Deferred to **Future Enhancement (`P2`)** — not built in current MVP.
- **Email OTP Microservice Contract:** Microservice generates, stores, and verifies OTPs itself and sends email notifications; exact HTTP request/response contract to be finalized in **SADD**.
