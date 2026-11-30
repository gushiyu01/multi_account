# Android repository workflow

The Android project is intentionally separate from the Windows desktop repository. Changes to the shared React interface or TypeScript validation/transfer logic should be reviewed in both repositories.

Pull requests and pushes run the web typecheck/build, assemble an unsigned debug APK, and attach it as a 14-day GitHub Actions artifact. The APK is for device acceptance and has no release signing key.
