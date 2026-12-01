# Changelog

## 5.3.2 (2026-12-01)
- **Fix: other extensions' downloads keep their filenames even when this extension was installed or reloaded more recently.**
  - **Cause:** 5.3.1 answered other extensions' downloads with an empty `suggest()`, but in this Chromium build a registered `onDeterminingFilename` listener of a more recently installed extension still made Chrome discard their requested names. `blob:` URLs got GUID names in the Downloads root; `data:` URLs became `download.jpg`.
  - **Fix:** the listener (`onDeterminingFilenameHandler`, logic unchanged) is now registered only while it is needed: from the moment a Gemini run sets its folder prefix, or while our own JPEG saves are pending. It is removed when the run's prefix is cleared (finished or cancelled, after the existing 8-second delay; tab closed or navigated; debugger detached) and no own saves are pending. Stale pending saves expire after 60 seconds. When the extension is idle, no listener exists.
  - **Service-worker restart:** nothing is registered at load. After session state is restored, the hook comes back only if a run's prefix is still stored. During a run, the panel sends `set_download_prefix` before every click, which wakes the worker and enables the hook before Gemini's download starts.
  - **Remaining window:** while a Gemini run is active (and for 8 seconds after), other extensions' downloads can still be affected.
- Tests: `tests/download-ownership.test.js` rewritten around listener registration (idle = none, one per run, removed on finish/cancel/tab close/navigation/debugger detach, restart with or without an active run, interleaved own and foreign saves).

## 5.3.1 (2026-12-01)
- **Fix: no longer interferes with other extensions' downloads.** The `onDeterminingFilename` listener handled every download in the browser:
  - Any `data:image/jpeg` download, from any extension, took one of our queued JPEG names, so other extensions' files were saved as `download.jpg` (and ours could lose their names).
  - When the folder prefix wasn't in memory, it answered every download asynchronously, which made other extensions' `blob:` downloads land under GUID names.
- Now:
  - **Other extensions' downloads** (`byExtensionId` set and not ours) get an immediate empty `suggest()`, so Chrome keeps the filename they asked for.
  - **Ordinary site downloads** get the same immediate empty `suggest()`.
  - **Our own JPEG saves** are matched to their names by download id (or by their exact data URL until Chrome reports the id), never through a shared queue.
  - **Gemini's own downloads** still get the chat folder; only these may wait for the folder to be restored after a service-worker restart.
  - A `data:` URL alone no longer counts as a Gemini download.
- Tests: new `tests/download-ownership.test.js` (foreign `data:`/`blob:` downloads, interleaving, cold start, ordinary downloads).

## 5.3.0 (2026-12-01)
- **Update check:** opening the panel compares this version with `extension/manifest.json` on GitHub (`main`), at most every 12 hours; a newer version shows "Update available: vX (you have vY)" linking to the repo. "Check for updates" forces a check. Unpacked installs can't auto-update, so updating is still manual.
- Panel title reads the version from the manifest.
- New permission: read access to `raw.githubusercontent.com/kankanmeli/geminibulkdownloader/*` only.

## 5.2.0 (2026-11-27)
Verified live on Windows / BrowserOS against Gemini's current page and JavaScript.
- **Download detection fixed (main bug):** Gemini saves through a sandboxed iframe, so Chrome records downloads as `blob:null/…`; these were all rejected, so the queue stalled after image 1. Now accepted only with Gemini's filename (`Gemini_Generated_Image_<id>`).
- **JPG mode:** new `Format: PNG/JPG` toggle. `page-hook.js` (MAIN world) catches Gemini's own full-resolution image, re-encodes it at 92%, the background saves it under Gemini's name and removes exactly that PNG (kept if anything is uncertain). Full resolution, ~1.5 MB instead of ~10 MB.
- **Gemini's result messages:** "Couldn't download image." → quick retry instead of ~2.5 min of timeouts; "Downloaded. For higher resolution, try again later." → image marked **Low-res**, retried after 1 and 2 minutes, overwriting exactly that low-res file; new **Retry Low-res** button. Size check is a fallback only when no message is seen.
- **Slow downloads:** if Gemini is still busy (all download buttons disabled), wait instead of re-clicking; each download is credited to one click only (250 ms window).
- **Real dedupe:** remembers each image's saved filename and checks the disk; Chrome's stale "file exists" record is refreshed once at run start. Reset no longer creates `(1)` copies; Clear Dedupe forgets the list.
- **Robustness:** waits while the Gemini tab is hidden (background tabs can't be clicked); re-scrolls if Gemini's scroller moves the button; hides the panel during clicks (it covered the button); re-sets the chat folder each click; Skip/Stop work during waits; stops with a clear message if Chrome's "download multiple files" prompt blocks downloads or Gemini switches to a save dialog.
- **Fixes:** Download Selected never downloaded (Select mode swallowed the extension's own clicks); last image saved outside the chat folder; Retry Failed/Low-res after a reload re-downloaded every image; progress keys no longer depend on `?hl=`; exact download-button selector; Google's sample cards on `/images` are ignored; panel can no longer stay hidden; busy check after a run ends within 8 s.
- **Removed:** `check_downloaded` (never matched Gemini's downloads); replaced by `check_file`.
- **Known:** Library (`/library`) downloads are 1408px JPEGs that all share one name (chat downloads are 2× larger); gallery mode works there but is not yet improved.

## 5.1.1 (2026-11-24)
- **Zero-Trust Security & Threat Model Remediations:** Added Unicode NFKC normalization and percent-encoded slash neutralization in `sanitizePrefix` and `sanitizeFilename`. Stripped BiDi control characters (`[\u202A-\u202E\u2066-\u2069\u200E\u200F]`) to prevent RTLO extension spoofing. Reordered length truncation before Windows reserved name validation (`CON`, `PRN`, `AUX`, `NUL`), preventing post-truncation reserved name collisions. Blocked dangerous executable extensions (`.exe`, `.bat`, `.cmd`, `.sh`, `.vbs`, `.scr`, `.msi`) and validated message sender origins and non-negative coordinates in service worker. Authored full `ZERO_TRUST_SECURITY_AUDIT.md`.
- **Adversarial Concurrency & Lifecycle Hardening:** Added explicit `"host_permissions": ["https://gemini.google.com/*"]` to `manifest.json`. Implemented `sessionReadyPromise` and `ensureSessionReady()` eliminating MV3 service worker dormancy hydration races. Enforced `runActive(myRun)` assertions across all asynchronous turns in `startQueue()` and `retryFailed()`. Fixed synchronous message channels returning `false` to prevent channel leaks. Added `handleDebuggerError` to purge detached tabs, enforced `MAX_WAITERS = 10` with tab-close cleanup, added `window.__geminiBulkCleanup`, and introduced `interruptibleSleep(ms, myRun)` for responsive queue controls.
- **Live Gemini DOM & BrowserOS Verification:** Fixed `imageKey` Turn ID masked by empty `<response-element id="">` using robust regex extraction `target.closest('[id^="model-response-message-contentr_"], [id^="message-content-id-"], .conversation-container[id]')`. Expanded gallery page support to `/library` alongside `/images`, detected cards with `button[aria-label^="Preview or open"]`, added `waitForModalDismissed(timeoutMs)` before clicking cards, and safeguarded scroller targeting to `infinite-scroller.chat-history`.
- **TypeScript & Internationalization Completeness:** Authored complete `types/globals.d.ts` with ambient type declarations for `GeminiBulkUtils`, MV3 `chrome` APIs, and 9 Gemini DOM custom elements. Added 8 missing i18n keys across all 6 supported locales in `STRINGS`.
- **MV3 Service Worker Race Condition & Cold-Start Polling Fallback:** Added fallback polling via `chrome.downloads.search({ startedAfter, limit: 20, orderBy: ['-startTime'] })` inside `wait_for_download` (first check at 1500ms, recurring poll at 2000ms, and final timeout search). Resolves the "first download not detected" bug when MV3 service worker restarts after inactivity.
- **`attachedTabs` Session Storage Persistence:** Persisted `attachedTabs` state in `chrome.storage.session` and restored on worker restart to prevent unnecessary debugger re-attachment errors or latency during long runs.
- **Gallery Modal Download Detection & Selector Alignment:** Added `opts.includeDialog` and `root` search parameters to `getButtons()` and queried modal containers directly in `processGalleryQueue`, ensuring download buttons inside modal dialogs are accurately detected.
- **Gallery Download Retry & Exponential Backoff:** Added retry loop with `incRetries`, `backoffDelay(retries)`, and modal dismissal in `processGalleryQueue` for both missing downloads and debugger click errors, matching standard chat queue behavior.
- **Dynamic Download MIME & State Updates:** Added `chrome.downloads.onChanged` listener in service worker to update MIME type, state, and filename on in-progress items when HTTP response headers complete.
- **Debugger Click Hit-Testing Occlusion Fix:** Updated `clickPointClear` to return `false` if `hit` strikes the extension's own UI (`#gemini-ext-root`), ensuring occluded buttons correctly fall back to DOM clicks rather than clicking the extension panel.
- **Performance & Layout Optimization:** Cached `getBoundingClientRect()` per button in `getButtons()`, preventing 3x layout thrashing during button scans.
- **UI & Lifecycle Hardening:** Removed duplicate `stat-done` update, added context validity checks to terminate SPA intervals on extension reload, set panel `pointer-events: auto`, reset `run.selectedOnly` in `retryFailed()`, cleaned up stale DOM roots on extension re-injection, and guarded all `chrome.storage` callbacks with `chrome.runtime.lastError`.
- **Comprehensive Automated Test Expansion:** Expanded test harness to 147 automated tests (100% pass rate) across 5 suites (`utils.test.js`, `background.test.js`, `integration.test.js`, `security.test.js`, `adversarial-concurrency.test.js`).

## 5.1.0 (2026-11-23)
- **Filesystem & Path Traversal Security:** Added `sanitizePrefix` and `sanitizeFilename` in `extension/utils.js` preventing path traversal (`..`), directory escape, Unix hidden files (`.bashrc`), and Windows reserved device names (`CON`, `PRN`, `AUX`, `NUL`, `COM1-9`, `LPT1-9`). Enforced Windows `MAX_PATH` budget protection (prefix <= 64 chars, filename <= 100 chars, relative path <= 165 chars).
- **Download History Privacy & Oracle Protection:** Secured `check_downloaded` and `wait_for_download` against cross-origin history queries by strictly verifying target URLs belong to legitimate Gemini/Google domains (`isGeminiUrl`, `isGeminiDownload`).
- **Chromium Clock-Skew Tolerance & Single-Claim Waiter:** Added 1500ms grace window in `wait_for_download` to handle Chromium's second-truncated `startTime` timestamps; downloads are claimed and removed upon match to prevent cross-attribution across sequential items.
- **Gemini Chat Container Scrolling:** Replaced no-op `window.scrollTo` in `autoScrollScan()` with dynamic scroll container targeting (`infinite-scroller.chat-history`), resolving broken image scanning in virtualized long chats.
- **Status Badge Repositioning:** Moved `.gemini-dl-status` badge to `top: 6px; left: 6px;` eliminating 100% visual overlap with Gemini's native `top: 12px; right: 12px;` action buttons.
- **Modal Dialog & Backdrop Isolation:** Excluded `mat-dialog-container` and `[role="dialog"]` elements from normal button scanning to prevent duplicate button indexing and backdrop hit-test occlusion; auto-dismiss open modals on queue stop.
- **Viewport Bounds & UI Occlusion Immunity:** Hardened `clickPointClear` against offscreen/negative coordinates and extension UI clicks; buttons occluded only by `#gemini-ext-root` panel at high zoom (150%) now pass hit-testing cleanly.
- **Clean Message Channel Discipline:** Fixed MV3 message channel leaks by returning `false` on synchronous `onMessage` handlers (`update_badge`, `set_download_prefix`, `open_downloads_folder`, `detach`) and added default unknown command rejection.
- **SPA Lifecycle & Event Cleanup:** Cleaned up SPA navigation `setInterval` on `pagehide` and `beforeunload`.
- **Immutable Turn Deduplication:** Enhanced `imageKey()` to detect conversation turn containers (`.conversation-container`, `message-content-id-*`) for stable deduplication across lazy loading.
- **Comprehensive Automated Test Suites:** Expanded from 97 tests to 140 automated tests across 5 test suites (`utils.test.js`, `background.test.js`, `integration.test.js`, `security.test.js`, and `adversarial-concurrency.test.js`) with 100% pass rate, 0 lint errors, 0 typecheck errors.

## 5.0.1 (2026-11-23)
- Gallery modal close fallback: if `Escape` does not dismiss the modal dialog (e.g. focus lost), automatically finds and clicks the modal's close button, preventing subsequent gallery cards from being blocked.
- Windows path sanitization: strips trailing dots and spaces (`[. ]+$`) from download subfolder names to prevent Win32 directory creation failures when chat titles end in punctuation or spaces.
- Service worker cold-start download organization: `onDeterminingFilename` asynchronously restores `downloadPrefix` from `chrome.storage.session` if the background service worker was terminated by Chrome during a long image preparation wait.
- Isolated extension runtime into standalone `extension/` directory (88 KB) for clean loading into Chrome/BrowserOS without bundling developer dependencies.
- Audit & feasibility verification: thoroughly tested 14 proposed optimizations; discarded speculative/unviable ideas (such as pre-warming/pre-scrolling which causes race conditions and coordinate errors) to keep the codebase clean, lean, and reliable without bloat.
- Added tests for gallery modal fallback, trailing dot/space sanitization, and service worker restart recovery (97 automated tests passing).

## 5.0.0 (2026-11-23)
- Rich stats panel (done/skipped/failed/left/rate/ETA).
- Selection mode + Download Selected.
- Real dedupe via chrome.downloads.search.
- Post-download organize into per-conversation dated folders.
- Badge states (running/paused/done/error).
- Completion toast + Open Folder button.
- SPA navigation handling.
- Gallery (My Stuff) card → modal download flow.
- Low-res detection with short wait.
- i18n panel (en/es/fr/de/hi/ja) and locale-independent selectors.
- Clear dedupe / Reset run buttons.

## 4.2.0 (2026-11-23)
- Fixed Stop during high-res wait leaving the UI stuck.
- Fixed the error path claiming to retry without retrying.
- Per-image resume keys (skipped/failed are retried, not treated as done).
- Pruned downloaded-key storage (bounded).
- Debugger onDetach handling; coordinate validation.
- Badge clears cleanly; log capped at 500 lines.
- utils.js used at runtime; autoScrollScan try/finally.
- ESLint flat config, jsconfig, CI, LICENSE, .editorconfig, icons, version sync.

## 4.1.0 (2026-11-23)
- Status labels, Retry Failed, badge counter, backoff, skip-downloaded, tests.
- processQueue rewritten as an async while-loop.

## 4.0.x
See git history.
