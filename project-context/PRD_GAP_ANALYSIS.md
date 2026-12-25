# AI Creator Studio — PRD Gap Analysis

> **Source of Truth:** PRD Draft v1.0 (1 December 2026, 17 pages).  
> **Governance Rule:** Ambiguities and gaps are **never** resolved silently. Every finding is classified strictly as `PRD-DEFINED`, `PROPOSED`, or `PENDING`.

---

## 1. Structural & Traceability Gaps in the PRD

### GAP-01: Missing `Q` (Quality/Reliability) Requirements Table in Section 5 (`PENDING`)
- **Observation:** PRD Section 20 (*Source Traceability*, page 16) explicitly states:
  - *"Feature inventory IDs A, V, S, I, D and proposed **Q quality/reliability requirements**."*
  - *"Added quality/reliability requirements as MVP foundations."*
- **Gap:** Section 5 (*Functional Requirements*, pages 5–7) contains only Sections `5.1` (`A`), `5.2` (`D`), `5.3` (`V`), `5.4` (`S`), and `5.5` (`I`). There is **no Section 5.6 and no `Q01`–`Q08` requirement IDs** in Section 5. Quality rules instead appear as prose in Sections 11, 13, and 15.1.
- **PROPOSED:** Formalize `Q01`–`Q08` in Section 5.6 mapped directly to Section 15.1 Video Quality Gates and Section 13 Failure Recovery rules so traceability IDs remain intact.

### GAP-02: Missing `S12` (Content Repurposing) in Functional Requirements Table 5.4 (`PENDING`)
- **Observation:** Section 20.1 (*Editorial and scope treatment*, page 16) states: *"Kept S12 as the canonical content-repurposing requirement; removed duplicate X04 treatment."* Section 4.2 also mentions *"Advanced repurposing beyond the initial shared project workflow."*
- **Gap:** Table `5.4 Social Studio` ends at `S11` and omits `S12`.
- **PROPOSED:** Add `S12` (`P2` / Deferred) explicitly to Table 5.4 to preserve 100% traceability with Section 20.1.

### GAP-03: Missing `A04` (Account Settings) and Shifted `A01`/`A02`/`D04` IDs (`RESOLVED` for MVP Scope)
- **Observation:** In Section 5.1 (`A01`, `A02`, `A03`, `A05`, `A06`), `A04` is skipped entirely. Additionally, `A02` is *Login* (whereas in the earlier initial doc `A02` was *User profile*), and `D04` is *Project history* (whereas earlier `D04` was *Drafts*).
- **APPROVED DECISION:** MVP Settings covers **only Connected Instagram (`I01`–`I03`) + Account Deletion (`A05`)**; no extra profile settings page is needed in MVP.

### GAP-04: Requirements Present in Prose/Entities Without Section 5 Requirement IDs (`PARTIALLY RESOLVED`)
Several capabilities are `PRD-DEFINED` in Sections 4.1, 7, 9, 12, and 15.2 but lack formal IDs in Section 5:
1. **Admin Usage Reports (Section 12):** **APPROVED DECISION:** **No admin usage UI and no roles** in MVP — strictly a single-user workflow workspace. (Per-user quota & cost tracking still runs for user-visible usage limits.)
2. **Drafts (Section 4.1):** Explicitly listed in MVP scope (*"Dashboard, project creation, drafts, project history and media library"*), absorbed implicitly into `D02`, without an explicit Draft status definition.
3. **Notifications (Section 9 `Notification` entity):** Listed in Data Requirements, but missing from Section 5 Functional Requirements and Section 7 UX Screens (`PENDING`).
4. **Media Library Search/Filter (`D03` vs Section 7):** Section 7 notes *"Search/filter may be P1"*, making exact MVP behavior of `D03` ambiguous (`PENDING`).

---

## 2. Ambiguous Functionality & Unclear Business Logic

### GAP-05: Script Approval Gate vs. Storyboard Editing & Regeneration (`RESOLVED`)
- **PRD-DEFINED:** Section 5.3 (`V07`) and Section 6.5 enforce script approval before expensive media generation (`P4`–`P9`).
- **APPROVED DECISION:** At Script Approval (`V07`), prompt the user to choose **either**:
  1. **Approve & Auto-Generate Immediately** (`P4` Storyboard → `P5` Visuals → `P6` TTS → `P9` Render automatically), **OR**
  2. **Approve & Review/Edit Storyboard First** (`P4` generates scenes and pauses in `AWAITING_STORYBOARD_APPROVAL` for user edits before media generation).

### GAP-06: Scene-Level vs. Full-Script TTS Synthesis & Pacing (`PROPOSED`)
- **PRD-DEFINED:** Section 6.5 states *"Fit scene timing to measured narration duration."*
- **Ambiguity:** The PRD does not specify whether `P6` generates one continuous audio file for the full script (requiring word-level alignment to split across scenes) or one audio file per `Scene`.
- **PROPOSED:** Generate TTS **per scene** (concatenated during `P8`) so scene timings are deterministic and `P1` `V20` scene regeneration works cleanly without re-synthesizing unaffected scenes.

### GAP-07: Single Image Post Composition Approach (`S02`) (`RESOLVED`)
- **PRD-DEFINED:** `S02` generates, edits, previews, and downloads a single Instagram image post.
- **APPROVED DECISION:** Generate a **proper Instagram post** using an **AI-generated background (`OD05` Gemini Image Generation) composed with structured text and headline overlays**, paired with an AI-generated caption (`S05`).

### GAP-08: Remotion vs. FFmpeg Division of Responsibility (`OD09`, `OD10`) (`PARTIALLY RESOLVED`)
- **PRD-DEFINED:** Both Remotion and FFmpeg are listed for composition, animation, mixing, and probing (`Sections 8, 10, 15.2`).
- **APPROVED (`OD10`):** Node.js worker (BullMQ + TypeScript) is primary; Python FastAPI will only be used if a specific task requires Python.
- **PENDING (`OD09`):** Verify Remotion free/individual vs. commercial license boundaries and exact Remotion vs. FFmpeg task split before finalizing render worker design.

---

## 3. Contradictions & Priority Tensions

### GAP-09: Prototype Simplification vs. Non-Blocking Reliability Rules (`PROPOSED`)
- **PRD-DEFINED (Section 11 & 13):** Workers must be separated from API servers; queues must handle long jobs and survive worker/queue interruption.
- **Tension (Section 8.2):** Suggests a local POC *may* omit Redis/BullMQ and Python workers initially. Running long Remotion/FFmpeg or AI calls in-process inside Express violates Section 11's non-blocking rule if carried past throwaway POC.
- **PROPOSED:** Use BullMQ + Redis from Phase 1/3 for any async job, or clearly bound Section 8.2 strictly to an isolated local spike.

### GAP-10: Local Filesystem Storage vs. Meta Direct Publishing (`PRD-DEFINED` constraint, `PENDING` resolution)
- **PRD-DEFINED (Section 8 & 14):** Local filesystem is suggested for development, while Meta Instagram Publishing APIs require a **fetchable HTTPS URL** (Section 6.4 & 14).
- **Resolution (`Phase 3A`):** Replaced Cloudflare R2/S3 proposals with **Cloudinary (`type: "authenticated"`)** (`STORAGE_DRIVER=cloudinary` mandatory in production, `local` dev-only) using server-side proxy streaming for users (`A06`) and backend-signed delivery when Phase 10 Meta publishing requires an HTTPS asset fetch.

### GAP-11: Roadmap Phase Count Mismatch (`PRD-DEFINED` vs. Planning Framework)
- **PRD-DEFINED (Section 18):** Defines a **7-phase** roadmap (1. Foundation, 2. AI content engine, 3. Media generation, 4. Video rendering, 5. Social Studio, 6. Instagram, 7. Release hardening).
- **Planning Alignment:** Our execution roadmap expands this into the **10-phase** breakdown requested in project planning (splitting Auth/Workspace, Script/Storyboard, Reliability/Cost, and Testing/Production Readiness) without changing PRD priorities.

---

## 4. External API, Licensing, Security & Infrastructure Risks

| Risk Area | PRD Reference | Specific Gap / Risk Requiring Resolution | Status |
| :--- | :--- | :--- | :---: |
| **ElevenLabs Commercial Licensing** | Section 10.1, `OD07` | Free tier is non-commercial & attribution-required; cannot be default MVP TTS. Commercial pricing/alternatives must be benchmarked. | `PENDING` |
| **Remotion License Eligibility** | Section 10.1, `OD09` | Remotion requires commercial licensing for companies/certain SaaS models. Must verify eligibility for actual team/product ownership before production commitment. | `PENDING` |
| **Meta App Review & Account Eligibility** | Sections 5.5, 14, 15.2, `OD14`, `OD15` | Personal IG accounts cannot use Content Publishing API; Business/Creator linkage + Meta App Review + Data Deletion callback (`OD20`) can block launch timelines. | `PENDING` |
| **Numerical SLAs & Usage Caps** | Sections 2.2, 11, 12, `OD02`, `OD17` | Zero numerical latency, concurrency, storage quota, scene limit, or cost cap figures exist yet; requires prototype benchmarking. | `PENDING` |
| **Admin Reporting Scope** | Section 12 | Section 12 asks for *"admin-level usage reports and threshold alerts"*, but Section 3 & 4 exclude multi-user roles and no admin auth/UI is specified. | `PENDING` |
