# AI Creator Studio — API Inventory

> **Source of Truth:** PRD Draft v1.0 (Sections 5, 6, 7, 8, 12, 13, 14).  
> **Scope Rule:** Inventories required API groups, contracts, auth, DB/external interactions, and error behavior without writing application code or prematurely locking REST path conventions.

---

## 1. Cross-Cutting API Rules (`PRD-DEFINED`)
- **Authentication & Ownership (`A03`, `A06`):** Every protected endpoint validates `UserSession` and verifies `resource.userId === currentUser.id`.
- **Non-Blocking Execution (`Section 8.1`, `11`):** AI generation, audio synthesis, rendering, and Meta container publishing return immediately with a job/status identifier; never hold HTTP requests open for long-running tasks.
- **Safe Error Handling (`A02`, `Section 7`):** Never return raw stack traces, internal credentials, or upstream provider keys in API responses.

---

## 2. API Group Inventory

### Group 1: Authentication APIs (`A01`–`A03`) — `P0`
- **Purpose:** Account registration, email verification, credential login, logout, current session lookup.
- **Expected Request:** Registration payload (`email`, `password`, etc.); verification token/code; login credentials.
- **Expected Response:** Safe confirmation message; session cookie/token + minimal `User` summary; safe generic auth error on failure.
- **Auth Requirement:** Public for register/verify/login; authenticated for logout & `me`.
- **DB Interaction:** Create/verify `User`; create/validate/revoke `UserSession`.
- **External Integration:** Email verification delivery service (`PENDING`).
- **Error Handling:** Reject duplicate email (`409`-style safe message), unverified account block, invalid credentials (`401` safe error), rate-limit abuse protection.

### Group 2: User & Account APIs (`A05`, `D01` usage summary) — `P0` (`A04` settings `PENDING`)
- **Purpose:** Account deletion request (`A05`), profile/settings retrieval (`A04` gap), and notification listing (`Notification` entity).
- **Expected Request:** Account deletion confirmation; notification read-state updates.
- **Expected Response:** Deletion confirmation / scheduled cleanup status; user account summary.
- **Auth Requirement:** Authenticated (`A03` + `A06`).
- **DB Interaction:** Read/update `User`, `Notification`; initiate cascade/retention cleanup (`OD20`).
- **External Integration:** Meta token revocation / data deletion callback (`OD20`).
- **Error Handling:** Require re-confirmation before destructive deletion; log incomplete external cleanups.

### Group 3: Project APIs (`D01`–`D04`, `V01`–`V04`) — `P0`
- **Purpose:** Dashboard summary aggregation (`D01`), project CRUD (`D02`: create, list, open, rename, save draft, delete), project history (`D04`).
- **Expected Request:** Project metadata (`title`, `topic`, `context`, target format, settings presets).
- **Expected Response:** `Project` object(s), recent activity, usage summary, job/publishing history.
- **Auth Requirement:** Authenticated + `A06` ownership check.
- **DB Interaction:** CRUD `Project`; aggregate `GenerationJob`, `RenderedVideo`, `SocialPost`, `UsageRecord`.
- **External Integration:** None.
- **Error Handling:** Validate required fields and configurable preset bounds (`V01`–`V04`); reject deletion conflicts cleanly if active jobs are running (cancel or guard).

### Group 4: AI Generation Orchestration APIs (`V05`, `V06`, `V08`, `V09`–`V16`) — `P0`
- **Purpose:** Trigger Phase-A planning/script generation (`P1`–`P3`) and Phase-B media generation (`P4`–`P8`) after script approval.
- **Expected Request:** Project ID, generation trigger action, optional settings overrides within allowed presets.
- **Expected Response:** `202`-style job acceptance (`jobId`, initial status, stage list).
- **Auth Requirement:** Authenticated + `A06` + `M9` Usage/Quota validation.
- **DB Interaction:** Create `GenerationJob`, initialize `JobStage` rows (`V22`), verify `Script.isApproved === true` before `P4`–`P9`.
- **External Integration:** Enqueues Redis/BullMQ work -> M6 Provider Adapters (LLM, Image, TTS, STT) executed asynchronously by worker.
- **Error Handling:** `400` on invalid brief (`P1`); `403`/`429` on quota/cap exceeded (`Section 12`); `409` if script not yet approved (`V07`).

### Group 5: Script APIs (`V06`, `V07`) — `P0`
- **Purpose:** Retrieve generated script, save user edits, request script regeneration, and submit explicit **Script Approval** (`V07`).
- **Expected Request:** Updated script text; regenerate request; explicit approve action.
- **Expected Response:** Updated `Script` version, approval timestamp, unlocked next-stage readiness.
- **Auth Requirement:** Authenticated + `A06`.
- **DB Interaction:** Read/insert/update `Script`; enforce regeneration limits (`Section 12`); record approval on `Script`/`GenerationJob`.
- **External Integration:** LLM Adapter (only on regeneration via async job).
- **Error Handling:** Prevent post-approval silent mutations without resetting downstream state; enforce max script regenerations.

### Group 6: Storyboard & Scene APIs (`V08`, `V09`, `V20`) — `P0` (`V20` is `P1`)
- **Purpose:** Retrieve ordered `Scene` plan (`V08`), edit scene prompts/order, inspect scene assets, and trigger single-scene regeneration (`V20`, `P1`).
- **Expected Request:** Scene updates (`narration`, `visualPrompt`, `cameraDirection`, `transition`); P1 scene regeneration request.
- **Expected Response:** Ordered `Scene[]` with attached `MediaAsset` URLs and per-scene status.
- **Auth Requirement:** Authenticated + `A06`.
- **DB Interaction:** Read/update `Scene`, `MediaAsset`; enforce per-scene regeneration limit (`Section 12`) in P1.
- **External Integration:** Enqueues scene-level Image/TTS job in P1 (`V20`).
- **Error Handling:** Block storyboard modification while scene render is actively locked, or mark scene dirty cleanly.

### Group 7: Media & Library APIs (`D03`, `V12`, `V14`, `V16`) — `P0`
- **Purpose:** List/browse user Media Library (`D03`), upload reference/user media (magic-byte + per-type size limits + user storage quota), list licensed music tracks (`V14`), proxy authenticated preview/Range-seek streams and downloads (`/api/v1/media/:assetId/stream` & `/download`).
- **Expected Request:** Filter params (project, asset type; search/filter may be P1), multipart file upload stream, asset ID (plus optional HTTP `Range` header) for backend-proxied stream/download.
- **Expected Response:** Paginated `MediaAsset` / `RenderedVideo` metadata using internal proxy routes (`/api/v1/media/:id/stream`, `/download`), never exposing raw Cloudinary URLs to the browser.
- **Auth Requirement:** Authenticated + `A06` (never expose Cloudinary URLs or unauthenticated guessable URLs — Section 14).
- **DB Interaction:** Read/create/delete `MediaAsset`, `RenderedVideo`; track user stored bytes against `MAX_USER_STORAGE_MB` (`Section 12`).
- **External Integration:** Local filesystem stream (`dev`) or **Cloudinary** `type: "authenticated"` backend proxy (`OD13`).
- **Error Handling:** Reject unsupported MIME types/sizes, storage quota exceeded, or unowned asset access (`403`/`404`).

### Group 8: Video Rendering APIs (`V17`–`V19`, `P9`–`P11`) — `P0`
- **Purpose:** Trigger Remotion/FFmpeg composition (`P9`), inspect quality gate results (`P10`), retrieve rendered video preview/download (`V18`–`V19`).
- **Expected Request:** Project/job ID, render profile/format confirmation, audio/subtitle selections.
- **Expected Response:** Render job ID/status; completed `RenderedVideo` metadata + QC summary + preview/download URL.
- **Auth Requirement:** Authenticated + `A06`.
- **DB Interaction:** Verify all required scene assets, narration, and subtitles exist; create/update `JobStage(P9–P10)` and `RenderedVideo`.
- **External Integration:** Enqueues worker job -> Remotion + FFmpeg (`M7`).
- **Error Handling:** Preserve upstream media assets on render failure (`Section 13`); refuse download/publish if `P10` QC failed.

### Group 9: Social Studio APIs (`S01`–`S11`) — `P0` (`S03`, `S06` AI, `S07`, `S11` are `P1`)
- **Purpose:** Manage social briefs (`S01`), generate single image post (`S02`), spawn Reel job (`S04`), generate/edit captions (`S05`), edit manual hashtags (`S06` manual), preview & export (`S08`–`S10`).
- **Expected Request:** Social brief, target format, caption/hashtag edits, media selection.
- **Expected Response:** `SocialPost` draft with linked `MediaAsset`/`RenderedVideo`, caption, hashtags, preview state.
- **Auth Requirement:** Authenticated + `A06`.
- **DB Interaction:** CRUD `SocialPost`; link `Project` and `MediaAsset`/`RenderedVideo`; record `UsageRecord` for AI copy/image calls.
- **External Integration:** LLM Adapter (`S05`), Image Adapter (`S02`), M3 pipeline (`S04`).
- **Error Handling:** Preserve editable draft if AI caption/image call fails; enforce usage caps.

### Group 10: Instagram Integration APIs (`I01`–`I13`) — `P0` (`I06`, `I09`, `I12` are `P1`)
- **Purpose:** Meta OAuth initiation & callback (`I01`), connection status (`I02`), disconnect (`I03`), explicit publish approval & trigger (`I04`, `I05`, `I07`, `I08`), publish status/history (`I10`, `I11`), token status/reconnect (`I13`).
- **Expected Request:** OAuth state/code callback; publish request (`socialPostId`, `socialAccountId`, `explicitApproval: true`, caption/hashtags). *(P1: `scheduledFor`, `timezone`, manual retry trigger.)*
- **Expected Response:** Connected `SocialAccount` summary; publish job status (`queued`, `processing`, `published`, `failed`, `outcome-uncertain`); `PublishingLog` history with permalink.
- **Auth Requirement:** Authenticated + `A06` + OAuth CSRF `state` validation on callback.
- **DB Interaction:** Manage encrypted `OAuthCredential`, `SocialAccount`, `SocialPost`, `PublishingLog` (with idempotency key), `ScheduledPost` (P1).
- **External Integration:** Meta OAuth + Instagram Platform Content Publishing APIs (`OD14`, `OD15`) + temporary fetchable storage URL (`OD13`).
- **Error Handling:** Handle expired/revoked tokens (`I13`), inaccessible media URL, Meta rate limits, and lost publish responses (`outcome-uncertain`, preventing blind duplicate retries).

### Group 11: Job Management APIs (`V21`, `V22`, `D04`) — `P0` (`V22` Retry UI is `P1`)
- **Purpose:** Poll/stream `GenerationJob` and `JobStage` statuses, view error details and history (`V21`), cancel active jobs (`CANCELLED`), and trigger stage retry/resume (`V22` P1 UI).
- **Expected Request:** Job ID or Project ID filter; cancel or retry-stage command.
- **Expected Response:** Standardized state (`queued`, `processing`, `awaiting_approval`, `completed`, `failed`, `outcome_uncertain`, `cancelled`) + stage breakdown.
- **Auth Requirement:** Authenticated + `A06`.
- **DB Interaction:** Read `GenerationJob`, `JobStage`; update cancellation/retry flags in BullMQ & DB.
- **Error Handling:** Prevent retrying an already-succeeded stage unnecessarily; respect bounded retry limits (`Section 13`).

### Group 12: Usage and Cost APIs (`D01`, `Section 12`) — `P0` foundation (`Admin alerts PENDING`)
- **Purpose:** Return user quota consumption, remaining limits, storage usage, and cost/usage summary; internal/admin usage reporting (`Section 12`).
- **Expected Request:** Current user scope (or admin report filters — `PENDING`).
- **Expected Response:** Generation counts, remaining caps, storage used, warning flags.
- **Auth Requirement:** Authenticated + `A06` (strict admin role check if admin endpoints are added).
- **DB Interaction:** Aggregate `UsageRecord` and `MediaAsset`/`RenderedVideo` sizes.
- **Error Handling:** Distinguish provider-billed failures vs. internal system failures in quota math.
