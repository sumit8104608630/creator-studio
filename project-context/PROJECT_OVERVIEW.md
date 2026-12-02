# AI Creator Studio — Project Overview

> **Source of Truth:** `AI Creator Studio — Product Requirements Document (PRD) Draft v1.0` (1 December 2026, 17 pages), derived from `AI Creator Studio Technology & Feature Decision Document v1.0` (1 December 2026).  
> **Classification Legend:**  
> - `PRD-DEFINED` — Explicitly stated in the PRD (`Confirmed direction` or explicit table/requirement).  
> - `PROPOSED` — Recommended in the PRD or derived during architectural analysis; requires stakeholder approval before lock.  
> - `PENDING` — Explicitly open decision (`OD01`–`OD20`) or missing specification requiring validation.

---

## 1. Product Vision (`PRD-DEFINED` — Section 1.1)

**AI Creator Studio** is an AI-assisted content creation and social publishing workspace. A user provides a topic, context, and creative preferences; the platform helps produce a script, storyboard, visuals, narration, subtitles, and rendered video, together with related social assets. Users manage drafts and assets in one workspace and can publish approved content to Instagram through supported Meta APIs.

---

## 2. Problem Statement (`PRD-DEFINED` — Section 1.2)

Creators and small businesses commonly need several separate tools to plan content, write scripts, create visuals, generate narration, add subtitles, edit videos, and publish posts. This fragmented workflow consumes time and makes content production harder to repeat consistently. Additionally, AI video APIs can be costly, rate-limited, or unavailable under free plans.

---

## 3. Product Approach & Core Business Logic (`PRD-DEFINED` — Sections 1.3 & 20.2)

- **Reusable Content-Generation Foundation:** Build a modular AI content-generation platform rather than disconnected AI tools. The shared content engine is the core product.
- **Platform Independence:** Maintain a platform-neutral content model with **Instagram as the first publishing integration**; future adapters (YouTube, Facebook, etc.) remain separate and deferred.
- **Fallback-First Video Baseline:** Guarantee a complete end-to-end video workflow using **still images animated with motion effects, narration, licensed background music, and synchronized subtitles**.
- **AI Moving Clips as Optional Enhancement:** Treat AI-generated moving video clips (`V10`, P1) as an optional enhancement, never a dependency for successful MVP output.
- **Official Publishing Compliance:** Use official Meta authorization and publishing APIs (`I01`–`I13`). Never request Instagram passwords, scrape Instagram, or automate browser login.
- **Manual Fallback Always Available:** Provide manual media download and copy-caption fallback paths whenever Meta eligibility, permissions, or direct publishing are unavailable.

---

## 4. Product Principles (`PRD-DEFINED` — Section 1.4)

1. **Human Approval:** Users review and edit generated content before costly media generation (`V07`) and before publishing (`I08`).
2. **Reliability:** Persist every pipeline stage (`P1`–`P11` / `V22`) and preserve successful outputs when later stages fail.
3. **Cost-Conscious:** Apply quotas, regeneration limits, and provider cost tracking (Section 12).
4. **Modularity:** Isolate LLM, image, video, TTS, and STT behind provider adapters so services can be swapped independently.
5. **Platform Independence:** Keep content generation decoupled from Instagram-specific publishing adapters.

---

## 5. Product Objectives (`PRD-DEFINED` — Section 2.1)

- Turn a topic or brief into editable scripts and storyboards.
- Generate scene visuals, narration, subtitles, and a finished video in one unified workflow.
- Create an Instagram image post and Reel from shared project assets.
- Allow users to review, edit, preview, and download content.
- Support approved Instagram publishing for eligible professional accounts (Business or Creator).
- Maintain project history, media assets, job states, and publishing records.
- Control usage and operating costs while leaving room for future providers and platforms.

---

## 6. Target Audience & User Personas (`PRD-DEFINED` — Section 3)

| Persona | Primary Needs | MVP Workspace Model |
| :--- | :--- | :--- |
| **Individual Content Creator** | Create Reels quickly; generate scripts, visuals, narration, and subtitles; preview and download. | Single-user workspace (`PRD-DEFINED`) |
| **Small Business Owner** | Create promotional posts; maintain brand consistency; reduce dependence on separate design tools. | Single-user workspace (`PRD-DEFINED`) |
| **Social Media Manager** | Organize projects; create multiple formats; review content; track publishing history. | Single-user workspace (`PRD-DEFINED`) |

> **MVP Assumption (`PRD-DEFINED` — Section 3 & 17.1):** Prioritize individual users and a single-user workspace. Team collaboration and multi-user roles are explicitly deferred.

---

## 7. MVP Success Measures (`PRD-DEFINED` — Sections 2.2 & 16)

Numerical targets are **intentionally not invented** (`PENDING` prototype benchmarking). Baseline measurements will be established during prototype testing across six areas:

| Area | Tracked Measures |
| :--- | :--- |
| **Activation** | Registration completion; first project created; first video completed |
| **Generation / Creation** | Videos generated; video completion rate; average generation time; script approval rate; scene regeneration |
| **Quality** | Rendering success / pass rate; media validation failures; subtitle issue rate |
| **Publishing** | Connected eligible accounts; publish attempts; publish success rate; failures; uncertain outcomes |
| **Cost / Economics** | Average cost per completed video; per-image cost; TTS cost; cost per provider/stage; failed-call cost |
| **Reliability** | Job failure rate; retry recovery rate; processing time; duplicate publishing incidents |
