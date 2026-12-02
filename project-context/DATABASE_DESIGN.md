# AI Creator Studio — Database & Entity Design

> **Source of Truth:** PRD Draft v1.0 (Sections 6.5, 9, 12, 13, 14).  
> **Important Rule:** PRD Section 9 explicitly notes that *exact fields, indexes, and relationships belong in technical design*. Below, `PRD-DEFINED` identifies concepts/attributes explicitly named in the PRD, while `PROPOSED` marks normalized schema attributes/FKs for stakeholder review. ORM selection (`OD11`: Prisma vs. Drizzle vs. SQL) remains `PENDING`.

---

## 1. Conceptual Entity Relationship Diagram (ERD)

```text
User 1 ──< * UserSession
User 1 ──< * BrandKit          (MVP inclusion PENDING - OD18)
User 1 ──< * SocialAccount 1 ── 1 OAuthCredential
User 1 ──< * Notification
User 1 ──< * UsageRecord
User 1 ──< * Project
               │
               ├──< * Script
               ├──< * Scene ──> 0..1 MediaAsset (visual/audio ref)
               ├──< * GenerationJob 1 ──< * JobStage
               ├──< * MediaAsset
               ├──< * RenderedVideo ──> 1 GenerationJob
               └──< * SocialPost
                      ├──> 0..1 MediaAsset / RenderedVideo
                      ├──> 0..1 SocialAccount
                      ├──< 0..1 ScheduledPost (P1 - OD16)
                      └──< * PublishingLog
```

---

## 2. Entity Specifications (All 17 Required Entities)

### 2.1 `User` (`PRD-DEFINED`)
- **Purpose:** Core account identity and preferences.
- **Attributes:**
  - `PRD-DEFINED`: email, password hash, verification status (`A01`–`A02`), account deletion request/status (`A05`).
  - `PROPOSED`: `id (UUID)`, `name`, `emailVerifiedAt`, `deletedAt`, `createdAt`, `updatedAt`.
- **Ownership & Lifecycle:** Root owner of all workspace entities; follows `OD20` deletion/retention rules.

### 2.2 `UserSession` (`PRD-DEFINED`)
- **Purpose:** Manage active authenticated sessions, expiry, and logout revocation (`A03`).
- **Attributes:**
  - `PRD-DEFINED`: session identity, expiration (`A03`).
  - `PROPOSED`: `id`, `userId (FK -> User)`, `tokenHash`, `expiresAt`, `revokedAt`, `createdAt`.
- **Relationships:** Many-to-one with `User`.

### 2.3 `Project` (`PRD-DEFINED`)
- **Purpose:** User-owned content container grouping brief, settings, scripts, scenes, assets, videos, and social posts.
- **Attributes:**
  - `PRD-DEFINED`: `title` (`V01`), `topic` (`V02`), `context` (`V03`), `settings` (duration preset, language, aspect ratio, style — `V04`), `status` / draft state (`D02`).
  - `PROPOSED`: `id`, `userId (FK -> User)`, `brandKitId (FK nullable -> BrandKit)`, `projectType` (video / social / hybrid), `createdAt`, `updatedAt`.
- **Ownership:** Strictly scoped to `userId` (`A06`).

### 2.4 `GenerationJob` (`PRD-DEFINED`)
- **Purpose:** Track an end-to-end AI/media pipeline execution (`P1`–`P11`) for a project.
- **Attributes:**
  - `PRD-DEFINED`: overall `status` (`PENDING`, `VALIDATING`, `PROMPTING`, `STORYBOARDING`, `GENERATING_VISUALS`, `GENERATING_AUDIO`, `RENDERING`, `QUALITY_CHECK`, `COMPLETED`, `FAILED`, `CANCELLED`, plus `PROPOSED` `AWAITING_APPROVAL`), `attempts`, `error` details (`V21`, `V22`).
  - `PROPOSED`: `id`, `projectId (FK -> Project)`, `userId (FK -> User)`, `currentStage`, `startedAt`, `completedAt`, `createdAt`.
- **Relationships:** Belongs to `Project` & `User`; has many `JobStage` rows.

### 2.5 `JobStage` (`PRD-DEFINED`)
- **Purpose:** Persist inputs, outputs, status, attempts, timestamps, and errors for each individual pipeline stage (`P1`–`P11` / `V22` P0 foundation).
- **Attributes:**
  - `PRD-DEFINED`: stage name/code (`P1`–`P11`), stage `inputs`, stage `outputs`, `status`, `attempts`, `timestamps`, `errors` (`V22`), provider/model metadata (`V21`).
  - `PROPOSED`: `id`, `jobId (FK -> GenerationJob)`, `stageName`, `provider`, `model`, `startedAt`, `finishedAt`.
- **Lifecycle:** Enables bounded retries and resuming from failed stage without losing completed upstream assets.

### 2.6 `Script` (`PRD-DEFINED`)
- **Purpose:** Store generated and user-edited narration script versions (`V06`) and mandatory human approval state (`V07`).
- **Attributes:**
  - `PRD-DEFINED`: editable narration text (intro, body, conclusion — `V06`), approval status (`V07`).
  - `PROPOSED`: `id`, `projectId (FK -> Project)`, `version`, `contentText`, `promptPlanJson`, `isApproved`, `approvedAt`, `createdAt`.
- **Relationships:** Belongs to `Project`; approved `Script` feeds `P4` Storyboard.

### 2.7 `Scene` (`PRD-DEFINED`)
- **Purpose:** Ordered storyboard scene unit (`V08`) linking narration text, visual prompt, estimated/measured duration, and scene assets.
- **Attributes:**
  - `PRD-DEFINED` (PRD & baseline): `order`, `narration`, `visualPrompt`, `estimatedDuration` (`V08`), measured audio duration (`V12`), `status`, asset associations (`V09`).
  - `PROPOSED`: `id (scene_id)`, `projectId (FK -> Project)`, `scriptId (FK -> Script)`, `visualType` (still_image / ai_video), `cameraDirection`, `transition`, `actualAudioDurationMs`, `visualAssetId (FK -> MediaAsset)`, `audioAssetId (FK -> MediaAsset)`.
- **Lifecycle:** Supports targeted scene regeneration (`V20`, P1) without altering sibling scenes.

### 2.8 `MediaAsset` (`PRD-DEFINED`)
- **Purpose:** Reusable metadata record for generated or uploaded images, audio files, music tracks, thumbnails, and subtitle files (SRT/VTT) (`D03`).
- **Attributes:**
  - `PRD-DEFINED`: asset type, project/scene link (`D03`), storage reference, format/dimensions/duration (`Section 15.1`), source/origin (`generated` vs `uploaded` vs `licensed`).
  - `PROPOSED`: `id`, `userId (FK -> User)`, `projectId (FK -> Project)`, `sceneId (FK nullable -> Scene)`, `assetType`, `mimeType`, `storageKey`, `width`, `height`, `durationMs`, `provider`, `model`, `createdAt`.
- **Ownership:** Strictly owned by `userId` (`A06`); stored privately, accessed via controlled URLs.

### 2.9 `RenderedVideo` (`PRD-DEFINED`)
- **Purpose:** Final composed MP4 video artifact produced by `P9` and validated by `P10` quality gates (`V17`–`V19`).
- **Attributes:**
  - `PRD-DEFINED`: video metadata (resolution, aspect ratio, duration, playback/QC pass status — `Section 15.1`), storage location.
  - `PROPOSED`: `id`, `projectId (FK -> Project)`, `userId (FK -> User)`, `jobId (FK -> GenerationJob)`, `storageKey`, `durationMs`, `width`, `height`, `aspectRatio`, `qcStatus`, `qcReportJson`, `hasAiMovingClips` (for transparency), `createdAt`.
- **Relationships:** Links to `Project` and `GenerationJob`; referenced by `SocialPost` for Reel publishing (`S04`, `I05`).

### 2.10 `SocialAccount` (`PRD-DEFINED`)
- **Purpose:** Store connected destination platform account metadata (Instagram Professional Business/Creator first; extensible for future platforms).
- **Attributes:**
  - `PRD-DEFINED`: platform (`instagram`), account identity, connection status (`connected`, `expired`, `revoked`, `disconnected` — `I02`, `I13`).
  - `PROPOSED`: `id`, `userId (FK -> User)`, `platform`, `platformAccountId`, `username`, `accountType`, `status`, `connectedAt`, `updatedAt`.

### 2.11 `OAuthCredential` (`PRD-DEFINED`)
- **Purpose:** Store encrypted OAuth access/refresh tokens and permission/expiry lifecycle metadata (`I01`, `I03`, `I13`, Section 14).
- **Attributes:**
  - `PRD-DEFINED`: encrypted token payload, expiry timestamp, granted permission scopes, revocation status.
  - `PROPOSED`: `id`, `socialAccountId (FK -> SocialAccount)`, `encryptedAccessToken`, `encryptedRefreshToken`, `tokenExpiresAt`, `scopes`, `updatedAt`.
- **Security Rule:** Never exposed to frontend or logged; purged/revoked on disconnect (`I03`) or account deletion (`A05`).

### 2.12 `SocialPost` (`PRD-DEFINED`)
- **Purpose:** Platform-neutral or target-formatted social content package (`S01`–`S10`) containing caption, hashtags, media references, and explicit approval (`I08`).
- **Attributes:**
  - `PRD-DEFINED`: post format (image / Reel / future carousel), caption (`S05`), hashtags (`S06`/`I07`), explicit user approval (`I08`), media reference, destination `SocialAccount`.
  - `PROPOSED`: `id`, `userId (FK -> User)`, `projectId (FK -> Project)`, `socialAccountId (FK nullable -> SocialAccount)`, `postType`, `caption`, `hashtags`, `mediaAssetId`, `renderedVideoId`, `isApprovedForPublish`, `approvedAt`, `status`.

### 2.13 `ScheduledPost` (`PRD-DEFINED` — P1 `I09` / `OD16`)
- **Purpose:** Store future publishing schedule with user timezone (`I09`).
- **Attributes:**
  - `PRD-DEFINED`: scheduled timestamp, user timezone, scheduled job status (`I09`).
  - `PROPOSED`: `id`, `socialPostId (FK -> SocialPost)`, `scheduledForUtc`, `userTimezone`, `status`, `createdAt`.

### 2.14 `PublishingLog` (`PRD-DEFINED`)
- **Purpose:** Immutable audit log of publishing attempts, Meta container IDs, platform post IDs, permalinks, statuses (`queued`, `processing`, `published`, `failed`, `outcome-uncertain`), and reconciliation state (`I10`–`I12`, Section 13).
- **Attributes:**
  - `PRD-DEFINED`: attempt status, platform identifiers, permalink where available, timestamps, error/reconciliation details.
  - `PROPOSED`: `id`, `socialPostId (FK -> SocialPost)`, `socialAccountId (FK -> SocialAccount)`, `idempotencyKey`, `containerId`, `platformMediaId`, `permalink`, `status`, `errorDetails`, `createdAt`, `updatedAt`.

### 2.15 `Notification` (`PRD-DEFINED` — Section 9)
- **Purpose:** Persist user-facing asynchronous updates (job completed, stage failed, publish succeeded/failed, token expiry).
- **Attributes (`PROPOSED`):** `id`, `userId (FK -> User)`, `type`, `title`, `message`, `resourceType`, `resourceId`, `isRead`, `createdAt`.
- *(Gap note: Entity is in Section 9, but no Notification UI/API requirement ID exists in Section 5.)*

### 2.16 `UsageRecord` (`PRD-DEFINED` — Section 9 & 12)
- **Purpose:** Track provider/model usage, token/media units, credits, estimated cost, duration, and outcome per user/project for quota enforcement and cost observability.
- **Attributes:**
  - `PRD-DEFINED` (Section 12): `provider`, `model`, `input/output units`, `credits`, `estimated cost`, `duration`, `result` (distinguishing provider-billed failures vs. internal failures), `user`, `project`.
  - `PROPOSED`: `id`, `userId (FK -> User)`, `projectId (FK nullable -> Project)`, `jobId (FK nullable -> GenerationJob)`, `stageName`, `isProviderBilled`, `createdAt`.

### 2.17 `BrandKit` (`PRD-DEFINED` conceptual entity — `OD18` `PENDING`)
- **Purpose:** Optional store for user brand context, logo, colors, fonts, and tone (`Section 9`, `S01`, `OD18`).
- **Attributes:**
  - `PRD-DEFINED`: brand context, logo, colors, fonts, tone.
  - `PROPOSED`: `id`, `userId (FK -> User)`, `name`, `logoAssetId`, `primaryColorsJson`, `fontsJson`, `toneGuidelines`, `createdAt`.
- **Status:** MVP vs. P1 inclusion is `PENDING` resolution of `OD18`.
