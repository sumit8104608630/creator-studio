# AI Creator Studio — Integration & Provider Strategy Requirements

> **Source of Truth:** PRD Draft v1.0 (Sections 5.5, 6.3, 6.4, 8, 10, 10.1, 14, 19).  
> **Strict Rule:** Do not select pending AI models, TTS/STT vendors, storage providers, or Meta auth paths without explicit stakeholder approval.

---

## 1. Provider Adapter Architecture (`PRD-DEFINED` — Section 8 & 10)

Every external AI/media capability must sit behind an internal **Provider Adapter** interface in Module 6 (`M6`) so orchestration (`M3`, `M4`, `M8`) contains zero vendor-specific logic.

Each adapter contract must normalize:
1. Job submission / request creation
2. Status polling (for async external APIs)
3. Output retrieval & asset download
4. Error taxonomy (`retryable_rate_limit`, `transient_network`, `invalid_input`, `quota_exhausted`, `auth_error`, `permanent_failure`)
5. Capability metadata (e.g., supported voices, languages, accents for `V13`, aspect ratios)
6. Cost & unit telemetry (`UsageRecord`: provider, model, input/output units, credits, estimated cost, duration, provider-billed flag)

---

## 2. AI & Media Capability Integrations (`OD04`–`OD10` `PENDING`)

| Capability | PRD Candidates / Notes | Current Decision Status | Commercial & Policy Constraints (`PRD-DEFINED` — Section 10.1) |
| :--- | :--- | :---: | :--- |
| **LLM (`OD04`)** | Gemini API (Pro) for brief planning, script, storyboard, captions | `APPROVED` (`OD04`) | Configured via server-side API key; track token usage & cost in `UsageRecord`. |
| **Image Generation (`OD05`)** | Gemini Image Generation for scene stills & social post backgrounds | `APPROVED` (`OD05`) | Configured via server-side API key; enforce target aspect ratios & track per-image cost. |
| **AI Video Generation (`OD06`)** | Veo, Runway, Replicate, fal.ai, or open-weight models (`V10` P1) | `PENDING` (optional P1 enhancement; **not MVP dependency**) | Free GPU environments (Colab/ZeroGPU) are for experimentation only; verify open-weight licenses before commercial use. |
| **TTS (`OD07`)** | ElevenLabs raised for evaluation; commercial alternatives permitted | `PENDING` (commercial licensing & API review) | **Critical:** ElevenLabs free tier was identified as non-commercial & attribution-required—do **not** use as default customer-content TTS without commercial terms. |
| **STT / Subtitle Alignment (`OD08`)** | Whisper, Groq-hosted transcription, or other alignment service | `PENDING` (accuracy & cost tests) | Must support accurate timing alignment against actual narration audio (`P7`). |
| **Rendering (`OD09`, `OD10`)** | Remotion + FFmpeg; optional Python worker/FastAPI | `PENDING` (`OD09` Remotion license, `OD10` Python timing) | Verify Remotion license eligibility for actual team/SaaS model before production; FFmpeg is core utility. |

---

## 3. Meta Instagram Platform Integration (`PRD-DEFINED` — Sections 5.5, 6.3, 6.4, 14)

### 3.1 Authorization & Eligibility Constraints
- **Official API Only:** Must use official Meta authorization and Instagram Platform publishing APIs (`I01`–`I05`). Never request Instagram passwords, scrape pages, or automate browser logins.
- **Account Eligibility:** Standard publishing APIs apply to eligible **Instagram Professional accounts (Business or Creator)**, subject to Meta account linkage, permission scopes, and Meta App Review (`OD14`, `OD15`).
- **Token Lifecycle (`I13`):** Store encrypted tokens server-side (`OAuthCredential`). Handle token expiration, user reauthorization, permission revocation, and disconnect (`I03`).

### 3.2 Media Hosting & Publishing Flow (`Section 6.4` & `14`)
1. User selects approved image or Reel and clicks explicit **Approve & Publish** (`I08`).
2. Backend ensures media is reachable by Meta via a **temporary, access-controlled/signed HTTPS URL** (`OD13` storage provider pending). Local filesystem paths alone cannot be fetched by Meta without a public endpoint/tunnel.
3. Backend calls Meta media container endpoint, polls container processing status, and invokes publish endpoint only when ready.
4. Backend records platform media ID, permalink (where available), status, and attempt log (`PublishingLog` / `I10`–`I11`).
5. **Uncertain Outcome Guard (`Section 13`):** If Meta accepts a publish request or times out and the response is lost, mark status **`outcome-uncertain`** and reconcile before retrying to avoid duplicate posts (`I12`).

### 3.3 Mandatory Manual Fallback (`PRD-DEFINED` — Section 1.3 & 15.2)
- If Meta App Review is incomplete, the user's Instagram account is ineligible, or direct publishing fails, the **manual download + copy-caption workflow (`V19`, `S10`) must remain 100% functional**.

---

## 4. Storage & Infrastructure Integrations (`OD12`, `OD13`, `OD19` `PENDING`)

- **Object Storage (`OD13`):** Local filesystem for isolated dev; **Cloudinary (`type: "authenticated"`)** via official Node SDK in `apps/api` and `apps/worker` (`STORAGE_DRIVER=cloudinary`, mandatory in production), serving originals through backend proxy routes (`/media/:id/stream`, `/download`) with HTTP `Range` support and zero Cloudinary URLs exposed to browsers.
- **Queue / Cache (`OD12`):** Redis + BullMQ for async job execution, bounded retries, and P1 scheduling (`OD16`); hosting/cost pending.
- **Deployment (`OD19`):** Vercel / Render or equivalent candidates — selection deferred until validating background worker runtime, Remotion/FFmpeg dependencies, private storage, and outbound Meta media fetch behavior.
- **Email OTP Microservice (`A01` — `APPROVED`):** Registration verification uses **Email OTP** dispatched via an external/user-provided Email OTP microservice (configured via server-side URL/credentials).
