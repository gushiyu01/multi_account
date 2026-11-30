# Mobile Navigation and Signed Release Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Make the Android manager usable in portrait, provide an explicit return to management from the in-app browser, and publish a stable signed APK that can be upgraded in place in future releases.

**Architecture:** The React manager will use a closed-by-default mobile navigation drawer with a scrim and explicit dismissal controls while keeping the desktop sidebar behavior. The native browser toolbar will expose a distinct management-return action alongside page-history navigation. GitHub Actions will keep debug CI artifacts and add a tag-triggered signed release build using encrypted repository secrets, preserving a stable app-signing identity across releases.

**Tech Stack:** React, TypeScript, CSS, Kotlin, Android Gradle Plugin, GitHub Actions, Android `keytool`/`apksigner`, GitHub Releases API/CLI.

---

### Task 1: Make the Android manager usable in portrait

**Files:**
- Modify: `web/src/renderer/App.tsx`
- Modify: `web/src/renderer/styles.css`
- Verify: `web` test and build scripts

Initialize the mobile sidebar closed when no saved preference exists. Opening it must show a dismissible scrim and a close control; Escape, choosing a space/site, or opening settings/add flows must close it. Desktop collapse behavior remains available. Validate with `npm test --prefix web` and `npm run build --prefix web`.

### Task 2: Add a direct route back to management

**Files:**
- Modify: `app/src/main/java/com/multichrome/android/BrowserActivity.kt`

Add a labeled toolbar action that finishes the browser activity and returns to MultiChrome management. Leave the existing back/forward controls scoped to WebView page history. Confirm the Kotlin build through the GitHub Actions Android workflow.

### Task 3: Establish stable APK signing and Release publishing

**Files:**
- Modify: `app/build.gradle.kts`
- Modify: `.github/workflows/android.yml`
- Modify: `README.md`
- Keep signing keystore outside the repository; store encrypted values as GitHub Actions repository secrets.

Increment `versionCode` above the previously distributed debug APK. Add a tag-triggered release build that signs `app-release.apk` with the stable key, verifies the APK certificate, and attaches it to a GitHub Release. Preserve the existing unsigned/debug artifact path for CI and testing. Run web tests, Android unit tests, and both APK assemblies in CI; confirm the published release asset and certificate fingerprint.

The first stable-signed package cannot update the already-installed CI debug APK because that workflow did not preserve its signing key. The user approved a one-time uninstall for this signing transition; subsequent stable-signed releases must retain the same application ID and signing key so Android can install them as in-place updates.
