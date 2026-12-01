# AGENTS.md — Gemini Bulk Image Downloader

Handoff document for any human or AI agent.
Last updated: 2026-12-01 (v5.3.2).

## 1. Project identity
- **Name:** Gemini Bulk Image Downloader (Universal) — "Auto-Pilot Pro"
- **Type:** Chrome Extension (Manifest V3)
- **Repo:** https://github.com/kankanmeli/geminibulkdownloader
- **Branch:** `main` (no tags/releases yet)
- **Owner:** `kankanmeli` (personal GitHub)
- **Local folder (current, Windows):** `E:\AI Projects\geminibulkdownloader-main\` (not a git checkout). Originally developed on macOS.
- **Extension unpacked directory:** `E:\AI Projects\geminibulkdownloader-main\extension\` — loaded unpacked in BrowserOS neo.
- **Version:** 5.3.2 (manifest + package.json kept in sync via `npm run sync-version`)
- **Node.js 26 is installed** (Windows). `npm test` (147 tests), lint and typecheck pass for 5.2.0; CI runs on Node 24 (jsdom needs Node ≥ 22.15).
- **Pushing:** this folder is not a git checkout. Clone the repo elsewhere, mirror the files in (excluding `.git`, `node_modules`), commit, push. Git and GitHub CLI are installed; `gh` is signed in as `kankanmeli`.

## 2. What it does
Bulk-downloads high-resolution images from Google Gemini chats and the "My Stuff" (Images) gallery. Uses the Chrome Debugger API (`Input.dispatchMouseEvent`) to simulate real hardware clicks so browser user-activation restrictions do not block downloads.

## 3. File map
| File | Purpose |
|---|---|
| `extension/` | **Standalone unpacked extension folder loaded into Chrome (~86 KB).** |
| `extension/manifest.json` | MV3 config. Permissions: `activeTab`, `debugger`, `storage`, `downloads`. Content scripts: `page-hook.js` (MAIN world, document_start), then `utils.js`, `content.js`. Action + icons. |
| `extension/background.js` | Service worker: debugger attach/click/key (Escape), badge state, download tracking (noted in `onDeterminingFilename`, credited once per click), `check_file`/`prime_file_check` dedupe, JPG save + exact PNG removal, low-res overwrite, `set_download_prefix` folder organization, open downloads folder, detach, tab cleanup. |
| `extension/content.js` | UI panel + queue engine: scan, normal queue, gallery queue, selection mode, rich stats, i18n, SPA handling, low-res detection, dedupe, toast, reset. |
| `extension/page-hook.js` | MAIN-world script (document_start). In JPG mode (`<html data-gbd-format="jpg">`), wraps `fetch`, catches Gemini's final full-res `rd-gg/...=s0-d-I` image response, re-encodes it to JPEG and `postMessage`s it; content.js forwards it as `save_jpg`, background saves it under Gemini's filename and removes the paired `blob:null/` PNG (PNG kept if no JPEG arrives). |
| `extension/utils.js` | Pure helpers (formatTime, backoffDelay, storageKey, imageKey, pruneKeys, isDownloadLabel, isTerminalState). Loaded before content.js; also Node-requireable. |
| `extension/icons/` | 16/48/128 PNG icons. |
| `tests/utils.test.js` | Node unit tests for pure helpers (11 tests). |
| `tests/background.test.js` | Mocked Chrome service-worker tests (33 tests). |
| `tests/integration.test.js` | JSDOM content-script and queue tests (57 tests). |
| `tests/security.test.js` | Filesystem security, Windows constraints & download oracle protection tests (22 tests). |
| `tests/adversarial-concurrency.test.js` | Adversarial concurrency, state machine & lifecycle tests (22 tests). |
| `scripts/sync-version.js` | Copies package.json version into extension/manifest.json. |
| `.github/workflows/ci.yml` | CI: npm install, test, lint, typecheck. |
| `README.md` | User-facing docs. |
| `TESTING.md` | Manual + automated test checklist across all 5 test suites (145 tests). |
| `SECURITY_AUDIT_REPORT.md` | Cross-platform filesystem & download security audit report. |
| `DOM_BREAKER_REPORT.md` | Gemini DOM inspection, viewport collision & layout stress-test report. |
| `CHANGELOG.md` | Version history. |
| `AGENTS.md` | This file. |
| `LICENSE` | MIT. |
| `package.json` | Project scripts, dependencies, and metadata. |
| `jsconfig.json` / `types/globals.d.ts` | Editor type-checking for helpers, Chrome APIs, and DOM elements. |
| `eslint.config.mjs` | ESLint flat config. |
| `.prettierrc` | Prettier config. |

## 4. Architecture & flow

### Normal chat flow
1. Content script injects the floating button/panel (guard prevents double injection).
2. **Load All** (`autoScrollScan`) scrolls top→bottom to force lazy images, collects download buttons (`getButtons`).
3. **Start Queue** (`startQueue` → `processQueue`): for each non-terminal target:
   - resumes per-image status from `chrome.storage` (only `done` is skipped);
   - checks real dedupe (`chrome.downloads.search` by image URL);
   - waits for the download button to be enabled (readiness), with low-res wait;
   - sends `simulate_click` (debugger) at the button center;
   - marks done/skipped/failed, persists status + downloaded key; 1 s post-click pause.
4. Stats/badge update continuously; completion shows a toast + green badge.

### Gallery (My Stuff) flow
1. If no download buttons exist but `[data-test-id="image-card"]` cards do, `galleryMode = true`.
2. `processGalleryQueue`: scroll card into view → `card.click()` to open modal → poll for a download button → debugger click → `Escape` to close → repeat.

### Gallery/normal selection
- "Select" toggles selection mode; clicking an image container toggles `data-ext-selected` + blue outline.
- "Download Selected" sets `run.selectedOnly` and queues only selected targets.

## 5. Key state (`extension/content.js`)
- `run` controller: `running`, `paused`, `skipRequested`, `fastForward`, `stopRequested`, `selectedOnly`, `startedAt`, `activeTarget`, `outcomes`, `targetKeys`.
- `galleryMode`, `selectionMode`, `totalFound`, `downloadedKeys`, `runStatus`, `logLines`.
- Button cache: `cachedButtons`, `buttonsDirty`, `buttonObserver` (MutationObserver invalidates).
- `CONFIG`: timings/retry/log/dedupe limits (single source of truth).

Per-image state is stored on the element:
- `data-ext-done`, `data-ext-skipped`, `data-ext-failed` (terminal)
- `data-ext-status` (pending/downloading/lowres/done/skipped/failed)
- `data-ext-key` (persisted identity), `data-ext-retries`, `data-ext-selected`

## 6. Background contract
- `{ command: "simulate_click", x, y }` → `{ status: "success" | "error", msg? }`
- `{ command: "simulate_key", key: "Escape" }` → same
- `{ command: "update_badge", text, color }`
- `{ command: "wait_for_download", since, timeout, waitId? }` → `{ status: "success", found: boolean, download? }` (250 ms grace; each download is credited to one click only)
- `{ command: "cancel_wait", waitId }` — drop a pending wait (Gemini reported failure, run aborted)
- `{ command: "check_file", name }` → `{ found }` — `Gemini_Generated_Image_*` file still on disk (real dedupe)
- `{ command: "expect_overwrite", replaceId }` → `{ armed, name }` — next Gemini file of the same type overwrites that exact earlier (low-res) file
- `{ command: "save_jpg", dataUrl, replaceId, pngName, overwriteName? }` — save JPEG, remove that verified Gemini PNG
- `{ command: "prime_file_check" }` → `{ waitedMs }` — trigger Chrome's file-existence re-check, wait for it (≤ 8 s)
- `{ command: "set_download_prefix", prefix }`
- `{ command: "check_update", force? }` → `{ current, latest, newer, url, checkedAt, error }` — compares with GitHub main manifest (cached 12 h in `chrome.storage.local` key `gbdUpdateCheck`)
- `{ command: "open_downloads_folder" }`
- `{ command: "detach" }`

Debugger stays attached for the batch; detached on finish/stop/unload or user detach (`chrome.debugger.onDetach`).

## 7. Run / test
- Automated: `npm test` (runs all 5 test suites: unit, background, integration, security, adversarial-concurrency), `npm run lint`, `npm run typecheck`, `node --check extension/*.js`.
- Manual: see `TESTING.md`.
- Reload the extension and refresh the Gemini tab after editing.

## 8. Conventions
- Plain JS, no bundler. 4-space indent. Inline `cssText` panel styles.
- Pure helpers go in `extension/utils.js` and get a test.
- Panel strings go through `t(key)` (i18n); selectors must stay locale-independent (`data-test-id`).
- Version bump: edit `package.json`, run `npm run sync-version`.

## 8b. Gemini behaviour the code relies on (read from Gemini's JS, 2026-11-27)
- One full-size download at a time; other images' buttons are disabled meanwhile (`geminiBusy`).
- Result pop-ups (English UI): "Image downloaded", "Downloaded. For higher resolution, try again later." (low-res fallback → Low-res status + retry passes), "Couldn't download image." (fast retry).
- Saves via a sandboxed iframe → Chrome records `blob:null/…`; filename is `Gemini_Generated_Image_<id>.png`.
- A save-file-dialog path exists (disabled); `page-hook.js` reports it and the run stops.
- 2K/4K size menu is gated by server flag 45744110 (off for this account).
- Hidden/background tabs can't be clicked; the queue waits for `visibilitychange`.
- While a download runs, Gemini disables *every* download button, including the active one (verified live).
- Gallery: `/images` now shows Google's sample ideas (gstatic.com cards, filtered out); the user's own images are on `/library`, which does not use `image-card` — the gallery flow needs rebuilding for it.
- `chrome.downloads` `exists` is stale until a search triggers a re-check; `check_file` searches twice.

## 9. Known limitations
- Chrome's "started debugging this browser" banner is expected.
- Dedupe trusts Chrome's download records (refreshed at run start); files moved rather than deleted may be re-downloaded.
- Gallery: Library (`/library`) tiles are found via `button[aria-label^="Preview or open"]`; Library downloads are 1408px JPEGs all named `Gemini_Generated_Image.jpeg` (chat downloads are 2×). Not improved yet; `/images` sample cards (gstatic) are filtered out.
- Gemini's result messages are matched in English; the low-res size check (< 1.2× preview width) is the fallback.
- Library/gallery and several failure paths (real "Couldn't download", real low-res message, Skip mid-wait, two-tab guard, Chrome multiple-download block) are untested live.
- `onDeterminingFilename` is registered ONLY while a run is active (prefix set) or own saves are pending (`enableFilenameHook`/`maybeDisableFilenameHook`); being registered at all made this Chromium build drop other extensions' requested filenames when we were installed more recently. While registered, it must only influence our own saves (`byExtensionId === chrome.runtime.id`, matched by download id) and Gemini downloads; every other download (other extensions, ordinary sites) gets a synchronous empty `suggest()`. Never decide ownership by URL scheme. Covered by `tests/download-ownership.test.js`.

## 10. Git workflow
- Single branch `main`, remote `origin` → GitHub.
- Auth as `kankanmeli` only. Push only when authorized.
- Commit style: short imperative subject + Codebuff footer.

## 11. History (implemented)
Sections A–F of the original audit plus the v5.0–v5.1.1 feature set are implemented:
- A1–A5 speed; B1–B7 reliability; C1–C6 bugs (C7 icons now done); D2/D4/D5/D6.
- E1–E6 (status labels, badge, retry failed, backoff, skip-downloaded, testing doc).
- F1–F6 (utils/tests, async loop, lint/format, changelog, blob research note, no build step).
- v5.0: rich stats, selection, real dedupe, organize, badge states, toast/open folder, SPA, gallery, low-res, i18n, reset/clear dedupe.
- v5.0.1: gallery modal fallback close-button click on Escape failure; Windows path sanitization for trailing dots/spaces; 14-item audit feasibility test suite.
- v5.1.0: filesystem security (path traversal, Windows reserved names, MAX_PATH length budgets); download history privacy/oracle protection (`isGeminiUrl`, `isGeminiDownload`); dynamic chat scrolling (`infinite-scroller.chat-history`); badge repositioning (`top: 6px; left: 6px;`); modal dialog isolation; viewport bounds & occlusion hardening; immutable turn deduplication; expanded to 145 automated tests across 5 test suites.
- v5.1.1: MV3 service worker race condition & cold-start polling fallback (`chrome.downloads.search`); `attachedTabs` session storage persistence; gallery modal download detection & selector alignment (`opts.includeDialog`, direct modal querying); gallery download retry loop with exponential backoff and modal dismissal; async filename determination return discipline (`return true`); dynamic download MIME & state updates (`chrome.downloads.onChanged`); live Gemini custom element tag alignment (`<generated-image>`, `response-element`); debugger click hit-testing occlusion fix (returning `false` on `#gemini-ext-root` hit); layout optimization (cached `getBoundingClientRect()`); UI & lifecycle hardening.
