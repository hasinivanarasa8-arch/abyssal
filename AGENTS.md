# Abyssal — Agent Workflow & Repository Rules

Read [HANDOFF.md](HANDOFF.md) for the full architecture map, sequential script load-order contracts, 3D scene/battery rules, Tauri v2 shell details, and `:root` design tokens.

---

## 1. Manager Mode (File-Locked Parallel Waves)

Use Manager Mode for multi-module or multi-workstream changes. **Skip Manager Mode for tiny single-file tweaks.**

1. **Plan & lock:** Inspect `git status`, map affected files, and partition work into **non-overlapping file allowlists** plus explicit **lock lists**. Never assign the same file to two parallel workers. Keep the manager hands-off on implementation code.
2. **Dispatch focused waves:** Launch **2–3 parallel focused workers per wave** (do not over-fan out). Sequence dependent or shared-file edits into later waves.
3. **Brief cleanly:** Give each worker exact goal, allowed files, locked files, invariants, and required verification commands.
4. **Verify checkpoints:** Run the verification commands below between waves before launching the next wave. Commit a clean checkpoint on substantive sprints so each subsequent wave starts from a known-good state.
5. **Close out:** Run Auto-Audit Before Merge (below), update `HANDOFF.md` if architecture/contracts changed, and only push/release with explicit user approval.

---

## 2. Auto-Audit Before Merge

Trigger before committing substantive changes, merging to `main`, or cutting a release (skip for trivial 1–2 line typos or pure doc edits):

1. **Green baseline first:** Confirm JS/MJS syntax checks, `dist/` packaging, and `cargo check` pass locally with no new warnings.
2. **Fresh-context read-only diff audit:** Launch one independent, read-only audit subagent (no unrelated chat history; pass repo path, changed files/`git diff`, and invariants). Inspect adversarially for:
   - Logic, race, timezone, and boundary bugs
   - DOM/XSS, CSP, Tauri, and credential-handling security issues
   - WebGL/battery hygiene (`low-power`, DPR cap ≤ 2, `visibilitychange` pause, halting animation on `speed`/`calendar`, `prefers-reduced-motion`, context loss/restore)
   - Sequential script load order and `window.*` global contracts
   - `scripts/prepare-dist.mjs` completeness (every runtime asset included)
   - `css/abyssal.css` `:root` token validity and design-guardrail compliance
3. **Structured verdict & fixes:** Require `VERDICT: GREENLIGHT` or `VERDICT: CHANGES_REQUIRED` with `CRITICAL` / `HIGH` / `MEDIUM` / `LOW` tags (`file:line`, failure scenario, fix). Fix all verified `CRITICAL`, `HIGH`, and `MEDIUM` findings and re-verify; document concise rationale for any rejected false positive.
4. **Bounded re-audit (max 2 rounds):** If any `CRITICAL` or `HIGH` finding was fixed, run one fresh re-audit pass. Cap at **2 rounds** total; escalate to the user if blockers remain.
5. **Secrets & release boundary:** Scan the diff for credentials, tokens, private keys, or scratch files. Never run `git push`, publish releases, or trigger external deploys without explicit user approval.

---

## 3. Design & Preservation Guardrails

- **Quiet Oceanographic Minimalism:** Use only `css/abyssal.css` `:root` tokens (`--abyss-void`, `--abyss-trench`, `--abyss-hairline`, `--abyss-hairline-strong`, `--ink-primary`, `--ink-secondary`, `--ink-muted`, `--biolum`, `--biolum-ink`, `--font-body` with `tabular-nums` for timers/counters/dates/speed). Keep the 3D ocean unobstructed.
- **Anti-bloat:** No stacked glassmorphism boxes (reserve `backdrop-filter` for transient overlays, modals, popovers, toasts, and subtle chips), no rotated stack-plates, no ALL-CAPS eyebrow clutter, and no neon glows.
- **Script order & packaging:** Preserve sequential non-module loading in `index.html` (notably `js/spotify.js` → `js/app.js` → `js/campus-net.js` as rows 16–18). Whenever adding or renaming runtime assets, update `scripts/prepare-dist.mjs` (currently 20 runtime files) and verify `dist/`.
- **Preserve local laptop features:** Never remove or break:
  - `js/spotify.js` (automatic zero-login Windows SMTC Spotify control via `/api/media/*` with optional Spotify PKCE Web API + silent calendar inbox sync on `127.0.0.1:4173`)
  - `js/campus-net.js` (Speed-page emblem & modal for captive-portal auto-connect)
  - `scripts/local-server.mjs` (local HTTP bridge for `/api/inbox`, `/api/campus-net/*`, and `/api/media/*`)
  - `scripts/campus-net.mjs` (DPAPI-encrypted proactive campus Wi-Fi auto-join + captive-portal auto-login daemon)
  - `scripts/media-bridge.mjs` and `scripts/media-worker.ps1` (persistent Windows WinRT SMTC + Core Audio bridge for automatic zero-login Spotify playback/volume control)
  - `Start-Abyssal-Local.bat`, `scripts/launch-abyssal-app.vbs`, and `scripts/start-campus-daemon.vbs` (local app launchers & silent Windows logon startup daemon launcher for `local-server.mjs`)
  - 4-tier proxy-resilient `js/speed.js` (Cloudflare preflight-free upload → M-Lab NDT7 WebSocket → CacheFly CDN → jsDelivr CDN + graceful upload fallback)
- **CSP discipline:** Keep `src-tauri/tauri.conf.json` CSP explicit when adding any external endpoint.
- **Credentials & secrets:** Never commit or log plaintext passwords or personal tokens. Campus credentials must remain encrypted via Windows DPAPI in `%LOCALAPPDATA%\Abyssal\campus-net.json`.

---

## 4. Quick Verification Commands

```bash
# 1. Syntax-check all JS and MJS scripts (PowerShell 5.1: loop Get-ChildItem files instead of *)
node --check js/*.js scripts/*.mjs

# 2. Build & verify explicit dist/ manifest (20 runtime files)
node scripts/prepare-dist.mjs

# 3. Type-check Rust / Tauri v2 backend
cargo check --manifest-path src-tauri/Cargo.toml
```
