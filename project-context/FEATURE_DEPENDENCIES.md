# AI Creator Studio — Feature Dependency Map

> **Source of Truth:** PRD Draft v1.0 (Sections 4, 5, 6, 8, 10, 12, 13, 18).  
> Maps hard technical/business dependencies across modules and requirements to enforce dependency-first implementation ordering.

---

## 1. Foundational Dependency Hierarchy

```text
Level 0: Infrastructure & Security Core
  └─ PostgreSQL + Storage Abstraction + Secrets/Encryption + Ownership Policy (A06)

Level 1: Identity & Workspace (M1, M2)
  ├─ A01 Registration & Verification ─► A02 Login ─► A03 Session Management ─► A06 Ownership
  ├─ A03 + A06 ─► A05 Account Deletion (also depends on I03/OD20 for token/data cleanup)
  └─ A06 ─► D02 Project Management ─► D01 Dashboard / D03 Media Library / D04 Project History

Level 2: AI Adapters, Job Persistence & Cost Controls (M6, M8, M9)
  ├─ GenerationJob + JobStage persistence (V22 foundation)
  ├─ UsageRecord + Quotas (Section 12, OD17)
  └─ Provider Adapters: LLM (OD04), Image (OD05), TTS (OD07), STT (OD08), Video (OD06, P1)

Level 3: Video Planning & Media Pipeline (M3, M7)
  ├─ V01–V04 Brief ─► V05 Prompt Plan ─► V06 Script Gen ─► V07 Script Approval [HARD GATE]
  ├─ V07 ─► V08 Storyboard ─┬─► V09 Scene Visuals (P5) ─┐
  │                         ├─► V12 Voiceover (P6) ─────┼─► V16 Subtitles (P7)
  │                         └─► [P1] V10 Video Clips ───┘         │
  ├─ V12 + V14 Licensed Music ─► P8 Audio Prep ───────────────────┤
  └─ V09 + V11 Image Motion + P8 Audio + V16 Subtitles ─► V17 Composition (P9) ─► P10 QC ─► V18–V19 Preview/Download
  └─ V08 + V09 + V22 ─► [P1] V20 Scene Regeneration & V22 Retry UI

Level 4: Social Studio (M4)
  ├─ D02 + M6(LLM/Image) ─► S01 Social Brief ─► S02 Single Image Post + S05 Caption + S06(manual) + S08–S10 Edit/Preview/Download
  ├─ M3 Video Pipeline + 9:16 preset ─► S04 Reel Creation
  └─ [P1] S02 + S04 + S05 ─► S03 Carousel, S06(AI), S07 CTA, S11 One-Brief Package

Level 5: Instagram Integration (M5)
  ├─ A06 + Encryption + Meta App (OD14) ─► I01–I03 Connect/View/Disconnect ─► I13 Token Lifecycle
  ├─ I01 + I13 + D03/Storage Fetchable URL (OD13) + S02/S05/I07 + I08 Approval ─► I04 Publish Image
  ├─ I01 + I13 + D03/Storage Fetchable URL (OD13) + S04/V17/I07 + I08 Approval ─► I05 Publish Reel
  ├─ I04/I05 ─► I10–I11 Publishing Status & History
  └─ [P1] I04/I05 ─► I06 Carousel Publish, I09 Scheduled Publish, I12 Safe Retry
```

---

## 2. Explicit Feature-to-Feature Dependency Table

| Feature ID | Feature Name | Hard Upstream Dependencies | Downstream Dependents | External / Pending Blockers |
| :--- | :--- | :--- | :--- | :--- |
| **`A01`–`A03`** | Auth & Sessions | PostgreSQL, Email verification | `A05`, `A06`, all workspace/API routes | Email provider choice (`PENDING`) |
| **`A05`** | Account Deletion | `A03`, `D02`, `I03`, Storage cleanup | Meta compliance readiness | `OD20` retention & Meta callback rules |
| **`A06`** | Ownership & Access | `A03` | Every `D`, `V`, `S`, `I` endpoint | None |
| **`D02`** | Project Management | `A06` | `D01`, `D03`, `D04`, `V01`–`V04`, `S01` | None |
| **`V05`–`V06`** | Prompt Plan & Script | `V01`–`V04`, LLM Adapter, Quota check | `V07` | `OD04` LLM selection |
| **`V07`** | Script Review & Approval | `V06` | `V08`, `V09`, `V12`, `V17` *(Hard Gate)* | None |
| **`V08`** | Storyboard | `V07`, LLM Adapter | `V09`, `V10`, `V12`, `V20` | `OD04` LLM selection |
| **`V09`** | Scene Visuals | `V08`, Image Adapter, Storage | `V11`, `V17`, `D03` | `OD05` Image provider + license |
| **`V10`** *(P1)* | AI Moving Clips | `V08`, Video Adapter | `V17` (optional alternative to `V11`) | `OD06` Video provider/cost |
| **`V12`** | Voiceover (TTS) | `V07`/`V08`, TTS Adapter, Storage | `V14` mix, `V16` subtitles, `V17` timing | `OD07` Commercial TTS provider |
| **`V14`** | Background Music | `V12`, Licensed audio catalog | `V17` | Cleared royalty-free music library |
| **`V16`** | Subtitles | `V12`, STT/Alignment Adapter | `V17`, `P10` Quality Gates | `OD08` STT/alignment selection |
| **`V17`** | Video Composition | `V09`, `V11`, `V12`, `V14`, `V16`, Remotion/FFmpeg | `P10` QC, `V18`–`V19` | `OD09` Remotion license, `OD10` worker |
| **`V18`–`V19`** | Preview & Download | `V17`, `P10` Quality Gates, Storage | `I05` (Reel publish), Manual fallback | Cloudinary authenticated proxy streams (`OD13`) |
| **`V22`** | Stage Persistence | `GenerationJob`, `JobStage`, Queue | `V20`, `V21`, Section 13 Recovery | `OD12` Redis/BullMQ hosting |
| **`S02`** | Single Image Post | `S01`, Image Adapter, `S05` Caption | `S08`–`S10`, `I04` | `OD05` Image provider |
| **`S04`** | Reel Creation | `S01`, `V01`–`V19` (9:16 preset) | `S08`–`S10`, `I05` | `OD02` Duration presets |
| **`I01`–`I03`, `I13`** | Meta OAuth & Token Lifecycle | `A06`, Token Encryption, Meta App | `I04`, `I05`, `I06`, `I09` | `OD14` Meta auth path & App Review |
| **`I04`–`I05`** | Publish Image / Reel | `I01`, `I13`, `I07`, `I08`, Fetchable Media URL | `I10`–`I11`, `I12` | `OD13` Hosted storage, `OD15` scope |

---

## 3. Architectural Decoupling Rules (`PRD-DEFINED`)

1. **No Coupling Between Content Creation and Social Publishing:** `M3` (AI Video Studio) and `M4` (Social Studio) must never import or depend on `M5` (Instagram Integration). `M5` reads finalized `MediaAsset` / `RenderedVideo` outputs via `SocialPost`.
2. **No Coupling Between Orchestration and AI Vendors:** `M3`, `M4`, and `M8` depend only on normalized `M6` Provider Adapter interfaces—not vendor SDKs directly.
3. **No MVP Dependency on `P1` Video Generation (`V10`):** `V17` (Composition) depends on `V09` + `V11` (still-image animation) as the guaranteed baseline; `V10` is strictly additive.
