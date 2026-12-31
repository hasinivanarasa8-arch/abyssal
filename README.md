# Abyssal

A lightweight deep-ocean workspace combining a **To-Do List**, **Calendar**, **Focus Timer & Stopwatch**, and **Network Speed** test — packaged with **Tauri v2** for both **Windows** and **macOS**.

## Downloads

Grab the latest installers from the **Releases** page (no website hosting required):

- **Windows:** `Abyssal_1.2.0_x64-setup.exe` (recommended) or `.msi`
  - *First open:* Because this app is unsigned, Windows SmartScreen may show a prompt — click **More info → Run anyway**.
- **macOS (Apple Silicon M1–M4):** `Abyssal_1.2.0_aarch64.dmg`
- **macOS (Intel):** `Abyssal_1.2.0_x64.dmg`
  - *First open:* Right-click the app → **Open** (or allow in **System Settings → Privacy & Security → Open Anyway**).

> **Automatic updates:** Starting with **v1.2.0**, Abyssal checks GitHub Releases silently on launch and offers a one-click in-app **Update now** prompt whenever a newer signed release is published.

## Architecture & Development

Abyssal uses a zero-bundler vanilla **HTML / CSS / JS + local Three.js** frontend wrapped in a lightweight **Rust + Tauri v2** desktop shell (`Windows` and `macOS` Apple Silicon/Intel, including a native macOS overlay titlebar).

### Run Locally

Requires Node.js and a Rust toolchain (plus Tauri v2 platform prerequisites):

```bash
npm install
npm run build        # copies runtime assets into dist/ via scripts/prepare-dist.mjs
npm run tauri dev    # launches the desktop app in dev mode
npm run tauri build  # builds platform installers
```

## Contributor & AI-Assisted Workflow

Multi-workstream sprints and substantive changes follow two lightweight engineering workflows:

- **Manager Mode (File-Locked Parallel Waves):** Run multi-workstream sprints as a pure orchestrator—assigning non-overlapping file allowlists and lock lists across **2–3 parallel workers per wave**, with verified build/check checkpoints and clean commits between waves.
- **Pre-Merge Code Audit (`auto-audit-before-merge`):** Before committing, merging to `main`, or cutting a release for substantive code changes, run an independent, fresh-context, read-only adversarial diff audit. Fix all verified `CRITICAL`, `HIGH`, and `MEDIUM` findings and re-verify builds/checks before pushing.

See [`HANDOFF.md`](HANDOFF.md) for the full architecture map, script load-order contracts, minimalist design guardrails, verification commands, and step-by-step workflow checklists.

## Building Releases

Push a version tag (for example `v1.0.0`) to trigger GitHub Actions (`.github/workflows/release.yml`), which builds the Windows `.exe`/`.msi` and macOS `.dmg` installers in the cloud and attaches them to a GitHub Release automatically.

## Credits

- **Three.js** — bundled locally in `vendor/three.min.js` (MIT license in `vendor/THREE-LICENSE.txt`).
- **Humpback whale photograph** — Public Domain, NOAA Office of National Marine Sanctuaries via Wikimedia Commons (`File:Humpback_Whale_Underwater_(37209287981).jpg`).
- **Moon jellyfish photograph (*Aurelia aurita*)** — Luc Viatour via Wikimedia Commons (`File:Aurelia aurita (Cnidaria) Luc Viatour.jpg`, CC BY-SA 3.0).
- **Atlantic underwater sunbeams photograph** — Olivier Dugornay / Ifremer via Wikimedia Commons (`File:Rayons du soleil dans l'océan Atlantique (Ifremer 00555-66736 - 44436).jpg`, CC BY 4.0).
