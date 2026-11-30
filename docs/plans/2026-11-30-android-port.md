# MultiChrome Android Port Implementation Plan

> **Execution:** Implement the tasks in order and validate Android builds through this repository's GitHub Actions workflow.

**Goal:** Ship an independent Android MultiChrome project that preserves the desktop management model while isolating each account space's WebView session.

**Architecture:** Reuse the React management UI and TypeScript validation/merge logic as vendored source in this repository. A Kotlin Android host provides persistence, the narrow JavaScript bridge, Android document-picker flows, and a profile-scoped multi-tab WebView browser with session URL restoration. Each immutable account-space UUID maps to one AndroidX WebKit profile. The browser fails closed when the system WebView does not support multi-profile.

**Tech Stack:** Kotlin, Android Gradle Plugin 9.6, Gradle 9.8.2, Android API 37, AndroidX WebKit 1.18, React 19, Vite 7, GitHub Actions.

---

## Requirements carried over from desktop

- Website spaces, account spaces, account entries, shortcuts, notes and tags.
- Search and filter for websites/accounts/spaces; responsive mobile management UI.
- CRUD for all management records, existing-space reuse, and default shortcuts.
- Per-space browser launch, multiple tabs, URL entry, same-space login reuse and cross-space isolation.
- Encrypted `.multichrome` import/export compatible with the PC app, conflict preview, keep-local/use-imported merge and pre-import backup.
- Safe deletion confirmation. Deleting a space closes its browser surfaces and deletes only that space's WebView profile data.
- A standalone GitHub repository and workflow that builds an unsigned debug APK and uploads it as an Actions artifact.

## Platform boundary

Android uses Android System WebView profiles, not installed Chrome profiles. `WebViewCompat.setProfile` and `ProfileStore` require the runtime `MULTI_PROFILE` feature. When unavailable, show a clear compatibility message and refuse to launch browsing rather than falling back to shared cookies. All tabs in one account space use the same profile; separate spaces use distinct names derived from immutable UUIDs. OAuth behavior remains site-dependent; the app keeps the authorization page inside the same profile and does not use Custom Tabs for that flow. Google Chrome's Memory Saver and desktop window/path controls have no Android equivalent; preserve the schema field for file compatibility, hide those controls, and describe memory handling as Android-managed.

## Decisions

1. **Separate sibling project:** create `multichrome-android` beside the desktop project. Vendoring the renderer/shared TypeScript keeps the Android repository independently buildable and uploadable; document that shared-source changes must be copied deliberately.
2. **React UI in a trusted local WebView:** reuse the current management UI and expose only a method allowlist through an asynchronous bridge. Serve assets with `WebViewAssetLoader`; browser pages never receive the native bridge.
3. **AndroidX WebKit profiles for identity isolation:** use the profile name `mc-<space UUID>` and set it before attaching or otherwise touching the WebView. Require `MULTI_PROFILE` at runtime and never silently use the default profile.
4. **Native file APIs for portable configuration:** use Storage Access Framework document intents, Bouncy Castle scrypt, and AES-GCM so files remain compatible with desktop export.
5. **GitHub as the Android build authority:** CI builds the debug APK and publishes the artifact. This environment has no Android SDK or Gradle installation; do not run local Android compilation/package commands. Device OAuth/profile acceptance remains a GitHub-built APK manual test.

## Work sequence

1. Create standalone Android Gradle and Vite projects, copy the renderer/shared source, add project README, ignore rules, and GitHub Actions artifact build.
2. Implement the Android manifest, local-asset admin activity, capability check, and a strict asynchronous bridge bootstrap.
3. Port validated store operations and compatibility snapshots; cover persistence, relationship validation, import merge behavior, and runtime-state translation.
4. Implement profile-scoped browser activities, tabs, links, back/forward/reload, file chooser, external-scheme handling, profile cleanup, and runtime lifecycle updates.
5. Port encrypted configuration import/export with exact desktop format compatibility and SAF file selection.
6. Adapt the copied UI for mobile/browser terminology, remove Chrome-only controls, improve mobile interaction/layout, and preserve other management features.
7. Add unit/static checks, verify source and workflow wiring, then stop before Android build/package. Notify the user through WeCom when a GitHub build is ready to trigger.

## Acceptance checks

- TypeScript build succeeds and existing shared logic tests pass in the Android repository.
- Bridge methods and argument shapes match `MultiChromeAPI`.
- Browser WebViews receive the account profile before attachment/navigation; admin WebView uses only bundled assets and cannot navigate to external sites.
- `MULTI_PROFILE` unavailable blocks browsing; same-space tabs share a profile; distinct spaces use distinct profiles.
- Android export opens a SAF save prompt; import previews before applying; exported desktop files decrypt on Android and vice versa.
- GitHub Actions runs the Vite asset build, Android debug assembly and artifact upload.
- Manual device acceptance verifies two GitHub users in separate spaces, repeated GitHub OAuth in the same space, tab persistence, and unsupported WebView handling.
