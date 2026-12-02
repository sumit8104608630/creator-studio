# AI Creator Studio — Product Requirements Document (PRD)

**Version:** 1.1 (Consolidated Discussion & Decision Baseline)  
**Date:** 2 December 2026  
**Status:** Draft for Final PRD Sign-Off (Pre-System Design Architecture)  
**Supersedes / Consolidates:** `Initial Project Documentation v0.1`, `Documentation Review v0.1`, `PRD Draft v1.0`, and stakeholder decisions confirmed on 1–2 December 2026.

---

## Decision Discipline & Legend

Every specification in this PRD is explicitly tagged so nothing is silently invented or assumed:

- **`CONFIRMED`** — Explicitly established in `PRD Draft v1.0` or approved by the stakeholder during review.
- **`PROPOSED`** — Architectural or traceability recommendation awaiting explicit stakeholder sign-off.
- **`PENDING`** — Open decision that must be confirmed before locking System Design Architecture, SQL schemas, or implementation.

**Priority Definitions (`CONFIRMED`):**
- **`P0`** — Essential for first usable release (MVP).
- **`P1`** — Next increment; must **not** block MVP unless an explicit foundation dependency is noted (e.g., `V22` backend stage persistence).
- **`P2`** — Later enhancement / deferred.

---

## 1. Product Overview & Vision

### 1.1 Product Vision (`CONFIRMED`)
**AI Creator Studio** is an AI-assisted content creation and social publishing workspace. A user provides a simple topic, title, context, and creative preferences; the platform transforms that input into a structured creative plan, an editable narration script, an ordered storyboard, scene visuals, AI voiceover narration, licensed background music, synchronized subtitles, and a quality-validated MP4 video—alongside composed Instagram image posts, Reels, captions, and hashtags.

Users manage projects, drafts, and reusable assets in one unified workspace, export/download everything locally, and—in the final integration phase—connect an eligible Instagram Professional account to publish approved media via official Meta APIs.

### 1.2 Problem Statement (`CONFIRMED`)
Creators, educators, small businesses, and social media managers currently rely on disconnected tools for ideation, scriptwriting, image generation, TTS narration, subtitle timing, video editing, post design, and publishing. This fragmented workflow is slow, inconsistent, and error-prone. Furthermore, commercial AI video-generation APIs are often expensive, rate-limited, or unreliable under free tiers.

### 1.3 Core Product Principles (`CONFIRMED`)
1. **Human Approval Before Costly & Public Actions:** Users must explicitly approve the generated script (`V07`) before costly media generation begins, and explicitly approve posts (`I08`) before publishing.
2. **Fallback-First Video Reliability:** Guarantee a complete, high-quality video workflow using **still images animated with pan/zoom motion effects, narration, licensed music, and subtitles**. AI-generated moving clips (`V10`) remain an optional `P1` path, never a dependency.
3. **Stage-Level Reliability (`V22`):** Persist inputs, outputs, status, attempts, timestamps, and errors at every pipeline stage (`P1`–`P11`) so failed stages never destroy upstream assets.
4. **Platform-Neutral Content Engine:** Content creation (`M3`, `M4`) must be completely decoupled from platform publishing (`M5`). All generated assets remain downloadable and reusable even without any connected social account.
5. **Modular AI Provider Adapters:** Isolate LLM, image, TTS, STT, and future video providers behind normalized adapters so no vendor logic leaks into orchestration.
6. **Cost-Conscious & Free-Build Friendly:** Enforce configurable duration, scene, generation, and regeneration limits with transparent per-user usage tracking.

---

## 2. Target User & Workspace Model (`CONFIRMED`)

- **Target Personas:** Individual content creators, small business owners, and solo social media managers.
- **Workspace Model (`CONFIRMED`):** **Single-user workflow workspace with NO user roles and NO admin dashboard / admin usage UI.**
- **Settings Scope (`CONFIRMED`):** Account settings in MVP cover **only Connected Instagram management (`I01`–`I03`, final phase) and Account Deletion (`A05`)**.

---

## 3. Release Sequencing & Scope Boundaries

### 3.1 Two-Stage Build Strategy (`CONFIRMED`)
Per stakeholder direction, MVP delivery follows a strict **core-first, Meta-last** sequence:

1. **Core Standalone Application (Build Phases 1–9 — `P0` Priority):**
   - Authentication with **Email OTP verification** (`A01` via user-provided microservice), Login (`A02`), Sessions (`A03`), Account Deletion (`A05`), Ownership (`A06`).
   - Dashboard (`D01`), Project Management & Drafts (`D02`), Media Library (`D03`), Project History (`D04`).
   - Full 11-stage AI Video Studio pipeline (`V01`–`V09`, `V11`–`V12`, `V14`, `V16`–`V19`, `V21`, `V22` backend persistence) supporting **15s–90s English videos** with dual-path Script Approval (**Auto-Generate Immediately** vs. **Review/Edit Storyboard First**).
   - Social Studio (`S01`–`S02`, `S04`–`S05`, manual `S06`, `S08`–`S10`) producing **proper composed Instagram image posts** (AI background + structured text & headline overlay + caption) and **9:16 Reels**, with **Download + Copy-Caption Export** fully functional.
   - Reliability, stage recovery, usage caps, and cost tracking.
2. **Meta / Instagram Integration & Automations (Final Build Phase — Phase 10):**
   - Executed **after** the entire core application is built and the stakeholder creates a Meta Business Account.
   - Official Meta OAuth connection (`I01`–`I03`, `I13`), explicit publish approval (`I08`), image & Reel publishing (`I04`–`I05`), publishing status/history (`I10`–`I11`), `outcome-uncertain` duplicate protection, and optional scheduling/automations (`I09` / `OD16`).

### 3.2 Deferred (`P1` / `P2`) & Explicitly Out of Scope (`CONFIRMED`)
- **`P1` (Next Increment):** AI moving video clips (`V10`), voice customization (`V13`), single-scene regeneration UI (`V20`), stage retry/resume UI (`V22` UI), carousel generation & publishing (`S03`, `I06`), AI hashtag suggestions (`S06` AI), CTA suggestions (`S07`), one-brief multi-format package (`S11`), scheduled publishing (`I09`), safe idempotent publish retry UI (`I12`), Media Library search/filter (`D03` filter).
- **`P2` (Future):** Scene sound effects (`V15`), advanced content repurposing (`S12`).
- **Out of Scope:** Multi-user teams/roles, admin UI, YouTube/Facebook publishing (future adapters), template marketplace, user-uploaded executable Remotion code, non-English languages in MVP, unlimited free AI generation.

---

## 4. Functional Requirements

> Preserves canonical IDs from `PRD Draft v1.0`. Includes `PROPOSED` formalization of `Q01`–`Q08` and `S12` to restore traceability with `PRD Draft v1.0` Section 20.

### 4.1 Account & Security (`A01`–`A06`)

| ID | Priority | Status | Requirement | Acceptance Criteria |
| :--- | :---: | :---: | :--- | :--- |
| **`A01`** | P0 | `CONFIRMED` | Registration & Email OTP verification | User registers with valid details; duplicate email is rejected; verification via **Email OTP microservice** is enforced before protected workspace access. |
| **`A02`** | P0 | `CONFIRMED` | Login | Valid verified credentials create a session; invalid credentials return a safe generic error. |
| **`A03`** | P0 | `CONFIRMED` | Session management | All protected API routes & pages require valid auth; logout invalidates session; expiry redirects cleanly. |
| **`A04`** | — | `CONFIRMED` (Scoped Out) | General profile/admin settings | No general profile or admin settings in MVP; Settings is scoped strictly to Connected Instagram (`I01`–`I03`) and Account Deletion (`A05`). |
| **`A05`** | P0 | `CONFIRMED` | Account deletion | User can request deletion; projects, assets, sessions, and any connected credentials follow documented deletion/retention rules (`OD20` `PENDING`). |
| **`A06`** | P0 | `CONFIRMED` | Ownership & access | Every project, script, scene, job, asset, rendered video, social post, and publish action verifies `resource.userId === currentUser.id`. |

### 4.2 Dashboard & Workspace (`D01`–`D04`)

| ID | Priority | Status | Requirement | Acceptance Criteria |
| :--- | :---: | :---: | :--- | :--- |
| **`D01`** | P0 | `CONFIRMED` | Dashboard | Displays Create Project entry point, recent projects, recent activity, connected IG status (once enabled), and user usage summary. |
| **`D02`** | P0 | `CONFIRMED` | Project management & drafts | User can create, open, rename, save drafts, and delete owned projects; project groups brief, scripts, storyboard, assets, videos, and social posts. |
| **`D03`** | P0 | `CONFIRMED` | Media library | Generated and uploaded assets are organized, linked to projects/scenes, previewable, downloadable, and reusable across Social Studio. *(Search/filter is `P1`.)* |
| **`D04`** | P0 | `CONFIRMED` | Project history | Shows project dates, generation job statuses, outputs, and stage failures. |

### 4.3 AI Video Studio (`V01`–`V22`)

| ID | Priority | Status | Requirement | Acceptance Criteria |
| :--- | :---: | :---: | :--- | :--- |
| **`V01`–`V04`** | P0 | `CONFIRMED` | Brief & video settings | User inputs title (`V01`), topic (`V02`), context (`V03`), and settings (`V04`): duration preset (**15s / 30s / 60s / 90s**, min 15s, max 90s), language (**English only**), aspect ratio (`9:16`, `1:1`, `16:9`), and visual style. |
| **`V05`** | P0 | `CONFIRMED` | Prompt enhancement | **Gemini Pro** (`OD04`) converts brief into structured creative plan (audience, objective, tone, narrative arc, visual direction). |
| **`V06`** | P0 | `CONFIRMED` | Script generation | **Gemini Pro** creates an editable English narration script (introduction, body, conclusion) calibrated to target duration preset. |
| **`V07`** | P0 | `CONFIRMED` | Script review, editing & dual-path approval | User can edit or regenerate script (within limits). Media generation is blocked until explicit approval. On approval, user selects **either** *(a) Auto-Generate Video Immediately* (`P4`→`P10`) **or** *(b) Generate Storyboard & Review/Edit Before Media Generation*. |
| **`V08`** | P0 | `CONFIRMED` | Storyboard | Approved script is split into ordered `Scene` rows (`order`, `narration`, `visualPrompt`, `estimatedDuration`, `cameraDirection`, `transition`). Editable before media gen if path *(b)* was chosen. |
| **`V09`** | P0 | `CONFIRMED` | Scene visuals | **Gemini Image Generation** (`OD05`) generates scene-specific stills matching target aspect ratio and associates `MediaAsset`s with scenes. |
| **`V10`** | P1 | `CONFIRMED` | AI moving clips | Optional video adapter path (`OD06`); unavailability/failure must never block the still-image baseline. |
| **`V11`** | P0 | `CONFIRMED` | Image animation | Still scene images are animated via deterministic pan, zoom, motion, and scene transitions. |
| **`V12`** | P0 | `CONFIRMED` | Voiceover | TTS (`OD07` `PENDING`) generates English narration audio and system measures **exact actual audio duration** (`ffprobe`). |
| **`V13`** | P1 | `CONFIRMED` | Voice customization | Expose voice, speed, tone, accent options only where supported by active TTS provider. |
| **`V14`** | P0 | `CONFIRMED` | Background music | Mix licensed/royalty-free background music beneath narration (audio ducking + boundary fades). |
| **`V15`** | P2 | `CONFIRMED` | Sound effects | Optional scene-level sound effects. |
| **`V16`** | P0 | `CONFIRMED` | Subtitles | Create timed SRT/VTT captions aligned to actual spoken audio (`OD08` `PENDING`); render burned-in/styled subtitles inside readable safe areas. |
| **`V17`** | P0 | `CONFIRMED` | Video composition | **Remotion + FFmpeg** (`OD09` license check) compose animated scenes, transitions, measured durations, mixed audio, and subtitles into an MP4. |
| **`V18`–`V19`** | P0 | `CONFIRMED` | Preview & download | User can preview (`V18`) and download (`V19`) only MP4s that pass all Quality Gates (`P10`). |
| **`V20`** | P1 | `CONFIRMED` | Scene regeneration | Regenerate a single scene's visual/audio without discarding unaffected scenes. |
| **`V21`** | P0 | `CONFIRMED` | Generation history | Retain provider, model, timestamps, status, output refs, and processing metadata per job. |
| **`V22`** | P0 (Backend) / P1 (UI) | `CONFIRMED` | Stage persistence & retry/resume | Persist inputs, outputs, status, attempts, timestamps, and errors for each stage `P1`–`P11` (`P0`); retry/resume UI is `P1`. |

### 4.4 Social Studio (`S01`–`S12`)

| ID | Priority | Status | Requirement | Acceptance Criteria |
| :--- | :---: | :---: | :--- | :--- |
| **`S01`** | P0 | `CONFIRMED` | Social content brief | User specifies topic, audience, objective, brand context (`OD18` pending), and target format (Image Post or Reel). |
| **`S02`** | P0 | `CONFIRMED` | Single image post (Overlay composition) | Generates a **proper Instagram post** composed of a **Gemini AI background + structured text & headline overlay**, editable before export/preview/download. |
| **`S03`** | P1 | `CONFIRMED` | Carousel | Generate multiple related carousel slides. |
| **`S04`** | P0 | `CONFIRMED` | Reel creation | Create a vertical 9:16 Reel reusing the shared AI Video Studio pipeline (`V01`–`V19`). |
| **`S05`** | P0 | `CONFIRMED` | Caption generation | **Gemini Pro** generates editable social caption copy. |
| **`S06`** | P0 (Manual) / P1 (AI) | `CONFIRMED` | Hashtags | Manual hashtag entry/editing is `P0`; AI hashtag suggestions are `P1`. |
| **`S07`** | P1 | `CONFIRMED` | CTA suggestions | AI call-to-action suggestions. |
| **`S08`–`S10`** | P0 | `CONFIRMED` | Edit, preview, download | User can edit text/overlays/media (`S08`), preview final post/Reel (`S09`), and download media + copy caption (`S10`). |
| **`S11`** | P1 | `CONFIRMED` | One-brief package | One brief produces a coordinated Reel + post/carousel + caption package. |
| **`S12`** | P2 | `PROPOSED` (Restored) | Content repurposing | Convert existing video/script into other social formats beyond initial shared workflow. |

### 4.5 Instagram Integration (`I01`–`I13` — Final Build Phase 10)

| ID | Priority | Status | Requirement | Acceptance Criteria |
| :--- | :---: | :---: | :--- | :--- |
| **`I01`–`I03`** | P0 (Final Phase) | `CONFIRMED` | Connect, view, disconnect | Official Meta OAuth for eligible Professional (Business/Creator) accounts (`OD14`); display status; disconnect & revoke tokens. Never ask for passwords. |
| **`I04`** | P0 (Final Phase) | `CONFIRMED` | Publish image post | Publish approved single-image post via Meta container + publish endpoints using fetchable HTTPS media URL (`OD13`). |
| **`I05`** | P0 (Final Phase) | `CONFIRMED` | Publish Reel | Publish approved 9:16 MP4 Reel via Meta container + publish endpoints. |
| **`I06`** | P1 | `CONFIRMED` | Publish carousel | Publish multi-item carousel after validation. |
| **`I07`** | P0 (Final Phase) | `CONFIRMED` | Caption & hashtags | Review/edit final caption and hashtags before publishing. |
| **`I08`** | P0 (Final Phase) | `CONFIRMED` | Explicit approval | Publishing requires explicit user confirmation immediately prior to Meta API execution. |
| **`I09`** | P1 (Final Phase) | `CONFIRMED` | Scheduled publishing | Future timezone-aware scheduled background publishing (`OD16`). |
| **`I10`–`I11`** | P0 (Final Phase) | `CONFIRMED` | Status & history | Persist status (`queued`, `processing`, `published`, `failed`, `outcome-uncertain`), platform IDs, permalink, and attempts. |
| **`I12`** | P1 (Final Phase) | `CONFIRMED` | Safe retry | Idempotency keys and Meta reconciliation before retrying `outcome-uncertain` posts. |
| **`I13`** | P0 (Final Phase) | `CONFIRMED` | Token lifecycle | Handle expiry, reauthorization prompts, and revoked permissions safely. |

### 4.6 Quality, Reliability & Cost Foundation (`Q01`–`Q08` — `PROPOSED` IDs for `PRD Draft v1.0` Sections 12, 13, 15.1)

| ID | Priority | Status | Requirement | Acceptance Criteria |
| :--- | :---: | :---: | :--- | :--- |
| **`Q01`** | P0 | `PROPOSED` | Playability & container gate | Final MP4 opens cleanly with valid H.264 video & AAC audio streams (`ffprobe`). |
| **`Q02`** | P0 | `PROPOSED` | Dimension & duration gate | Output resolution, aspect ratio, and duration match selected preset (`15s`–`90s`) within tolerance. |
| **`Q03`** | P0 | `PROPOSED` | Audio integrity & ducking gate | Audio stream exists, is non-silent, is not clipped, and background music does not overpower narration. |
| **`Q04`** | P0 | `PROPOSED` | Subtitle sync & safe-area gate | Subtitles match actual speech timings, do not overlap/overflow, and fit within Reel safe margins. |
| **`Q05`** | P0 | `PROPOSED` | Upstream asset preservation | Failed `P6`/`P8`/`P9` stages preserve all completed upstream `MediaAsset`s and `Scene`s. |
| **`Q06`** | P0 | `PROPOSED` | Bounded retry & recovery | Retries are bounded and stage-specific; interrupted BullMQ jobs resume safely from `JobStage`. |
| **`Q07`** | P0 | `PROPOSED` | Usage caps & cost telemetry | Enforce configurable per-user/project caps (`OD17`), track provider/model/units/cost in `UsageRecord`, and separate provider-billed failures from internal errors. |
| **`Q08`** | P0 | `PROPOSED` | Publish uncertainty guard | Lost/timed-out Meta publish responses transition to `OUTCOME_UNCERTAIN` to prevent duplicate posts. |

---

## 5. End-to-End Product Flow & 11-Stage Pipeline

### 5.1 Master User & System Flow

```text
[Auth: Register + Email OTP (A01) -> Login (A02) -> Session (A03)]
                                │
                                ▼
             [Dashboard (D01) / Projects (D02)]
                                │
          ┌─────────────────────┴─────────────────────┐
          ▼                                           ▼
[AI Video Studio (15s-90s, EN)]            [Social Studio (Image Post / Reel)]
  1. Brief & Settings (P1 / V01-V04)         ├─ Reel (S04) -> Reuses Video Pipeline
  2. Prompt Plan (P2 / Gemini Pro)           └─ Image Post (S02):
  3. Script Gen (P3 / Gemini Pro)                 Brief (S01) -> Gemini BG (OD05)
  4. [HUMAN GATE: Script Approval (V07)]          + Headline/Text Overlay Composition
     ├─ Choice A: Auto-Generate Video ──┐         + Gemini Caption (S05) + Manual Tags
     └─ Choice B: Edit Storyboard First │         -> Edit, Preview, Download (S08-S10)
          │                             │
          ▼                             │
  5. Storyboard (P4 / V08)              │
     └─ [Pause: AWAITING_STORYBOARD_APPROVAL if Choice B]
          │                             │
          ▼◄────────────────────────────┘
  6. Parallel Media Generation (Node.js BullMQ Worker):
     ├─ P5 Scene Visuals (V09 / Gemini Image Gen -> stills)
     └─ P6 Voiceover (V12 / Per-scene TTS -> measure actual duration)
          │
          ▼
  7. P7 Subtitle Timing (V16 / Alignment -> SRT/VTT)
     & P8 Audio Prep (V14 / Normalize + Duck Licensed Music)
          │
          ▼
  8. P9 Composition (V11 Motion + V17 Remotion/FFmpeg -> MP4)
          │
          ▼
  9. P10 Quality Checks (Q01-Q04 / ffprobe + audio + safe-area validation)
          │
          ▼
 10. P11 Delivery -> Preview & Download MP4 (V18-V19) + Media Library (D03)
          │
          ▼ (Phase 10 — After Core App Complete & Meta Business Account Created)
[Instagram Publishing & Automations (I01-I13)]
  Connect Meta OAuth -> Compose & Explicit Approval (I08) -> Fetchable HTTPS URL
  -> Container Create -> Poll -> Publish -> Status/Permalink Log (I10-I11)
  (Manual Download & Copy-Caption always available as fallback)
```

### 5.2 Job State Machine (`CONFIRMED` + `PROPOSED` Approval States)
`PENDING` → `VALIDATING` → `PROMPTING` → `AWAITING_SCRIPT_APPROVAL` *(gate)* → `STORYBOARDING` → *(optional `AWAITING_STORYBOARD_APPROVAL`)* → `GENERATING_VISUALS` / `GENERATING_AUDIO` → `RENDERING` → `QUALITY_CHECK` → `COMPLETED` | `FAILED` | `CANCELLED`.

---

## 6. High-Level Technical & Data Direction (Pre-System-Design)

> Detailed architecture, database ERDs, and API contracts will be finalized in the **System Design Architecture** step after PRD approval.

- **Frontend (`PROPOSED` PRD stack):** Next.js + TypeScript + Tailwind CSS + shadcn/ui + Redux Toolkit.
- **Application API (`PROPOSED` PRD stack):** Node.js + Express + TypeScript.
- **Async Worker (`CONFIRMED` — `OD10`):** **Node.js + BullMQ + Redis** primary worker; Python **FastAPI** added selectively only if a specific task requires Python.
- **Database & Data Access (`CONFIRMED` — `OD11`):** **PostgreSQL** accessed via **Raw SQL** (`pg` parameterized queries + explicit SQL migrations; no Prisma/Drizzle).
- **AI Providers:** **Gemini API (Pro)** for LLM (`OD04`); **Gemini Image Generation** (`OD05`); TTS (`OD07` `PENDING`) and STT/Alignment (`OD08` `PENDING`).
- **Rendering:** Remotion + FFmpeg (`OD09` license boundaries monitored for free/individual build vs. future commercial launch).
- **Auth Verification (`CONFIRMED`):** **Email OTP** via user-provided microservice.
- **Storage:** Local filesystem for early dev (`P0` standalone core); private object storage with short-lived signed HTTPS URLs (`OD13` `PENDING`) required before Phase 10 Meta direct publishing.
- **Core Entities:** `User`, `UserSession`, `Project`, `GenerationJob`, `JobStage`, `Script`, `Scene`, `MediaAsset`, `RenderedVideo`, `SocialPost`, `SocialAccount`, `OAuthCredential`, `PublishingLog`, `ScheduledPost` (`P1`), `Notification`, `UsageRecord`, and `BrandKit` (`OD18` `PENDING`).

---

## 7. Security, Cost Controls & Quality Assurance Summary (`CONFIRMED`)

- **Security:** Adaptive password hashing; Email OTP verification; server-side secrets only; encrypted OAuth credentials (`I01`/`I13`); strict per-resource ownership (`A06`); no unauthenticated guessable media URLs; explicit human approvals (`V07`, `I08`).
- **Cost & Usage Controls:** Configurable caps (`OD17` `PENDING` numbers) on duration (`15s`–`90s`), scene count, image count, regenerations, and storage; warn before costly regenerations; log provider/model/units/cost in `UsageRecord` distinguishing provider-billed failures from internal failures.
- **Free-Tier Commercial Policy:** Never use non-commercial free tiers (such as ElevenLabs free tier) as commercial customer defaults without verifying terms; check Remotion license eligibility before SaaS commercialization.

---

## 8. Phased Implementation Plan (Summary)

1. **Phases 1–9 (Core Standalone Application — Build First):**
   1. Project Foundation (Repo, Express/Next skeletons, PostgreSQL + Raw SQL migrations, storage abstraction)
   2. Authentication & Workspace (`A01` Email OTP microservice, `A02`–`A03`, `A05`–`A06`, `D01`–`D04`)
   3. AI Engine Foundation (BullMQ/Redis, `JobStage` persistence, `Gemini Pro` LLM & `Gemini Image` adapters, `UsageRecord`)
   4. Script & Storyboard (`P1`–`P4`, `V07` Dual-Path Approval Gate, Storyboard Editor)
   5. Media Generation (`P5`–`P8`: Gemini scene stills, per-scene TTS + duration probing, aligned SRT/VTT, licensed music mixing)
   6. Video Rendering (`P9`–`P11`: Remotion/FFmpeg composition, `Q01`–`Q04` quality gates, Preview & Download)
   7. Social Studio (`S01`–`S02` AI background + headline/text overlay composer, `S04` 9:16 Reel, `S05` caption, manual hashtags, export)
   8. Reliability & Cost Hardening (Usage caps, recovery, `A05` deletion cleanup)
   9. Core E2E Testing & Readiness (100% download-first core app complete)
2. **Phase 10 (Final Phase — After Meta Business Account Creation):**
   - Meta OAuth (`I01`–`I03`, `I13`), private object storage fetchable HTTPS URLs (`OD13`), explicit publish approval & Image/Reel publishing (`I04`–`I05`, `I07`–`I08`, `I10`–`I11`), `outcome-uncertain` protection, and scheduled publishing/automations (`I09`).

---

## 9. Remaining Open Questions Before System Design Architecture (`PENDING`)

Only the following items remain `PENDING` prior to locking the System Design Architecture and SQL schemas:

1. **TTS (`OD07`) & Subtitle Timing (`OD08`):** Which TTS engine (e.g., Gemini TTS/audio vs. local/free dev TTS like Edge-TTS/Piper vs. commercial TTS) and subtitle timing method (Whisper/Groq vs. TTS/Gemini alignment) should we standardize on?
2. **`BrandKit` (`OD18`):** Include Brand Kit (logo, brand colors, fonts, tone—which directly feeds `S02` overlays) in MVP or defer to `P1`?
3. **Carousel Scope (`OD01`):** Confirm Carousel (`S03` / `I06`) remains deferred to `P1` (MVP = Single Image Post + Reel only).
4. **Account Deletion (`A05` / `OD20`):** Immediate hard delete of projects/media/sessions, or soft-delete retention window?
5. **Email OTP Microservice Contract:** What endpoint path, request payload, response format, and verification flow (microservice generates/verifies OTP vs. main backend generates OTP and microservice only sends email) will your Email OTP microservice use?
6. **Traceability Formalization (`GAP-01`, `GAP-02`):** Confirm keeping the proposed `Q01`–`Q08` IDs and `S12` (`P2`) in this PRD as the canonical baseline.
