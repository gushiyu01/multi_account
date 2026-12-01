# MultiChrome Android

MultiChrome Android is an independent sibling project to the Windows desktop app. It reuses the current React management interface and portable configuration format, while Kotlin provides Android persistence, storage access, and the profile-scoped browser.

## Browser session model

Each account space maps to one AndroidX WebKit profile named from its immutable UUID. All tabs opened in that space share the profile's cookies and site storage; other account spaces receive separate profiles. Open tab URLs are restored after Android recreates a browser activity. Explicitly closing a browser clears its tabs while retaining that space's cookies and login data. The app requires Android System WebView's `MULTI_PROFILE` feature and refuses to open sites when the device does not support it. This avoids silently mixing accounts.

The GitHub authorization page stays in the same profile so it can use the existing GitHub session. GitHub may still ask for first-time consent, reauthentication, or 2FA, and websites control whether they accept embedded browsers. The in-app browser uses immersive fullscreen; swipe from an edge to temporarily reveal Android system bars. Browser controls and tab switching are available from the draggable floating button. Android manages browser memory; Chrome Memory Saver and Windows window controls do not apply here.

## Build

GitHub Actions runs the Web tests/build, Android unit tests, and Android 16 emulator regressions before uploading the debug APK. The emulator uses a Google APIs x86_64 image with KVM on the Linux runner. Device test counts, failures and skips are recorded in the workflow summary, and XML/HTML reports are uploaded even when tests fail. Missing results or skipped device tests fail the gate, so an image without the required WebView capability cannot silently pass.

Pushing a `v*` tag builds, verifies, and publishes a signed release APK only after that test job succeeds. Release signing uses the repository's existing encrypted Actions secrets. The signing keystore must be backed up securely and reused for every future release so Android can install updates in place. The first stable-signed release requires a one-time uninstall when migrating from the earlier CI debug APK; that debug signing key was not retained. The repository builds the React assets before Gradle assembly. A local build requires Node.js 24, JDK 17, Gradle 9.6.0, Android SDK API 36, and Android build tools. Emulator coverage does not replace handset checks of OEM keyboards, cutouts and navigation settings.

## Configuration transfer

The `.multichrome` encrypted configuration format is shared with the desktop version. It contains management metadata only. Android and desktop browser cookies, site storage, and login states remain on their own devices and are never copied by configuration import/export.

## Source relationship

This is a separate project intended for its own GitHub repository. The initial `web/src` files are copied from the desktop repository; shared renderer and validation changes must be consciously ported between the two projects.

See [the implementation plan](docs/plans/2026-11-30-android-port.md) for design decisions and acceptance criteria.
