# Creatiq (AI Creator Studio) — Software Architecture Design Document (SADD)

**Version:** 1.1 (Approved Architecture Baseline — Ready for Phase 1)  
**Date:** 16 December 2026  
**Source of Truth:** [PRD.md](./PRD.md) (v1.2 Finalized PRD Baseline)  
**Status:** **APPROVED** (`AD-01`–`AD-11` Approved; Phase 1 Authorized)

---

## Architecture Decision Log (`AD-01`–`AD-11`)

All architectural decisions below are **approved** as the authoritative baseline for implementation.

| ID | Topic | Selected Approach | Alternatives Considered | Status | Rationale |
| :--- | :--- | :--- | :--- | :---: | :--- |
| **`AD-01`** | System Topology & Monorepo | **100% TypeScript/Node.js npm workspaces monorepo** (`apps/web`, `apps/api`, `apps/worker`, `packages/shared`) | Single API+Worker process; Python FastAPI sidecar | **`APPROVED`** | Isolates CPU/RAM-heavy Remotion/FFmpeg rendering from HTTP requests; `npm` 11.13.0 is installed (`pnpm` absent); ElevenLabs REST API removes Python need. |
| **`AD-02`** | Job Status & Notification UX | **Strict manual page refresh** (F5 / Refresh Status button) + **Email notifications** via Email microservice | Auto-polling (3–5s); SSE / WebSockets; In-app bell | **`APPROVED`** | Minimizes complexity per PRD v1.2 while avoiding double-submit via idempotent/guarded API checks. |
| **`AD-03`** | Workspace & Creation Flow | **Unified Project Workspace** (`/projects/[id]`) combining Video/Reel & IG Image Post with shared Media Library | Separate single-purpose wizards | **`APPROVED`** | Supports PRD's platform-neutral engine and cross-workflow asset reuse (`D03`). |
| **`AD-04`** | TTS Voice Engine | **ElevenLabs REST API** inside Node.js `worker` (`TTSAdapter`) using free trial for dev | Free local Python TTS; Gemini audio | **`APPROVED`** | High voice quality and multi-voice support with zero Python dependency; per-scene MP3 caching protects free-tier character quota. |
| **`AD-05`** | Authentication & Sessions | **HTTP-only cookie sessions** backed by PostgreSQL `user_sessions` (`Secure`, `SameSite=Lax`, CSRF protection, expiry, revocation) | Stateless JWT Bearer tokens in `localStorage` | **`APPROVED`** | Server-side instant revocation on logout/`A05` deletion; protects session tokens from XSS. |
| **`AD-06`** | Local DB & Queue Infra | **Local PostgreSQL 18.3** (Raw SQL via `pg` + SQL migrations) + **Docker Compose for Redis** (BullMQ) | Dockerized Postgres + Redis; Prisma/Drizzle | **`APPROVED`** | Uses existing PostgreSQL 18.3 installation while isolating Redis cleanly via Docker 29.7.2. |
| **`AD-07`** | Meta / Instagram Decoupling | **Core standalone app (Phases 1–9)** built first with download/copy-caption export; **Meta/IG & automations in Phase 10** | Meta OAuth built concurrently with core video | **`APPROVED`** | Stakeholder will create Meta Business Account after core app is built; avoids blocking core features on Meta App Review. |
| **`AD-08`** | API Proxy & CSRF Boundary | **Next.js `/api/*` rewrite proxy** to Express + `SameSite=Lax` cookies + Origin/Referer validation + CSRF token header on mutations | Cross-origin cookies (`localhost:3000` → `localhost:4000`) | **`APPROVED`** | Same-origin browser requests eliminate CORS cookie pitfalls in dev & prod while keeping Express cleanly separated. |
| **`AD-09`** | `S02` IG Post Overlay Renderer | **Remotion `renderStill`** (React + Tailwind layout over Gemini AI background), supporting **`1:1` (1080×1080)** & **`4:5` (1080×1350)** | Sharp SVG text overlay; HTML-to-image Puppeteer | **`APPROVED`** | Reuses Remotion + React/Tailwind already required for video composition (`V17`); ensures crisp typography. |
| **`AD-10`** | `V13` Voice Selector Scope | Expose a **curated ElevenLabs English voice dropdown** (`V13` basic subset) in `V04` MVP settings | Fixed single hardcoded voice in MVP (`V13` deferred) | **`APPROVED`** | Aligns with stakeholder note (*"we have multiple voice choice"*) with minimal UI effort; speed/tone sliders stay `P1`. |
| **`AD-11`** | Dev Quotas & Email Contract | Configurable `.env` safety limits (`OD17`), `.env`-configured Gemini model IDs, & HTTP adapter + dev-only `EMAIL_MOCK_MODE` (hard-blocked in `NODE_ENV=production`) | Hardcoded limits/models; hard-blocking until microservice is live | **`APPROVED`** | Protects ElevenLabs 10k char trial & Gemini Pro quotas; enables safe Phase 2 local testing while guaranteeing mock mode can never run in production. |

---

## 1. System Overview

**Creatiq (AI Creator Studio)** is a **multi-user SaaS platform** where every registered user operates inside an **individually isolated single-seat workspace** (strictly scoped by `user_id`, with no shared team/org workspaces or admin roles in MVP). From their unified project workspace, each user inputs a brief (topic, title, context, duration preset `15s–90s`, aspect ratio, curated visual style preset, voice choice) and generates:
1. **Narrated Animated Videos / 9:16 Reels (`M3`):** Gemini Pro prompt plan → editable English script → dual-path Script Approval (`V07`: immediate auto-generation OR pause for storyboard editing) → Gemini Image Generation scene stills → ElevenLabs per-scene voiceover + `ffprobe` duration measurement → Remotion/FFmpeg pan/zoom composition → automated MP4 quality checks (`Q01`–`Q03`) → preview & download.
2. **Instagram Single-Image Posts (`M4`):** Gemini Image Generation background + structured headline/text overlay (`S02`) + Gemini Pro caption + manual hashtags → preview & download.
3. **Instagram Publishing & Automations (`M5` — Phase 10):** Decoupled Meta OAuth + container publishing + scheduling built once the standalone core application is complete and the Meta Business Account is ready.

---

## 2. Architecture Goals and Principles

1. **Process & Resource Isolation (`AD-01`):** Heavy headless-Chromium (`Remotion`) and `FFmpeg` rendering never executes inside the Express HTTP API process.
2. **Stage-Level Durability & Cost Protection (`V22`, `Q05`–`Q07`):** Every pipeline stage (`P1`–`P11`) persists inputs, outputs, status, attempt counts, and errors in PostgreSQL. Downstream failures never discard already-paid Gemini images or ElevenLabs MP3s.
3. **Provider Adapter Abstraction (`M6`):** LLM, Image, TTS, and future Video/STT adapters expose normalized TypeScript interfaces so orchestration never couples to raw vendor SDK payloads.
4. **Platform-Neutral Asset Graph:** `Project`, `Script`, `Scene`, `MediaAsset`, `RenderedVideo`, and `SocialPost` exist independently of Instagram (`Phase 10`).
5. **Security by Default (`A03`, `A06`):** HTTP-only session cookies, strict ownership checks (`user_id` scoping) on every query and media stream, server-side secrets only, and immediate hard deletion (`A05`).
6. **Raw SQL Transparency (`OD11`):** Explicit versioned `.sql` migrations and parameterized `pg` queries—zero ORM magic or hidden N+1 queries.

---

## 3. High-Level System Architecture

```mermaid
flowchart TB
    User["Creator Browser (Next.js App)"]

    subgraph Monorepo["AI Creator Studio (100% TypeScript / Node.js)"]
        Web["apps/web\nNext.js + Tailwind + shadcn/ui + Redux Toolkit\n(Same-origin /api rewrite proxy)"]
        Api["apps/api\nExpress + TypeScript REST API\n(Auth, Ownership, CRUD, Enqueue, Media Stream)"]
        Worker["apps/worker\nBullMQ Consumer + M6 Adapters + Remotion/FFmpeg\n(P2-P11 Pipeline & S02 Overlay Render)"]
        Shared["packages/shared\nTypes, Zod Schemas, Enums, Cost/Preset Config"]
    end

    subgraph LocalData["Local Data & Storage (Phases 1-9)"]
        Pg[("PostgreSQL 18.3\nRaw SQL (pg)")]
        Redis[("Redis (Docker)\nBullMQ Queues")]
        FS[("Local Filesystem\n./storage/{userId}/{projectId}/")]
    end

    subgraph ExternalServices["External Services"]
        EmailSvc["User Email OTP & Notification Microservice\n(OTP Gen/Store/Verify + Email Alerts)"]
        Gemini["Google Gemini API (Pro)\nText LLM + Image Generation"]
        Eleven["ElevenLabs API\nTTS Voiceover"]
        Meta["Meta Instagram Platform APIs\n(Phase 10 Only)"]
    end

    User --> Web
    Web -->|"/api/* proxy (HTTP-only Cookie)"| Api
    Api --> Pg
    Api --> Redis
    Api -->|"Authenticated ownership stream"| FS
    Api -->|"OTP & Password Reset"| EmailSvc
    Redis -->|"Dequeue jobs"| Worker
    Worker --> Pg
    Worker --> FS
    Worker --> Gemini
    Worker --> Eleven
    Worker -->|"Job complete / failed email"| EmailSvc
    Api -.->|"Phase 10 Only"| Meta
    Worker -.->|"Phase 10 Only (Backend-Signed Cloudinary URL)"| Meta
```

---

## 4. Technology Stack

| Layer | Choice | Status | Role & Justification |
| :--- | :--- | :---: | :--- |
| **Monorepo & Package Manager** | **npm workspaces** (`npm` 11.13.0, Node `v24.13.1`) | `CONFIRMED` | Native to installed Node/npm; shares `packages/shared` types across `web`, `api`, `worker`. |
| **Frontend** | **Next.js (App Router) + TypeScript** | `CONFIRMED` | SSR/CSR dashboard, unified project workspace, editors, preview/download UI. |
| **UI & Styling** | **Tailwind CSS + shadcn/ui** | `CONFIRMED` | Consistent, accessible UI components (`PRD Section 8`). |
| **Client State** | **Redux Toolkit** | `CONFIRMED` | Manages project editor state, script/storyboard unsaved edits, and manual job state refresh. |
| **Application API** | **Node.js + Express + TypeScript** | `CONFIRMED` | Auth, HTTP-only sessions, `A06` ownership middleware, validation, BullMQ enqueueing, file streaming. |
| **Database** | **PostgreSQL 18.3 (local)** | `CONFIRMED` | Relational source of truth for users, sessions, projects, jobs, stages, scenes, assets, usage. |
| **Data Access** | **Raw SQL (`pg` + SQL migrations)** | `CONFIRMED` | Explicit parameterized queries, deterministic transactions, zero ORM overhead (`OD11`). |
| **Queue & Worker** | **Redis (Docker) + BullMQ (Node.js worker)** | `CONFIRMED` | Reliable background execution for Gemini/ElevenLabs/Remotion jobs with bounded stage retries. |
| **LLM & Image AI** | **Gemini API (Pro)** (`@google/genai`) | `CONFIRMED` | Creative brief (`P2`), script (`P3`), storyboard (`P4`), IG captions (`S05`), and scene/BG images (`P5`, `S02`). |
| **Voiceover AI** | **ElevenLabs REST API** | `CONFIRMED` | Free-trial dev TTS with multiple English voices and per-scene MP3 caching (`AD-04`). |
| **Media Engine** | **Remotion + FFmpeg / ffprobe** | `CONFIRMED` | Still-image pan/zoom animation (`V11`), MP4 encoding (`V17`), audio probing/QC (`Q01`–`Q03`), & `S02` overlay (`AD-09`). |
| **Auth Verification & Alerts** | **Email OTP & Notification Microservice** | `CONFIRMED` | Generates/stores/verifies OTPs for registration & forgot-password; sends job emails. |
| **Media Storage** | **Local Filesystem** (`dev`) + **Cloudinary (`authenticated`)** (`Phase 3A+` / `prod`) | `CONFIRMED` | Local `./storage/` (`STORAGE_DRIVER=local`) for isolated dev; Cloudinary `type: "authenticated"` originals (`STORAGE_DRIVER=cloudinary`, mandatory in production) streamed through authenticated Express `/media/:assetId/stream` & `/download` proxies with zero Cloudinary URLs exposed to browsers. |

---

## 5. Frontend Architecture (`apps/web`)

### 5.1 Routing & Layout Structure
- **Public Auth Routes:** `/login`, `/register`, `/verify-otp`, `/forgot-password`, `/reset-password`.
- **Authenticated Workspace Routes (protected via Next.js middleware + Express `/api/auth/me`):**
  - `/dashboard` (`D01`): Create Project CTA, recent projects, recent job activity, user usage/quota summary.
  - `/projects/[id]` (`AD-03` **Unified Project Workspace**):
    - **Overview & Setup Tab (`V01`–`V04` / `S01`):** Title, topic, context, duration preset (`15s/30s/60s/90s`), aspect ratio, curated visual style preset, voice choice (`AD-10`).
    - **Script Tab (`V06`–`V07`):** Editable narration script, regenerate button (with usage warning), **Dual-Path Approval Controls** (*Approve & Auto-Generate Video* vs. *Approve & Edit Storyboard First*).
    - **Storyboard Tab (`V08`):** Ordered scene cards (`order`, `narration`, `visualPrompt`, `estimatedDuration`, `cameraDirection`, `transition`, `status`), editable when paused in `AWAITING_STORYBOARD_APPROVAL`.
    - **Video Studio Tab (`V09`, `V12`, `V17`–`V19`, `V21`):** Scene still previews, audio durations, job stage status table, **Refresh Status** button (`AD-02`), MP4 player & Download button.
    - **Social Post Tab (`S02`, `S05`, `S06` manual, `S08`–`S10`):** Gemini AI background preview, headline/subtext overlay editor, editable caption + manual hashtags, final composed image preview, Download PNG/JPG + Copy Caption buttons.
  - `/library` (`D03`): Reusable Media Library of generated images, TTS audio, and rendered MP4s across projects.
  - `/settings` (`A04` scoped, `A05`, Phase 10 `I01`–`I03`): Account Deletion (immediate hard delete confirmation) + future Connected Instagram section (disabled/placeholder until Phase 10).

### 5.2 State Management (`Redux Toolkit`) & Refresh Model (`AD-02`)
- **Slices:** `authSlice` (current user summary), `projectWorkspaceSlice` (active project, script draft, storyboard edits, social post edits), `mediaLibrarySlice` (assets list).
- **Strict Manual Refresh (`AD-02`):** No `setInterval` background polling, no SSE/WebSockets, no in-app notification bell. Every async view includes an explicit **Refresh Status** button (alongside standard F5 / page-navigation refetch) and clear state badges (`PENDING`, `PROCESSING`, `AWAITING_SCRIPT_APPROVAL`, `AWAITING_STORYBOARD_APPROVAL`, `COMPLETED`, `FAILED`, `CANCELLED`).

---

## 6. Backend Architecture (`apps/api` & `apps/worker`)

### 6.1 Express API (`apps/api`) — Layered Modular Design
Each domain module under `apps/api/src/modules/` separates **Routes → Controllers → Services → Raw SQL Repositories**:
- `auth/` — Registration, Email OTP dispatch/verify, login, logout, forgot/reset password, session validation middleware, CSRF protection.
- `users/` — Account deletion (`A05`: hard-delete DB cascade + local directory purge + session revocation).
- `projects/` — Project CRUD (`D02`), Dashboard aggregation (`D01`), Project history (`D04`).
- `video/` — Brief validation (`P1`), Script edit/approval (`V07`), Storyboard edit/proceed (`V08`), job enqueueing, job status read (`V21`).
- `social/` — Social post brief, AI background + overlay generation enqueue, caption/hashtag/overlay editing (`S02`, `S05`, `S06`, `S08`).
- `media/` — Authenticated media upload/listing (`D03`), ownership-checked file streaming & download (`A06`).
- `usage/` — Quota guard middleware + user usage summary (`Q07` / `Section 12`).
- `instagram/` *(Phase 10 stub/interface only in Phases 1–9)* — Isolated behind `PublishingAdapter` interface.

### 6.2 Dedicated Worker (`apps/worker`)
- Consumes BullMQ queues (`video-pipeline`, `social-render`, `cleanup`) from Docker Redis.
- Executes `M6` Provider Adapters (`GeminiTextAdapter`, `GeminiImageAdapter`, `ElevenLabsTTSAdapter`) and `M7` Media Engine (`FFmpegService`, `RemotionRenderService`).
- Persists every stage boundary to `job_stages` and every external AI call to `usage_records` inside PostgreSQL transactions, then triggers `EmailMicroserviceClient.sendNotification()` on terminal completion or failure.

---

## 7. Database Design and Relationships (PostgreSQL 18.3 — Raw SQL)

### 7.1 Entity Relationship Diagram

```mermaid
erDiagram
    users ||--o{ user_sessions : "has"
    users ||--o{ projects : "owns"
    users ||--o{ usage_records : "incurs"

    projects ||--o{ scripts : "has versions"
    projects ||--o{ scenes : "contains"
    projects ||--o{ generation_jobs : "runs"
    projects ||--o{ media_assets : "stores"
    projects ||--o{ rendered_videos : "produces"
    projects ||--o{ social_posts : "exports"

    scripts ||--o{ scenes : "splits into"
    generation_jobs ||--o{ job_stages : "tracks P1..P11"
    generation_jobs ||--o| rendered_videos : "outputs"
    scenes }o--o| media_assets : "visual_asset_id / audio_asset_id"
    social_posts }o--o| media_assets : "background_asset_id / composed_asset_id"
    social_posts }o--o| rendered_videos : "reel_video_id"

    users ||--o{ social_accounts : "Phase 10"
    social_accounts ||--|| oauth_credentials : "Phase 10"
    social_posts ||--o{ publishing_logs : "Phase 10"
    social_posts ||--o| scheduled_posts : "Phase 10 / P1"
```

### 7.2 Core Tables (Phases 1–9 MVP) vs. Phase 10 Tables

| Table | Key Attributes (`PRD-DEFINED` + `PROPOSED` Raw SQL Columns) | Lifecycle & Indexing Notes |
| :--- | :--- | :--- |
| **`users`** | `id (UUID PK)`, `email (UNIQUE)`, `password_hash`, `is_verified (BOOL)`, `verified_at`, `created_at`, `updated_at` | Hard deleted (`ON DELETE CASCADE` + file purge) on `A05`. |
| **`user_sessions`** | `id (UUID PK)`, `user_id (FK -> users)`, `token_hash (UNIQUE)`, `csrf_secret`, `expires_at`, `revoked_at`, `created_at` | Indexed on `token_hash` and `user_id`; HTTP-only cookie holds raw opaque token, DB holds SHA-256 hash. |
| **`projects`** | `id (UUID PK)`, `user_id (FK -> users)`, `title`, `topic`, `context`, `duration_preset_sec` (`15/30/60/90`), `aspect_ratio` (`9:16/1:1/16:9`), `visual_style`, `voice_id`, `status` (`draft/active/completed`), `created_at`, `updated_at` | Indexed on `(user_id, updated_at DESC)`. Ownership `user_id` enforced on every query. |
| **`generation_jobs`** | `id (UUID PK)`, `project_id (FK)`, `user_id (FK)`, `job_type` (`video_plan/video_media/social_image`), `status` (`PENDING`, `VALIDATING`, `PROMPTING`, `AWAITING_SCRIPT_APPROVAL`, `STORYBOARDING`, `AWAITING_STORYBOARD_APPROVAL`, `GENERATING_VISUALS`, `GENERATING_AUDIO`, `RENDERING`, `QUALITY_CHECK`, `COMPLETED`, `FAILED`, `CANCELLED`), `current_stage`, `auto_proceed (BOOL)`, `attempts`, `error_message`, `started_at`, `completed_at`, `created_at` | Indexed on `(project_id, created_at DESC)` and `(user_id, status)`. |
| **`job_stages`** | `id (UUID PK)`, `job_id (FK -> generation_jobs)`, `stage_code` (`P1`..`P11`), `status`, `input_json (JSONB)`, `output_json (JSONB)`, `provider`, `model`, `attempts`, `error_details (JSONB)`, `started_at`, `finished_at` | Unique on `(job_id, stage_code)`. Core of `V22` stage persistence & asset preservation (`Q05`). |
| **`scripts`** | `id (UUID PK)`, `project_id (FK)`, `version (INT)`, `creative_plan_json (JSONB)`, `content_text`, `is_approved (BOOL)`, `approved_at`, `created_at`, `updated_at` | Preserves creative plan (`P2`) and editable script (`P3`). |
| **`scenes`** | `id (UUID PK)`, `project_id (FK)`, `script_id (FK)`, `scene_order (INT)`, `narration_text`, `visual_prompt`, `camera_direction`, `transition`, `estimated_duration_ms`, `actual_audio_duration_ms`, `visual_asset_id (FK nullable)`, `audio_asset_id (FK nullable)`, `status`, `updated_at` | Unique on `(script_id, scene_order)`. `actual_audio_duration_ms` drives `P9` timeline. |
| **`media_assets`** | `id (UUID PK)`, `user_id (FK)`, `project_id (FK)`, `asset_type` (`scene_image/scene_audio/social_bg/social_composed/user_upload`), `mime_type`, `storage_path`, `byte_size`, `width`, `height`, `duration_ms`, `provider`, `model`, `created_at` | Indexed on `(user_id, project_id, asset_type)`. Never directly public; streamed via `api`. |
| **`rendered_videos`** | `id (UUID PK)`, `project_id (FK)`, `user_id (FK)`, `job_id (FK)`, `storage_path`, `byte_size`, `duration_ms`, `width`, `height`, `aspect_ratio`, `qc_status` (`pending/passed/failed`), `qc_report_json (JSONB)`, `created_at` | Only `qc_status = 'passed'` can be previewed/downloaded (`V18`–`V19`). |
| **`social_posts`** | `id (UUID PK)`, `project_id (FK)`, `user_id (FK)`, `post_type` (`image_post/reel`), `aspect_ratio`, `headline_text`, `body_overlay_text`, `overlay_style_json (JSONB)`, `caption_text`, `hashtags_text`, `background_asset_id (FK nullable)`, `composed_asset_id (FK nullable)`, `reel_video_id (FK nullable)`, `is_approved_for_publish (BOOL)`, `status`, `created_at`, `updated_at` | Platform-neutral post draft & export record (`S01`–`S10`). |
| **`usage_records`** | `id (UUID PK)`, `user_id (FK)`, `project_id (FK nullable)`, `job_id (FK nullable)`, `stage_code`, `provider`, `model`, `operation`, `input_units`, `output_units`, `estimated_cost_usd`, `is_provider_billed (BOOL)`, `status` (`success/provider_error/internal_error`), `duration_ms`, `created_at` | Indexed on `(user_id, created_at DESC)` for daily/project quota checks (`Q07`). |
| *Phase 10 Deferred* | `social_accounts`, `oauth_credentials`, `publishing_logs`, `scheduled_posts` *(P1)* | Schema migration added in Phase 10 only when Meta integration starts. |

### 7.3 Raw SQL Strategy (`OD11`)
- Forward-only numbered `.sql` migration scripts tracked in a `schema_migrations` table.
- All queries use `pg` Pool with `$1, $2, ...` parameterized bindings—zero string interpolation.
- Multi-table updates (e.g., script approval + job creation, account deletion audit) execute inside `BEGIN ... COMMIT` transactions.

---

## 8. API Architecture (`apps/api`)

All routes reside behind `/api/v1/*` (proxied seamlessly from Next.js `/api/*`), returning consistent `{ success, data, error: { code, message } }` envelopes.

| Group | Core Endpoints (Indicative Contract) | Auth & Guard | Sync / Async |
| :--- | :--- | :--- | :--- |
| **Auth (`A01`–`A03`)** | `POST /auth/register`, `POST /auth/verify-otp`, `POST /auth/resend-otp`, `POST /auth/login`, `POST /auth/logout`, `POST /auth/forgot-password`, `POST /auth/reset-password`, `GET /auth/me` | Public (login/reg/OTP) + Session Cookie (`me`/`logout`) + CSRF | Sync (calls Email OTP Microservice) |
| **Account (`A05`)** | `DELETE /account` (requires password/confirmation check) | Session + CSRF + `A06` | Sync DB/session purge + FS cleanup |
| **Projects (`D01`–`D04`)** | `GET /dashboard`, `GET/POST /projects`, `GET/PATCH/DELETE /projects/:id`, `GET /projects/:id/history` | Session + `A06` ownership | Sync |
| **Video Pipeline (`V01`–`V22`)** | `POST /projects/:id/video/plan` (`P1`–`P3`), `GET/PATCH /projects/:id/script`, `POST /projects/:id/script/regenerate`, `POST /projects/:id/script/approve` (`mode: 'auto' \| 'review_storyboard'`), `GET/PATCH /projects/:id/storyboard`, `POST /projects/:id/storyboard/generate-media` (`P5`–`P11`), `GET /jobs/:jobId`, `POST /jobs/:jobId/cancel` | Session + `A06` + `Q07` Quota Guard + `V07` Gate | `POST` enqueues BullMQ (`202 Accepted`); `GET` sync |
| **Social Studio (`S01`–`S10`)** | `POST /projects/:id/social-posts`, `GET/PATCH /projects/:id/social-posts/:postId`, `POST /projects/:id/social-posts/:postId/generate` (BG + overlay + caption), `POST /projects/:id/social-posts/:postId/render-overlay` | Session + `A06` + `Q07` Quota Guard | `generate` / `render-overlay` async via BullMQ (`202`) |
| **Media Library (`D03`, `V18`–`V19`)** | `GET /media`, `POST /media/upload`, `GET /media/:assetId/stream`, `GET /media/:assetId/download`, `GET /videos/:videoId/stream`, `GET /videos/:videoId/download`, `DELETE /media/:assetId` | Session + `A06` ownership (verifies `qc_status='passed'` for videos) | Sync file stream (`Range` header supported for MP4 scrub) |
| **Usage (`Section 12`)** | `GET /usage/summary` (daily jobs, scenes, storage bytes, remaining caps) | Session + `A06` | Sync aggregation |
| **Instagram (`Phase 10`)** | `GET /instagram/connect`, `GET /instagram/callback`, `DELETE /instagram/disconnect`, `POST /instagram/publish`, `GET /instagram/history` | Session + `A06` + OAuth `state` + `I08` | Phase 10 only |

---

## 9. Authentication and Authorization (`AD-05`)

1. **Registration & Email OTP (`A01`):**
   - User submits email + password → API checks email uniqueness, hashes password (`argon2` or `bcrypt`), creates `users (is_verified = false)`, and calls `POST /api/send-otp` `{ email }`.
   - User submits OTP → API verifies user exists with `is_verified = false`, calls `POST /api/verify-otp` `{ email, otp }`. Only on `{ success: true }` does API set `is_verified = true`.
2. **Login & Forgot/Reset Password (`A02`):**
   - Login checks password hash + `is_verified === true`; returns generic `Invalid credentials` on mismatch without leaking whether email exists.
   - Forgot Password verifies user exists with `is_verified = true` and calls `POST /api/send-otp` `{ email }`. Reset Password requires `is_verified = true`, verifies OTP via `POST /api/verify-otp` `{ email, otp }`, hashes new password, and **revokes all existing `user_sessions`** for that user. *(Purpose-gating on `is_verified` prevents registration vs. password-reset OTP flow confusion because the microservice keys OTP by `email` only.)*
3. **HTTP-Only Cookie Session Mechanics (`A03`):**
   - On login, backend generates a 256-bit cryptographically random session token, stores its **SHA-256 hash** (`token_hash`) + `expires_at` + `csrf_secret` in `user_sessions`, and sets cookie:
     - `HttpOnly: true` (inaccessible to JS/XSS)
     - `SameSite: 'Lax'`
     - `Secure: true` in HTTPS production (`false` only on `http://localhost` dev)
     - `Path: '/'`
   - **CSRF Protection (`AD-08`):** Next.js proxies `/api/*` same-origin to Express; Express enforces `Origin`/`Referer` allowlist + validates a non-HttpOnly `X-CSRF-Token` header/cookie pair on all `POST`/`PATCH`/`DELETE` routes.
   - **Expiration & Revocation:** Sliding or fixed TTL (e.g., 7 days configurable in `.env`); logout sets `revoked_at = NOW()`; account deletion (`A05`) deletes all sessions immediately.
4. **Per-Resource Ownership (`A06`):** Every repository query includes `AND user_id = $userId` (never trusting client-supplied IDs alone).

---

## 10. Complete End-to-End User Flow

```text
1. Visitor opens /login or /register
   └─ Registers -> Enters Email OTP (verified by Email Microservice) -> Logs in (HTTP-only cookie set)

2. Lands on /dashboard (D01)
   └─ Views recent projects, usage summary, clicks "New Project"
   └─ Enters Title, Topic, Context, Duration (15s-90s), Aspect Ratio, Visual Style Preset, Voice (AD-10) -> /projects/[id]

3A. AI Video / Reel Flow (/projects/[id] -> Video Studio)
   ├─ Clicks "Generate Script" -> Enqueues Phase-A Job (P1 Validate -> P2 Prompt Plan -> P3 Script)
   ├─ User manually refreshes page / clicks "Refresh Status" (AD-02)
   ├─ Script appears -> User edits/regenerates if needed -> Clicks Approve (V07):
   │    ├─ CHOICE A: "Approve & Auto-Generate Video" -> P4 Storyboard -> P5 Images + P6 ElevenLabs TTS -> P8 Normalize -> P9 Remotion/FFmpeg -> P10 QC -> P11 Email Alert
   │    └─ CHOICE B: "Approve & Review Storyboard First" -> P4 Storyboard -> Pauses (AWAITING_STORYBOARD_APPROVAL) -> User edits scene prompts/narration -> Clicks "Generate Video" -> P5..P11
   └─ User receives email notification (or clicks Refresh) -> Previews & Downloads validated MP4 (V18-V19)

3B. Instagram Single-Image Post Flow (/projects/[id] -> Social Post Tab)
   ├─ Clicks "Generate IG Post" -> Enqueues Job: Gemini Image BG + Gemini Pro Caption + Remotion renderStill Overlay
   ├─ User refreshes -> Edits Headline, Subtext, Caption, Manual Hashtags -> Re-renders overlay if edited
   └─ Previews final composed post -> Downloads Image + Copies Caption (S10)

4. Account Settings (/settings)
   └─ User can click "Delete Account" (A05) -> Immediate hard delete of DB records, local ./storage/{userId}/ files, and sessions

5. Phase 10 (Future — After Meta Business Account Setup)
   └─ Connect IG OAuth in /settings -> Select Asset/Post -> Explicit Approval (I08) -> Publish Image/Reel -> Permalink Logged
```

---

## 11. Data Flow Diagrams

### 11.1 Video Generation Data Flow (`P1`–`P11`)

```text
[Brief JSON] ─(P1 Validate)─► [GenerationJob + JobStage(P1)]
                                      │
                             (P2 Gemini Pro)
                                      ▼
                            [Creative Plan JSON] ─(P3 Gemini Pro)─► [scripts.content_text]
                                                                            │
                                                              (V07 Human Edit/Approve)
                                                                            ▼
                                                           (P4 Gemini Pro) [scenes[]]
                                                                 │            │
                                          (P5 Gemini Image) ─────┘            └───── (P6 ElevenLabs TTS + ffprobe)
                                                 │                                          │
                                                 ▼                                          ▼
                                    [./storage/.../scene_i.png]                [./storage/.../scene_i.mp3 + actual_ms]
                                                 │                                          │
                                                 └───────────────┬──────────────────────────┘
                                                                 ▼
                                                (P8 FFmpeg Normalize + P9 Remotion/FFmpeg)
                                                                 │
                                                                 ▼
                                                  [./storage/.../final.mp4]
                                                                 │
                                                     (P10 ffprobe QC: Q01-Q03)
                                                                 │
                                                                 ▼
                                          [rendered_videos (qc_status='passed')] + [Email Microservice]
```

---

## 12. Component Interaction Diagrams

### 12.1 Script Approval Dual-Path & Worker Execution Sequence

```mermaid
sequenceDiagram
    actor U as User (Browser)
    participant W as apps/web (Next.js)
    participant A as apps/api (Express)
    participant DB as PostgreSQL 18.3
    participant Q as Redis / BullMQ
    participant WK as apps/worker
    participant AI as Gemini & ElevenLabs
    participant EM as Email Microservice

    U->>W: Click Approve Script (autoProceed: true/false)
    W->>A: POST /api/projects/:id/script/approve
    A->>DB: TX: Mark script approved, create JobStage(P4), GenerationJob
    A->>Q: Enqueue P4 Storyboard job
    A-->>W: 202 Accepted (jobId)

    Q->>WK: Process P4 Storyboard
    WK->>AI: Gemini Pro (split script into scenes)
    AI-->>WK: Ordered Scene[] JSON
    WK->>DB: Save scenes + JobStage(P4)=COMPLETED

    alt autoProceed == false (Review Storyboard First)
        WK->>DB: Update GenerationJob = AWAITING_STORYBOARD_APPROVAL
        U->>W: Refresh Status -> Edit scenes -> Click Generate Video
        W->>A: POST /api/projects/:id/storyboard/generate-media
        A->>Q: Enqueue Phase-B Media Job (P5..P11)
    else autoProceed == true
        WK->>Q: Chain Phase-B Media Job (P5..P11)
    end

    Q->>WK: Process P5 (Gemini Image) & P6 (ElevenLabs TTS + ffprobe)
    WK->>DB: Persist each MediaAsset, scene.actual_audio_duration_ms, UsageRecord, JobStage(P5,P6)
    WK->>WK: P8 Normalize Audio + P9 Remotion/FFmpeg Render + P10 ffprobe QC
    WK->>DB: Save RenderedVideo (qc_status='passed'), Job = COMPLETED
    WK->>EM: POST sendNotification (Video Ready)
    U->>W: Refresh Page -> Preview & Download MP4
```

### 12.2 Authentication & Email OTP Sequence

```mermaid
sequenceDiagram
    actor U as User
    participant A as apps/api
    participant DB as PostgreSQL
    participant EM as Email OTP Microservice

    U->>A: Register (email, password)
    A->>DB: Check unique email; insert user (is_verified=false)
    A->>EM: POST /api/send-otp { email }
    EM-->>U: Sends OTP Email ({ success, message, expiresIn })
    U->>A: Submit Email + OTP
    A->>EM: POST /api/verify-otp { email, otp }
    EM-->>A: { success: true, message }
    A->>DB: Update users.is_verified = true
    U->>A: Login (email, password)
    A->>DB: Verify password_hash & is_verified; insert user_sessions (token_hash)
    A-->>U: Set-Cookie: session=<token> (HttpOnly, SameSite=Lax)
```

---

## 13. Third-Party Integrations

| Integration | Purpose | Contract / Boundary | Failure & Cost Handling |
| :--- | :--- | :--- | :--- |
| **Google Gemini API** | `P2` prompt plan, `P3` script, `P4` storyboard, `S05` caption, `P5`/`S02` images | Wrapped in `GeminiTextAdapter` & `GeminiImageAdapter` (`@google/genai`); default text model `GEMINI_TEXT_MODEL=gemini-3.5-flash-lite` (`AD-11`). | Enforce `GEMINI_MODEL_PRICING` rates (output pricing includes thinking tokens); bounded retries on `429`/`5xx`; never leak API key. |
| **ElevenLabs REST API** | `P6` per-scene English voiceover (`OD07`, `AD-04`) | Wrapped in `ElevenLabsTTSAdapter`; outputs MP3 saved immediately to disk + DB. | Cache every completed scene MP3 in `job_stages` + `media_assets` so render retries **never** re-bill trial characters. |
| **Email OTP & Notification Microservice** | Registration OTP, Forgot/Reset Password OTP, Job complete/fail alerts | Wrapped in `EmailServiceClient` (`https://otp-microservise.vercel.app`): `GET /api/health`, `POST /api/send-otp` `{ email }`, `POST /api/verify-otp` `{ email, otp }`, `POST /api/send-email` `{ to, subject, html?, text? }` (+ dev-only `EMAIL_MOCK_MODE`). | Timeout & retry guard; auth failures return safe error; job email failures logged without failing completed video renders. |
| **Meta Instagram Platform *(Phase 10)*** | OAuth (`I01`–`I03`), Container/Publish (`I04`–`I05`), Token lifecycle (`I13`) | Isolated behind `InstagramPublishingAdapter`; uses `OD13` Cloudinary backend-signed HTTPS delivery + Meta Business Account. | `OUTCOME_UNCERTAIN` state (`Q08`) on timeout; manual download fallback always functional. |

---

## 14. AI Processing & Media Pipeline Architecture

### 14.1 Duration & Timeline Determinism (`P6` → `P9`)
1. **Per-Scene TTS Synthesis:** `P6` calls ElevenLabs separately for each `scene_id` (not one monolithic audio file).
2. **Exact Duration Probing:** `ffprobe` reads the exact millisecond length (`actual_audio_duration_ms`) of every scene MP3.
3. **Remotion Frame Calculation:** At `30 fps`, each scene's frame count is computed strictly from `actual_audio_duration_ms` plus transition overlap padding (`~0.3s`–`0.5s` breathing room), preventing clipped narration or visual-audio drift.
4. **Still-Image Motion (`V11`):** Remotion applies smooth CSS/transform pan and zoom (`scale` + `translate`) over `Gemini Image` stills with clean crossfade transitions (`V17`).
5. **Quality Gates (`P10` / `Q01`–`Q03`):**
   - `Q01`: `ffprobe` confirms valid MP4 container, `h264` (`yuv420p`) video stream, and `aac` audio stream.
   - `Q02`: Width, height, aspect ratio, and duration (`15s`–`90s` bounds + audio parity) match selected settings.
   - `Q03`: FFmpeg `volumedetect` verifies non-silent narration and no peak clipping.

### 14.2 `S02` Single-Image Post Composition (`AD-09`)
1. Gemini Image Generation creates the background at target aspect ratio (`1:1` 1080×1080 or `4:5` 1080×1350).
2. Remotion `renderStill` renders a parameterized React + Tailwind composition placing the AI background, contrast scrim/gradient, headline, and subtext cleanly, exporting a crisp PNG/JPEG to `./storage/`.
3. Re-editing headline/subtext re-runs `renderStill` locally in ~1–2 seconds **without** regenerating the AI background image.

---

## 15. Infrastructure and Deployment Architecture

### 15.1 Local Development Setup (`AD-06` — Phases 1–9)
- **PostgreSQL 18.3:** Uses existing local Windows installation (`psql` verified on host); dedicated `ai_creator_studio` database initialized via Raw SQL migrations.
- **Redis:** Run cleanly via root `docker-compose.yml` (`redis:7-alpine` with AOF persistence volume on `localhost:6379`).
- **Processes (`npm` scripts):**
  - `apps/web` → `localhost:3000` (with Next.js rewrite `/api/*` → `http://localhost:4000/api/*`)
  - `apps/api` → `localhost:4000`
  - `apps/worker` → BullMQ worker process
- **Prerequisite Before Phase 5/6:** Install `ffmpeg` / `ffprobe` locally (or via verified Windows package / `@ffmpeg-installer` fallback) and add to `PATH`.

### 15.2 Future Hosted Production Architecture (`Phase 10` / `OD13` / `OD19`)
- **Web + API:** Deployed independently (e.g., Vercel for `web`, Render/VPS/container for `api` & `worker` with sufficient RAM/CPU for headless Chromium + FFmpeg).
- **Storage Provider (`CloudinaryStorageProvider`):** Uses the official `cloudinary` Node SDK in `apps/api` and `apps/worker` (`STORAGE_DRIVER=local|cloudinary`, rejecting `local` when `NODE_ENV=production`) with server-side signed `type: "authenticated"` uploads, zero transforms (originals only; Remotion + FFmpeg render), Express proxy streaming/Range seeking, and `storage_cleanup_outbox` `invalidate: true` deletion.

---

## 16. Security Considerations

- **No Secrets in Client or Repo:** `GEMINI_API_KEY`, `ELEVENLABS_API_KEY`, `SESSION_SIGNING_SECRET`, `EMAIL_SERVICE_API_KEY`, and future Meta tokens stay strictly in backend `.env` (`.gitignore` blocks `.env*`; only `.env.example` placeholders are committed).
- **Production Guard on Email Mock Mode:** Startup config validation in `apps/api` and `apps/worker` **must throw and abort startup** if `NODE_ENV === 'production'` and `EMAIL_MOCK_MODE === 'true'`, guaranteeing mock OTP mode can never run in production.
- **Multi-User Workspace Isolation (`A06`):** Every tenant/user operates in an isolated workspace; every SQL read/write/stream/delete filters strictly by authenticated `user_id`.
- **Reliable DB + BullMQ Enqueueing:** Database state transitions (`GenerationJob` + `JobStage`) commit inside a PostgreSQL transaction **before** calling `queue.add(...)`. If BullMQ insertion fails after commit, the job row is explicitly marked `FAILED` (with safe error details) rather than leaving an orphaned uncommitted or stuck `PENDING` job.
- **Password & Session Hardening:** Adaptive hashing (`argon2id` / `bcrypt`), opaque 256-bit session tokens hashed in `user_sessions`, `HttpOnly` + `SameSite=Lax` + CSRF token validation, and immediate session invalidation on password reset or logout.
- **Private Local Storage & Ownership (`A06`):** `./storage/` is **never** served as Express static files. Every preview/download endpoint verifies session + `user_id` ownership and enforces strict path containment within `./storage/{userId}/`.
- **Safe Immediate Hard Deletion (`A05`):** Account deletion executes transactional DB cascade removal (`users` + owned resources + `user_sessions`) and safely removes only the resolved, path-contained `./storage/{userId}/` directory, logging any filesystem cleanup failure for deterministic reconciliation.
- **Safe Input/Upload Validation:** Strict Zod validation on all API inputs, preset allowlists for durations/aspect ratios/visual styles, and MIME/size verification on any user uploads.

---

## 17. Error Handling and Logging

- **Structured Logging:** JSON structured logs (correlation `requestId`, `jobId`, `stageCode`, `userId`) excluding passwords, raw tokens, OTPs, and API keys.
- **Stage Error Isolation (`V22`, `Q05`–`Q06`):**
  - `P5` image failure on 1 scene preserves other completed scene images; `P6` TTS failure preserves all `P5` images; `P9` render failure preserves all `P5` images and `P6` MP3s.
  - BullMQ configured with bounded exponential backoff for transient `429`/`5xx` API errors and immediate fail on invalid payloads.
- **Quota Accounting (`Q07`):** `usage_records.status` distinguishes `provider_error` (billed) from `internal_error` (not billed against user quota).
- **Safe HTTP Responses:** Standard error codes (`VALIDATION_ERROR`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `QUOTA_EXCEEDED`, `APPROVAL_REQUIRED`, `INTERNAL_ERROR`) with user-friendly messages and zero leaked stack traces.

---

## 18. Scalability and Performance Considerations

- **API Responsiveness:** Express never awaits Gemini, ElevenLabs, or Remotion inside HTTP handlers—all generation returns `202 Accepted` immediately.
- **Worker Concurrency Limits:** Configure low render concurrency on `worker` (e.g., `1–2` concurrent Remotion/FFmpeg jobs) so local CPU/RAM isn't exhausted by multiple headless Chromium instances, while allowing higher concurrency on lightweight LLM/Image API calls.
- **Raw SQL Indexing:** Composite indexes on `(user_id, updated_at DESC)`, `(job_id, stage_code)`, and `(user_id, created_at DESC)` keep Dashboard, History, and Quota checks sub-10ms.
- **Caching Strategy:** Avoid unnecessary Redis data caching in MVP; use Redis exclusively for BullMQ job state/queues, while generated media assets and `job_stages` JSONB act as durable artifact caches.

---

## 19. Risks, Constraints, and Future Improvements

| Risk / Constraint | Impact | Architectural Mitigation |
| :--- | :--- | :--- |
| **ElevenLabs Free Trial Quota (~10k chars/mo)** | Exhausted quickly if full scripts are re-synthesized repeatedly | Per-scene TTS caching (`job_stages` + `media_assets`), configurable dev scene/duration caps (`OD17`), and `TTSAdapter` ready to swap to commercial/local TTS. |
| **ElevenLabs Free-Tier Non-Commercial Terms** | Cannot ship public commercial SaaS on free tier | Marked strictly for local dev/testing; upgrade ElevenLabs plan or swap adapter before commercial launch. |
| **FFmpeg Missing on Host PATH** | Blocks `P6` duration probing and `P9`/`P10` rendering | Check/install FFmpeg before Phase 5 (documented as prerequisite). |
| **Remotion License & Memory Footprint** | Commercial SaaS requires license check (`OD09`); Chromium needs RAM | Monitor license eligibility; cap worker render concurrency (`1–2`). |
| **Email OTP Microservice Availability** | Auth testing blocked if microservice isn't running locally yet | Wrap in `EmailServiceClient` with an explicit `EMAIL_MOCK_MODE=true` dev option for Phase 2 testing until live service URL is plugged in. |
| **Future P1/P2 Extensions** | Background music (`V14`), Subtitles (`V16`), Carousel (`S03`), `BrandKit` (`OD18`), Meta (`Phase 10`) | Pipeline stage numbering (`P7` slot reserved), `media_assets.asset_type` enum extensibility, and `PublishingAdapter` boundary keep future phases additive without refactoring core tables. |

---

## Stakeholder Approval Status

All four proposed defaults (`AD-08`–`AD-11`) and the five pre-implementation clarifications (multi-user isolated workspaces, production guard against `EMAIL_MOCK_MODE`, zero committed secrets, reliable post-commit BullMQ enqueueing, and safe transactional + path-contained account deletion cleanup) were **officially approved on 16 December 2026**, authorizing **Phase 1: Monorepo Scaffolding & Local Infrastructure Foundation**.
