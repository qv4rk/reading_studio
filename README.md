# Reading Room Studio (v3.1)

Part of the **FeistTech Scriptorium Suite** — a local-first, offline Android audiobook studio, speaker tagger, screen reader, and on-device NPU assistant (`com.feisttech.readingroom`).

## What's in v3.1
* **Local-First Offline Voices (Piper & Kokoro):** Defaults to on-device Piper synthesis via `sherpa-onnx` (`1.13.8`) with zero silent fallback to cloud engines. Scans both `/storage/emulated/0/Scriptorium/ai-models/tts` and `ai-models/piper`, parsing each `.onnx.json` for distinct voice and multi-speaker labels.
* **Piper Voice Lab:** Real-time ONNX inference sliders (`length_scale`, `noise_scale`, `noise_w`) and a collapsible raw `.onnx.json` inspector on the Cast tab.
* **Floating Screen-Reader Overlay:** `ScreenReaderService` (`AccessibilityService`) renders a draggable `▶ / ⏹` bubble over any app or webpage to read the active screen aloud locally via Piper without leaving the page. Also supports Android's `PROCESS_TEXT` text-selection menu.
* **Qwen Voice Chat Room (Local NPU):** Talk out loud (`SpeechRecognizer`) or type to your on-device Qwen model via Qualcomm GenieX (`0.8.0`), with optional active-book context and strict RAM handoff (unloads local TTS before NPU inference, releases NPU before speaking replies).
* **Per-Book Bookmarks & A-B Repeat Controls:** Multi-slot bookmark bar and A/B marker controls on the Read tab.
* **App-Specific Network & IP Audit:** Tracks per-UID byte counters (`TrafficStats`) and logs the exact remote IP, host, port, and timestamp of any network call initiated by this app.
* **Custom Translucent Launcher Icon:** RGBA-preserved geometric icon compiled via `aapt2`.

## Shared Folder Layout (`/storage/emulated/0/Scriptorium/`)
* `ai-models/tts/` & `ai-models/piper/` — Piper `.onnx` + `.onnx.json` voice models
* `ai-models/espeak-ng-data/` — One-time phoneme dictionary (Settings → Voices → **Get speech data**)
* `ai-models/kokoro/` — Kokoro `.onnx` + `voices-v1.0.bin`
* `ai-models/llm/` — Shared on-device LLM models
* `readingroom/library/` — Per-book saved stories, casts, overrides, and bookmarks
* `readingroom/logs/` — App diagnostics and AI interaction logs
* `readingroom/exports/` — Tagged `.txt`, backend streams, and chapter audio exports

## First-Time Android Setup
1. **All Files Access:** Grant when prompted (or under Settings → Files) so Reading Room can access `/Scriptorium`.
2. **Piper Speech Data:** Open **Settings → Voices → Get speech data** once (~15 MB) to unpack `espeak-ng-data`.
3. **Floating Screen Overlay (Android 13+):** Open **Android Settings → Apps → Reading Room → ⋮ → Allow restricted settings**, then enable **Reading Room** under **Settings → Accessibility → Installed apps**.

## Automated Build (GitHub Actions)
Builds run automatically on push to `main` via `.github/workflows/build-apk.yml` using Android SDK 35 (`build-tools;35.0.0`), JDK 17, `kotlinc`, `d8`, `aapt2`, `zipalign`, and `apksigner`.
* Optional repository secrets for in-place updates over prior Scriptorium builds: `SUITE_KEYSTORE_B64` and `SUITE_KEYSTORE_PASS`.
