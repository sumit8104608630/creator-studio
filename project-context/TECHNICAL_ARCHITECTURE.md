# AI Creator Studio — Technical Architecture

> **Source of Truth:** PRD Draft v1.0 (Sections 8, 10, 11, 14, 19).  
> Strictly separates **confirmed architectural direction** from **recommended stack choices** and **pending selections** (`OD04`–`OD20`).

---

## 1. Confirmed Architectural Principles (`PRD-DEFINED` — Section 8.1)

1. **Non-Blocking API:** Keep the Application API responsive; run AI generation, audio processing, rendering, and Meta container polling as background jobs.
2. **Adapter Isolation:** Separate AI provider adapters (LLM, image, video, TTS, STT) from core project and content domain models.
3. **Durable Stage Persistence:** Persist job and pipeline stage state (`P1`–`P11`) in PostgreSQL.
4. **Controlled Media Access:** Use **Cloudinary (`type: "authenticated"`)** (originals only, zero transformations) accessed strictly through authenticated Express proxy routes (`/media/:assetId/stream` & `/download`) without exposing Cloudinary URLs to browsers.
5. **Server-Side Secrets:** Keep all AI API keys, signing keys, and Meta OAuth tokens strictly on the server, encrypted at rest.
6. **Platform-Neutral Core:** Keep publishing adapters (`M5` Instagram first) independent from the content-generation pipeline (`M3`/`M4`).

---

## 2. Technology Stack Status Matrix (`PRD-DEFINED` — Section 8)

| Layer | PRD Candidate / Technology | Classification | Responsibility | Pending Decisions |
| :--- | :--- | :---: | :--- | :--- |
| **Frontend** | Next.js + TypeScript | `PROPOSED` (PRD Recommendation) | Application shell, dashboard, forms, editors, previews, workspace | App Router / hosting details (`OD19`) |
| **UI System** | Tailwind CSS + shadcn/ui | `PROPOSED` (PRD Recommendation) | Styling and accessible UI component system | Design system tokens |
| **Client State** | Redux Toolkit | `PROPOSED` (PRD Recommendation aligned with user familiarity) | Shared project, script/storyboard editor, and job status state | Slice design in tech spec |
| **Application API** | Node.js + Express + TypeScript | `PROPOSED` (PRD Recommendation) | Auth, sessions, ownership checks, project CRUD, job orchestration, Meta OAuth & publishing APIs | Exact framework version |
| **Primary Database** | PostgreSQL | `PRD-DEFINED` (Section 8 & 18) | Users, sessions, projects, scripts, scenes, jobs, stages, assets, social accounts, logs, usage | Hosting (`OD19`) |
| **ORM / Data Access** | Raw SQL (`pg` + SQL migrations) | `APPROVED` (`OD11`) | Parameterized PostgreSQL queries and explicit SQL migrations (no Prisma/Drizzle) | Schema & migration conventions |
| **Queue / Cache** | BullMQ + Redis | `PROPOSED` / `PENDING` (`OD12`) | Background job queues, retries, delayed/scheduled jobs, progress tracking | Hosting/cost (`OD12`); POC may defer (`Section 8.2`) |
| **AI / Media Worker** | Node.js (BullMQ + TypeScript) primary; Python FastAPI only where needed | `APPROVED` (`OD10`) | Primary async orchestration, model adapters, audio utilities, STT/TTS alignment, and media integration; Python FastAPI microservice added only if a specific task requires Python | Select Python tasks only if needed |
| **Video Rendering** | Remotion + FFmpeg | `PRD-DEFINED` candidate / `PENDING` license (`OD09`) | Timeline composition, still-image motion, audio mixing/ducking, subtitle overlay, encoding, `ffprobe` QC | Verify Remotion license eligibility (`OD09`) |
| **Media Storage** | **Local filesystem (dev only) & Cloudinary (`authenticated`, prod)** | `APPROVED` (`OD13` updated in Phase 3A) | Server-side streaming uploads (`overwrite: false`), originals-only storage, Express proxy streaming with HTTP `Range`, and outbox deletion (`invalidate: true`) | None (`R2/S3` replaced by `Cloudinary`) |
| **AI Provider Layer** | Modular adapters (LLM, Image, Video, TTS, STT) | `PRD-DEFINED` pattern / `PENDING` vendors (`OD04`–`OD08`) | Normalized job creation, polling, output retrieval, error mapping, cost telemetry | Provider benchmarks & commercial licensing |
| **Social Platform** | Official Meta Instagram Platform APIs | `PRD-DEFINED` (for IG integration) | OAuth connection, media container creation, status polling, publishing, token lifecycle | Login path & App Review (`OD14`, `OD15`) |
| **Deployment** | Vercel / Render or equivalent candidates | `PENDING` (`OD19`) | Hosting web frontend, API, background workers, Redis, DB | Validate worker runtime, FFmpeg/Remotion & outbound media |

---

## 3. Service Boundaries & Inter-Service Communication

### 3.1 Node.js / Express Application API Responsibilities
- User registration, email verification, login, session validation, account deletion (`M1`).
- Strict per-resource ownership enforcement (`A06`) on every endpoint.
- Project, brief, script, storyboard, media library, and social post CRUD (`M2`, `M3`, `M4`).
- Enforcing `UsageRecord` quotas and generation caps (`M9`) prior to enqueueing jobs.
- Recording script approvals (`V07`) and explicit publish approvals (`I08`).
- Enqueueing asynchronous jobs into Redis/BullMQ (`M8`) and exposing job/stage status endpoints (polling or SSE/WebSocket — exact transport `PENDING`).
- Managing Meta OAuth callbacks, encrypted `OAuthCredential` storage, signed media URL generation, and Meta publishing state machine (`M5`).

### 3.2 Background Worker(s) Responsibilities (`Node Worker` + optional `Python Worker` per `OD10`)
- Consuming queued jobs from BullMQ (`GenerationJob`, `Publishing` jobs, later `ScheduledPost`).
- Executing `P2`–`P10` stages via `M6` Provider Adapters and `M7` Rendering Engine:
  - Calling LLM, Image, TTS, STT/Alignment, and optional Video APIs.
  - Probing actual TTS duration and adjusting `Scene` timings.
  - Running Remotion + FFmpeg composition, audio mixing/ducking, subtitle burning/formatting, and `ffprobe` quality validation.
- Writing `JobStage` inputs, outputs, attempts, errors, and `UsageRecord` costs back to PostgreSQL after every stage.
- Storing generated originals in **Cloudinary (`type: "authenticated"`)** (or local `./storage/` in non-production dev).

### 3.3 Prototype Simplification Option (`PROPOSED` — PRD Section 8.2)
- A local proof of concept *may* start with **Next.js + Node/Express + PostgreSQL + Remotion + FFmpeg + 1 text/TTS provider**, adding **Redis/BullMQ** and a **Python worker** as asynchronous workloads or Python-native AI integrations require them. This is a sequencing option, not a locked architecture.

---

## 4. External Integration & Hosting Constraints

- **Meta Media Fetch Constraint (`PRD-DEFINED`):** Meta's Instagram Content Publishing API requires pulling images/videos from a **publicly reachable HTTPS URL**. In production (`STORAGE_DRIVER=cloudinary`), backend-only signed Cloudinary delivery URLs (`OD13`) can satisfy Meta container ingestion while browser access stays strictly behind Express proxies.
- **Remotion Execution & Licensing (`PENDING` — `OD09`):** Remotion runs in a Node.js/Chromium headless environment (CPU/RAM intensive). Both commercial license eligibility (based on team/company model) and worker memory limits must be validated early.
- **Commercial AI Licensing (`PRD-DEFINED` — Section 10.1):** Consumer free plans != commercial API rights. Specifically, ElevenLabs free tier is flagged as non-commercial/attribution-required and must **not** be used as default commercial TTS (`OD07`).
