# AI Creator Studio — Error Handling, Failure Recovery & Resilience

> **Source of Truth:** PRD Draft v1.0 (Sections 7, 11, 12, 13, 15.1, 20.1).  
> Enforces Rule 8: *Every asynchronous operation must have defined success, failure, and recovery behavior.*

---

## 1. Core Resilience Rules (`PRD-DEFINED` — Section 13)

1. **Stage-Specific Bounded Retries:** Retries must have strict upper bounds and operate at the failed stage (`JobStage`), never blindly restarting the entire pipeline.
2. **Preserve Upstream Outputs (`V22`):** Never discard already-generated scripts, scenes, images, or audio when a downstream stage fails.
3. **Distinguish Definitive Failure vs. Unknown External Outcome:** External calls (especially Meta publishing) can time out after the remote side succeeded; these must enter **`OUTCOME_UNCERTAIN`** rather than `FAILED` to prevent duplicate posts.
4. **Distinguish Billing Failures in Quotas (`Section 12`):** `UsageRecord` must separate provider-billed failures from internal system failures so users aren't unfairly penalized for platform bugs while real provider spend remains tracked.

---

## 2. Documented Failure Matrix (`PRD-DEFINED` — Section 13)

| Failure Scenario | Affected Stage / Module | Required System Behavior | UI State & User Guidance |
| :--- | :--- | :--- | :--- |
| **Visual generation succeeds; TTS fails** | `P6` (`M6` TTS / `M8`) | Keep all generated scene visuals (`P5` `MediaAsset`s); mark `JobStage(P6) = FAILED`; allow retrying `P6` voice stage only. | Show `FAILED` at Audio stage with preserved visual preview; Retry action (`P1` UI / bounded auto-retry). |
| **One scene fails** | `P5` (`M6` Image / `M8`) | Keep all successful sibling `Scene` assets; mark only the failed `Scene` and `JobStage`; allow targeted retry/regeneration (`V20`/`V22`). | Highlight failed scene card while showing completed scenes. |
| **Render fails after generation** | `P9` (`M7` Remotion/FFmpeg) | Keep all generated visuals, voiceover, music, and subtitles + render logs; retry rendering (`P9`) without re-calling AI providers. | Show render error details; allow render-only retry. |
| **Quality check fails (`P10`)** | `P10` (`M7` QC Gates) | Do not mark `RenderedVideo` deliverable or publishable; store specific failed gate (e.g., clipped audio, subtitle overflow, bad aspect ratio). | Show actionable QC failure reason; block download/publish until fixed. |
| **Meta accepted publish, response lost** | `M5` (`I04`/`I05`, `I12`) | Mark `PublishingLog` and UI status as **`OUTCOME_UNCERTAIN`**; block blind retry; reconcile with Meta API before any re-attempt (`I12` P1). | Clearly warn user publish outcome is uncertain and advise checking IG / reconciling before retrying. |
| **Instagram token expires or is revoked** | `M5` (`I13`) | Transition `SocialAccount` status to `expired`/`revoked`; pause or fail active publish cleanly without losing post/caption. | Prompt user to **Reconnect Instagram**; keep manual download + copy caption available. |
| **Hosted media URL is inaccessible to Meta** | `M5` / Storage (`OD13`) | Detect Meta media-fetch error; fail publish attempt cleanly (`FAILED`); **do not** silently mark published. | Surface media-fetch error and offer retry or manual download fallback. |
| **Provider rate limit / quota exhausted** | `M6` / `M8` / `M9` | Apply bounded exponential backoff or queue pause; prevent uncontrolled retry loops; record status. | Display queued/rate-limited status or quota-reached notice. |
| **Worker or queue interruption** | `M8` (BullMQ / Worker) | Retain durable `GenerationJob` and `JobStage` state in PostgreSQL; resume eligible interrupted work after worker recovery. | Show accurate active/resumed status without duplicating completed stages. |

---

## 3. UI & API Error Presentation Rules (`PRD-DEFINED` — Section 5.1 & 7)

- **Safe Auth & API Errors (`A02`):** Return user-safe, non-leaking messages (never expose database queries, stack traces, API keys, or OAuth secrets).
- **Mandatory UI State Differentiation (Section 7):** Every async screen (`Script Editor`, `Scene Assets`, `Audio/Subtitles`, `Render Workspace`, `Publish Review`) must visually distinguish `queued`, `processing`, `completed`, `failed`, and `outcome-uncertain`.
- **Fallback Continuity:** Whenever direct Instagram publishing fails (`M5`), the user must still be able to download the validated media (`V19`/`S10`) and copy the caption/hashtags manually (`Section 15.2`).
