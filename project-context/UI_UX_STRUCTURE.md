# AI Creator Studio — UI/UX Structure

> **Source of Truth:** PRD Draft v1.0 (Sections 5, 6, 7, 15).  
> Every screen below maps strictly to PRD Section 7 requirements without inventing unapproved features.

---

## 1. Global UX & Asynchronous State Rules (`PRD-DEFINED` — Section 7)

Every asynchronous screen must explicitly distinguish at least:
1. **Queued** (`PENDING`)
2. **Processing** (friendly progress label + internal stage status)
3. **Completed** (`COMPLETED` / `PUBLISHED`)
4. **Failed** (`FAILED` with actionable error & next step)
5. **Outcome-Uncertain** (`OUTCOME_UNCERTAIN` for external calls like Meta publish timeouts)

All screens must include **Loading**, **Empty**, **Validation**, and **Actionable Error** states.

---

## 2. Application Navigation Structure (`PROPOSED` from PRD Section 7 Screens)

- **Public Routes:** Authentication (Sign In / Register / Email Verification)
- **Authenticated Workspace Shell:**
  - **Dashboard** (`D01`)
  - **Projects** (`D02`, `D04`) → opens Project Workspace:
    - Project Setup (`V01`–`V04`, `S01`)
    - AI Video Studio Flow: Script Editor (`V06`–`V07`) → Storyboard Editor (`V08`) → Scene Assets (`V09`) → Audio & Subtitles (`V12`, `V14`, `V16`) → Render Workspace (`V17`–`V19`, `P10`)
    - Social Studio (`S02`, `S04`, `S05`, `S08`–`S10`) → Publish Review (`I07`–`I08`, `I10`–`I11`)
  - **Media Library** (`D03`)
  - **Connections / Instagram** (`I01`–`I03`, `I13`)
  - **Account / Settings** (`A05` Deletion; `A04` scope `PENDING`)

---

## 3. Screen-by-Screen Specifications (14 Required Screen Groups)

### 3.1 Authentication Screens (`A01`–`A03`)
- **Purpose:** Registration, email verification, and login.
- **Main Components:** Login form, Register form, Verification confirmation/resend UI.
- **User Actions:** Submit credentials, register, trigger/verify email.
- **Data Displayed:** Validation feedback, verification instructions.
- **States:** Loading (submitting), Validation (duplicate email/weak input), Error (safe generic invalid credentials), Success (redirect to Dashboard).
- **Navigation:** Unauthenticated users redirected here; authenticated users redirected to Dashboard.

### 3.2 Dashboard (`D01`)
- **Purpose:** Workspace entry point showing creation shortcuts, recent work, and quota status.
- **Main Components:** Create Project CTA, Recent Projects list, Recent Activity feed (`D04`), Usage Summary widget (`Section 12`), Connected Instagram badge (`I02`).
- **User Actions:** Click Create Project, open recent project, inspect usage/status.
- **States:** Loading (skeletons), Empty ("Create your first project" onboarding state), Error (non-blocking retry banner), Success (live summary).

### 3.3 Project Setup (`V01`–`V04`, `S01`)
- **Purpose:** Capture topic, title, context, target format (Video / Reel / Social Image Post), and configurable presets.
- **Main Components:** Title/Topic/Context inputs, Format selector, Duration/Language/Aspect Ratio/Style preset selectors, Submit / Save Draft buttons.
- **User Actions:** Fill brief, save draft (`D02`), start AI generation (`P1`–`P3`).
- **States:** Loading (validating/submitting), Validation (missing required fields, disallowed preset), Error (quota exceeded warning), Success (navigate to Script Editor or Social Studio).

### 3.4 Script Editor (`V06`–`V07`)
- **Purpose:** Review, edit, regenerate, and **explicitly approve** the generated narration script before costly media generation, choosing immediate auto-generation or storyboard review first.
- **Main Components:** Structured narration editor (intro/body/conclusion), Regenerate Script button (with limit warning), Save Draft button, explicit approval choice controls (**Approve & Auto-Generate Video** vs. **Approve & Edit Storyboard First**), status badge.
- **User Actions:** Edit text, save changes, regenerate script, approve script with chosen execution mode (`auto` vs. `review storyboard`).
- **States:** Queued/Processing (generating script), Empty (prompt to generate), Validation (empty script cannot be approved), Error (LLM failure with retry), Success (approval recorded → either tracks full auto-pipeline or opens Storyboard Editor for review).

### 3.5 Storyboard Editor (`V08`)
- **Purpose:** Display and refine ordered scenes split from the approved script (either viewed post-auto-generation or edited interactively before media generation when the user opts to review storyboard first).
- **Main Components:** Ordered `Scene` cards showing `order`, `narration`, `visual_prompt`, `estimated_duration`, and `status`; **Generate Video / Scene Visuals** CTA (when paused for storyboard edits).
- **User Actions:** Inspect scene sequence, edit scene narration/visual prompts/order before media generation, trigger Phase-B generation (`P5`–`P10`).
- **States:** Loading/Processing (splitting storyboard), Awaiting Storyboard Approval (editable), Empty (requires approved script first), Error (LLM parse failure), Success (scenes persisted).

### 3.6 Scene Management / Scene Assets (`V09`, `V20` P1)
- **Purpose:** View generated/retrieved scene visuals and manage scene-asset links.
- **Main Components:** Per-scene visual preview cards, asset provenance label (still image vs. future AI clip), status indicator (`pending`, `processing`, `completed`, `failed`), replace/regenerate action (`V20` P1 / upload fallback).
- **User Actions:** Preview each scene image, swap/upload asset from Media Library, regenerate single scene (when P1 enabled).
- **States:** Queued/Processing (per-scene progress), Empty (waiting for visual generation), Error (single-scene failure highlighted without hiding successful scenes), Success (all scenes ready).

### 3.7 Audio & Subtitles Workspace (`V12`–`V14`, `V16`)
- **Purpose:** Review generated voiceover, select licensed background music, and inspect synchronized subtitles.
- **Main Components:** Narration audio player + measured duration readout, Voice option controls (`V13` P1 capability-gated), Licensed Music selector + volume balance preview (`V14`), Subtitle timeline/SRT preview + safe-area check status (`V16`).
- **User Actions:** Play narration, pick music track, inspect caption timings/text.
- **States:** Processing (TTS/alignment running), Empty (requires approved narration), Error (TTS/alignment stage failed — keeps visuals intact), Success (audio & subtitles ready for render).

### 3.8 Video Rendering Workspace (`V17`, `P9`–`P10`, `V22`)
- **Purpose:** Track composition progress, display stage-by-stage status (`P1`–`P11`), surface errors, and allow retry (`V22` P1 UI).
- **Main Components:** Overall friendly progress bar, detailed stage status tracker (`VALIDATING` → `QUALITY_CHECK`), error log summary, Retry Failed Stage button (`P1`), Cancel Job button.
- **User Actions:** Monitor progress, cancel job, retry eligible failed stage (`P1`), open completed video.
- **States:** Queued, Processing (per-stage indicators), Failed (clear stage failure message preserving upstream assets), Success (`COMPLETED` → link to Video Preview).

### 3.9 Video Preview & Delivery (`V18`–`V19`, `P11`)
- **Purpose:** Play back the QC-validated MP4 and provide download or social publishing handoff.
- **Main Components:** HTML5 video player, Video metadata & Quality Gate pass summary (`Section 15.1`), **Download MP4** button (`V19`), **Prepare Instagram Reel** button (`S04`/`I05`).
- **User Actions:** Watch full video with audio & subtitles, download file locally, send to Publish Review.
- **States:** Loading (fetching signed playback URL), Error (QC gate failure details or expired URL refresh), Success (playable video ready).

### 3.10 Social Studio (`S01`–`S10`)
- **Purpose:** Create, edit, preview, and download Instagram image posts and Reels from a brief or shared project assets.
- **Main Components:** Social brief inputs, Format toggle (Image Post / Reel), Image preview/editor, Editable Caption textarea (`S05`), Manual Hashtag input (`S06` manual in P0; AI tags/CTA `P1`), Preview card (`S09`), Download Asset & Copy Caption buttons (`S10`), Send to Publish Review CTA.
- **User Actions:** Generate post/caption, edit text/hashtags, swap image, preview, download/copy, proceed to publish.
- **States:** Processing (generating image/caption), Empty, Validation (missing media/caption limits), Error (provider failure with draft preserved), Success.

### 3.11 Instagram Connection Screen (`I01`–`I03`, `I13`)
- **Purpose:** Authorize, monitor, reconnect, or disconnect an eligible Instagram Professional account.
- **Main Components:** Connection status badge, Account username/type/ID display (`I02`), **Connect Instagram** OAuth button (`I01`), **Reconnect** button (shown on expiry/revocation `I13`), **Disconnect** button with confirmation (`I03`), Meta eligibility notice.
- **User Actions:** Launch Meta OAuth flow, reconnect expired token, disconnect account.
- **States:** Loading (OAuth exchange), Empty (no account connected + eligibility info), Error (personal account ineligible / permission denied / expired token), Success (active connection).

### 3.12 Publish Review & History (`I04`–`I05`, `I07`–`I12`)
- **Purpose:** Enforce explicit pre-publish human confirmation (`I08`), show publishing progress, and log historical attempts (`I10`–`I11`).
- **Main Components:** Target Instagram account selector, Final media preview, Editable final caption & hashtags (`I07`), Explicit **Approve & Publish** confirmation control (`I08`), Status tracker (`queued`, `processing`, `published`, `failed`, `outcome-uncertain`), Publishing History table (status, platform ID, permalink, timestamps), **Manual Download & Copy Caption Fallback** panel.
- **User Actions:** Confirm final review, publish, view permalink, fall back to manual download on API failure.
- **States:** Queued, Processing (Meta container polling), Outcome-Uncertain (explicit warning + prevent duplicate clicks), Failed (actionable Meta error + manual fallback), Success (Published + permalink link).

### 3.13 Media Library (`D03`)
- **Purpose:** Central repository of generated and uploaded images, audio, subtitles, and rendered videos linked to projects.
- **Main Components:** Asset grid/list showing type badge, project link, creation date, preview modal, download/reuse/delete actions. *(Search/filter controls noted as P1 in Section 7.)*
- **States:** Loading, Empty ("No assets yet"), Error (failed load/delete), Success.

### 3.14 Account & Settings (`A05`, Connected Instagram `I01`–`I03`)
- **Purpose:** Strictly limited in MVP to **Connected Instagram management (`I01`–`I03`, final phase)** and **Account Deletion (`A05`)** — no general profile/admin settings (`APPROVED`).
- **Main Components:** Connected Instagram shortcut (`I01`–`I03`), **Delete Account** workflow with explicit warning & retention summary (`OD20`).
- **States:** Loading, Confirmation modal, Error, Success (logout & cleanup initiated).
