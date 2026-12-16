# AI Creator Studio — Project Context & Documentation

> **Phase:** Software Architecture Design Document (SADD) Review  
> **Primary PRD:** [PRD.md](./PRD.md) (v1.2 Finalized PRD Baseline)  
> **Architecture Doc:** [SADD.md](./SADD.md) (v1.0 Architecture Baseline)  
> **Status:** SADD Drafted (16 December 2026) — **Awaiting Explicit Approval Before Phase 1 Implementation** *(No application code, migrations, or package installations have been started.)*

---

## Product Summary

**AI Creator Studio** is an AI-assisted content creation and social publishing workspace. Users provide a simple topic, context, and preferences to generate editable scripts, storyboards, scene visuals, voiceovers, licensed background music, synchronized subtitles, animated MP4 videos, and Instagram social posts/Reels—with mandatory human approval gates before costly media generation and before publishing.

- **Core Architecture:** Platform-neutral content generation engine + modular AI provider adapters (`LLM`, `Image`, `TTS`, `STT`, optional `Video`) + Remotion/FFmpeg composition.
- **First Publishing Integration:** Official Meta Instagram Platform APIs (Business/Creator accounts), always paired with manual download and copy-caption fallback.
- **MVP Video Baseline:** Guaranteed end-to-end video creation using **animated still images + ElevenLabs narration** (with background music, timed subtitles, and AI-generated moving clips deferred to future increments).

---

## Project Context Index (`./project-context/`)

- **[PRD.md](./PRD.md)** — **Consolidated Authoritative PRD (v1.2)** synthesizing all approved decisions, workflows, requirements, and release boundaries.
- **[SADD.md](./SADD.md)** — **Software Architecture Design Document (v1.0)** defining system architecture, Raw SQL database design, APIs, HTTP-only cookie auth, worker pipeline, and local dev infrastructure.

| Document | Purpose |
| :--- | :--- |
| [PROJECT_OVERVIEW.md](./project-context/PROJECT_OVERVIEW.md) | Vision, problem statement, principles, personas, and MVP success measures |
| [PRODUCT_REQUIREMENTS.md](./project-context/PRODUCT_REQUIREMENTS.md) | Complete requirements (`A`, `D`, `V`, `S`, `I`), quality gates, cost controls, and NFRs |
| [FEATURE_INVENTORY.md](./project-context/FEATURE_INVENTORY.md) | Detailed per-ID catalog (purpose, interactions, dependencies, acceptance criteria) |
| [MVP_SCOPE.md](./project-context/MVP_SCOPE.md) | Strict `P0` MVP scope vs. `P1`/`P2`/out-of-scope boundaries and acceptance checklist |
| [USER_JOURNEYS.md](./project-context/USER_JOURNEYS.md) | Step-by-step workflows, backend/AI operations, outputs, and failure states |
| [SYSTEM_WORKFLOW.md](./project-context/SYSTEM_WORKFLOW.md) | Inter-module flow, sync vs. async execution, persistence, and human gates |
| [MODULE_BREAKDOWN.md](./project-context/MODULE_BREAKDOWN.md) | Responsibilities and boundaries across all 9 system modules |
| [FEATURE_DEPENDENCIES.md](./project-context/FEATURE_DEPENDENCIES.md) | Dependency hierarchy, upstream/downstream links, and decoupling rules |
| [TECHNICAL_ARCHITECTURE.md](./project-context/TECHNICAL_ARCHITECTURE.md) | Stack status (`PRD-DEFINED` / `PROPOSED` / `PENDING`), service split, constraints |
| [DATABASE_DESIGN.md](./project-context/DATABASE_DESIGN.md) | Conceptual ERD and 17 entity specs distinguishing PRD facts from proposed fields |
| [API_INVENTORY.md](./project-context/API_INVENTORY.md) | 12 API groups, auth/ownership rules, DB/external dependencies, and errors |
| [UI_UX_STRUCTURE.md](./project-context/UI_UX_STRUCTURE.md) | Navigation, 14 screen specs, and mandatory 5-state async UX rules |
| [GENERATION_PIPELINE.md](./project-context/GENERATION_PIPELINE.md) | 11-stage (`P1`–`P11`) pipeline, timing synchronization, QC gates, persistence |
| [INTEGRATION_REQUIREMENTS.md](./project-context/INTEGRATION_REQUIREMENTS.md) | Normalized AI adapter contracts, commercial licensing policy, Meta IG constraints |
| [SECURITY_REQUIREMENTS.md](./project-context/SECURITY_REQUIREMENTS.md) | Auth, ownership, encrypted secrets, signed media URLs, privacy/consent |
| [ERROR_HANDLING.md](./project-context/ERROR_HANDLING.md) | Stage recovery matrix, `outcome-uncertain` guard, quota failure separation |
| [PRD_GAP_ANALYSIS.md](./project-context/PRD_GAP_ANALYSIS.md) | Critical audit of PRD omissions, ambiguities, tensions, and external risks |
| [OPEN_DECISIONS.md](./project-context/OPEN_DECISIONS.md) | `OD01`–`OD20` register + surfaced gap decisions awaiting stakeholder choice |
| [IMPLEMENTATION_ROADMAP.md](./project-context/IMPLEMENTATION_ROADMAP.md) | 10-phase dependency-ordered build plan mapped to PRD Section 18 |

---

## Development Governance Rules

1. **PRD is the source of truth** — no unapproved feature invention or priority promotion.
2. **No premature coding** — resolve critical `OPEN_DECISIONS.md` items (`OD01`–`OD15`) and approve `project-context/` before coding Phase 1.
3. **Traceability** — all future tasks, schemas, and APIs must reference canonical requirement IDs (`A`, `D`, `V`, `S`, `I`).
