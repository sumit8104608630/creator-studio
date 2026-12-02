# AI Creator Studio — MVP Scope & Release Boundaries

> **Source of Truth:** PRD Draft v1.0 (Sections 4, 5, 15.2, 19, 20).  
> **Rule 4:** Do not implement `P1` or `P2` functionality while `P0` requirements remain incomplete, unless an approved architectural dependency (such as `V22` backend stage persistence) explicitly requires it.

---

## 1. MVP Scope (`P0` — First Usable Release)

### 1.1 Account, Security & Workspace (`PRD-DEFINED`)
- **`A01`** Registration and email verification
- **`A02`** Login with safe error handling
- **`A03`** Session management (auth middleware, logout, expiry)
- **`A05`** Account deletion request & retention/credential cleanup (`OD20` rules pending exact detail)
- **`A06`** Strict user ownership checks on all projects, jobs, assets, and social actions
- **`D01`** Dashboard (create-project CTA, recent projects, recent activity, usage summary)
- **`D02`** Project management (create, open, rename, save, delete; includes saving drafts)
- **`D03`** Media library (generated/uploaded assets linked to projects/scenes)
- **`D04`** Project history (dates, generation status, outputs, failures)

### 1.2 AI Video Studio (`PRD-DEFINED`)
- **`V01`–`V04`** Brief & configurable settings (title, topic, context, duration preset, language, aspect ratio, visual style)
- **`V05`** Prompt enhancement (structured creative plan)
- **`V06`** Editable script generation (intro, body, conclusion)
- **`V07`** Script review & approval gate (hard block before media generation)
- **`V08`** Storyboard generation (ordered scenes with narration, visual prompt, estimated timing)
- **`V09`** Scene visual generation (scene-specific still images)
- **`V11`** Still-image motion animation (pan, zoom, motion, transitions)
- **`V12`** Voiceover TTS + actual audio duration measurement
- **`V14`** Licensed background music mixing balanced against narration
- **`V16`** Timed subtitles aligned to actual audio in readable safe-area layout
- **`V17`** Remotion/FFmpeg video composition
- **`V18`–`V19`** Video preview and download of validated MP4
- **`V21`** Generation history (provider/model, status, outputs, metadata)
- **`V22` (Foundation)** Backend stage-level persistence (inputs, outputs, status, attempts, timestamps, errors)

### 1.3 Social Studio (`PRD-DEFINED`)
- **`S01`** Social content brief (topic, audience, objective, brand context, format)
- **`S02`** Single image post generation, editing, preview, download
- **`S04`** Reel creation reusing the shared AI Video Studio pipeline
- **`S05`** Editable caption generation
- **`S06` (Manual subset)** Manual hashtag entry & editing *(AI hashtag suggestions remain `P1`)*
- **`S08`–`S10`** Content editing, preview, and asset download

### 1.4 Instagram Integration & Automations *(Final Phase — After Core App & Meta Business Account Setup)*
> **Approved Sequencing (`OD14`, `OD15`, `OD16`):** Build the entire core application first with **download + copy-caption export**. Meta/Instagram OAuth, publishing (`I01`–`I05`, `I07`–`I08`, `I10`–`I11`, `I13`), and any automations/scheduling (`I09`) are deferred to the **final build phase** after the user creates a Meta Business Account.
- **`I01`–`I03`** Connect Instagram Professional account via official Meta OAuth, view connection status, disconnect
- **`I04`** Publish single image post (when Meta API access is active)
- **`I05`** Publish Reel (when Meta API access is active)
- **`I07`** Review/edit caption and hashtags prior to publishing
- **`I08`** Explicit user approval gate before publishing
- **`I10`–`I11`** Publishing status & history (platform ID, permalink where available, attempts)
- **`I13`** Token lifecycle (expiry, reauthorization, revoked permissions)
- **Manual Download & Copy-Caption Fallback:** Always functional in MVP even before Meta publishing is connected.

### 1.5 Cross-Cutting MVP Foundations (`PRD-DEFINED` — Sections 11–15)
- **Video Quality Gates (Section 15.1):** Playback, duration/resolution/aspect match, audio presence & non-clipping, narration/music balance, subtitle sync & safe-area fit, platform format compliance.
- **Cost & Usage Controls (Section 12):** Per-user/project caps, duration/scene/image limits, provider cost recording (`UsageRecord`), failure-type accounting, user-visible usage summary.
- **Failure Recovery Rules (Section 13):** Bounded stage retries, preserving completed visuals/scenes/media when later stages fail, marking lost-response Meta publishes as `outcome-uncertain`.

---

## 2. Deferred Features (`P1` / `P2` / Out of Scope)

### 2.1 Next Increment (`P1` — Must Not Block MVP)
- **`V10`** AI-generated moving video clips (optional provider path; fallback-first must still succeed without it)
- **`V13`** Voice customization (voice, speed, tone, language, accent exposed per provider capability)
- **`V20`** Single-scene regeneration without discarding unaffected scenes
- **`V22` (UI)** User-facing retry/resume failed stage UI controls
- **`S03`** Carousel generation
- **`S06` (AI)** AI hashtag suggestions
- **`S07`** Call-to-action (CTA) suggestions
- **`S11`** One-brief multi-format content package (Reel + post/carousel + caption)
- **`I06`** Publish carousel to Instagram
- **`I09`** Scheduled publishing with timezone-aware date/time (`OD16`)
- **`I12`** Safe idempotent publishing retry UI/reconciliation workflow
- **Media Library Search/Filter** (flagged as potentially P1 in Section 7)

### 2.2 Later Enhancements (`P2`)
- **`V15`** Scene-level sound effects
- **`S12`** Content repurposing beyond the initial shared project workflow (Section 4.2 & 20.1)

### 2.3 Explicitly Out of Scope for MVP (`PRD-DEFINED` — Section 4.2)
- YouTube, Facebook, and broad multi-platform direct publishing
- Team collaboration and multi-user workspaces / roles
- Advanced analytics, campaign builder, and automated campaign workflows
- Large-scale AI video generation or unlimited generations
- Template marketplace and user-uploaded executable Remotion code
- Arbitrary user-supplied/unapproved custom configurations outside defined presets

---

## 3. MVP Acceptance Checklist (`PRD-DEFINED` — Section 15.2)

1. User can register, verify email, sign in, and manage owned projects (`A01`–`A03`, `A06`, `D02`).
2. User can enter a brief and receive an editable script (`V01`–`V06`).
3. Script approval is strictly required before expensive media generation (`V07`).
4. System creates a storyboard and scene-specific visuals (`V08`–`V09`).
5. System generates narration and synchronized subtitles (`V12`, `V16`).
6. Remotion/FFmpeg produce a playable MP4 video passing all quality gates (`V11`, `V14`, `V17`, Section 15.1).
7. User can preview and download the final video (`V18`–`V19`).
8. User can create an Instagram image post and Reel using shared assets (`S01`–`S02`, `S04`, `S08`–`S10`).
9. User can edit captions and manual hashtags (`S05`, `S06` manual, `I07`).
10. Eligible user can connect Instagram through official Meta OAuth (`I01`–`I03`, `I13`).
11. Publishing requires explicit approval and stores status/history (`I04`–`I05`, `I08`, `I10`–`I11`), with manual download/copy-caption fallback always working.
12. Failed stages can be persisted/retried without losing successful upstream outputs (`V22`, Section 13).
13. Usage and provider costs are recorded and limits are enforced (Section 12).
14. Ownership checks, secret protection, and account deletion behavior are implemented (`A05`–`A06`, Section 14).
