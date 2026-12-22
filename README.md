# Abyssal

A lightweight deep-ocean workspace combining a **To-Do List**, **Focus Timer & Stopwatch** and an **Network Speed test** — packaged with **Tauri v2** for both **Windows** and **macOS**.

## Downloads

Grab the latest installers from the **Releases** page (no website hosting required):

- **Windows:** `Abyssal_1.2.0_x64-setup.exe` (recommended) or `.msi`
  - *First open:* Because this app is unsigned, Windows SmartScreen may show a prompt — click **More info → Run anyway**.
- **macOS (Apple Silicon M1–M4):** `Abyssal_1.2.0_aarch64.dmg`
- **macOS (Intel):** `Abyssal_1.2.0_x64.dmg`
  - *First open:* Right-click the app → **Open** (or allow in **System Settings → Privacy & Security → Open Anyway**).

> **Automatic updates:** Starting with **v1.2.0**, Abyssal checks GitHub Releases silently on launch and offers a one-click in-app **Update now** prompt whenever a newer signed release is published.

## Building Releases

Push a version tag (for example `v1.0.0`) to trigger GitHub Actions (`.github/workflows/release.yml`), which builds the Windows `.exe`/`.msi` and macOS `.dmg` installers in the cloud and attaches them to a GitHub Release automatically.

## Credits

- **Three.js** — bundled locally in `vendor/three.min.js` (MIT license in `vendor/THREE-LICENSE.txt`).
- **Humpback whale photograph** — Public Domain, NOAA Office of National Marine Sanctuaries via Wikimedia Commons (`File:Humpback_Whale_Underwater_(37209287981).jpg`).
