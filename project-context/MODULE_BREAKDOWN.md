# AI Creator Studio — Module Breakdown

> **Source of Truth:** PRD Draft v1.0, aligned to the 9 organizational module categories.  
> Every module records its PRD scope, responsibilities, priority split (`P0` vs. `P1`/`P2`), and boundaries.

---

## Module 1: Authentication and User Management
- **PRD Basis:** Section 5.1 (`A01`–`A03`, `A05`–`A06`), Section 14.
- **Responsibilities:**
  - User registration and email verification enforcement (`A01` — P0).
  - Credential login with safe error responses (`A02` — P0).
  - Session creation, route protection middleware, logout, and expiration (`A03` — P0).
  - User-requested account deletion, OAuth credential revocation, and data/media retention execution (`A05` — P0; exact rules `OD20` `PENDING`).
  - Per-resource ownership authorization checks (`A06` — P0).
- **Gaps / Deferred:** `A04` (Account settings / user profile) is missing from PRD Section 5.1 (`PENDING` clarification). Multi-user team roles are explicitly out of scope (`PRD-DEFINED`).

---

## Module 2: Dashboard and Workspace
- **PRD Basis:** Section 4.1, Section 5.2 (`D01`–`D04`), Section 7, Section 12.
- **Responsibilities:**
  - Dashboard home displaying create-project CTA, recent projects, recent activity, connected account status, and usage summary (`D01` — P0).
  - Project lifecycle CRUD: create, open, rename, save drafts, delete (`D02` — P0).
  - Media Library organizing generated and uploaded assets (`MediaAsset`, `RenderedVideo`) linked to projects and scenes (`D03` — P0; search/filter flagged as potential P1).
  - Project History showing dates, generation job statuses, outputs, and failures (`D04` — P0).
- **Boundaries:** Acts as the shared neutral workspace decoupled from social platform specifics.

---

## Module 3: AI Video Studio
- **PRD Basis:** Section 5.3 (`V01`–`V22`), Section 6.2, Section 6.5 (`P1`–`P11`).
- **Responsibilities:**
  - Brief & settings intake (`V01`–`V04` — P0): title, topic, context, configurable duration preset, language, aspect ratio, visual style.
  - Prompt enhancement (`V05` — P0) → Editable script generation (`V06` — P0).
  - Mandatory Script Review & Approval gate (`V07` — P0) blocking downstream media generation until approved.
  - Storyboard generation (`V08` — P0): ordered `Scene` breakdown with narration, visual prompts, estimated timings.
  - Scene visual orchestration (`V09` — P0 stills; `V10` — P1 optional AI moving clips).
  - Audio & subtitle coordination: TTS voiceover + duration measurement (`V12` — P0; `V13` voice options — P1), licensed background music (`V14` — P0; `V15` SFX — P2), timed subtitles (`V16` — P0).
  - Composition trigger (`V17` — P0), Preview & Download (`V18`–`V19` — P0), Generation History (`V21` — P0).
  - Scene-level regeneration UI (`V20` — P1) and stage persistence (`V22` — P0 foundation / P1 retry UI).

---

## Module 4: Social Studio
- **PRD Basis:** Section 5.4 (`S01`–`S12`), Section 4.2, Section 20.1.
- **Responsibilities:**
  - Social brief intake (`S01` — P0): topic, audience, objective, brand context (`OD18` BrandKit pending), target format.
  - Single Instagram image post creation (`S02` — P0).
  - Reel creation reusing Module 3 video pipeline with vertical settings (`S04` — P0).
  - Editable caption generation (`S05` — P0) and manual hashtag editing (`S06` manual in P0).
  - Content editing, preview, and download (`S08`–`S10` — P0).
- **Deferred (`P1`/`P2`):** Carousel generation (`S03` — P1), AI hashtag suggestions (`S06` — P1), CTA suggestions (`S07` — P1), one-brief multi-format package (`S11` — P1), content repurposing (`S12` — P2/deferred).

---

## Module 5: Instagram Integration
- **PRD Basis:** Section 5.5 (`I01`–`I13`), Sections 6.3–6.4, Section 14.
- **Responsibilities:**
  - Official Meta OAuth connection, account identity/status display, and disconnect (`I01`–`I03` — P0). No password collection or scraping.
  - Encrypted token lifecycle management: expiry, reauthorization, revoked permissions (`I13` — P0).
  - Publish single image post (`I04` — P0) and Reel (`I05` — P0) via Meta container + publish endpoints (`OD14`, `OD15`).
  - Caption/hashtag review (`I07` — P0) and explicit pre-publish approval (`I08` — P0).
  - Publishing status (`queued`, `processing`, `published`, `failed`, `outcome-uncertain`) and history (`I10`–`I11` — P0).
  - Always preserve manual download + copy-caption fallback.
- **Deferred (`P1`):** Carousel publishing (`I06`), timezone-aware scheduled publishing (`I09` / `OD16`), safe idempotent retry/reconciliation UI (`I12`).

---

## Module 6: AI Generation Engine
- **PRD Basis:** Section 8 (`Provider layer`), Section 10, Section 10.1.
- **Responsibilities:**
  - Provider Adapter abstraction isolating vendor-specific APIs from domain models and orchestration.
  - Five normalized adapter contracts:
    1. **LLM Adapter:** Brief planning, script generation, storyboard splitting, captions (`OD04` pending).
    2. **Image Adapter:** Scene visuals and social image posts (`OD05` pending).
    3. **Video Adapter:** Optional moving clips (`V10` — P1, `OD06` pending).
    4. **TTS Adapter:** Narration speech synthesis with commercial license (`OD07` pending).
    5. **STT / Alignment Adapter:** Subtitle timestamp alignment (`OD08` pending).
  - Normalized output: job status, result payload, structured error taxonomy, capability metadata, and token/unit/cost telemetry for `UsageRecord`.

---

## Module 7: Media Processing Engine
- **PRD Basis:** Sections 6.5 (`P7`–`P10`), 8 (`Rendering`, `AI/media worker`), 10, 15.1.
- **Responsibilities:**
  - Scene composition via **Remotion + FFmpeg** (`OD09` Remotion license check pending; `OD10` Python worker timing pending).
  - Deterministic still-image animation: pan, zoom, motion, and scene transitions (`V11`).
  - Audio duration measurement (`V12`), EBU/loudness normalization, narration/music mixing & ducking (`V14`), boundary fades.
  - Subtitle alignment formatting (SRT/VTT) and safe-area subtitle rendering (`V16`).
  - Final MP4 encoding (`H.264` / `AAC` / target aspect ratios) and automated quality validation (`Section 15.1`: playability, dimensions, duration match, non-clipped audio, subtitle fit, platform constraints).

---

## Module 8: Job Management and Reliability
- **PRD Basis:** Sections 5.3 (`V22`), 7.3, 8 (`Queue/cache`), 11, 13.
- **Responsibilities:**
  - Asynchronous job orchestration via Redis + BullMQ (`OD12` pending hosting; Section 8.2 notes local POC option before introducing Redis/BullMQ).
  - Persistent `GenerationJob` and `JobStage` state tracking (`P1`–`P11`): inputs, outputs, status, attempt count, timestamps, errors (`V22` P0 foundation).
  - Bounded, stage-specific automatic retries and preservation of completed upstream assets on downstream failure (Section 13).
  - Distinguishing definitive failures from `outcome-uncertain` external calls (e.g., Meta publish timeout).
  - Emitting user-facing status updates and `Notification` records.

---

## Module 9: Usage and Cost Management
- **PRD Basis:** Sections 9 (`UsageRecord`), 12, 16, 19 (`OD17`).
- **Responsibilities:**
  - Enforce configurable generation caps per user, project, and plan: max duration, scenes, images, optional video clips, and regeneration limits (`OD17` pending exact numbers).
  - Warn users before costly regeneration actions.
  - Record granular `UsageRecord` telemetry per provider call (provider, model, input/output units, credits, estimated cost, duration, outcome).
  - Separate provider-billed failures from internal system failures in quota accounting.
  - Enforce storage quotas and retention/cleanup policies (`OD20`).
  - Surface usage summary on Dashboard (`D01`) and admin usage/threshold alerts (`PENDING` admin scope).
