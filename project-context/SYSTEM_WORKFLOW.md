# AI Creator Studio — Complete System Workflow

> **Source of Truth:** PRD Draft v1.0 (Sections 3, 5, 6, 7, 8, 9, 12, 13, 14, 15).  
> Defines end-to-end inter-module communication, sync vs. async execution, persistence checkpoints, external API calls, mandatory human approvals, and failure transitions.

---

## 1. End-to-End System Flow Diagram

```text
USER
  │
  ▼ (Sync: Auth API + PostgreSQL)
[M1] AUTHENTICATION & OWNERSHIP (A01–A03, A06)
  │
  ▼ (Sync: Workspace API + PostgreSQL)
[M2] DASHBOARD & WORKSPACE (D01–D04)
  │
  ▼
CREATE / OPEN PROJECT (D02)
  │
  ├───────────────────────────────────────────────┐
  ▼                                               ▼
[M3] AI VIDEO STUDIO (V01–V22)              [M4] SOCIAL STUDIO (S01–S10)
  │                                               │
  ├─► Brief & Settings (V01–V04)                  ├─► Social Brief (S01)
  │     │ (Sync: P1 Validation + Usage Check)     │     │
  ├─► [M8] Enqueue Phase-A Job                    │     ├─► Reel (S04) ──► Reuses [M3] Pipeline
  │     │ (Async: [M6] LLM Adapter)               │     │
  │     ├─► P2 Prompt Plan (V05)                  │     └─► Image Post (S02)
  │     └─► P3 Script Gen (V06)                   │           │ (Async/Sync: [M6] Image + LLM Caption)
  │           │                                   │           ▼
  │     [MANDATORY HUMAN GATE: V07]               │     Edit Caption & Manual Hashtags (S05, S08)
  │     User edits/approves script & chooses:     │           │
  │       (a) Auto-generate P4->P10 immediately   │           ▼
  │       (b) Pause after P4 to edit storyboard   │     Preview & Download (S09–S10)
  │           │ (Blocks P4–P9 until approved)     │
  ├─► [M8] Enqueue Phase-B Job                    │
  │     │                                         │
  │     ├─► P4 Storyboard (V08) [M6 LLM]          │
  │     ├─► P5 Scene Visuals (V09) [M6 Image]     │
  │     ├─► P6 Voiceover (V12) [M6 TTS -> Dur]    │
  │     ├─► P7 Subtitle Timing (V16) [M6 STT/Align]
  │     ├─► P8 Audio Prep (V14) [M7 Mix/Duck]     │
  │     ├─► P9 Video Render (V17) [M7 Remotion+FFmpeg]
  │     ├─► P10 Quality Validation [M7 Probe/Gates]
  │     └─► P11 Delivery [Storage + RenderedVideo]│
  │           │                                   │
  │           ▼                                   │
  │     Preview & Download (V18–V19)              │
  │           │                                   │
  └───────────┴───────────────┬───────────────────┘
                              │
                              ▼
                    [M2] MEDIA LIBRARY (D03)
                     (Reusable Assets)
                              │
              ┌───────────────┴───────────────┐
              ▼                               ▼
     MANUAL FALLBACK                  [M5] INSTAGRAM INTEGRATION (I01–I13)
     Download Media +                  1. Connect Meta OAuth (I01–I03, I13)
     Copy Caption (S10, V19)           2. Compose & Edit Caption/Hashtags (I07)
                                       3. [MANDATORY HUMAN GATE: Explicit Approval (I08)]
                                       4. Generate Backend-Signed Cloudinary Delivery URL (Server Only)
                                       5. Create Container -> Poll -> Publish (I04–I05)
                                       6. Record Platform ID / Permalink / Log (I10–I11)
```

---

## 2. Module Interaction & Execution Matrix

| Operation | Initiating Module | Target / Dependent Modules | Execution Mode | DB Writes (`PostgreSQL`) | External APIs | Human Gate? | Failure Behavior |
| :--- | :--- | :--- | :--- | :--- | :--- | :---: | :--- |
| Register / Verify / Login | M1 Auth | DB | **Sync** | `User`, `UserSession` | Email verification delivery (`PENDING`) | Email verification | Return safe error; reject duplicate email (`A01`–`A02`). |
| Dashboard / Project CRUD | M2 Workspace | M1 (Auth/Ownership), M9 (Usage) | **Sync** | `Project` | None | No | Return validation/auth error; never block on background jobs. |
| Brief Submit & Validation (`P1`) | M3 Video Studio / M4 Social | M1 (`A06`), M9 (Quota check), M8 (Queue) | **Sync** | `Project`, `GenerationJob`, `JobStage(P1)` | None | No | Reject invalid presets or over-quota requests before calling AI. |
| Prompt Plan (`P2`) & Script Gen (`P3`) | M8 Job Worker | M6 (LLM), M9 (`UsageRecord`) | **Async** | `JobStage(P2,P3)`, `Script`, `UsageRecord` | LLM API (`OD04`) | **Yes (`V07`)** | Persist error on `JobStage`; keep brief; allow bounded retry. |
| Script Edit & Approval (`V07`) | M3 Video Studio | M1 (`A06`), M8 (Trigger Phase B) | **Sync** | `Script`, `GenerationJob` | None | **Mandatory** | Block `P4`–`P9` until explicit approval stored. |
| Storyboard (`P4`) | M8 Job Worker | M6 (LLM), M9 (`UsageRecord`) | **Async** | `JobStage(P4)`, `Scene[]`, `UsageRecord` | LLM API (`OD04`) | Optional review | Persist error; retain approved `Script`. |
| Scene Visuals (`P5`) | M8 Job Worker | M6 (Image / opt. Video), Storage, M9 | **Async** | `JobStage(P5)`, `Scene`, `MediaAsset`, `UsageRecord` | Image API (`OD05`), Video API (`OD06`) | No | Keep successful scenes; retry failed scene/stage only (`Section 13`). |
| Voiceover (`P6`) & Subtitles (`P7`) | M8 Job Worker | M6 (TTS, STT), M7 (Probe), Storage, M9 | **Async** | `JobStage(P6,P7)`, `MediaAsset`, `Scene.duration`, `UsageRecord` | TTS API (`OD07`), STT API (`OD08`) | No | Keep visuals from `P5`; retry `P6`/`P7` only. |
| Audio Prep (`P8`), Render (`P9`), QC (`P10`) | M8 Job Worker | M7 (Remotion + FFmpeg), Storage | **Async** | `JobStage(P8–P10)`, `RenderedVideo`, `Notification` | None (compute local/worker) | No | Keep all generated visuals/audio; retry render only. |
| Preview / Download (`P11`) | M2 / M3 / M4 | M1 (`A06`), Storage | **Sync** | Read `RenderedVideo` / `MediaAsset` | Server-side Cloudinary `authenticated` proxy stream (`Range` 206 supported) | User inspection | Refuse serving unvalidated/failed renders or unowned assets. |
| Instagram OAuth (`I01`–`I03`) | M5 Instagram | M1 (`A06`), Security/Encryption | **Sync** (redirect + callback) | `SocialAccount`, `OAuthCredential` (encrypted) | Meta OAuth Endpoints (`OD14`) | Meta Consent | Abort cleanly on CSRF/denial/ineligible account; show guidance. |
| Instagram Publish (`I04`–`I05`, `I08`) | M5 Instagram | M1 (`A06`), M2 (Assets), Storage, M8 | **Sync approval → Async/Queued publish** | `SocialPost`, `PublishingLog`, `Notification` | Meta Graph/IG Publishing APIs (`OD14`–`OD15`) | **Mandatory (`I08`)** | Mark `outcome-uncertain` if response lost; reconcile before retry; fallback to manual download. |
| Account Deletion (`A05`) | M1 Auth | M2 (Projects/Media), M5 (Revoke), Storage | **Sync request → Async cleanup** | Purge/retain per `OD20` | Meta revocation/deletion callback (`OD20`) | Confirmation | Log cleanup failure for admin/retry; revoke tokens immediately. |

---

## 3. Critical Synchronization & Data Flow Rules (`PRD-DEFINED`)

1. **No Blocking Web Requests for Media Generation:** All AI generation, audio processing, rendering, and Meta container polling run outside HTTP request handlers via background workers (`Section 8.1`, `Section 11`).
2. **Stage Persistence Before Next Step (`V22`):** Each pipeline stage `P1`–`P11` writes its inputs, outputs, status, attempt count, timestamps, and error payload to `JobStage` so upstream outputs are never discarded on downstream failure.
3. **Narration Duration Drives Scene Timing (`Section 6.5`):** `P9` composition must never assume fixed equal scene lengths; actual measured duration from `P6` determines scene timeline length and `P7` subtitle offsets.
4. **Platform-Neutral Core:** `[M3]` and `[M4]` produce `MediaAsset` and `RenderedVideo` entities owned by `Project`. `[M5]` Instagram Integration consumes approved assets via `SocialPost`, leaving `[M3]`/`[M4]` usable with zero social accounts connected.
