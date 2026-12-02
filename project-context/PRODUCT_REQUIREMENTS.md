# AI Creator Studio — Product Requirements

> **Source of Truth:** PRD Draft v1.0 (Sections 5, 11, 12, 13, 14, 15, 20).  
> **Note:** Priority `P0` = Essential for MVP; `P1` = Next increment; `P2` = Later enhancement. No `P1`/`P2` feature may be promoted to MVP without explicit stakeholder approval.

---

## 1. Functional Requirements (PRD Section 5)

### 1.1 Account and Security (`A01`–`A06`) — `PRD-DEFINED` (Section 5.1)

| ID | Priority | Status | Requirement | PRD Acceptance Criteria |
| :--- | :---: | :---: | :--- | :--- |
| **A01** | P0 | `PRD-DEFINED` | Registration and verification | User can register with valid details; duplicate email is rejected; verification policy is enforced. |
| **A02** | P0 | `PRD-DEFINED` | Login | Valid credentials create a session; invalid credentials return a safe error. |
| **A03** | P0 | `PRD-DEFINED` | Session management | Protected routes require authentication; logout and expiry work as defined. |
| **A04** | — | `PENDING` (Gap) | *Account settings* | *Omitted from PRD Section 5.1 despite appearing in initial documentation and Module 1 scope; see `PRD_GAP_ANALYSIS.md`.* |
| **A05** | P0 | `PRD-DEFINED` | Account deletion | User can request deletion; associated data and connected credentials follow documented deletion and retention rules (`OD20`). |
| **A06** | P0 | `PRD-DEFINED` | Ownership and access | Every project, job, asset, and publishing action verifies user ownership. |

### 1.2 Dashboard and Workspace (`D01`–`D04`) — `PRD-DEFINED` (Section 5.2)

| ID | Priority | Status | Requirement | PRD Acceptance Criteria |
| :--- | :---: | :---: | :--- | :--- |
| **D01** | P0 | `PRD-DEFINED` | Dashboard | Shows create-project entry point, recent projects, recent activity, and usage summary. |
| **D02** | P0 | `PRD-DEFINED` | Project management | User can create, open, rename, save, and delete owned projects. |
| **D03** | P0 | `PRD-DEFINED` | Media library | Generated and uploaded assets are organized and linked to projects/scenes. *(Note: Section 7 notes search/filter may be P1.)* |
| **D04** | P0 | `PRD-DEFINED` | Project history | Shows project dates, generation status, outputs, and failures. |

### 1.3 AI Video Studio (`V01`–`V22`) — `PRD-DEFINED` (Section 5.3)

| ID | Priority | Status | Requirement | PRD Acceptance Criteria |
| :--- | :---: | :---: | :--- | :--- |
| **V01–V04** | P0 | `PRD-DEFINED` | Brief and settings | User can enter topic (`V02`), title (`V01`), context (`V03`), duration preset, language, aspect ratio, and style (`V04`); approved presets are configurable (`OD02`, `OD03`). |
| **V05** | P0 | `PRD-DEFINED` | Prompt enhancement | System produces a structured creative plan including audience, objective, tone, narrative, and visual direction. |
| **V06** | P0 | `PRD-DEFINED` | Script generation | System creates an editable narration script with logical introduction, body, and conclusion. |
| **V07** | P0 | `PRD-DEFINED` | Script review and approval | User can edit or regenerate; media generation cannot begin until approval is recorded. |
| **V08** | P0 | `PRD-DEFINED` | Storyboard | Approved script is split into ordered scenes with narration, visual prompt, and estimated timing. |
| **V09** | P0 | `PRD-DEFINED` | Scene visuals | System generates or retrieves scene-specific stills and associates assets with scenes. |
| **V10** | P1 | `PRD-DEFINED` | AI moving clips | Optional provider path; failure or unavailability must not prevent still-image workflow (`OD06`). |
| **V11** | P0 | `PRD-DEFINED` | Image animation | Still images can be animated using pan, zoom, motion, and transitions. |
| **V12** | P0 | `PRD-DEFINED` | Voiceover | TTS produces narration audio and the system measures actual duration. |
| **V13** | P1 | `PRD-DEFINED` | Voice customization | Expose voice, speed, tone, language, and accent only where provider supports them. |
| **V14** | P0 | `PRD-DEFINED` | Background music | Use licensed music and balance it against narration. |
| **V15** | P2 | `PRD-DEFINED` | Sound effects | Optional scene-level sound effects. |
| **V16** | P0 | `PRD-DEFINED` | Subtitles | Create timed captions aligned to actual audio; ensure readable safe-area layout. |
| **V17** | P0 | `PRD-DEFINED` | Composition | Combine scenes, motion, transitions, narration, music, and subtitles. |
| **V18–V19** | P0 | `PRD-DEFINED` | Preview and download | User can preview (`V18`) and download (`V19`) a validated playable video. |
| **V20** | P1 | `PRD-DEFINED` | Scene regeneration | User can regenerate a single scene without discarding other successful outputs. |
| **V21** | P0 | `PRD-DEFINED` | Generation history | Retain provider/model, date, status, output, and processing metadata. |
| **V22** | P0 (foundation) / P1 (UI) | `PRD-DEFINED` | Stage persistence & retry/resume | Persist inputs, outputs, status, attempts, timestamps, and errors for each stage (P0); retry/resume UI is P1. |

### 1.4 Social Studio (`S01`–`S12`) — `PRD-DEFINED` (Section 5.4 & 20.1)

| ID | Priority | Status | Requirement | PRD Acceptance Criteria |
| :--- | :---: | :---: | :--- | :--- |
| **S01** | P0 | `PRD-DEFINED` | Social content brief | User can specify topic, audience, objective, brand context, and target format. |
| **S02** | P0 | `PRD-DEFINED` | Single image post | Generate, edit, preview, and download an image post. |
| **S03** | P1 | `PRD-DEFINED` | Carousel | Generate multiple related carousel assets. |
| **S04** | P0 | `PRD-DEFINED` | Reel creation | Create a Reel using the shared video pipeline. |
| **S05** | P0 | `PRD-DEFINED` | Caption generation | Generate editable caption text. |
| **S06** | P1 | `PRD-DEFINED` | Hashtag suggestions | AI hashtag suggestions are optional (`P1`); manual hashtag entry/editing is available in `P0`. |
| **S07** | P1 | `PRD-DEFINED` | CTA suggestions | Suggest calls to action. |
| **S08–S10** | P0 | `PRD-DEFINED` | Edit, preview, download | User can edit content (`S08`), preview final output (`S09`), and download assets (`S10`). |
| **S11** | P1 | `PRD-DEFINED` | One-brief package | One brief can produce a Reel plus post/carousel/caption package. *(Canonical ID; replaces duplicate `X01`.)* |
| **S12** | P2 / Deferred | `PRD-DEFINED` (Gap) | Content repurposing | Referenced in Section 20.1 as canonical ID (replacing `X04`) and Section 4.2 ("Advanced repurposing beyond the initial shared project workflow"), though omitted from Table 5.4. |

### 1.5 Instagram Integration (`I01`–`I13`) — `PRD-DEFINED` (Section 5.5)

| ID | Priority | Status | Requirement | PRD Acceptance Criteria |
| :--- | :---: | :---: | :--- | :--- |
| **I01–I03** | P0 | `PRD-DEFINED` | Connect, view, disconnect | Use official Meta authorization (`I01`); show connection status (`I02`); allow disconnect (`I03`). |
| **I04** | P0 | `PRD-DEFINED` | Publish image post | Publish supported image media through approved API flow. |
| **I05** | P0 | `PRD-DEFINED` | Publish Reel | Publish supported video media through approved API flow. |
| **I06** | P1 | `PRD-DEFINED` | Publish carousel | Support carousel publishing after validation. |
| **I07** | P0 | `PRD-DEFINED` | Caption and hashtags | User can review/edit caption and hashtags before publishing. |
| **I08** | P0 | `PRD-DEFINED` | Explicit approval | Publishing requires an explicit user approval action. |
| **I09** | P1 | `PRD-DEFINED` | Scheduling | Schedule content with timezone-aware date/time (`OD16`). |
| **I10–I11** | P0 | `PRD-DEFINED` | Status and history | Persist status (`I10`), platform identifiers, permalink where available, and publishing attempts (`I11`). |
| **I12** | P1 | `PRD-DEFINED` | Safe retry | Use idempotency and reconciliation to avoid duplicate posts. |
| **I13** | P0 | `PRD-DEFINED` | Token lifecycle | Handle expiry, reauthorization, and revoked permissions. |

---

## 2. Quality, Cost, Reliability & Non-Functional Requirements (`PRD-DEFINED` — Sections 11, 12, 13, 14, 15)

> **Gap Note:** PRD Section 20 states quality/reliability requirements (`Q`) were added as MVP foundations, but no `Q01`–`Q08` table appears in Section 5. All substantive rules below are `PRD-DEFINED` across Sections 11–15; assigning formal `Q` IDs is `PROPOSED` in `PRD_GAP_ANALYSIS.md`.

### 2.1 Video Quality Gates (`PRD-DEFINED` — Section 15.1)
1. Final video opens and plays.
2. Duration, resolution, and aspect ratio match selected settings.
3. Audio exists and is not clipped.
4. Narration is intelligible and music does not overpower it.
5. Subtitles are synchronized, readable, and do not overflow safe areas.
6. Media meets selected platform format constraints.

### 2.2 Cost, Usage & Operational Controls (`PRD-DEFINED` — Section 12)
- Configure generation caps per user/project and plan (`OD17` pending exact numbers).
- Limit maximum duration, scenes, image count, and optional video clip count.
- Set per-scene and per-project regeneration limits; warn before costly regeneration.
- Record provider, model, input/output units, credits, estimated cost, duration, result, and user/project (`UsageRecord`).
- Distinguish provider-billed failures from internal failures when accounting for quota.
- Set per-user storage quotas, retention windows, and cleanup behavior (`OD20`).
- Display usage to users and avoid claims of unlimited generation when upstream quotas are finite.
- Provide admin-level usage reports and threshold alerts. *(Admin tooling scope is `PENDING` specification.)*

### 2.3 Non-Functional Requirements (`PRD-DEFINED` — Section 11)

| Category | PRD Requirement | Numerical SLA Status |
| :--- | :--- | :---: |
| **Performance** | Dashboard and normal API interactions must not wait for long-running generation/render jobs. | `PENDING` (post-prototype benchmark) |
| **Reliability** | Persist completed stages; retry eligible failures; preserve successful assets; reconcile uncertain publishing outcomes. | `PENDING` |
| **Security** | Secure password hashing, encrypted credentials, server-side secrets, and per-resource authorization. | `PRD-DEFINED` |
| **Privacy** | Define deletion, retention, provider data handling, and consent for reference media/voice features. | `PENDING` (`OD20`) |
| **Scalability** | Separate workers from API servers; use queues for long jobs; support independent provider adapters. | `PRD-DEFINED` |
| **Usability** | Expose understandable progress, validation, error, and recovery states (queued, processing, completed, failed, outcome-uncertain). | `PRD-DEFINED` |
| **Compatibility** | Validate media output against selected format and current destination platform requirements. | `PRD-DEFINED` |
| **Observability** | Capture job logs, provider latency/errors, queue health, attempts, and usage/cost. | `PRD-DEFINED` |
