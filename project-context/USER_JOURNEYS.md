# AI Creator Studio — User Journeys

> **Source of Truth:** PRD Draft v1.0 (Sections 5, 6, 7, 13, 14, 15).  
> Every journey below maps starting point, user actions, backend operations, AI/media operations, expected output, and failure states.

---

## Journey 1: Registration, Email Verification & Login (`A01`–`A03`)

- **Starting Point:** Unauthenticated visitor opens Authentication screen.
- **User Actions:**
  1. Submits registration form (email, password, profile details if applicable).
  2. Clicks email verification link/code.
  3. Submits login credentials.
- **Backend Operations:**
  - Validate payload; reject duplicate emails cleanly.
  - Hash password securely; persist `User` in PostgreSQL with unverified status.
  - Issue verification token; verify token and activate account.
  - On login: verify password hash + verification policy, create `UserSession`, set secure session cookie/token.
- **AI Operations:** None.
- **Expected Output:** Authenticated `UserSession`; user redirected to Dashboard (`D01`).
- **Failure States:**
  - Duplicate email → safe validation error without exposing internal state.
  - Unverified login attempt → prompt to complete verification.
  - Invalid credentials → safe generic authentication failure.
  - Expired session → redirect to Login preserving clean state.

---

## Journey 2: Dashboard Navigation & Project Setup (`D01`, `D02`, `V01`–`V04`, `S01`)

- **Starting Point:** Authenticated user lands on Dashboard (`D01`).
- **User Actions:**
  1. Reviews recent projects, recent activity, connected Instagram status, and usage summary.
  2. Clicks **Create Project**.
  3. Enters `Project` details: title, topic, context, target format (Video / Reel / Social Image Post), and configurable settings (duration preset, language, aspect ratio, visual style).
  4. Saves draft or starts generation.
- **Backend Operations:**
  - Verify `A06` ownership and `UsageRecord` quotas before creation/generation.
  - Persist `Project` (`status = draft`) in PostgreSQL.
- **AI Operations:** None until brief submission.
- **Expected Output:** Saved `Project` ready for AI Video Studio or Social Studio.
- **Failure States:**
  - Missing required brief fields or invalid preset → inline validation error (`P1`).
  - Usage quota exceeded → clear limit notice blocking costly job creation.

---

## Journey 3: Topic-to-Video Creation (`V01`–`V22`, `P1`–`P11`)

- **Starting Point:** User submits Project Setup brief (`V01`–`V04`) in AI Video Studio.
- **Step-by-Step Workflow:**
  1. **Brief Validation (`P1`) & Prompt Planning (`P2`):**
     - *Backend:* Validate settings, check quotas, create `GenerationJob` and `JobStage` (`P1`, `P2`).
     - *AI:* LLM Adapter converts brief into structured creative plan (audience, objective, tone, narrative, visual direction).
  2. **Script Generation (`P3` / `V06`):**
     - *AI:* LLM Adapter generates editable narration script (intro, body, conclusion).
     - *Backend:* Persist `Script` version + `JobStage` (`P3`). Pause automated media execution.
  3. **Script Review, Editing & Approval (`V07` — Mandatory Human Gate):**
     - *User Action:* Review script in Script Editor; edit text directly, regenerate script (within limits), or click **Approve Script**.
     - *Backend:* Persist edited `Script`; record approval state/timestamp. *Hard rule: Media generation cannot start before approval.*
  4. **Storyboard Generation (`P4` / `V08`):**
     - *AI:* LLM Adapter splits approved script into ordered `Scene` records (narration, visual prompt, estimated duration, camera/transition hints).
     - *Backend:* Persist `Scene` rows + `JobStage` (`P4`). User can inspect scenes in Storyboard Editor.
  5. **Scene Visual Generation (`P5` / `V09`, optional `P1` `V10`):**
     - *Backend:* Enqueue visual tasks via BullMQ/worker.
     - *AI:* Image Provider Adapter generates scene-specific stills (or optional video clips if P1 enabled).
     - *Backend:* Store assets in private storage, save `MediaAsset`, link to `Scene`, record `UsageRecord` cost.
  6. **Voiceover (`P6` / `V12`) & Subtitle Timing (`P7` / `V16`) & Audio Prep (`P8` / `V14`):**
     - *AI:* TTS Provider Adapter generates narration audio; system measures **actual duration**. STT/alignment adapter (`OD08`) or TTS timestamps generate synchronized subtitles (SRT/VTT).
     - *Backend/Media:* Adjust scene timings to fit measured narration duration; mix/normalize narration + licensed background music (`V14`) via FFmpeg/audio pipeline; persist audio & subtitle `MediaAsset` records.
  7. **Video Composition (`P9` / `V17`) & Quality Validation (`P10`):**
     - *Media Worker:* Remotion + FFmpeg apply pan/zoom/transitions (`V11`) to scene stills, composite audio mix and safe-area subtitles, encode MP4.
     - *Validation:* Probe output file (playable, duration, resolution, aspect ratio, audio presence/non-clipping, narration/music balance, subtitle timing/safe area).
  8. **Delivery, Preview & Download (`P11` / `V18`–`V19`):**
     - *Backend:* Save `RenderedVideo`, update `GenerationJob` to `COMPLETED`, emit `Notification`, generate controlled preview/download URLs.
     - *User Action:* Preview MP4 in Render Workspace (`V18`), download locally (`V19`), or proceed to Social Studio / Publish Review.
- **Failure States & Recovery (Section 13):**
  - *Visuals succeed, TTS fails:* Keep generated images; retry `P6` only.
  - *Single scene fails:* Keep successful scenes; allow targeted retry (`V20`/`V22` P1 UI; persisted in P0).
  - *Render fails:* Keep all generated visual/audio/subtitle assets and logs; retry `P9` without regenerating AI assets.
  - *Provider rate-limit/worker crash:* Backoff, retain durable `JobStage` state, resume safely.

---

## Journey 4: Social Content Creation (`S01`–`S10`)

- **Starting Point:** User enters Social Studio from Dashboard or from an existing Project.
- **User Actions:**
  1. Enters/reviews social brief (`S01`: topic, audience, objective, brand context, target format: Image Post or Reel).
  2. For **Reel (`S04`)**: Launches shared AI Video Studio pipeline with vertical 9:16 preset.
  3. For **Single Image Post (`S02`)**: Generates image creative via Image Adapter + caption (`S05`).
  4. Edits caption text and manually adds/edits hashtags (`S06` manual in P0; `S08`).
  5. Previews post/Reel (`S09`) and downloads assets/copy (`S10`), or proceeds to Instagram Publishing.
- **Backend Operations:** Persist `SocialPost` linked to `Project` and `MediaAsset` / `RenderedVideo`; enforce quota & ownership (`A06`); record `UsageRecord`.
- **Expected Output:** Approved, previewable, downloadable image post or Reel with caption and hashtags.
- **Failure States:** Image/caption provider failure → retain draft brief and retry; if Instagram is unconnected/ineligible, user can still download media and copy caption.

---

## Journey 5: Instagram Account Connection (`I01`–`I03`, `I13`)

- **Starting Point:** User opens Instagram Connection screen or clicks Connect from Publish flow.
- **User Actions:**
  1. Clicks **Connect Instagram**.
  2. Authenticates and grants permissions on Meta's official OAuth screen; selects eligible Professional (Business/Creator) account.
  3. Views connected account identity/status (`I02`); can later click **Disconnect** (`I03`) or **Reconnect** (`I13`).
- **Backend Operations:**
  - Generate OAuth authorization URL with CSRF `state` token.
  - Handle OAuth callback: validate `state`, exchange code for token via Meta APIs, fetch eligible account metadata.
  - Encrypt `OAuthCredential` at rest; store `SocialAccount` linked to `User`.
  - On Disconnect: revoke token where supported and purge/deactivate stored credentials.
- **AI Operations:** None.
- **Expected Output:** Active `SocialAccount` displayed with valid connection status.
- **Failure States:**
  - Personal account (ineligible) or missing Page/Business linkage → clear guidance explaining Meta eligibility requirements and manual download fallback.
  - Denied permissions / CSRF mismatch → safe abort without storing partial credentials.
  - Token expired or revoked externally (`I13`) → transition account status to reauthorization-required and block publish until reconnected.

---

## Journey 6: Instagram Publishing (`I04`–`I05`, `I07`–`I08`, `I10`–`I13`)

- **Starting Point:** User selects an approved `RenderedVideo` (Reel) or `MediaAsset` (Image) and opens Publish Review.
- **User Actions:**
  1. Selects destination connected `SocialAccount`.
  2. Reviews/edits final caption and hashtags (`I07`).
  3. Inspects final media preview.
  4. Clicks explicit **Approve & Publish** button (`I08`).
  5. Monitors publishing status (`I10`) and views Publishing History (`I11`).
- **Backend Operations:**
  1. Verify `A06` ownership, `I13` token validity, and `I08` explicit approval record.
  2. Validate media format constraints for Instagram image/Reel.
  3. Generate temporary, access-controlled/signed fetchable URL for Meta (`OD13`).
  4. Create Meta media container (`SocialPost` / `PublishingLog`), poll/check container processing status, then execute publish endpoint.
  5. Record platform media ID, permalink (if returned), status, and timestamps in `PublishingLog`.
- **Expected Output:** Published Instagram post/Reel with persisted permalink and `PUBLISHED` status.
- **Failure States:**
  - Hosted media URL inaccessible to Meta → detect/report media-fetch error; do not mark published.
  - Token expired/revoked mid-flight → pause/fail safely, prompt reauthorization.
  - Meta accepted publish but network response lost → mark `OUTCOME_UNCERTAIN` (`Section 13`), avoid blind duplicate retries, reconcile status (`I12` in P1 / manual verification in P0).
  - Meta API unavailable / App Review pending → preserve asset & caption for manual download + copy-caption fallback.
