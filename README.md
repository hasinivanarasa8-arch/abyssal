# Abyssal

A lightweight deep-ocean workspace combining a **To-Do List**, **Focus Timer & Stopwatch**, and a **Network Speed test** — packaged with **Tauri v2** for **Windows**.

## Downloads

Grab the latest Windows installer from the **Releases** page (no website hosting required):

- **Windows (x64):** `Abyssal_1.2.0_x64-setup.exe` (recommended) or `.msi`
  - *First open:* Because this app is unsigned, Windows SmartScreen may show a prompt — click **More info → Run anyway**.

> **Automatic updates:** Starting with **v1.2.0**, Abyssal checks GitHub Releases silently on launch and offers a one-click in-app **Update now** prompt whenever a newer signed release is published.

## Building Releases

Push a version tag (for example `v1.0.0`) to trigger GitHub Actions (`.github/workflows/release.yml`), which builds the Windows `.exe`/`.msi` installers in the cloud and attaches them to a GitHub Release automatically.

## Credits

- **Three.js** — bundled locally in `vendor/three.min.js` (MIT license in `vendor/THREE-LICENSE.txt`).
- **Humpback whale photograph** — Public Domain, NOAA Office of National Marine Sanctuaries via Wikimedia Commons (`File:Humpback_Whale_Underwater_(37209287981).jpg`).
