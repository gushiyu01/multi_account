# MultiChrome Android

[简体中文](README.md) | **English**

This documentation is available in Chinese and English. The app interface is currently in Simplified Chinese.

Manage multiple websites and accounts on Android, with an isolated in-app browser for each account space. MultiChrome Android is an independent sibling of the Windows desktop project. Both share the management model and encrypted configuration format; the Android app uses Kotlin, Android System WebView, and React.

[Download APK](https://github.com/gushiyu01/multi_account/releases/latest) · [v1.0.4 release notes](https://github.com/gushiyu01/multi_account/releases/tag/v1.0.4) · [Builds and tests](https://github.com/gushiyu01/multi_account/actions/workflows/android.yml)

## Features

- **Website and account management:** Organize website spaces, account spaces, and account entries with names, notes, tags, search, and URL shortcuts.
- **Isolated login environments:** Each account space uses its own WebView profile. Tabs within the same space share that profile's cookies and site storage.
- **Multiple browser tabs:** Create, switch, and close tabs; navigate back and forward, reload pages, and open URLs.
- **Fullscreen and floating controls:** Browse in immersive fullscreen, drag the floating button to reposition it, and tap it to open the tools panel. The layout adapts to narrow windows, rotation, and keyboard insets.
- **Session restoration and cleanup:** Restore saved tab URLs when Android recreates the browser activity. Explicitly closing a browser clears its tabs and removes the corresponding task while retaining login data.
- **Desktop configuration transfer:** Import and export password-encrypted `.multichrome` files, preview changes, and resolve conflicts using “Keep local” or “Use imported.”

## Installation and updates

1. Download `MultiChrome-Android-v*.apk` from [Releases](https://github.com/gushiyu01/multi_account/releases/latest).
2. Open the APK on your Android device. Follow the system prompt to allow installation from the app opening the file.
3. Open the app settings to check browser availability and the WebView version.

The minimum OS version is **Android 8.0 (API 26)**. Browsing also requires an Android System WebView provider with **`MULTI_PROFILE`** support; meeting the OS requirement alone is insufficient. If the feature is unavailable, the app asks you to update WebView and refuses to open websites to prevent accounts from sharing a profile unintentionally.

Official releases use a permanent signing key. **Official signed releases from v1.0.1 onward can be updated in place while preserving app data**, without uninstalling first. Earlier CI debug APKs used a temporary key that was not retained, so migrating from those builds requires a one-time uninstall. Uninstalling clears local configuration and login data; export your management configuration first.

## Quick start

1. Add a website, such as GitHub.
2. Create account spaces such as “Personal” and “Work,” then add website account entries to them.
3. Open an account entry and sign in manually in that space's in-app browser.
4. Open other websites or shortcuts within the same space to keep using its login environment.
5. Tap the floating button to open the tools panel. The “管理” (Manage) button closes the current space's browser and returns to the management screen.

Website spaces organize entries; **account spaces define login isolation**. An account entry links a website to an account space. It does not automatically fill in usernames or passwords.

In fullscreen mode, swipe from a screen edge to reveal the system bars temporarily. Back navigation handles the keyboard, an expanded tools panel, and webpage history in that order. With no page history to go back to, it closes the space's browser and returns to management.

| Action | Tabs and background task | Cookies and login data |
| --- | --- | --- |
| Switch tabs or temporarily switch to another app | Retain the session; restore saved URLs if Android recreates the activity | Retained |
| Explicitly close the browser or return through “Manage” | Clear the space's tabs and remove its task | Retained |
| Delete an account space | Close its browser and delete its management records | Delete the corresponding profile's browsing data |

Restoration covers tab URLs. It does not guarantee restoration of forms, scroll positions, or complete browsing history. Websites determine whether an existing login is still valid.

### Authorization through GitHub and other websites

After signing in to GitHub within an account space, another website's GitHub authorization page can use that session if it opens within the same space. GitHub may still require initial consent, reauthentication, or two-factor authentication. Some websites restrict sign-in from embedded browsers.

Login state is not automatically shared across different account spaces, the device's Chrome browser, or the desktop app.

## Exchange configuration with the desktop app

Both apps support the current version 1 of the encrypted `.multichrome` format. Export a configuration file from the desktop app's settings. On Android, open **应用设置 → 导入配置** (App settings → Import configuration), enter the export password, and tap **选择文件并预览** (Choose file and preview). Select the file, review the changes, and confirm the merge. Android exports in the same format can also be imported by the desktop app.

The file contains management metadata: website spaces, account spaces and their notes and tags, account entries, and URL shortcuts. **It excludes cookies, site storage, login state, and browser data**, as well as device-specific settings such as the Chrome executable path. Sign in to websites again on the destination device.

**保留本机配置（推荐）** (Keep local, recommended) preserves existing local records and only adds new ones. **使用导入配置** (Use imported) resolves field conflicts using imported records while retaining other local records. Import merges configurations rather than clearing and replacing the entire local configuration. You can leave the file picker open while choosing a file: the processing timeout starts only after selection.

## Automated builds and tests

The [GitHub Actions workflow](.github/workflows/android.yml) runs on pushes, pull requests, and manual dispatch:

1. Install Web dependencies, run tests and TypeScript checks, and build the React assets.
2. Run Android unit tests and assemble the debug and instrumentation APKs.
3. Run browser regressions on an Android 16 / API 36 Google APIs x86_64 emulator with KVM on a Linux runner.
4. Upload test reports and, after all checks pass, the `multichrome-android-debug` APK artifact.

Missing device results, failures, or skipped device tests fail the gate. Reports are uploaded even after test failures, and the workflow summary lists the device results.

**v1.0.4 verification:** All 74 Web tests, 13 Android unit tests, and 6 Android 16 emulator regressions passed, with no skipped tests. Device regressions cover external navigation restrictions, safe destruction after invalid initialization, recreation without duplicate tabs, returning to management and clearing tabs, narrow-window and keyboard layout, and animation resumption in an older tab. Back tests invoke the back dispatcher, while keyboard and display-cutout layout tests use synthetic insets. These tests do not replace physical-device checks of system gestures, keyboards, or manufacturer-specific behavior.

### Publish a signed APK

Pushing a `v*` tag starts a release job after the test gate succeeds. It builds the release APK, verifies the signing certificate, and uploads the APK to GitHub Releases. CI uses these repository Actions secrets:

| Secret | Purpose |
| --- | --- |
| `MULTICHROME_RELEASE_KEYSTORE_B64` | Base64-encoded signing keystore |
| `MULTICHROME_RELEASE_STORE_PASSWORD` | Keystore password |
| `MULTICHROME_RELEASE_KEY_ALIAS` | Signing key alias |
| `MULTICHROME_RELEASE_KEY_PASSWORD` | Signing key password |

Back up the signing key securely, reuse it and the application ID for future releases, and increment `versionCode`. The workflow checks a pinned certificate SHA-256 digest to protect in-place update compatibility. Forks using their own signing identity must configure their own secrets and the matching certificate check.

## Development

Android compilation and packaging run through GitHub Actions. The current CI toolchain uses Node.js 24, JDK 17, Gradle 9.6.0, Android SDK API 36, and Build Tools 36.0.0.

You can check the Web portion locally:

```sh
npm ci --prefix web
npm test --prefix web
npm run build --prefix web
```

The Web build runs TypeScript checks, then writes the management UI to `app/src/main/assets/web/` for the Android host to load. Generated assets are not committed to Git.

```text
app/src/main/          Kotlin host, WebView browser, and data handling
app/src/test/          Android JVM unit tests
app/src/androidTest/   Android device regressions
web/src/renderer/     React management UI and Android bridge
web/src/shared/       Data models, validation, and configuration merging
web/tests/            Web regression tests
.github/workflows/    Automated tests, APK builds, and signed releases
docs/plans/           Migration design and implementation plans
```

The Android app uses Android WebView and does not require the Chrome app to be installed. Desktop Chrome Memory Saver, Windows window controls, and executable-path settings do not apply to Android. Android manages browser memory.

The two projects are maintained separately. The Android project initially copied the React UI and shared TypeScript code from the desktop project. Shared changes must be ported deliberately; they do not sync automatically from the desktop repository.

See the [Android migration plan](docs/plans/2026-11-30-android-port.md) and [v1.0.4 review fixes plan](docs/plans/2026-12-01-review-fixes.md) for design background.
