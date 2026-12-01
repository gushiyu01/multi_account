# Android Review Fixes Implementation Plan

**Goal:** Resolve the ten findings from both reviews while preserving the application ID, signing identity and stored accounts.

**Architecture:** Keep the existing Kotlin browser and React management UI. Make browser lifecycle and window boundaries explicit, validate external navigation before launching other apps, and preserve local configuration records across the JavaScript/native import boundary. Keep human file-picker waits outside request deadlines.

**Tech Stack:** Kotlin, AndroidX Activity/Core/WebKit, React/TypeScript, Vitest/JUnit, GitHub Actions.

## 1. Browser lifecycle, navigation and controls

- Update `BrowserActivity.kt` and `browser/BrowserSessions.kt` to use `OnBackPressedDispatcher`, handle IME/cutout insets, resize the floating panel with its host, and explicitly return to `MainActivity`.
- Distinguish restored activities from fresh open-tab commands. Pair per-tab pause/resume calls with the activity lifecycle. Make persistence safe after partial initialization and after destruction.
- Sanitize external intents, require safe browsable external targets, and reject links into private application components.
- Add focused JVM tests for extracted window/session policy where useful and instrumented tests for actual Activity/WebView behavior.

## 2. Configuration compatibility

- Fix `InputValidation.kt` so Unicode hosts retain explicit ports and credential checks use the same parsed authority.
- Fix `web/src/renderer/android.ts` so keep-local merges preserve the native snapshot's existing records, while newly imported records still pass the native validator.
- Keep exact native merge validation; do not weaken the guarantee that keep-local leaves existing data untouched.
- Add regressions for default ports, Unicode hosts and metadata retained by keep-local imports.

## 3. Interactive request timeouts

- Separate file-picker waiting from background processing via a native picker-completed signal.
- Start a bounded processing deadline only after a file is chosen; cancel promptly when the picker is cancelled.
- Cover late picker results, normal completion, processing timeout and cancellation with Vitest fake timers.

## 4. Validation and release

- Run Web tests, TypeScript/Vite build and diff checks locally. Android compilation and tests run only in GitHub Actions.
- Run native lifecycle/navigation/control checks on an Android emulator in CI where available, and verify signing with the existing permanent key.
- Increment to versionCode 5 / versionName 1.0.4, update release notes, publish the signed APK to GitHub Releases after CI passes, download and verify the asset.
- Send the published APK/link through the authorized WeCom Notify script, distinguishing emulator coverage from handset verification.
