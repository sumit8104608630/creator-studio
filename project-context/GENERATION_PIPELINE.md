# AI Creator Studio — AI Generation & Rendering Pipeline

> **Source of Truth:** PRD Draft v1.0 (Sections 5.3, 6.2, 6.5, 8, 10, 12, 13, 15.1, 20.2).  
> Defines the 11-stage pipeline (`P1`–`P11`), Remotion/FFmpeg composition mechanics, audio/subtitle sync rules, quality gates, and stage persistence rules.

---

## 1. Pipeline Overview (`PRD-DEFINED` — Section 6.5)

```text
[P1 Brief Validation] ──► [P2 Prompt Intelligence] ──► [P3 Script Generation]
                                                               │
                                                ┌──────────────┴──────────────┐
                                                │   MANDATORY HUMAN GATE      │
                                                │   V07: Review/Edit/Approve  │
                                                └──────────────┬──────────────┘
                                                               ▼
                                                    [P4 Storyboard]
                                                               │
                                  ┌────────────────────────────┴────────────────────────────┐
                                  ▼                                                         ▼
                       [P5 Visual Generation]                                    [P6 Voice Generation]
                   (V09 Stills baseline; V10 P1 Clips)                     (V12 TTS -> Measure actual duration)
                                  │                                                         │
                                  │                                                         ▼
                                  │                                              [P7 Subtitle Timing]
                                  │                                        (V16 Align to actual audio/STT)
                                  │                                                         │
                                  │                                                         ▼
                                  │                                              [P8 Audio Preparation]
                                  │                                        (V14 Mix/normalize voice + music)
                                  └────────────────────────────┬────────────────────────────┘
                                                               ▼
                                                     [P9 Video Rendering]
                                               (V11 Motion + V17 Remotion/FFmpeg)
                                                               │
                                                               ▼
                                                     [P10 Quality Checks]
                                                (Section 15.1 Video Quality Gates)
                                                               │
                                                               ▼
                                                       [P11 Delivery]
                                              (V18–V19 Preview, Download, Library)
```

---

## 2. Stage-by-Stage Technical Specification

| Stage | Name | PRD Inputs | Processing & Critical Rules | Persisted Output (`JobStage`) |
| :--- | :--- | :--- | :--- | :--- |
| **`P1`** | Brief validation | `title`, `topic`, `context`, `duration preset`, `language`, `aspect ratio`, `style` (`V01`–`V04`) | Validate required fields, verify configurable preset bounds (`OD02`, `OD03`), verify user quota (`Section 12`), create `GenerationJob`. | Validated brief + `GenerationJob` |
| **`P2`** | Prompt intelligence | Validated brief | LLM adapter (`OD04`) extracts structured creative plan: audience, objective, tone, narrative arc, visual direction (`V05`). | Structured creative plan JSON |
| **`P3`** | Script generation | Creative plan | LLM adapter writes editable narration script with introduction, body, conclusion (`V06`) constrained to duration preset. | `Script` (editable version) |
| *Gate* | **Script approval (`V07`)** | Editable `Script` | **Mandatory human gate (`PRD-DEFINED` + `APPROVED`):** User edits/regenerates/approves and selects **either** (1) **Auto-Generate Video Immediately** (`P4`→`P10` runs automatically) **or** (2) **Review/Edit Storyboard First** (runs `P4`, pauses for storyboard edits before `P5`–`P10`). Media stages (`P4`–`P9`) remain blocked until script approval is recorded. | Approved `Script` (`isApproved=true`, `autoProceedToRender`) |
| **`P4`** | Storyboard | Approved `Script` | LLM adapter splits script into ordered `Scene` rows (`order`, `narration`, `visualPrompt`, `estimatedDuration`) (`V08`). If user selected Storyboard Review, pauses in `AWAITING_STORYBOARD_APPROVAL` for edits before continuing to `P5`. | Ordered `Scene[]` plan |
| **`P5`** | Visual generation | `Scene[]` prompts & aspect ratio | Image adapter (`OD05`) generates/retrieves scene-specific stills (`V09`). Optional `V10` (`P1`) video clip path falls back safely to stills on error/unavailability. | Scene `MediaAsset` stills (+ metadata) |
| **`P6`** | Voice generation | Approved scene narration | TTS adapter (`OD07` commercial license) generates speech audio. **Critical rule:** Measure actual audio duration (`ffprobe`/metadata) and adjust scene timing to fit spoken narration. | Narration `MediaAsset`(s) + measured durations |
| **`P7`** | Subtitle timing | Narration text & actual audio | Generate SRT/VTT timed captions from actual audio/alignment (`OD08` STT/alignment or native TTS timestamps). | Subtitle `MediaAsset` (SRT/VTT) |
| **`P8`** | Audio preparation | Narration audio + licensed music (`V14`) (+ `V15` P2 SFX) | Normalize narration loudness; mix licensed background music below narration (ducking) with start/end fades. | Mixed master audio track(s) |
| **`P9`** | Video rendering | Scene assets, measured timings, mixed audio, subtitles | **Remotion + FFmpeg (`OD09`):** Apply pan/zoom/motion & transitions (`V11`) to still images; composite audio and readable safe-area subtitles; encode MP4. | Candidate MP4 (`RenderedVideo`) |
| **`P10`** | Quality checks | Rendered MP4 | Verify all 6 Section 15.1 quality gates before marking `COMPLETED`. | Pass/fail QC report (`RenderedVideo.qcStatus`) |
| **`P11`** | Delivery | QC-approved MP4 | Persist final asset metadata, link to `Project` & `MediaLibrary`, emit `Notification`, expose controlled preview/download URLs (`V18`–`V19`). | Completed `RenderedVideo` |

---

## 3. Critical Pipeline Rules (`PRD-DEFINED` + `PROPOSED` Engineering Constraints)

1. **Stage-Level Persistence (`V22` P0 Foundation — `PRD-DEFINED`):**
   - Every stage `P1`–`P11` must persist `inputs`, `outputs`, `status`, `attempts`, `timestamps`, and `errors` in `JobStage`.
   - When a later stage fails (e.g., `P6` TTS fails after `P5` visuals succeed, or `P9` render fails), upstream assets **must be preserved** so retries resume without paying AI costs twice (Section 13).
2. **Audio-Driven Timing (`PRD-DEFINED` — Section 6.5):**
   - Never assign arbitrary equal durations to scenes. Actual TTS narration duration measured at `P6` governs scene lengths in `P9`.
   - *Engineering note (`PROPOSED`):* Generating TTS per scene makes scene duration measurement, transition alignment, subtitle timing offset, and future `V20` single-scene regeneration deterministic.
3. **Fallback-First Visual Guarantee (`PRD-DEFINED` — Section 1.3 & 20.2):**
   - Still images (`V09`) + Remotion/FFmpeg motion (`V11`) form the complete MVP path. `V10` AI moving clips (`P1`) are strictly optional and non-blocking.
4. **Safe-Area Subtitle Rendering (`PRD-DEFINED` — V16 & Section 15.1):**
   - Subtitles must be synchronized, legible, and positioned inside safe areas so Instagram Reels UI overlays do not clip captions.
5. **Quality Gates Before Delivery (`PRD-DEFINED` — Section 15.1):**
   - Final MP4 is rejected at `P10` if it fails playability, dimensions/aspect ratio/duration match, audio presence/non-clipping, narration intelligibility over music, subtitle sync/safe-area fit, or destination format constraints.
