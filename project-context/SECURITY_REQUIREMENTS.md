# AI Creator Studio — Security, Privacy & Compliance Requirements

> **Source of Truth:** PRD Draft v1.0 (Sections 5.1, 6.3, 11, 14, 15.2, 19 `OD20`).  
> Enforces Rule 11 (*Security first*) across authentication, data isolation, secrets, media URLs, AI providers, and Meta compliance.

---

## 1. Authentication & Authorization Controls (`PRD-DEFINED`)

| Control | Requirement ID | Required Behavior |
| :--- | :---: | :--- |
| **Password Security** | `A01`, `A02`, Sec 11 | Hash user passwords using strong adaptive hashing (never plaintext); reject duplicate registration emails; enforce email verification before protected access; return safe generic errors on invalid login. |
| **Session Security** | `A03` | Protect all authenticated API routes and workspace views; implement secure session issuance, explicit logout invalidation, and enforced session expiration. |
| **Per-Resource Ownership** | `A06`, Sec 14 | Verify `resource.userId === currentUser.id` on **every** project, script, scene, job, media asset, rendered video, social account, social post, publishing action, and usage query. |
| **OAuth CSRF Protection** | `I01`, Baseline | Validate OAuth `state` parameter on Meta callback; reject mismatched or replayed callbacks cleanly. |

---

## 2. Secrets & Credential Protection (`PRD-DEFINED` — Section 14 & Rule 11)

- **Server-Side Only Secrets:** All AI provider API keys (LLM, Image, TTS, STT, Video), Meta App Secrets, signing keys, and encryption keys must remain strictly server-side via environment variables or a dedicated secrets store. Never expose them in Next.js client bundles, Redux state, or git repositories.
- **Encrypted OAuth Storage:** Store Meta `OAuthCredential` access/refresh tokens **encrypted at rest** in PostgreSQL with restricted access. Never log raw tokens or credentials in application logs or `PublishingLog`.
- **Credential Revocation:** On Instagram disconnect (`I03`) or account deletion (`A05`), revoke tokens with Meta where supported and purge/deactivate stored credentials immediately.

---

## 3. Media Access & Privacy Controls (`PRD-DEFINED` — Section 14)

- **No Guessable Public URLs:** Private user uploads, scene images, voiceovers, and rendered videos must not be exposed at unauthenticated or guessable public paths.
- **Authenticated Proxy Only (Zero Exposed Storage URLs):** Serve private Cloudinary (`type: "authenticated"`) and local assets strictly through session- and ownership-checked Express `/media/:assetId/stream` and `/download` proxies; never return Cloudinary URLs to the browser or persist signed URLs in PostgreSQL (`OD13`).
- **Minimal Exposure for Meta Publishing:** When Meta's publishing API needs to fetch an image or Reel, expose **only** the specific approved media file and **only** for the bounded time window required for Meta container ingestion.
- **Account & Media Deletion (`A05`, `OD20`):** Support user-initiated account deletion and cleanup of associated projects, media files, and OAuth tokens according to documented deletion/retention windows (`OD20` pending final policy).
- **Meta Data Deletion Obligations (`A05`, `OD20`, Sec 14):** Verify and implement Meta's required user data deletion callback / compliance workflow before enabling production publishing.

---

## 4. AI Content, Consent & Licensing Compliance (`PRD-DEFINED` — Sections 10.1, 14)

- **Provider Data Processing & Retention:** Review data-processing and prompt/media retention terms of every selected AI vendor (`OD04`–`OD08`) before production use; avoid logging unnecessary personal content in analytics/telemetry (Section 16).
- **Commercial Licensing:**
  - Verify commercial rights for all TTS (`OD07`), Image (`OD05`), LLM (`OD04`), and Video (`OD06`) providers.
  - Use properly licensed/cleared background music (`V14`) and visual assets.
  - Validate Remotion licensing eligibility (`OD09`) prior to production launch.
- **User Consent:** Obtain explicit user consent for voice-cloning features or uploaded personal reference media where applicable (Section 14).
- **Human-in-the-Loop Audit Trail:** Record explicit user approval for script (`V07`) and publishing (`I08`) and maintain `PublishingLog` audit records.
