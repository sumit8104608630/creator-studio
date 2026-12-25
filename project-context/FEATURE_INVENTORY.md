# AI Creator Studio — Complete Feature Inventory

> **Source of Truth:** PRD Draft v1.0 (Sections 4, 5, 6, 7, 10, 12, 13, 15, 20).  
> **Classification Key:** `PRD-DEFINED` | `PROPOSED` | `PENDING`.  
> **Traceability:** Preserves canonical PRD IDs (`A`, `D`, `V`, `S`, `I`) and consolidates duplicates (`X01`→`S11`, `X03`→`V20`, `X04`→`S12`) per Section 20.1.

---

## Summary Counts

| Module / Area | P0 (MVP) | P1 (Next) | P2 (Later) | Unassigned / Implicit in PRD | Total |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Account & Security (`A`)** | 5 (`A01`–`A03`, `A05`–`A06`) | 0 | 0 | 1 (`A04` gap) | 6 |
| **Dashboard & Workspace (`D`)** | 4 (`D01`–`D04`) | 0 | 0 | 2 (Drafts, Search/Filter) | 6 |
| **AI Video Studio (`V`)** | 17 (`V01`–`V09`, `V11`–`V12`, `V14`, `V16`–`V19`, `V21`, `V22` foundation) | 4 (`V10`, `V13`, `V20`, `V22` UI) | 1 (`V15`) | 0 | 22 |
| **Social Studio (`S`)** | 7 (`S01`–`S02`, `S04`–`S05`, `S08`–`S10`) | 4 (`S03`, `S06`, `S07`, `S11`) | 1 (`S12`) | 0 | 12 |
| **Instagram Integration (`I`)** | 10 (`I01`–`I05`, `I07`–`I08`, `I10`–`I11`, `I13`) | 3 (`I06`, `I09`, `I12`) | 0 | 0 | 13 |
| **Cross-Cutting (`QC`, `Cost`, `Notif`, `BrandKit`)** | 3 areas (Quality Gates, Cost/Usage Limits, Recovery) | 0 | 0 | BrandKit (`OD18`), Notifications | 5 |

*(Note: Individual `V01–V04`, `V18–V19`, `S08–S10`, `I01–I03`, `I10–I11` are grouped in PRD tables but counted individually by ID to preserve full traceability.)*

---

## 1. Module 1: Account & Security (`A01`–`A06`)

### `A01` — Registration and Verification (`P0`, `PRD-DEFINED`)
- **Description:** Allow new users to create an account and complete **Email OTP verification** (`APPROVED`).
- **Business Purpose:** Establish isolated, verified user accounts for workspace ownership and quota attribution.
- **User Interaction:** Enter registration details (email, password, name/details) on Auth screen; receive and submit Email OTP code.
- **Expected System Behavior:** Validate input, reject duplicate emails, hash password securely, dispatch/verify Email OTP via the user-provided Email OTP microservice, and enforce verification before full workspace access.
- **Dependencies:** PostgreSQL (`User`), user-provided Email OTP microservice.
- **Acceptance Criteria:** User can register with valid details; duplicate email is rejected; verification policy is enforced.
- **Implementation Considerations:** Safe error messages (avoid leaking sensitive internals); rate-limit registration/verification endpoints.

### `A02` — Login (`P0`, `PRD-DEFINED`)
- **Description:** Authenticate existing users with credentials.
- **Business Purpose:** Grant secure access to owned projects, assets, and connected Instagram accounts.
- **User Interaction:** Submit email/password via Login screen.
- **Expected System Behavior:** Verify password hash, verify email status, create `UserSession` / auth token, return safe error on invalid credentials.
- **Dependencies:** `A01`, `A03`.
- **Acceptance Criteria:** Valid credentials create a session; invalid credentials return a safe error.
- **Implementation Considerations:** Brute-force protection and generic invalid-credential messages.

### `A03` — Session Management (`P0`, `PRD-DEFINED`)
- **Description:** Maintain authenticated user sessions, enforce expiry, and support logout.
- **Business Purpose:** Protect user data and prevent unauthorized session persistence.
- **User Interaction:** Automatic session continuity across pages; explicit logout action.
- **Expected System Behavior:** Middleware validates session/token on all protected routes; logout invalidates session; expired sessions redirect to login.
- **Dependencies:** `A02`, `UserSession` entity.
- **Acceptance Criteria:** Protected routes require authentication; logout and expiry work as defined.
- **Implementation Considerations:** HTTP-only secure cookies or short-lived tokens with session revocation in DB/Redis.

### `A04` — Account Settings *(Gap — `PENDING`)*
- **Description:** Not listed in PRD Section 5.1; referenced in prompt Module 1 and initial discussion doc.
- **Implementation Note:** Needs formal re-inclusion or confirmation that Settings covers only `I01`–`I03` (Instagram connection) and `A05` (Account deletion) in MVP.

### `A05` — Account Deletion (`P0`, `PRD-DEFINED`)
- **Description:** Allow users to request deletion of their account and associated data.
- **Business Purpose:** Privacy compliance and Meta App Review / data-deletion readiness (`OD20`).
- **User Interaction:** Initiate account deletion from account/settings controls with confirmation.
- **Expected System Behavior:** Revoke/disconnect connected OAuth credentials, remove or anonymize/retain user projects, media assets, and records per documented deletion/retention policy (`OD20`).
- **Dependencies:** `A03`, `I03`, Storage cleanup, Meta data-deletion callback evaluation (`OD20`).
- **Acceptance Criteria:** User can request deletion; associated data and connected credentials follow documented deletion and retention rules.
- **Implementation Considerations:** Must support asynchronous cleanup of Cloudinary authenticated assets (`invalidate: true`) / local files via `storage_cleanup_outbox` and Meta deletion callback if required.

### `A06` — Ownership and Access (`P0`, `PRD-DEFINED`)
- **Description:** Enforce strict user-level authorization on every resource.
- **Business Purpose:** Prevent cross-tenant access to projects, scripts, scenes, media assets, jobs, and social tokens.
- **User Interaction:** Transparent during all authenticated operations.
- **Expected System Behavior:** Backend checks `resource.userId === session.userId` on every read, write, render, download, and publish endpoint.
- **Dependencies:** `A03`, all resource entities.
- **Acceptance Criteria:** Every project, job, asset, and publishing action verifies user ownership.
- **Implementation Considerations:** Centralize ownership guard/policy middleware; never serve unauthenticated guessable media URLs.

---

## 2. Module 2: Dashboard & Workspace (`D01`–`D04` + Implicit Scope)

### `D01` — Dashboard (`P0`, `PRD-DEFINED`)
- **Description:** Central workspace landing screen after sign-in.
- **Business Purpose:** Give creators immediate visibility into active projects, recent runs, and usage limits.
- **User Interaction:** View recent projects, inspect activity/usage summary, click Create Project.
- **Expected System Behavior:** Aggregate owned projects, recent generation/publishing events, connected account status, and usage summary (`UsageRecord`).
- **Dependencies:** `A06`, `D02`, `D04`, Section 12 Usage controls.
- **Acceptance Criteria:** Shows create-project entry point, recent projects, recent activity, and usage summary.
- **Implementation Considerations:** Must load fast without waiting on active background jobs (NFR Performance).

### `D02` — Project Management (`P0`, `PRD-DEFINED`)
- **Description:** Create, open, rename, save, and delete content projects (including unfinished drafts per Section 4.1).
- **Business Purpose:** Group briefs, scripts, storyboards, scene media, rendered videos, and social posts under a single campaign/project container.
- **User Interaction:** Create project, edit title/settings, save draft progress, open or delete projects.
- **Expected System Behavior:** Persist `Project` record owned by user; cascade or archive dependent assets/jobs on delete per retention rules.
- **Dependencies:** `A06`, `Project` entity.
- **Acceptance Criteria:** User can create, open, rename, save, and delete owned projects.
- **Implementation Considerations:** Deletion must reconcile active background jobs and stored files.

### `D03` — Media Library (`P0`, `PRD-DEFINED`)
- **Description:** Organize generated and uploaded assets linked to projects and scenes.
- **Business Purpose:** Enable asset reuse across video and social workflows without regenerating media.
- **User Interaction:** Browse assets by type/project/date; preview, download, or attach to Social Studio / publishing.
- **Expected System Behavior:** List `MediaAsset` and `RenderedVideo` records owned by user with controlled access URLs. *(Search/filter is flagged in Section 7 as potentially P1.)*
- **Dependencies:** `A06`, `D02`, Storage layer.
- **Acceptance Criteria:** Generated and uploaded assets are organized and linked to projects/scenes.
- **Implementation Considerations:** Generate thumbnails/previews; enforce storage quota (`Section 12`).

### `D04` — Project History (`P0`, `PRD-DEFINED`)
- **Description:** Display project timeline, generation job statuses, outputs, and failure records.
- **Business Purpose:** Give transparency into past runs, retries, and failures.
- **User Interaction:** Inspect job runs and historical outputs for a project.
- **Expected System Behavior:** Query `GenerationJob`, `JobStage`, `RenderedVideo`, and `PublishingLog` ordered chronologically.
- **Dependencies:** `D02`, `V21`, `I10`–`I11`.
- **Acceptance Criteria:** Shows project dates, generation status, outputs, and failures.
- **Implementation Considerations:** Expose user-friendly stage status alongside detailed error messages.

---

## 3. Module 3: AI Video Studio (`V01`–`V22`)

### `V01`–`V04` — Brief and Video Settings (`P0`, `PRD-DEFINED`)
- **IDs:** `V01` (Title), `V02` (Topic), `V03` (Context), `V04` (Settings: duration preset, language, aspect ratio, style).
- **Business Purpose:** Capture structured intent with simple inputs so users need zero prompt-engineering skill.
- **User Interaction:** Fill Project Setup form and select configurable presets.
- **Expected System Behavior:** Validate required fields (`P1`), enforce configurable preset limits (`OD02`, `OD03`, `OD17`), persist brief on `Project`, and enqueue/start `P2`.
- **Dependencies:** `D02`, Usage quota check.
- **Acceptance Criteria:** User can enter topic, title, context, duration preset, language, aspect ratio, and style; approved presets are configurable.

### `V05` — Prompt Enhancement (`P0`, `PRD-DEFINED`)
- **Description:** Convert raw user brief into a structured creative plan (`P2`).
- **Business Purpose:** Improve downstream script and visual consistency from minimal user input.
- **User Interaction:** Triggered automatically on brief submission (inspectable/used by script stage).
- **Expected System Behavior:** Call LLM adapter to output structured brief (audience, objective, tone, narrative arc, visual direction); persist `JobStage` output.
- **Dependencies:** `V01`–`V04`, LLM Provider Adapter.
- **Acceptance Criteria:** System produces a structured creative plan including audience, objective, tone, narrative, and visual direction.

### `V06` — Script Generation (`P0`, `PRD-DEFINED`)
- **Description:** Generate an editable narration script (`P3`) with introduction, body, and conclusion.
- **Business Purpose:** Establish the narration source of truth before storyboarding and costly media generation.
- **User Interaction:** View generated script in Script Editor.
- **Expected System Behavior:** Call LLM adapter with creative plan + duration/language constraints; save `Script` version and `JobStage` record.
- **Dependencies:** `V05`, LLM Provider Adapter.
- **Acceptance Criteria:** System creates an editable narration script with logical introduction, body, and conclusion.

### `V07` — Script Review and Approval (`P0`, `PRD-DEFINED`)
- **Description:** Explicit human gate allowing script editing or regeneration before storyboard/media generation.
- **Business Purpose:** Prevent wasted image/TTS/video API costs on unwanted scripts and ensure factual/brand accuracy.
- **User Interaction:** Edit script text directly, regenerate script (within limits), or click **Approve Script**.
- **Expected System Behavior:** Persist edited `Script` version; block `P4`–`P9` media generation until explicit approval flag/timestamp is recorded.
- **Dependencies:** `V06`, Cost/regeneration limits (Section 12).
- **Acceptance Criteria:** User can edit or regenerate; media generation cannot begin until approval is recorded.

### `V08` — Storyboard (`P0`, `PRD-DEFINED`)
- **Description:** Split approved script into ordered scenes (`P4`) with narration, visual prompt, and estimated timing.
- **Business Purpose:** Structure the video into atomic scenes for independent visual generation, TTS pacing, and future scene regeneration.
- **User Interaction:** Review ordered scenes in Storyboard Editor; inspect/adjust prompts or scene details.
- **Expected System Behavior:** LLM adapter decomposes approved `Script` into ordered `Scene` records (`scene_id`, `order`, `narration_text`, `visual_prompt`, `estimated_duration`, `visual_type`, `camera_direction`, `transition`, `status`).
- **Dependencies:** `V07`, LLM Provider Adapter.
- **Acceptance Criteria:** Approved script is split into ordered scenes with narration, visual prompt, and estimated timing.

### `V09` — Scene Visuals (`P0`, `PRD-DEFINED`)
- **Description:** Generate or retrieve scene-specific still images (`P5`) and link them to scenes.
- **Business Purpose:** Provide primary visual media for every storyboard scene.
- **User Interaction:** View generated scene thumbnails/assets in Scene Assets view; optionally replace from library.
- **Expected System Behavior:** Invoke Image Provider Adapter per scene prompt + aspect ratio + style; store file in storage + `MediaAsset` record; associate with `Scene`.
- **Dependencies:** `V08`, Image Provider Adapter (`OD05`), Storage.
- **Acceptance Criteria:** System generates or retrieves scene-specific stills and associates assets with scenes.

### `V10` — AI Moving Clips (`P1`, `PRD-DEFINED`)
- **Description:** Optional AI video clip generation provider path (`OD06`).
- **Business Purpose:** Enhance visual dynamism where budget, licensing, and GPU/API availability permit.
- **User Interaction:** Optional scene/project toggle when enabled in future/P1.
- **Expected System Behavior:** Invoke Video Provider Adapter; on failure or unavailability, gracefully fall back to `V11` still-image animation.
- **Dependencies:** `V08`, Video Provider Adapter (`OD06`).
- **Acceptance Criteria:** Optional provider path; failure or unavailability must not prevent still-image workflow.

### `V11` — Image Animation (`P0`, `PRD-DEFINED`)
- **Description:** Animate still scene images using pan, zoom, motion, and scene transitions.
- **Business Purpose:** Guarantee a dynamic, reliable MVP video pipeline without relying on costly/unstable AI video APIs.
- **User Interaction:** Configured via style/camera direction or applied automatically during render.
- **Expected System Behavior:** Rendering engine (Remotion/FFmpeg) applies deterministic motion transforms and transitions scaled to measured scene narration duration.
- **Dependencies:** `V09`, `V12`, Module 7 (Rendering Engine).
- **Acceptance Criteria:** Still images can be animated using pan, zoom, motion, and transitions.

### `V12` — Voiceover (`P0`, `PRD-DEFINED`)
- **Description:** Synthesize narration speech via TTS (`P6`) and measure actual audio duration.
- **Business Purpose:** Produce spoken narration and establish true timing so scenes never cut off speech.
- **User Interaction:** Trigger audio generation; listen in Audio/Subtitles screen.
- **Expected System Behavior:** Call TTS Provider Adapter (`OD07`) per scene/narration; store audio asset; probe exact duration (`ffprobe`/audio metadata); update scene timing plan.
- **Dependencies:** `V07`/`V08`, TTS Provider Adapter (`OD07` commercial license verified).
- **Acceptance Criteria:** TTS produces narration audio and the system measures actual duration.

### `V13` — Voice Customization (`P1`, `PRD-DEFINED`)
- **Description:** Select voice, speed, tone, language, and accent where supported by the active TTS provider.
- **Business Purpose:** Match narration voice to creator brand or audience.
- **User Interaction:** Choose options from provider-capability-driven dropdowns.
- **Expected System Behavior:** Adapter exposes normalized capability metadata; UI hides unsupported options.
- **Dependencies:** `V12`, TTS Provider Adapter metadata.
- **Acceptance Criteria:** Expose voice, speed, tone, language, and accent only where provider supports them.

### `V14` — Background Music (`P0`, `PRD-DEFINED`)
- **Description:** Add licensed background music (`P8`) and mix/duck it beneath narration.
- **Business Purpose:** Improve production quality safely without copyright violations.
- **User Interaction:** Select track from pre-cleared library (or project mood default) and preview mix.
- **Expected System Behavior:** Mix normalized narration with music track at ducked volume levels with boundary fades.
- **Dependencies:** `V12`, Licensed music catalog, Module 7 (FFmpeg/Remotion).
- **Acceptance Criteria:** Use licensed music and balance it against narration.

### `V15` — Sound Effects (`P2`, `PRD-DEFINED`)
- **Description:** Optional scene-level sound effects (`P8`).
- **Business Purpose:** Add polish to transitions and key moments in later releases.
- **Acceptance Criteria:** Optional scene-level sound effects.

### `V16` — Subtitles (`P0`, `PRD-DEFINED`)
- **Description:** Generate timed captions (`P7`) aligned to actual narration audio and render within readable safe zones.
- **Business Purpose:** Boost accessibility and engagement on muted social feeds (especially Instagram Reels).
- **User Interaction:** Preview synchronized subtitles and timing checks.
- **Expected System Behavior:** Obtain word/phrase timestamps from TTS or STT/forced-alignment (`OD08`), generate SRT/VTT, and render within platform safe areas.
- **Dependencies:** `V12`, STT/Alignment Adapter (`OD08`), Module 7.
- **Acceptance Criteria:** Create timed captions aligned to actual audio; ensure readable safe-area layout.

### `V17` — Composition (`P0`, `PRD-DEFINED`)
- **Description:** Render final MP4 video (`P9`) combining animated scenes, transitions, narration, music, and subtitles.
- **Business Purpose:** Produce a single ready-to-preview/publish video file.
- **User Interaction:** Trigger render and monitor progress in Render Workspace.
- **Expected System Behavior:** Remotion/FFmpeg composes timeline matched to actual audio durations, encodes MP4 (H.264/AAC), and runs quality gates (`P10`).
- **Dependencies:** `V11`, `V12`, `V14`, `V16`, Remotion (`OD09`) + FFmpeg.
- **Acceptance Criteria:** Combine scenes, motion, transitions, narration, music, and subtitles.

### `V18`–`V19` — Preview and Download (`P0`, `PRD-DEFINED`)
- **IDs:** `V18` (Preview), `V19` (Download).
- **Description:** Allow user to stream/preview the quality-validated MP4 and download it locally (`P11`).
- **Business Purpose:** Enable human verification before publishing and guarantee manual publishing fallback.
- **User Interaction:** Play video in Render Workspace / Media Library; click Download.
- **Expected System Behavior:** Serve signed/authenticated media stream and download headers only after `P10` quality checks pass.
- **Dependencies:** `V17`, Quality Gates (`P10`), Storage.
- **Acceptance Criteria:** User can preview and download a validated playable video.

### `V20` — Scene Regeneration (`P1`, `PRD-DEFINED`)
- **Description:** Regenerate a single scene (visual/audio) without discarding unaffected scenes. *(Canonical ID; replaces `X03`.)*
- **Business Purpose:** Save cost and time when only one scene needs revision.
- **User Interaction:** Click Regenerate on a specific `Scene` card (subject to per-scene regeneration limit).
- **Expected System Behavior:** Re-run `P5` (and `P6`/`P7` if narration changed) for that `scene_id`, preserve other scenes, and re-render `P9`.
- **Dependencies:** `V08`, `V09`, `V22`, Regeneration limits (Section 12).
- **Acceptance Criteria:** User can regenerate a single scene without discarding other successful outputs.

### `V21` — Generation History (`P0`, `PRD-DEFINED`)
- **Description:** Record and display provider/model used, timestamps, status, output references, and processing metadata for each generation job.
- **Business Purpose:** Support auditability, cost attribution, and debugging.
- **User Interaction:** View job run details in Project History / Render Workspace.
- **Expected System Behavior:** Query `GenerationJob`, `JobStage`, and `UsageRecord`.
- **Dependencies:** `V22`, `UsageRecord`.
- **Acceptance Criteria:** Retain provider/model, date, status, output, and processing metadata.

### `V22` — Stage Persistence & Retry/Resume (`P0` foundation / `P1` UI, `PRD-DEFINED`)
- **Description:** Persist inputs, outputs, status, attempt counts, timestamps, and error details per stage (`P1`–`P11`) in P0; expose user-facing retry/resume UI in P1.
- **Business Purpose:** Prevent loss of costly generated assets when a downstream stage (e.g., TTS or FFmpeg render) fails.
- **User Interaction:** Automatic backend persistence in P0; manual Retry Failed Stage button in P1 (plus bounded automatic worker retries per Section 13).
- **Expected System Behavior:** Save `JobStage` row per stage transition; on retry, skip already-completed stages and resume from failed stage.
- **Dependencies:** `GenerationJob`, `JobStage`, BullMQ worker.
- **Acceptance Criteria:** Persist inputs, outputs, status, attempts, timestamps, and errors for each stage; retry/resume UI is P1.

---

## 4. Module 4: Social Studio (`S01`–`S12`)

### `S01` — Social Content Brief (`P0`, `PRD-DEFINED`)
- **Description:** Capture topic, audience, objective, optional brand context (`OD18`), and target format.
- **Business Purpose:** Drive structured social copy and visual generation aligned to the campaign.
- **Acceptance Criteria:** User can specify topic, audience, objective, brand context, and target format.

### `S02` — Single Image Post (`P0`, `PRD-DEFINED` + `APPROVED` Composition)
- **Description:** Generate, edit, preview, and download a proper Instagram single-image post (`OD01`) composed of an **AI-generated background (`OD05` Gemini Image Generation) + structured text and headline overlay** + caption (`S05`).
- **Business Purpose:** Deliver legible, publication-ready static feed creatives alongside video workflows.
- **Acceptance Criteria:** Generate background and headline/text overlay, edit text/background, preview final composed image post, and download.

### `S03` — Carousel (`P1`, `PRD-DEFINED`)
- **Description:** Generate multiple related carousel slides (`OD01`).
- **Acceptance Criteria:** Generate multiple related carousel assets.

### `S04` — Reel Creation (`P0`, `PRD-DEFINED`)
- **Description:** Create a vertical 9:16 short-form Reel reusing the shared AI Video Studio pipeline (`P1`–`P11`).
- **Business Purpose:** Avoid duplicating video generation logic for Reels.
- **Dependencies:** Module 3 (`V01`–`V19`), vertical 9:16 preset.
- **Acceptance Criteria:** Create a Reel using the shared video pipeline.

### `S05` — Caption Generation (`P0`, `PRD-DEFINED`)
- **Description:** Generate editable caption copy from brief/project context via LLM adapter.
- **Acceptance Criteria:** Generate editable caption text.

### `S06` — Hashtag Suggestions (`P1`, `PRD-DEFINED`)
- **Description:** AI-suggested hashtags (`P1`), while manual hashtag entry and editing are included in `P0`.
- **Acceptance Criteria:** AI hashtag suggestions are optional; manual hashtag entry/editing is available in P0.

### `S07` — CTA Suggestions (`P1`, `PRD-DEFINED`)
- **Description:** AI-generated call-to-action suggestions (e.g., save, share, link visit).
- **Acceptance Criteria:** Suggest calls to action.

### `S08`–`S10` — Edit, Preview, Download (`P0`, `PRD-DEFINED`)
- **IDs:** `S08` (Edit text/media), `S09` (Preview), `S10` (Download assets).
- **Description:** Edit social copy/media, preview final post/Reel, and download assets/copy for manual posting or review.
- **Acceptance Criteria:** User can edit content, preview final output, and download assets.

### `S11` — One-Brief Package (`P1`, `PRD-DEFINED`)
- **Description:** Generate a coordinated package (Reel + post/carousel + caption) from a single brief. *(Canonical ID; replaces `X01`.)*
- **Acceptance Criteria:** One brief can produce a Reel plus post/carousel/caption package.

### `S12` — Content Repurposing (`P2` / Deferred, `PRD-DEFINED` via Section 20.1 & 4.2)
- **Description:** Convert an existing video or script into other social formats beyond the initial shared project workflow. *(Canonical ID; replaces `X04`; omitted from Table 5.4.)*

---

## 5. Module 5: Instagram Integration (`I01`–`I13`)

### `I01`–`I03` — Connect, View, Disconnect Instagram (`P0`, `PRD-DEFINED`)
- **IDs:** `I01` (Connect via Meta OAuth), `I02` (Display connection status/identity), `I03` (Disconnect & revoke/remove credentials).
- **Business Purpose:** Securely authorize eligible Instagram Professional accounts (Business/Creator) without passwords.
- **Dependencies:** Meta Developer App, `OD14` (Meta auth path), `OAuthCredential` encryption.
- **Acceptance Criteria:** Use official Meta authorization; show connection status; allow disconnect.

### `I04` — Publish Image Post (`P0`, `PRD-DEFINED`)
- **Description:** Publish validated single-image post via official Meta container + publish endpoints (`OD15`).
- **Dependencies:** `I01`, `I07`, `I08`, Public/signed fetchable media URL (`OD13`).
- **Acceptance Criteria:** Publish supported image media through approved API flow.

### `I05` — Publish Reel (`P0`, `PRD-DEFINED`)
- **Description:** Publish validated vertical video as an Instagram Reel via official Meta API flow (`OD15`).
- **Dependencies:** `I01`, `I07`, `I08`, `P10` quality gates, Fetchable media URL (`OD13`).
- **Acceptance Criteria:** Publish supported video media through approved API flow.

### `I06` — Publish Carousel (`P1`, `PRD-DEFINED`)
- **Description:** Publish multi-item carousel posts after item validation.
- **Dependencies:** `S03`, `I01`.
- **Acceptance Criteria:** Support carousel publishing after validation.

### `I07` — Caption and Hashtags (`P0`, `PRD-DEFINED`)
- **Description:** Review/edit caption and manual hashtags before publishing and attach to Meta publish payload.
- **Acceptance Criteria:** User can review/edit caption and hashtags before publishing.

### `I08` — Explicit Approval (`P0`, `PRD-DEFINED`)
- **Description:** Mandatory final confirmation action in Publish Review before any Meta publish call fires.
- **Acceptance Criteria:** Publishing requires an explicit user approval action.

### `I09` — Scheduled Publishing (`P1`, `PRD-DEFINED`)
- **Description:** Schedule approved posts for a future timezone-aware date/time (`OD16`).
- **Dependencies:** `ScheduledPost`, BullMQ delayed/scheduled worker, `I13` token validity check at execution time.
- **Acceptance Criteria:** Schedule content with timezone-aware date/time.

### `I10`–`I11` — Publishing Status and History (`P0`, `PRD-DEFINED`)
- **IDs:** `I10` (Status tracking: queued, processing, published, failed, outcome-uncertain), `I11` (History: platform IDs, permalink where available, timestamps, attempts).
- **Acceptance Criteria:** Persist status, platform identifiers, permalink where available, and publishing attempts.

### `I12` — Safe Retry (`P1`, `PRD-DEFINED`)
- **Description:** Idempotency keys and pre-retry reconciliation with Meta API to avoid duplicate posts if response was lost.
- **Acceptance Criteria:** Use idempotency and reconciliation to avoid duplicate posts.

### `I13` — Token Lifecycle (`P0`, `PRD-DEFINED`)
- **Description:** Handle OAuth token expiration, refresh/reauthorization prompts, permission revocations, and disconnect states cleanly.
- **Acceptance Criteria:** Handle expiry, reauthorization, and revoked permissions.
