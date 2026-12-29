# Abyssal — Contributor & Agent Handoff

Practical architecture, design-system, and workflow reference for resuming work on **Abyssal**.

---

## 1. Current Architecture & File Map

Abyssal is a zero-framework vanilla HTML/CSS/JS frontend with a local Three.js WebGL backdrop, packaged inside a thin Rust + Tauri v2 desktop shell.

```text
abyssal/
├── index.html                  # Semantic 4-view shell + overlays + explicit script load order
├── css/abyssal.css             # Complete minimalist deep-ocean design system & layout rules
├── vendor/
│   ├── three.min.js            # Pinned local Three.js runtime (no CDN dependency)
│   └── THREE-LICENSE.txt
├── js/
│   ├── jellyfish-3d.js         # Procedural 3D jellyfish builder (window.AbyssalJellyfish)
│   ├── whale-3d.js             # Procedural 3D whale pair builder (window.AbyssalWhales)
│   ├── jellyfish-reference-texture.js  # Embedded WebP data URI (window.AbyssalJellyfishReference)
│   ├── whale-reference-texture.js      # Embedded WebP data URI (window.AbyssalWhaleReference)
│   ├── coral-reef-texture.js           # Embedded data URI (window.AbyssalCoralReef)
│   ├── abyssal-scene.js        # Primary Three.js WebGL scene controller
│   ├── updater.js              # Tauri v2 silent GitHub Release updater prompt
│   ├── ocean.js                # 2D canvas fallback when WebGL (window.Abyssal3D) is unavailable
│   ├── timepicker.js           # Shared custom time popover
│   ├── tasks.js                # Tasks store (localStorage: abyssal_tasks_v1) & view
│   ├── timer.js                # Focus timer, stopwatch, Web Audio chime, header live chip
│   ├── speed.js                # Cloudflare/httpbin latency, jitter, download & upload test
│   ├── calendar.js             # Month/Day calendar + Day Current strip synced with tasks
│   └── app.js                  # Hash router, macOS Tauri chrome class, hotkeys, toasts
├── scripts/prepare-dist.mjs    # Explicit allowlist copier into dist/ (fails if any asset missing)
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
| 2–3 | `js/jellyfish-3d.js`, `js/whale-3d.js` | `window.AbyssalJellyfish.create(THREE, opts)`, `window.AbyssalWhales.createPair(THREE)` |
| 4–6 | `js/*-texture.js` | `window.AbyssalJellyfishReference`, `window.AbyssalWhaleReference` (+ `AbyssalWhaleReferenceMeta`), `window.AbyssalCoralReef` |
| 7 | `js/abyssal-scene.js` | `window.Abyssal3D = { active, setView(view) }`, sets `window.OceanFX = api` when WebGL initializes |
| 8 | `js/updater.js` | Uses `window.__TAURI__.updater` & `window.__TAURI__.process` (no-op in browser) |
| 9 | `js/ocean.js` | Bails out immediately if `window.Abyssal3D?.active`; otherwise provides fallback `window.OceanFX = { setView(view, immediate) }` |
| 10 | `js/timepicker.js` | `window.AbyssalTimePicker = { sync, setValue, close, isOpen }` |
| 11 | `js/tasks.js` | `window.AbyssalTasks = { getTasks, formatDateISO, computeCalendarPriority, getEffectivePriority, PRIO_LABELS, toggleTask, openEdit, scheduleTask, unscheduleTask, addTaskFromCalendar, highlightTaskCard, subscribe }` |
| 12 | `js/timer.js` | `window.TimerModule = { syncVisibility }` |
| 13 | `js/speed.js` | `window.SpeedChecker = { onViewEnter, stopTest }` |
| 14 | `js/calendar.js` | Subscribes to `window.AbyssalTasks`; exports `window.AbyssalCalendar = { onViewEnter, setDate, renderAll }` |
| 15 | `js/app.js` | Exports `window.showToast(msg)` and `window.AppRouter = { switchView }`; adds `html.is-macos-tauri` when macOS + Tauri detected; initializes route from `location.hash` |

> **Important:** Any new runtime asset added to `index.html` **must** also be added to the explicit `files` array in `scripts/prepare-dist.mjs`, or Tauri builds (`dist/`) will omit it.

### 3D Scene & Performance Contracts (`js/abyssal-scene.js`)

- **Dynamic Tasks Clearance (`--tasks-max-w`):** On wide viewports (`width >= 1120`), `resize()` anchors the hero jellyfish cleanly inside the right margin and sets `--tasks-max-w` (`720px`–`1120px`) on `document.documentElement` so `#view-tasks` expands right up to the jellyfish without overlapping it. On narrow viewports (`< 1120`), `--tasks-max-w` is removed.
- **Battery & Thermal Hygiene:**
  - `renderer` uses `powerPreference: 'low-power'` and caps DPR at `MAX_PIXEL_RATIO = 2`.
  - `document` `visibilitychange` listener stops the `requestAnimationFrame` loop whenever `document.hidden` is true, and resumes only when visible.
  - Switching to the `speed` or `calendar` view halts continuous animation (rendering one static frame) so WebGL work never burns idle GPU or competes with network measurements.
  - Respects `prefers-reduced-motion: reduce` and handles both `webglcontextlost` and `webglcontextrestored` gracefully.

### Tauri v2 Shell & Security (`src-tauri/tauri.conf.json`)

- **macOS Native Chrome:** Configured with `"titleBarStyle": "Overlay"` and `"hiddenTitle": true`. `js/app.js` adds `html.is-macos-tauri`, which `css/abyssal.css` uses to add left padding on `.top-bar` (`data-tauri-drag-region`) for macOS traffic-light buttons.
- **Strict CSP:** Only `'self'` scripts/assets, Google Fonts (`fonts.googleapis.com` / `fonts.gstatic.com`), and speed-test endpoints (`https://speed.cloudflare.com`, `https://httpbin.org`) are permitted. Update the CSP intentionally if adding any new network endpoint.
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

- **Keep the ocean unobstructed:** Let the 3D jellyfish, whales, and pelagic backdrop breathe—never bury views under opaque slabs.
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
# 1. Syntax-check every modular JS file
node --check js/*.js

# 2. Verify explicit dist/ asset manifest & bundle size
npm run build

# 3. Type-check Rust / Tauri v2 backend
cargo check --manifest-path src-tauri/Cargo.toml

# 4. Interactive desktop smoke test (verify macOS overlay titlebar, 4 views, 3D scene)
npm run tauri dev
```
