# Abyssal — Contributor & Agent Handoff

Practical architecture, design-system, and workflow reference for resuming work on **Abyssal**.

---

## 1. Current Architecture & File Map

Abyssal is a zero-framework vanilla HTML/CSS/JS frontend with a local Three.js WebGL backdrop, packaged inside a thin Rust + Tauri v2 desktop shell.

```text
abyssal/
├── index.html                  # Semantic 5-view shell + overlays + explicit script load order
├── Start-Abyssal-Local.bat     # Local Windows launcher delegating to scripts/launch-abyssal-app.vbs
├── css/abyssal.css             # Complete minimalist deep-ocean design system & layout rules
├── vendor/
│   ├── three.min.js            # Pinned local Three.js runtime (no CDN dependency)
│   └── THREE-LICENSE.txt
├── js/
│   ├── whale-3d.js             # Procedural 3D whale pair builder (window.AbyssalWhales)
│   ├── whale-reference-texture.js      # Embedded WebP data URI (window.AbyssalWhaleReference)
│   ├── ocean-sunbeams-texture.js       # Embedded WebP data URI (window.AbyssalOceanSunbeams)
│   ├── abyssal-scene.js        # Primary Three.js WebGL scene controller
│   ├── updater.js              # Tauri v2 silent GitHub Release updater prompt
│   ├── ocean.js                # 2D canvas fallback when WebGL (window.Abyssal3D) is unavailable
│   ├── timepicker.js           # Shared custom time popover
│   ├── tasks.js                # Tasks store (localStorage: abyssal_tasks_v1) & view
│   ├── timer.js                # Focus timer, stopwatch, Web Audio chime, header live chip
│   ├── speed.js                # 4-tier proxy-resilient engine (Cloudflare preflight-free upload -> M-Lab NDT7 WebSocket -> CacheFly CDN -> jsDelivr CDN + graceful upload fallback)
│   ├── recurring.js            # Weekly recurring calendar-only events store (localStorage: abyssal_recurring_v1 & abyssal_recurring_seed_v1; seeded with 16 Semester II weekly classes, strictly separate from tasks)
│   ├── calendar.js             # Month/Day calendar + Day Current strip synced with tasks and recurring events
│   ├── attendance.js           # NIT Calicut Winter 2026–27 65-day academic calendar & 7-course Semester II attendance tracker (localStorage: abyssal_attendance_v1, 80% per-subject target, daily check-in prompt, extra classes, pinned bottom per-subject reminder bar, subject detail modal)
│   ├── spotify.js              # Automatic zero-login Windows SMTC Spotify control via /api/media/* with local Spotify desktop playlists drawer (/api/media/playlists), optional Spotify PKCE Web API, and silent /api/inbox sync strictly on 127.0.0.1:4173
│   ├── app.js                  # Hash router, macOS Tauri chrome class, hotkeys, toasts
│   └── campus-net.js           # Subtle Speed-page emblem & modal reaching http://127.0.0.1:4173 from file:// or Tauri (read/connect only; credential edits stay strictly on local server/Tauri origins)
├── scripts/
│   ├── prepare-dist.mjs        # Explicit allowlist copier into dist/ (21 runtime files; fails if any asset missing)
│   ├── local-server.mjs        # Local HTTP bridge for /api/inbox, /api/campus-net/*, /api/media/* (incl. /api/media/playlists), and /api/notify; strict localhost/Tauri origin enforcement (127.0.0.1:4173, localhost:4173, http(s)://tauri.localhost, tauri://localhost; Origin: null rejected; Content-Type: application/json enforced on JSON POST endpoints)
│   ├── campus-net.mjs          # DPAPI-encrypted Wi-Fi proactive auto-join + captive-portal auto-login daemon
│   ├── media-bridge.mjs        # Persistent Windows WinRT SMTC + Core Audio bridge for automatic Spotify playback/volume control
│   ├── media-worker.ps1        # PowerShell WinRT SMTC + Core Audio worker spawned by media-bridge.mjs
│   ├── start-campus-daemon.vbs # Silent Windows logon startup launcher for local-server.mjs
│   └── launch-abyssal-app.vbs  # Silent Windows launcher starting local bridge & Brave/Chrome app window
└── src-tauri/
    ├── tauri.conf.json         # Tauri v2 window, macOS overlay titlebar, CSP, updater endpoints
    ├── Cargo.toml              # Rust dependencies (tauri v2, updater, process) & release profile
    └── src/{main.rs,lib.rs}    # Desktop entry point registering process & updater plugins
```

### Script Load Order & `window.*` Global Contracts

`index.html` loads scripts sequentially without ES modules. Preserve this order and contract surface when refactoring:

| Load order | File | Global / Contract |
| --- | --- | --- |
| 1 | `vendor/three.min.js` | `window.THREE` |
| 2 | `js/whale-3d.js` | `window.AbyssalWhales.createPair(THREE)` |
| 3–4 | `js/*-texture.js` | `window.AbyssalWhaleReference` (+ `AbyssalWhaleReferenceMeta`), `window.AbyssalOceanSunbeams` (`whale-reference-texture.js`, `ocean-sunbeams-texture.js`; inline `<script>` immediately binds `#oceanSunbeams`) |
| 5 | `js/abyssal-scene.js` | `window.Abyssal3D = { active, setView(view), setSpeedTesting(testing) }`, sets `window.OceanFX = api` when WebGL initializes |
| 6 | `js/updater.js` | Uses `window.__TAURI__.updater` & `window.__TAURI__.process` (no-op in browser) |
| 7 | `js/ocean.js` | Bails out immediately if `window.Abyssal3D?.active`; otherwise provides fallback `window.OceanFX = { setView(view, immediate), setSpeedTesting(testing) }` |
| 8 | `js/timepicker.js` | `window.AbyssalTimePicker = { sync, setValue, close, isOpen }` |
| 9 | `js/tasks.js` | `window.AbyssalTasks = { getTasks, formatDateISO, computeCalendarPriority, getEffectivePriority, PRIO_LABELS, toggleTask, openEdit, scheduleTask, unscheduleTask, addTaskFromCalendar, highlightTaskCard, subscribe }` |
| 10 | `js/timer.js` | `window.TimerModule = { syncVisibility }` |
| 11 | `js/speed.js` | `window.SpeedChecker = { onViewEnter, stopTest }` |
| 12 | `js/recurring.js` | `window.AbyssalRecurring = { WEEKDAY_LABELS, getEvents, getEventsForWeekday, getEventsForDate, getEventById, addEvent, removeEvent, resetDefaults, subscribe }` (calendar-only weekly recurring events stored in `abyssal_recurring_v1` / `abyssal_recurring_seed_v1`, seeded with 16 Semester II weekly classes, strictly separate from `window.AbyssalTasks` / `abyssal_tasks_v1`) |
| 13 | `js/calendar.js` | Subscribes to `window.AbyssalTasks` and `window.AbyssalRecurring`; exports `window.AbyssalCalendar = { onViewEnter, setDate, renderAll }` |
| 14 | `js/attendance.js` | `window.AbyssalAttendance = { onViewEnter, setDate, closeModal, closeDatePicker, getStats, getDayInfo, getCourses, render }` (NIT Calicut Winter 2026–27 65-day academic calendar & 7-course Semester II attendance tracker stored in `abyssal_attendance_v1`, with double-click week-bar mini-calendar popover & pinned bottom 80% per-subject reminder) |
| 15 | `js/spotify.js` | `window.AbyssalSpotify = { onViewChange(view) }` (before `js/app.js`; automatic zero-login Windows SMTC Spotify control via `/api/media/*` with local Spotify desktop playlists drawer `/api/media/playlists`, optional Spotify PKCE Web API, and silent `/api/inbox` sync strictly on `127.0.0.1:4173`) |
| 16 | `js/app.js` | Exports `window.showToast(msg)` and `window.AppRouter = { switchView, toggleMenu, closeMenu }`; manages the right-side floating pelagic navigation menu (`#navMenuBtn` / `#navMenuPanel`); adds `html.is-macos-tauri` when macOS + Tauri detected; closes `AbyssalCampusNet` and `AbyssalAttendance` overlays and notifies `AbyssalSpotify` on view switch; initializes route from `location.hash` |
| 17 | `js/campus-net.js` | `window.AbyssalCampusNet = { closeModal, refresh }` (after `js/app.js`; Speed-page emblem & modal reaching `http://127.0.0.1:4173` from `file://` or Tauri for read/connect only, with credential edits strictly on `127.0.0.1:4173`) |

> **Important:** Any new runtime asset added to `index.html` **must** also be added to the explicit `files` array in `scripts/prepare-dist.mjs` (currently 21 runtime files), or Tauri builds (`dist/`) will omit it.

### 3D Scene & Performance Contracts (`js/abyssal-scene.js`)

- **Pure Minimal Abyssal Sea Sparkle Tasks Backdrop:**
  - 2-pass WebGL1/2-safe shader (quarter-res RGBA8 ping-pong wake buffer + full-viewport clip-space Sea Sparkle fragment shader) using Abyssal's exact pelagic depth gradient (`#041124` → `#020814` → `#01050c`), slate swell cuts & current nicks, diagonal tide breath, ambient breathing plankton clouds, 3-tier carved stipple bioluminescence (`--biolum` `#67C5E8`, no wildlife/animals), interactive cursor wake & click ripples, and automatic center-column hush behind `.view--tasks`.
  - Matching Canvas2D fallback (`drawSeaSparkleTasks` in `js/ocean.js`).
  - Battery hygiene: capped at **30 fps max** on `tasks`, halts completely to a single static frame under `prefers-reduced-motion: reduce`, and pauses whenever hidden or off-view.
- **Unified-Pelagic Backdrops (`#041124` → `#020814` → `#01050c`, `--biolum` `#67C5E8`):**
  - **Calendar — Clean Pelagic Backdrop:** Single static clip-space GLSL ES 1.00 pelagic depth gradient (`#041124` → `#020814` → `#01050c`, subtle overhead skylight bloom, subtle lower-right horizon lift, quiet left-rail darkening, zero lines, strictly **0 fps static**; matching `drawCalendarPelagic` Canvas2D fallback).
  - **Attendance — Dither Dunes, Night:** Single static GPU draw call (**strictly 0 fps idle**), 4 layered underwater sand ridges (lower viewport, keeping the checklist unobscured) with branchless 4×4 Bayer ordered-dither transitions and subtle `--biolum` crest stippling hushed behind the workspace & bottom strip; matching `drawAttendanceDitherDunes` Canvas2D fallback.
  - **Speed — Plain Drifting Ocean Gradient:** Transparent WebGL/Canvas2D (**strictly 0 fps static**, zero GPU animation loop on Speed so bandwidth tests never contend with WebGL) revealing the plain deep-blue CSS gradient (`.ocean-photo--speed`), subtle overhead `.ocean-sunbeams` (`0.10`), and slowly drifting `.ocean-caustics` (`0.05`, 20s `causticDrift`, disabled under `prefers-reduced-motion`). `window.OceanFX.setSpeedTesting` remains a safe no-op for `js/speed.js` compatibility; `stars` appear on `timer` only.
- **Centered Tasks Layout:** `.view--tasks` is centered at `max-width: 1140px; margin: 0 auto; padding: calc(var(--top-bar-h) + 22px) clamp(24px, 5vw, 56px) 0` (balanced open ocean margins on both sides, reverting to `max-width: none` on `<= 600px`), with `.toolbar-search` at `185px` (`230px` focused) and a balanced vertical/radial readability scrim (`body[data-view="tasks"] .ocean-vignette`).
- **Battery & Thermal Hygiene:**
  - `renderer` uses `powerPreference: 'low-power'` and caps DPR at `2` (`MAX_PIXEL_RATIO = 2`) across all views for crisp 4K/HiDPI fidelity.
  - Caps rendering at **30 fps max** on `tasks`.
  - `document` `visibilitychange` listener stops the `requestAnimationFrame` loop whenever `document.hidden` is true, and resumes only when visible.
  - `calendar`, `attendance`, and `speed` run strictly **0 fps static** (halting RAF immediately on view switch so WebGL never competes with network measurements); `tasks` locks to a single static frame under `prefers-reduced-motion: reduce`.
  - Respects `prefers-reduced-motion: reduce` and handles both `webglcontextlost` and `webglcontextrestored` gracefully.

### Tauri v2 Shell & Security (`src-tauri/tauri.conf.json`)

- **macOS Native Chrome:** Configured with `"titleBarStyle": "Overlay"` and `"hiddenTitle": true`. `js/app.js` adds `html.is-macos-tauri`, which `css/abyssal.css` uses to add left padding on `.top-bar` (`data-tauri-drag-region`) for macOS traffic-light buttons.
- **Strict CSP:** Only `'self'` scripts/assets, Google Fonts (`fonts.googleapis.com` / `fonts.gstatic.com`), Spotify artwork in `img-src` (`https://*.scdn.co`, `https://*.spotifycdn.com`), and `connect-src` for the local bridge (`http://127.0.0.1:4173`) plus the 6 speed-test endpoints (`https://speed.cloudflare.com`, `https://locate.measurementlab.net`, `wss://*.measurement-lab.org`, `https://cachefly.cachefly.net`, `https://cdn.jsdelivr.net`, `https://httpbin.org`) are permitted. Update the CSP intentionally if adding any new network endpoint.
- **Build & Updater:** `beforeBuildCommand` runs `npm run build` (`frontendDist: "../dist"`). Release builds use `lto = true`, `opt-level = "s"`, `strip = true`, and signed updater artifacts (`tauri-plugin-updater` + `tauri-plugin-process`).

---

## 2. Design Guardrails (Minimalist Deep-Ocean Aesthetic)

Abyssal follows **Quiet Oceanographic Minimalism**—crisp pelagic typography and hairline dividers floating weightlessly over living dark water.

### Core Design Tokens (`css/abyssal.css`)

| Token | Value | Role |
| --- | --- | --- |
| `--abyss-void` | `#020814` | Deep ocean page canvas |
| `--abyss-trench` | `rgba(7, 20, 40, 0.88)` | Elevated overlays/modals/popovers only |
| `--abyss-hairline` | `rgba(168, 212, 240, 0.13)` | Primary subtle borders and row rules |
| `--abyss-hairline-strong` | `rgba(168, 212, 240, 0.24)` | Active/focused hairline borders |
| `--ink-primary` | `#E8F1F8` | Primary text & headings |
| `--ink-secondary` | `#8BA8C4` | Secondary labels & metadata |
| `--ink-muted` | `#5C7B99` | Muted placeholders & subtle captions |
| `--biolum` | `#67C5E8` | Single restrained accent & focus ring (`--biolum-ink: #031120`) |
| `--font-body` | `'DM Sans', system-ui, sans-serif` | All UI copy; apply `font-variant-numeric: tabular-nums` to all timers, counters, dates, and speed readouts |

### Anti-Bloat Rules

- **Keep the ocean unobstructed:** Let the surface caustics, distant fish school, whales, and pelagic backdrop breathe—never bury views under opaque slabs.
- **No stacked glassmorphism cards:** Reserve `backdrop-filter` strictly for transient floating chrome (modals, time popover, toasts, subtle chips)—never wrap whole task lists, sections, or nested cards in heavy frosted boxes.
- **No rotated stack-plates or gimmicky chrome:** Avoid tilted decorative backgrounds, multi-layered card frames, or faux-3D CSS shadows.
- **No ALL-CAPS eyebrow spam:** Keep labels calm, sentence-case, and sparse; omit redundant kickers and chrome badges.
- **No neon glows:** Use clean hairlines and restrained `--biolum` accents rather than saturated `box-shadow` / `text-shadow` halos.

---

## 3. Manager Mode Workflow (Multi-Workstream Sprints)

Use Manager Mode whenever a change spans multiple modules or parallel workstreams (skip for tiny 1-file tweaks):

1. **Scope & Lock**
   - Inspect `git status` and map exact files each workstream touches (use a read-only scout if needed).
   - Partition work into **non-overlapping file allowlists** and explicit **lock lists** so no two workers edit the same file.
   - The manager stays hands-off on implementation code—planning, briefing, verifying, and checkpointing only.
2. **Dispatch File-Locked Waves**
   - Launch **2–3 focused parallel workers per wave** (quota-safe; never fan out 5–6 heavy workers simultaneously).
   - Sequence dependent or shared-file tasks into later waves.
   - Give every worker a self-contained brief: exact goal, allowed files, locked files, invariants, and required verification.
3. **Checkpoint Verification**
   - After each wave finishes, run the verification suite (`node --check`, `npm run build`, `cargo check`, etc.) before starting the next wave.
   - Commit a clean checkpoint between major waves so every subsequent wave starts from a known-good, revertible baseline.
4. **Pre-Merge Audit**
   - Run the **Auto-Audit Before Merge** workflow (below) on the full sprint diff and land all verified fixes.
5. **Close Out**
   - Re-verify all checks, update `HANDOFF.md` if architecture/contracts changed, verify every requested item is complete, and only push/release when explicitly approved.

---

## 4. Auto-Audit Before Merge Workflow

Trigger automatically before committing substantive code, merging to `main`, or cutting a release (skip for trivial 1–2 line typos or pure doc edits):

1. **Green Baseline First**
   - Confirm syntax checks, `dist/` build, and Rust `cargo check` pass locally with zero new warnings before auditing.
2. **Independent Fresh-Context Read-Only Diff Audit**
   - Launch one read-only audit subagent with **no unrelated chat history**—pass only the repo path, changed files / `git diff` scope, and architecture/design/security invariants.
   - Audit line-by-line adversarially for logic/boundary/timezone/race bugs, DOM/XSS/CSP/Tauri security issues, WebGL/battery regressions, script-order/global-contract breaks, and `prepare-dist.mjs` omissions.
   - Require a structured verdict (`VERDICT: GREENLIGHT` or `VERDICT: CHANGES_REQUIRED`) with findings tagged `CRITICAL` / `HIGH` / `MEDIUM` / `LOW` (`file:line`, failure scenario, concrete fix).
3. **Fix & Re-Verify**
   - Fix all verified `CRITICAL`, `HIGH`, and `MEDIUM` findings and re-run all verification checks. Document concise file/line rationale for any rejected false positive.
4. **Bounded Re-Audit (Max 2 Rounds)**
   - If any `CRITICAL` or `HIGH` finding was fixed, run one fresh re-audit pass to confirm `VERDICT: GREENLIGHT`.
   - Cap at **2 audit rounds**; if blockers persist after round 2, stop and escalate clearly to the user.
5. **Secret Scan & Explicit Push Boundary**
   - Scan the diff to confirm no secrets, private keys, or temporary scratch files are staged.
   - Never `git push`, publish releases, or trigger external deploys without explicit user approval.

---

## 5. Verification Commands

Run these before every wave checkpoint and pre-merge audit:

```bash
# 1. Syntax-check all JS and MJS scripts (PowerShell 5.1: loop Get-ChildItem files instead of *)
node --check js/*.js scripts/*.mjs

# 2. Verify explicit dist/ asset manifest & bundle size
npm run build

# 3. Type-check Rust / Tauri v2 backend
cargo check --manifest-path src-tauri/Cargo.toml

# 4. Interactive desktop smoke test (verify macOS overlay titlebar, 5 views, 3D scene)
npm run tauri dev
```
