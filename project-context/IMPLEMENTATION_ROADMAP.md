# AI Creator Studio — Dependency-Based Implementation Roadmap

> **Source of Truth:** PRD Draft v1.0 (Section 18 Proposed Development Roadmap + Section 5 Priorities), structured into the **10 dependency-ordered implementation phases** requested for development planning.  
> **Note:** No dates or sprint staffing are invented (`PRD-DEFINED` Section 18: assign dates only after `OD01`–`OD20` are resolved). Phase work remains blocked until PRD Gap Analysis & Open Decisions for that phase are approved.

---

## Mapping: 10-Phase Engineering Plan ↔ PRD 7-Phase Baseline (Section 18)

| 10-Phase Engineering Plan | Corresponding PRD Section 18 Phase |
| :--- | :--- |
| Phase 1: Project Foundation | Phase 1: Foundation |
| Phase 2: Authentication and Workspace | Phase 1: Foundation |
| Phase 3: AI Content Engine (Adapters & Brief/Plan) | Phase 2: AI content engine |
| Phase 4: Script and Storyboard | Phase 2: AI content engine |
| Phase 5: Media Generation | Phase 3: Media generation |
| Phase 6: Video Rendering | Phase 4: Video rendering |
| Phase 7: Social Studio | Phase 5: Social Studio |
| Phase 8: Instagram Integration | Phase 6: Instagram |
| Phase 9: Reliability and Cost Management | Phase 7: Release hardening |
| Phase 10: Testing and Production Readiness | Phase 7: Release hardening |

---

## Phase 1: Project Foundation
- **Objective:** Establish monorepo/service skeleton, PostgreSQL connection, storage abstraction, and shared configuration without locking unapproved vendors.
- **Features:** Infrastructure baseline (local dev FS + storage interface, env/secret validation, logging).
- **Dependencies:** Resolve `OD11` (ORM), `OD10` (Python worker timing), `OD12` (Redis/BullMQ strategy).
- **Backend Requirements:** Express + TypeScript API skeleton, healthcheck, structured error handler, storage adapter interface.
- **Frontend Requirements:** Next.js + TypeScript + Tailwind CSS + shadcn/ui + Redux Toolkit shell.
- **Database Requirements:** Base schema setup + migration tooling (`OD11`).
- **APIs:** Health / system status endpoint.
- **Testing Requirements:** Environment config validation, DB connectivity smoke test.
- **Completion Criteria:** Clean local boot of frontend, API, DB, and queue/worker test harness with zero hardcoded secrets.

## Phase 2: Authentication and Workspace
- **Objective:** Implement verified user accounts, strict ownership isolation, dashboard, projects, and media library.
- **Features:** `A01`, `A02`, `A03`, `A05` (foundation), `A06`, `D01`, `D02`, `D03`, `D04`.
- **Dependencies:** Phase 1, Email verification mechanism (`PENDING`).
- **Backend Requirements:** Password hashing, session management, ownership guard middleware (`A06`), Project CRUD, local media upload/download proxy.
- **Frontend Requirements:** Authentication screens, Dashboard (`D01`), Project Setup (`V01`–`V04` form shell), Media Library (`D03`), Project History (`D04`).
- **Database Requirements:** `User`, `UserSession`, `Project`, `MediaAsset` (initial), `Notification` (if included).
- **APIs:** Group 1 (Auth), Group 2 (Account/Delete), Group 3 (Projects), Group 7 (Media Library basics).
- **Testing Requirements:** Auth integration tests, negative cross-user authorization tests (`A06`), session expiry/logout tests.
- **Completion Criteria:** Verified user can register, log in, manage owned projects/drafts, and confirm another user receives 403/404 on owned resources.

## Phase 3: AI Content Engine
- **Objective:** Build normalized Provider Adapter layer (`M6`), async job persistence (`V22` P0 foundation), and `P1`–`P2` brief/prompt intelligence.
- **Features:** `V01`–`V04` validation (`P1`), `V05` Prompt enhancement (`P2`), `V21`, `V22` stage persistence foundation.
- **Dependencies:** Phase 2, `OD02` (duration presets), `OD03` (languages), `OD04` (LLM provider).
- **Backend Requirements:** BullMQ + Redis worker setup (`M8`), `JobStage` persistence helper, LLM Adapter interface + first implementation, `UsageRecord` logging.
- **Frontend Requirements:** Async job status polling/state UI (`queued`, `processing`, `completed`, `failed`).
- **Database Requirements:** `GenerationJob`, `JobStage`, `UsageRecord`.
- **APIs:** Group 4 (AI Generation trigger), Group 11 (Job status).
- **Testing Requirements:** Mocked LLM adapter contract tests, `JobStage` persistence on simulated LLM timeout/failure, quota pre-check tests.
- **Completion Criteria:** Submitting a brief validates presets, creates `GenerationJob`, runs `P1`–`P2` asynchronously, and persists structured creative plan + token/cost telemetry.

## Phase 4: Script and Storyboard
- **Objective:** Deliver editable script generation (`P3`), mandatory human approval gate (`V07`), and scene storyboard generation (`P4`).
- **Features:** `V06`, `V07`, `V08`.
- **Dependencies:** Phase 3 (`M6` LLM Adapter, `M8` Queue/Persistence).
- **Backend Requirements:** `P3` script generation worker, script version persistence, hard enforcement that `P4`–`P9` cannot execute without `Script.isApproved === true`, `P4` storyboard splitter creating ordered `Scene` rows.
- **Frontend Requirements:** Script Editor (`V06`–`V07` edit/regenerate/Approve CTA), Storyboard Editor (`V08` ordered scene cards).
- **Database Requirements:** `Script`, `Scene`.
- **APIs:** Group 5 (Script CRUD & approval), Group 6 (Storyboard & Scenes).
- **Testing Requirements:** Gate enforcement test verifying `P4`/`P5` reject unapproved scripts; script edit persistence tests; storyboard ordering tests.
- **Completion Criteria:** User can generate, edit, regenerate, and approve a script, producing a persisted ordered storyboard ready for media generation.

## Phase 5: Media Generation
- **Objective:** Generate scene stills (`P5`), narration TTS + duration measurement (`P6`), aligned subtitles (`P7`), and licensed music audio prep (`P8`).
- **Features:** `V09`, `V12`, `V14`, `V16` *(plus `P1` hooks/adapters kept disabled/optional for `V10`, `V13`)*.
- **Dependencies:** Phase 4, `OD05` (Image provider), `OD07` (Commercial TTS provider), `OD08` (STT/alignment), licensed music catalog.
- **Backend Requirements:** Image Adapter (`P5`), TTS Adapter (`P6`) + `ffprobe` duration measurement updating `Scene` timings, STT/Alignment Adapter (`P7`) generating SRT/VTT, FFmpeg audio mixing/ducking (`P8`).
- **Frontend Requirements:** Scene Assets screen (`V09`), Audio & Subtitles screen (`V12`, `V14`, `V16`).
- **Database Requirements:** `Scene` asset/duration links, `MediaAsset` rows for images/audio/subtitles.
- **APIs:** Group 6 (Scene assets), Group 7 (Music catalog & asset previews).
- **Testing Requirements:** Stage isolation tests (Section 13: visuals preserved if TTS fails; single-scene failure isolation), TTS duration measurement accuracy tests, SRT/VTT sync tests.
- **Completion Criteria:** All scenes have generated stills, narration audio with measured durations, ducked music mix, and synchronized SRT/VTT subtitles persisted in `JobStage`.

## Phase 6: Video Rendering
- **Objective:** Compose final MP4 via Remotion + FFmpeg (`P9`), enforce automated quality gates (`P10`), and enable preview/download (`P11`).
- **Features:** `V11`, `V17`, `V18`, `V19` (`P9`–`P11`).
- **Dependencies:** Phase 5, `OD09` (Remotion license verified), FFmpeg worker environment.
- **Backend Requirements:** Remotion + FFmpeg composition pipeline (pan/zoom/transitions synced to measured audio + safe-area subtitles), `P10` automated quality gate validator (`Section 15.1`), `RenderedVideo` persistence, signed preview/download delivery.
- **Frontend Requirements:** Render Workspace (`P9`–`P10` progress/errors), Video Preview & Download (`V18`–`V19`).
- **Database Requirements:** `RenderedVideo`, `Notification` (completion/failure).
- **APIs:** Group 8 (Render trigger, QC status, preview/download).
- **Testing Requirements:** End-to-end render test for each target aspect ratio (`9:16`, `1:1`, `16:9`); QC gate rejection tests (missing audio, clipped speech, subtitle overflow); render-only retry test preserving upstream media.
- **Completion Criteria:** Validated playable MP4 passes all 6 Section 15.1 quality gates and is previewable/downloadable without re-running AI generation on render retries.

## Phase 7: Social Studio
- **Objective:** Enable Instagram image post and Reel workflows reusing the core project/asset/video engine plus captions and manual hashtags.
- **Features:** `S01`, `S02`, `S04`, `S05`, `S06` (manual subset), `S08`, `S09`, `S10` *(defer `S03`, AI `S06`, `S07`, `S11`, `S12`)*.
- **Dependencies:** Phase 5 & Phase 6, `OD01` (MVP formats), `OD18` (`BrandKit` decision).
- **Backend Requirements:** `SocialPost` domain logic decoupled from Instagram publishing, AI caption generation via LLM Adapter (`S05`), image post creative via Image Adapter (`S02`), Reel preset wiring into M3 pipeline (`S04`).
- **Frontend Requirements:** Social Studio screen (brief, image post editor, caption/manual hashtags, preview, download + copy caption).
- **Database Requirements:** `SocialPost` (and `BrandKit` if `OD18` approved for MVP).
- **APIs:** Group 9 (Social Studio CRUD, caption/image generation, export).
- **Testing Requirements:** Shared asset reuse tests (Project → Video/Reel + Image Post), manual export/download verification.
- **Completion Criteria:** User can produce, edit, preview, and download an Instagram image post and 9:16 Reel with caption and manual hashtags completely independent of Meta connection.

## Phase 8: Reliability, Cost Management & Core Hardening *(Before Meta/Automations)*
- **Objective:** Complete and harden the entire standalone core application (download-first workflow, stage recovery, usage caps, regeneration limits, storage quotas, and account deletion `A05`) **before** Meta integration and automations.
- **Features:** Section 12 controls (user-visible usage summary & limits, **no admin UI/roles**), Section 13 failure matrix hardening, `A05` full deletion/retention execution (`OD20`), plus `P1` `V20`/`V22` UI if prioritized.
- **Dependencies:** Phases 3–7, `OD17` (calibrated limits after prototype benchmarking), `OD20` (retention rules).
- **Backend Requirements:** Enforced duration (`15s`–`90s`), scene, image, and regeneration caps; provider-billed vs. internal failure accounting in `UsageRecord`; storage cleanup worker; account deletion cascade.
- **Frontend Requirements:** Dashboard usage widget (`D01`), costly-regeneration warnings, account deletion confirmation flow (`A05`).
- **Database Requirements:** Retention timestamps, quota configuration/counters.
- **APIs:** Group 11 (Job recovery/cancel), Group 12 (User Usage & cost endpoints).
- **Testing Requirements:** Quota exhaustion tests, provider-failure vs. internal-failure billing distinction tests, worker crash/restart recovery tests, account deletion cleanup audit.
- **Completion Criteria:** Entire core video & social creation workspace works reliably end-to-end with manual download/copy-caption export, all limits enforced, and failed stages recoverable.

## Phase 9: Testing & Core Application Readiness
- **Objective:** Validate core MVP acceptance checklist (Section 15.2 excluding Meta direct publish), benchmark NFR targets, and verify free-tier/commercial licensing boundaries (`OD09`).
- **Features:** Full E2E verification across `A01`–`A03`, `A05`–`A06`, `D01`–`D04`, `V01`–`V22`, `S01`–`S10` (download-first).
- **Dependencies:** Phase 8, `OD09` (Remotion license), `OD19` (Hosting & deployment choice if hosted).
- **Testing Requirements:** Full E2E core journeys (Registration → Script Approval [Auto vs. Storyboard Edit] → Video Render & QC → Social Post/Reel Download), ownership penetration checks (`A06`), render worker load/concurrency benchmarking.
- **Completion Criteria:** Core AI Creator Studio application is 100% functional, tested, and ready for the user to create their Meta Business Account.

## Phase 10: Meta / Instagram Integration & Automations *(Final Phase)*
- **Objective:** Implement official Meta OAuth connection, encrypted credential lifecycle, explicit publish approval, direct Image/Reel publishing (`M5`), and optional scheduling/automations (`I09`) **after** the core application is built and the user creates a Meta Business Account.
- **Features:** `I01`, `I02`, `I03`, `I04`, `I05`, `I07`, `I08`, `I10`, `I11`, `I13` *(plus `I06`, `I09`, `I12` when prioritized)*.
- **Dependencies:** Phase 9 complete, user's Meta Business Account + Meta Developer App (`OD14`), Cloudinary authenticated storage (`OD13`, backend-signed delivery), Meta Data Deletion callback (`OD20`).
- **Backend Requirements:** Meta OAuth flow + CSRF `state`, encrypted `OAuthCredential`, token expiry/revocation handling (`I13`), Meta container creation & status polling worker, `OUTCOME_UNCERTAIN` guard, `PublishingLog` audit trail, scheduled job worker (`I09`).
- **Frontend Requirements:** Instagram Connection screen (`I01`–`I03`, `I13`), Publish Review & History screen (`I07`–`I08`, `I10`–`I11` + manual fallback panel).
- **Database Requirements:** `SocialAccount`, `OAuthCredential`, `PublishingLog`, `ScheduledPost` (when scheduling enabled).
- **APIs:** Group 10 (Instagram OAuth, publish, status, history).
- **Testing Requirements:** OAuth CSRF & token encryption tests, expired/revoked token handling, inaccessible media URL failure test, lost-response `outcome-uncertain` reconciliation test, Meta Business/Creator publishing verification.
- **Completion Criteria:** Eligible Instagram Professional account connects cleanly; approved image/Reel publishes via container flow with persisted permalink, and automations/fallbacks operate safely.
