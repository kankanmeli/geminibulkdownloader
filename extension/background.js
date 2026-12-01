// Handles low-level click simulation via Chrome Debugger API,
// badge state, real dedupe, download organization, and folder open.

/* global importScripts, fetch, AbortController */
let U = typeof GeminiBulkUtils !== 'undefined' ? GeminiBulkUtils : null;
if (!U && typeof require !== 'undefined') {
    try {
        U = require('./utils.js');
    } catch {}
}
if (!U && typeof importScripts === 'function') {
    try {
        importScripts('utils.js');
        U = typeof GeminiBulkUtils !== 'undefined' ? GeminiBulkUtils : null;
    } catch {}
}

const sanitizePrefix = (raw, fallback, maxLen) =>
    U && U.sanitizePrefix ? U.sanitizePrefix(raw, fallback, maxLen) : String(raw || fallback || 'Gemini');
const sanitizeFilename = (name, fallback, maxLen) =>
    U && U.sanitizeFilename ? U.sanitizeFilename(name, fallback, maxLen) : String(name || fallback || 'image.png');
const isGeminiUrl = (url) =>
    U && U.isGeminiUrl ? U.isGeminiUrl(url) : /^https:\/\/gemini\.google\.com\//i.test(url || '');
const isGeminiDownload = (item) => (U && U.isGeminiDownload ? U.isGeminiDownload(item) : false);

const attachedTabs = new Set();
let downloadPrefix = '';
let downloadPrefixTabId = null;
let prefixRestored = false;
let prefixClearTimer = null;
const PREFIX_CLEAR_DELAY_MS = 8000;

function persistPrefix() {
    try {
        if (chrome.storage && chrome.storage.session) {
            chrome.storage.session.set(
                {
                    geminiDownloadPrefix: downloadPrefix,
                    geminiDownloadPrefixTabId: downloadPrefixTabId
                },
                () => {
                    if (chrome.runtime.lastError) {
                    }
                }
            );
        }
    } catch {}
}

function persistAttachedTabs() {
    try {
        if (chrome.storage && chrome.storage.session) {
            chrome.storage.session.set(
                {
                    geminiAttachedTabs: Array.from(attachedTabs)
                },
                () => {
                    if (chrome.runtime.lastError) {
                    }
                }
            );
        }
    } catch {}
}

// Survive service-worker restarts during long runs.
let sessionHydrated = false;
const sessionReadyPromise = new Promise((resolve) => {
    try {
        if (chrome.storage && chrome.storage.session) {
            chrome.storage.session.get(
                ['geminiDownloadPrefix', 'geminiDownloadPrefixTabId', 'geminiAttachedTabs'],
                (res) => {
                    if (!chrome.runtime.lastError && res) {
                        if (!prefixRestored) {
                            downloadPrefix = res.geminiDownloadPrefix || '';
                            downloadPrefixTabId =
                                res.geminiDownloadPrefixTabId == null ? null : res.geminiDownloadPrefixTabId;
                        }
                        if (Array.isArray(res.geminiAttachedTabs)) {
                            res.geminiAttachedTabs.forEach((id) => attachedTabs.add(id));
                        }
                    }
                    sessionHydrated = true;
                    resolve();
                }
            );
            return;
        }
    } catch {}
    sessionHydrated = true;
    resolve();
});

async function ensureSessionReady() {
    if (!sessionHydrated) await sessionReadyPromise;
}

function safeSendResponse(sendResponse, data) {
    try {
        if (typeof sendResponse === 'function') sendResponse(data);
    } catch {}
}

function handleDebuggerError(tabId, errorMsg) {
    if (
        tabId != null &&
        errorMsg &&
        (errorMsg.includes('not attached') || errorMsg.includes('detached') || errorMsg.includes('closed'))
    ) {
        attachedTabs.delete(tabId);
        persistAttachedTabs();
    }
}

function clearPrefixForTab(tabId) {
    if (tabId != null && downloadPrefixTabId !== tabId) return;
    downloadPrefix = '';
    downloadPrefixTabId = null;
    persistPrefix();
    maybeDisableFilenameHook();
}

// Track downloads so a successful debugger click can be verified as a real download.
const MAX_WAITERS = 10;
const recentDownloads = [];
const downloadWaiters = [];

function clearWaiter(waiter) {
    if (!waiter) return;
    if (waiter.timer) clearTimeout(waiter.timer);
    if (waiter.pollTimer) clearInterval(waiter.pollTimer);
}

function clearWaitersForTab(tabId) {
    if (tabId == null) return;
    for (let i = downloadWaiters.length - 1; i >= 0; i--) {
        const w = downloadWaiters[i];
        if (w.tabId === tabId) {
            clearWaiter(w);
            downloadWaiters.splice(i, 1);
            safeSendResponse(w.resolve, { status: 'error', msg: 'Tab closed or navigated' });
        }
    }
}
function normalizeStartTime(value) {
    if (typeof value === 'number') return value;
    const parsed = Date.parse(value);
    return isFinite(parsed) ? parsed : 0;
}
// Downloads Gemini produced (verified by isGeminiDownload). save_jpg may only remove these.
const geminiDownloadIds = new Set();
const geminiStartTimes = new Map(); // id -> startTime, for the ambiguity check in saveJpg
const seenDownloadIds = new Set();
const AMBIGUOUS_WINDOW_MS = 3000;
// Another Gemini download, not credited to any click of ours, started within a few
// seconds of this one: e.g. a manual download in a second Gemini tab. We can't be sure
// which file is which image, so never delete a PNG in that case.
function isAmbiguous(id) {
    const t = geminiStartTimes.get(id);
    if (t == null) return false;
    for (const [other, st] of geminiStartTimes) {
        if (other === id || consumedDownloadIds.has(other) || ownDownloadIds.has(other)) continue;
        if (Math.abs(st - t) < AMBIGUOUS_WINDOW_MS) return true;
    }
    return false;
}
function noteDownload(item) {
    if (!item || item.id == null) return;
    // Our own JPEG saves must not satisfy a click's wait (that is Gemini's file's job),
    // and downloads started by other extensions are none of our business.
    if (isOwnDownload(item) || isForeignExtensionDownload(item)) return;
    if (seenDownloadIds.has(item.id)) return;
    seenDownloadIds.add(item.id);
    if (seenDownloadIds.size > 500) seenDownloadIds.delete(seenDownloadIds.values().next().value);
    if (isGeminiDownload(item)) {
        geminiDownloadIds.add(item.id);
        if (geminiDownloadIds.size > 500) geminiDownloadIds.delete(geminiDownloadIds.values().next().value);
        geminiStartTimes.set(item.id, normalizeStartTime(item.startTime) || Date.now());
        if (geminiStartTimes.size > 500) geminiStartTimes.delete(geminiStartTimes.keys().next().value);
    }
    const entry = {
        id: item.id,
        url: item.url || '',
        filename: item.filename || '',
        referrer: item.referrer || '',
        startTime: normalizeStartTime(item.startTime) || Date.now(),
        state: item.state || 'in_progress',
        mime: item.mime || ''
    };
    recentDownloads.push(entry);
    if (recentDownloads.length > 50) recentDownloads.shift();
    for (let i = downloadWaiters.length - 1; i >= 0; i--) {
        const waiter = downloadWaiters[i];
        if (!waiter.match(entry)) continue;
        clearTimeout(waiter.timer);
        if (waiter.pollTimer) clearInterval(waiter.pollTimer);
        downloadWaiters.splice(i, 1);
        consumeDownload(entry.id);
        waiter.resolve({ status: 'success', found: true, download: entry });
        break;
    }
}
// A download credited to one click must never be credited to another.
const consumedDownloadIds = new Set();
function consumeDownload(id) {
    consumedDownloadIds.add(id);
    if (consumedDownloadIds.size > 500) consumedDownloadIds.delete(consumedDownloadIds.values().next().value);
    const idx = recentDownloads.findIndex((e) => e.id === id);
    if (idx >= 0) recentDownloads.splice(idx, 1);
}
// Gemini's blob:null downloads only carry their filename once Chrome determines it,
// so downloads are noted from onDeterminingFilename (below). onCreated still covers
// items that already have a filename (e.g. after a service-worker restart).
if (chrome.downloads && chrome.downloads.onCreated) {
    chrome.downloads.onCreated.addListener((item) => {
        if (item && item.filename) noteDownload(item);
    });
}
// Time of the last "file existence" update from Chrome (see prime_file_check).
let lastExistsChange = 0;
if (chrome.downloads && chrome.downloads.onChanged) {
    chrome.downloads.onChanged.addListener((delta) => {
        if (!delta || !delta.id) return;
        if (delta.exists) lastExistsChange = Date.now();
        const entry = recentDownloads.find((e) => e.id === delta.id);
        if (!entry) return;
        if (delta.mime && delta.mime.current) entry.mime = delta.mime.current;
        if (delta.state && delta.state.current) entry.state = delta.state.current;
        if (delta.filename && delta.filename.current) entry.filename = delta.filename.current;
    });
}

// --- JPG mode ---
// Gemini still saves its PNG; page-hook.js hands content.js a JPEG copy of the same
// full-res image. Once content.js has confirmed which download is that image's PNG,
// it sends save_jpg with that download's id: we save the JPEG under Gemini's name
// and remove exactly that PNG. If no JPEG arrives, the PNG simply stays.
const ownDownloadIds = new Set();
// Names for our own JPEG saves, applied in onDeterminingFilename. Keyed by download id
// once chrome.downloads.download() reports it, and by the exact data URL until then
// (the filename event can fire before the download() callback). Never a shared queue:
// a download from anything else must not be able to take one of these names.
const pendingOwnById = new Map(); // id -> { name, conflictAction, url }
const pendingOwnByUrl = new Map(); // dataUrl -> same entry
function takePendingOwnName(item) {
    if (!item) return null;
    let p = item.id != null ? pendingOwnById.get(item.id) : null;
    if (p) {
        pendingOwnById.delete(item.id);
        pendingOwnByUrl.delete(p.url);
        return p;
    }
    p = item.url ? pendingOwnByUrl.get(item.url) : null;
    if (p) pendingOwnByUrl.delete(item.url);
    return p || null;
}
function trimPending(map) {
    while (map.size > 50) map.delete(map.keys().next().value);
}
const MAX_JPG_DATA_URL = 80 * 1024 * 1024;
const GEMINI_NAME_RE = /^Gemini_Generated_Image_[A-Za-z0-9_-]+\.(png|jpe?g)$/i;
// Low-res retry: the next Gemini download of the same file type replaces that exact
// earlier low-res file (its real name, including any " (n)" suffix) in place.
let overwriteTarget = null; // { name, until }
const OVERWRITE_NAME_RE = /^Gemini_Generated_Image_[A-Za-z0-9_-]+( \(\d+\))?\.(png|jpe?g)$/i;
function extOf(name) {
    const m = /\.([a-z0-9]+)$/i.exec(String(name || ''));
    return m ? m[1].toLowerCase().replace('jpeg', 'jpg') : '';
}

function selfId() {
    try {
        return chrome.runtime && chrome.runtime.id;
    } catch {
        return null;
    }
}
// Started by this extension (our JPEG saves). Decided by id, never by URL scheme:
// other extensions save data:image/jpeg URLs too.
function isOwnDownload(item) {
    if (!item) return false;
    if (item.id != null && ownDownloadIds.has(item.id)) return true;
    const me = selfId();
    return !!me && item.byExtensionId === me;
}
// Started by a different extension: never rename, delay or track it.
function isForeignExtensionDownload(item) {
    if (!item || !item.byExtensionId) return false;
    return item.byExtensionId !== selfId();
}
function removeDownload(id) {
    try {
        chrome.downloads.cancel(id, () => {
            void chrome.runtime.lastError;
            chrome.downloads.removeFile(id, () => {
                void chrome.runtime.lastError;
                chrome.downloads.erase({ id: id }, () => void chrome.runtime.lastError);
            });
        });
    } catch {}
}
function jpgNameFrom(pngName) {
    const base = String(pngName || '')
        .split(/[\\/]/)
        .pop()
        .replace(/\.[a-z0-9]+$/i, '')
        .replace(/ \(\d+\)$/, '')
        .trim();
    return (/^Gemini_Generated_Image_[A-Za-z0-9_-]+$/.test(base) ? base : 'Gemini_Generated_Image_' + Date.now()) + '.jpg';
}
function saveJpg(dataUrl, replaceId, pngName, overwriteName) {
    const overwrite = OVERWRITE_NAME_RE.test(String(overwriteName || '')) && extOf(overwriteName) === 'jpg';
    const filename = sanitizeFilename(overwrite ? overwriteName : jpgNameFrom(pngName), 'image.jpg', 100);
    const conflictAction = overwrite ? 'overwrite' : 'uniquify';
    const pending = { name: filename, conflictAction: conflictAction, url: dataUrl, at: Date.now() };
    pendingOwnByUrl.set(dataUrl, pending);
    trimPending(pendingOwnByUrl);
    enableFilenameHook();
    return new Promise((resolve) => {
        try {
            chrome.downloads.download({ url: dataUrl, filename: filename, conflictAction: conflictAction }, (id) => {
                if (chrome.runtime.lastError || id == null) {
                    pendingOwnByUrl.delete(dataUrl);
                    maybeDisableFilenameHook();
                    resolve({ status: 'error', msg: (chrome.runtime.lastError || {}).message || 'download failed' });
                    return;
                }
                // Still unclaimed (filename event not fired yet): key it by id from now on.
                if (pendingOwnByUrl.get(dataUrl) === pending) {
                    pendingOwnByUrl.delete(dataUrl);
                    pendingOwnById.set(id, pending);
                    trimPending(pendingOwnById);
                }
                ownDownloadIds.add(id);
                if (ownDownloadIds.size > 500) ownDownloadIds.delete(ownDownloadIds.values().next().value);
                const ambiguous = replaceId != null && isAmbiguous(replaceId);
                const canRemove = replaceId != null && geminiDownloadIds.has(replaceId) && !ambiguous;
                if (canRemove) {
                    geminiDownloadIds.delete(replaceId);
                    removeDownload(replaceId);
                }
                resolve({
                    status: 'success',
                    id: id,
                    filename: filename,
                    replacedPng: canRemove,
                    ambiguous: ambiguous
                });
            });
        } catch (e) {
            resolve({ status: 'error', msg: e && e.message ? e.message : 'download failed' });
        }
    });
}

// --- Update check ---
const UPDATE_MANIFEST_URL =
    'https://raw.githubusercontent.com/kankanmeli/geminibulkdownloader/main/extension/manifest.json';
const UPDATE_PAGE_URL = 'https://github.com/kankanmeli/geminibulkdownloader';
const UPDATE_CHECK_INTERVAL_MS = 12 * 60 * 60 * 1000;
const UPDATE_KEY = 'gbdUpdateCheck';
const compareVersions = (a, b) =>
    U && U.compareVersions ? U.compareVersions(a, b) : String(a).localeCompare(String(b), undefined, { numeric: true });

function currentVersion() {
    try {
        return chrome.runtime.getManifest().version;
    } catch {
        return '0';
    }
}
function storageGet(key) {
    return new Promise((resolve) => {
        try {
            chrome.storage.local.get(key, (res) => resolve((!chrome.runtime.lastError && res && res[key]) || null));
        } catch {
            resolve(null);
        }
    });
}
function updateResult(latest, checkedAt, error) {
    const current = currentVersion();
    return {
        status: 'success',
        current: current,
        latest: latest || null,
        newer: !!latest && compareVersions(latest, current) > 0,
        checkedAt: checkedAt || 0,
        url: UPDATE_PAGE_URL,
        error: error || null
    };
}
async function checkForUpdate(force) {
    const cached = await storageGet(UPDATE_KEY);
    if (!force && cached && Date.now() - cached.checkedAt < UPDATE_CHECK_INTERVAL_MS) {
        return updateResult(cached.latest, cached.checkedAt);
    }
    if (typeof fetch !== 'function') return updateResult(cached && cached.latest, cached && cached.checkedAt, 'offline');
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 8000) : null;
    try {
        const resp = await fetch(UPDATE_MANIFEST_URL, {
            cache: 'no-store',
            credentials: 'omit',
            signal: ctrl ? ctrl.signal : undefined
        });
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        const json = await resp.json();
        const latest = String((json && json.version) || '');
        if (!/^\d+(\.\d+){0,3}$/.test(latest)) throw new Error('no version');
        const record = { latest: latest, checkedAt: Date.now() };
        try {
            chrome.storage.local.set({ [UPDATE_KEY]: record }, () => void chrome.runtime.lastError);
        } catch {}
        return updateResult(record.latest, record.checkedAt);
    } catch (e) {
        // Keep the last known answer; report the error so the panel can say so on a manual check.
        return updateResult(cached && cached.latest, cached && cached.checkedAt, (e && e.message) || 'failed');
    } finally {
        if (timer) clearTimeout(timer);
    }
}

function isValidSender(sender) {
    if (!sender) return false;
    if (sender.id && chrome.runtime && chrome.runtime.id && sender.id !== chrome.runtime.id) return false;
    if (sender.tab && sender.tab.url) {
        const u = sender.tab.url;
        if (!isGeminiUrl(u) && !u.startsWith('https://gemini.google.com/')) {
            return false;
        }
    }
    return true;
}

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (!request || typeof request !== 'object' || !request.command) {
        safeSendResponse(sendResponse, { status: 'error', msg: 'Malformed request' });
        return false;
    }

    if (request.command === 'simulate_click') {
        if (!isValidSender(sender)) {
            safeSendResponse(sendResponse, { status: 'error', msg: 'Unauthorized sender' });
            return false;
        }
        const tabId = sender && sender.tab ? sender.tab.id : null;
        if (tabId == null) {
            safeSendResponse(sendResponse, { status: 'error', msg: 'No sender tab' });
            return false;
        }
        const x = Number(request.x);
        const y = Number(request.y);
        if (!isFinite(x) || !isFinite(y) || x < 0 || y < 0) {
            safeSendResponse(sendResponse, { status: 'error', msg: 'Invalid click coordinates' });
            return false;
        }
        const debuggeeId = { tabId: tabId };

        ensureSessionReady().then(() => {
            const doClick = () => {
                const press = () => {
                    chrome.debugger.sendCommand(
                        debuggeeId,
                        'Input.dispatchMouseEvent',
                        {
                            type: 'mousePressed',
                            x: x,
                            y: y,
                            button: 'left',
                            clickCount: 1
                        },
                        () => {
                            if (chrome.runtime.lastError) {
                                const errorMsg = chrome.runtime.lastError.message || '';
                                handleDebuggerError(tabId, errorMsg);
                                safeSendResponse(sendResponse, { status: 'error', msg: errorMsg });
                                return;
                            }
                            setTimeout(() => {
                                chrome.debugger.sendCommand(
                                    debuggeeId,
                                    'Input.dispatchMouseEvent',
                                    {
                                        type: 'mouseReleased',
                                        x: x,
                                        y: y,
                                        button: 'left',
                                        clickCount: 1
                                    },
                                    () => {
                                        if (chrome.runtime.lastError) {
                                            const errorMsg = chrome.runtime.lastError.message || '';
                                            handleDebuggerError(tabId, errorMsg);
                                            safeSendResponse(sendResponse, { status: 'error', msg: errorMsg });
                                            return;
                                        }
                                        safeSendResponse(sendResponse, { status: 'success' });
                                    }
                                );
                            }, 50);
                        }
                    );
                };
                // Hover first so hover-revealed controls are active before the click.
                chrome.debugger.sendCommand(
                    debuggeeId,
                    'Input.dispatchMouseEvent',
                    {
                        type: 'mouseMoved',
                        x: x,
                        y: y
                    },
                    () => {
                        if (chrome.runtime.lastError) {
                            const errorMsg = chrome.runtime.lastError.message || '';
                            handleDebuggerError(tabId, errorMsg);
                            safeSendResponse(sendResponse, { status: 'error', msg: errorMsg });
                            return;
                        }
                        setTimeout(press, 60);
                    }
                );
            };

            if (attachedTabs.has(tabId)) {
                doClick();
                return;
            }

            chrome.debugger.attach(debuggeeId, '1.3', () => {
                if (chrome.runtime.lastError) {
                    const msg = chrome.runtime.lastError.message || '';
                    if (msg.includes('already attached')) {
                        attachedTabs.add(tabId);
                        persistAttachedTabs();
                        doClick();
                        return;
                    }
                    handleDebuggerError(tabId, msg);
                    safeSendResponse(sendResponse, { status: 'error', msg });
                    return;
                }
                attachedTabs.add(tabId);
                persistAttachedTabs();
                doClick();
            });
        });

        return true; // Keep message channel open for async response
    }

    if (request.command === 'simulate_key') {
        if (!isValidSender(sender)) {
            safeSendResponse(sendResponse, { status: 'error', msg: 'Unauthorized sender' });
            return false;
        }
        const tabId = sender && sender.tab ? sender.tab.id : null;
        if (tabId == null) {
            safeSendResponse(sendResponse, { status: 'error', msg: 'No sender tab' });
            return false;
        }
        const allowedKeys = ['Escape', 'Enter', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
        const key = allowedKeys.includes(request.key) ? request.key : 'Escape';
        const debuggeeId = { tabId: tabId };

        ensureSessionReady().then(() => {
            const send = (type) =>
                new Promise((resolve) => {
                    chrome.debugger.sendCommand(
                        debuggeeId,
                        'Input.dispatchKeyEvent',
                        {
                            type: type,
                            key: key,
                            code: key,
                            windowsVirtualKeyCode: key === 'Escape' ? 27 : 0
                        },
                        () => {
                            if (chrome.runtime.lastError) {
                                handleDebuggerError(tabId, chrome.runtime.lastError.message);
                                resolve(false);
                            } else {
                                resolve(true);
                            }
                        }
                    );
                });
            const run = async () => {
                try {
                    const okDown = await send('keyDown');
                    const okUp = await send('keyUp');
                    safeSendResponse(sendResponse, {
                        status: okDown && okUp ? 'success' : 'error',
                        ...(okDown && okUp ? {} : { msg: 'key dispatch failed' })
                    });
                } catch (e) {
                    safeSendResponse(sendResponse, { status: 'error', msg: e && e.message ? e.message : 'Key error' });
                }
            };
            if (attachedTabs.has(tabId)) {
                run();
                return;
            }
            chrome.debugger.attach(debuggeeId, '1.3', () => {
                if (chrome.runtime.lastError) {
                    const msg = chrome.runtime.lastError.message || '';
                    if (msg.includes('already attached')) {
                        attachedTabs.add(tabId);
                        persistAttachedTabs();
                        run();
                        return;
                    }
                    handleDebuggerError(tabId, msg);
                    safeSendResponse(sendResponse, { status: 'error', msg });
                    return;
                }
                attachedTabs.add(tabId);
                persistAttachedTabs();
                run();
            });
        });
        return true;
    }

    if (request.command === 'update_badge') {
        try {
            const text = request.text == null || request.text === '' ? '' : String(request.text);
            chrome.action.setBadgeText({ text: text });
            if (text) chrome.action.setBadgeBackgroundColor({ color: request.color || '#b31412' });
        } catch {}
        safeSendResponse(sendResponse, { status: 'success' });
        return false;
    }

    // Real dedupe: does a Gemini-named file we saved earlier still exist on disk?
    // Only Gemini_Generated_Image_* names are accepted, so this can't probe other history.
    if (request.command === 'check_file') {
        const name = String(request.name || '');
        if (!GEMINI_NAME_RE.test(name) || !chrome.downloads) {
            safeSendResponse(sendResponse, { status: 'success', found: false });
            return false;
        }
        // Answers are only fresh after prime_file_check (sent once at run start).
        const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        try {
            chrome.downloads.search({ filenameRegex: '(^|[\\\\/])' + esc + '$', state: 'complete' }, (items) => {
                const found = !chrome.runtime.lastError && !!(items && items.some((i) => i && i.exists === true));
                safeSendResponse(sendResponse, { status: 'success', found: found });
            });
        } catch {
            safeSendResponse(sendResponse, { status: 'success', found: false });
        }
        return true;
    }

    // Chrome doesn't watch for files deleted outside it. A search *triggers* a re-check
    // of every matching file, which completes seconds later (seen: ~5 s) and fires
    // onChanged {exists}. Trigger it for all Gemini files, then wait until the updates
    // settle (or 8 s), so the check_file answers that follow are fresh.
    if (request.command === 'prime_file_check') {
        const start = Date.now();
        try {
            chrome.downloads.search({ filenameRegex: 'Gemini_Generated_Image_', limit: 0 }, () => {
                void chrome.runtime.lastError;
                const iv = setInterval(() => {
                    const now = Date.now();
                    const settled = lastExistsChange > start && now - lastExistsChange > 1000;
                    if (settled || now - start > 8000) {
                        clearInterval(iv);
                        safeSendResponse(sendResponse, { status: 'success', waitedMs: now - start });
                    }
                }, 250);
            });
        } catch {
            safeSendResponse(sendResponse, { status: 'success' });
        }
        return true;
    }

    if (request.command === 'cancel_wait') {
        const id = request.waitId;
        for (let i = downloadWaiters.length - 1; i >= 0; i--) {
            if (id != null && downloadWaiters[i].waitId === id) {
                const w = downloadWaiters.splice(i, 1)[0];
                w.resolve({ status: 'success', found: false, cancelled: true });
            }
        }
        safeSendResponse(sendResponse, { status: 'success' });
        return false;
    }

    if (request.command === 'expect_overwrite') {
        const id = Number.isInteger(request.replaceId) ? request.replaceId : null;
        overwriteTarget = null;
        // Only files this extension saved or verified as Gemini's may be overwritten.
        if (id == null || !(geminiDownloadIds.has(id) || ownDownloadIds.has(id)) || !chrome.downloads) {
            safeSendResponse(sendResponse, { status: 'success', armed: false });
            return false;
        }
        try {
            chrome.downloads.search({ id: id }, (items) => {
                const it = !chrome.runtime.lastError && items && items[0];
                const name = it && it.exists !== false ? String(it.filename || '').split(/[\\/]/).pop() : '';
                if (OVERWRITE_NAME_RE.test(name)) overwriteTarget = { name: name, until: Date.now() + 120000 };
                safeSendResponse(sendResponse, { status: 'success', armed: !!overwriteTarget, name: name });
            });
        } catch {
            safeSendResponse(sendResponse, { status: 'success', armed: false });
        }
        return true;
    }

    if (request.command === 'wait_for_download') {
        const tabId = sender && sender.tab ? sender.tab.id : null;
        if (downloadWaiters.length >= MAX_WAITERS) {
            const oldest = downloadWaiters.shift();
            clearWaiter(oldest);
            safeSendResponse(oldest.resolve, { status: 'error', msg: 'Queue capacity exceeded' });
        }
        const since = Number(request.since) || 0;
        // Same machine clock on both sides; a small margin only. A wide window let a
        // late download from the previous image be credited to the next one.
        const GRACE_MS = 250;
        const match = (entry) => {
            if (!entry || entry.startTime < since - GRACE_MS) return false;
            if (consumedDownloadIds.has(entry.id)) return false;
            return isGeminiDownload(entry) && !isOwnDownload(entry);
        };
        const existingIdx = recentDownloads.findIndex(match);
        if (existingIdx >= 0) {
            const existing = recentDownloads.splice(existingIdx, 1)[0];
            consumeDownload(existing.id);
            safeSendResponse(sendResponse, { status: 'success', found: true, download: existing });
            return false;
        }
        let settled = false;
        const waiter = {
            tabId: tabId,
            waitId: request.waitId != null ? String(request.waitId) : null,
            match: match,
            resolve: (result) => {
                if (settled) return;
                settled = true;
                clearWaiter(waiter);
                safeSendResponse(sendResponse, result);
            }
        };

        const pollFallback = () => {
            if (settled || !chrome.downloads || !chrome.downloads.search) return;
            try {
                const sinceISO = new Date(since - GRACE_MS).toISOString();
                chrome.downloads.search({ startedAfter: sinceISO, limit: 20, orderBy: ['-startTime'] }, (items) => {
                    if (chrome.runtime.lastError || settled || !items) return;
                    const found = items.find(
                        (item) =>
                            item &&
                            (item.state === 'in_progress' || item.state === 'complete') &&
                            isGeminiDownload(item) &&
                            !isOwnDownload(item) &&
                            !consumedDownloadIds.has(item.id) &&
                            normalizeStartTime(item.startTime) >= since - GRACE_MS
                    );
                    if (found) {
                        clearWaiter(waiter);
                        const idx = downloadWaiters.indexOf(waiter);
                        if (idx >= 0) downloadWaiters.splice(idx, 1);
                        consumeDownload(found.id);
                        geminiDownloadIds.add(found.id);
                        waiter.resolve({
                            status: 'success',
                            found: true,
                            download: {
                                id: found.id,
                                url: found.url || '',
                                filename: found.filename || '',
                                referrer: found.referrer || '',
                                startTime: normalizeStartTime(found.startTime) || Date.now(),
                                state: found.state || 'in_progress',
                                mime: found.mime || ''
                            }
                        });
                    }
                });
            } catch {}
        };

        waiter.pollTimer = setInterval(pollFallback, 2000);
        setTimeout(pollFallback, 1500);

        const timeoutMs = Math.min(Math.max(Number(request.timeout) || 10000, 1000), 60000);
        waiter.timer = setTimeout(() => {
            if (settled) return;
            const idx = downloadWaiters.indexOf(waiter);
            if (idx >= 0) downloadWaiters.splice(idx, 1);
            clearWaiter(waiter);
            if (chrome.downloads && chrome.downloads.search) {
                try {
                    const sinceISO = new Date(since - GRACE_MS).toISOString();
                    chrome.downloads.search({ startedAfter: sinceISO, limit: 20, orderBy: ['-startTime'] }, (items) => {
                        if (chrome.runtime.lastError || settled) return;
                        const found =
                            items &&
                            items.find(
                                (item) =>
                                    item &&
                                    (item.state === 'in_progress' || item.state === 'complete') &&
                                    isGeminiDownload(item) &&
                                    !isOwnDownload(item) &&
                                    !consumedDownloadIds.has(item.id) &&
                                    normalizeStartTime(item.startTime) >= since - GRACE_MS
                            );
                        if (found) {
                            consumeDownload(found.id);
                            geminiDownloadIds.add(found.id);
                            waiter.resolve({
                                status: 'success',
                                found: true,
                                download: {
                                    id: found.id,
                                    url: found.url || '',
                                    filename: found.filename || '',
                                    referrer: found.referrer || '',
                                    startTime: normalizeStartTime(found.startTime) || Date.now(),
                                    state: found.state || 'in_progress',
                                    mime: found.mime || ''
                                }
                            });
                        } else {
                            waiter.resolve({ status: 'success', found: false });
                        }
                    });
                    return;
                } catch {}
            }
            waiter.resolve({ status: 'success', found: false });
        }, timeoutMs);
        downloadWaiters.push(waiter);
        return true;
    }

    if (request.command === 'set_download_prefix') {
        const tabId = sender && sender.tab ? sender.tab.id : null;
        // A finished run's prefix lingers for PREFIX_CLEAR_DELAY_MS; that is not "busy".
        if (
            downloadPrefix &&
            downloadPrefixTabId != null &&
            tabId != null &&
            downloadPrefixTabId !== tabId &&
            !prefixClearTimer
        ) {
            safeSendResponse(sendResponse, { status: 'busy', msg: 'Another Gemini run is active' });
            return false;
        }
        if (prefixClearTimer) {
            clearTimeout(prefixClearTimer);
            prefixClearTimer = null;
        }
        downloadPrefix = sanitizePrefix(request.prefix || '', '', 64);
        downloadPrefixTabId = tabId;
        prefixRestored = true;
        persistPrefix();
        if (downloadPrefix) enableFilenameHook();
        else maybeDisableFilenameHook();
        safeSendResponse(sendResponse, { status: 'success' });
        return false;
    }

    if (request.command === 'save_jpg') {
        if (!isValidSender(sender)) {
            safeSendResponse(sendResponse, { status: 'error', msg: 'Unauthorized sender' });
            return false;
        }
        const dataUrl = request.dataUrl;
        if (
            typeof dataUrl !== 'string' ||
            dataUrl.length > MAX_JPG_DATA_URL ||
            !/^data:image\/jpeg;base64,/i.test(dataUrl)
        ) {
            safeSendResponse(sendResponse, { status: 'error', msg: 'Invalid image data' });
            return false;
        }
        const replaceId = Number.isInteger(request.replaceId) ? request.replaceId : null;
        saveJpg(dataUrl, replaceId, request.pngName, request.overwriteName).then((res) =>
            safeSendResponse(sendResponse, res)
        );
        return true;
    }

    // Update check: unpacked extensions don't auto-update, so compare our version with
    // the manifest on GitHub's main branch. Cached for 12 h unless forced.
    if (request.command === 'check_update') {
        checkForUpdate(!!request.force).then((res) => safeSendResponse(sendResponse, res));
        return true;
    }

    if (request.command === 'open_downloads_folder') {
        try {
            if (chrome.downloads && chrome.downloads.showDefaultFolder) chrome.downloads.showDefaultFolder();
            safeSendResponse(sendResponse, { status: 'success' });
        } catch (e) {
            safeSendResponse(sendResponse, { status: 'error', msg: e.message });
        }
        return false;
    }

    if (request.command === 'detach') {
        const tabId = sender && sender.tab ? sender.tab.id : null;
        if (tabId != null) {
            try {
                // Callback form: without it, detaching an already-detached tab is an
                // uncaught promise rejection.
                chrome.debugger.detach({ tabId: tabId }, () => void chrome.runtime.lastError);
            } catch {}
            attachedTabs.delete(tabId);
            persistAttachedTabs();
            clearWaitersForTab(tabId);
            // The last download may still be awaiting onDeterminingFilename; keep the
            // folder prefix briefly so it lands in the run's folder too.
            if (prefixClearTimer) clearTimeout(prefixClearTimer);
            prefixClearTimer = setTimeout(() => {
                prefixClearTimer = null;
                clearPrefixForTab(tabId);
            }, PREFIX_CLEAR_DELAY_MS);
        }
        safeSendResponse(sendResponse, { status: 'success' });
        return false;
    }

    safeSendResponse(sendResponse, { status: 'error', msg: `Unknown command: ${request.command}` });
    return false;
});

// Organize completed downloads into a per-conversation subfolder.
// Only touch downloads referred or served by Gemini; never move unrelated browser downloads.
function applyDownloadSuggestion(prefix, item, suggest) {
    const own = isOwnDownload(item) ? takePendingOwnName(item) : null;
    if (own) setTimeout(maybeDisableFilenameHook, 0);
    const fromGemini = !!own || (isGeminiDownload(item) && !isOwnDownload(item));
    let name = sanitizeFilename((own && own.name) || (item && item.filename) || 'image.png', 'image.png', 100);
    let conflictAction = own ? own.conflictAction : 'uniquify';
    if (
        !own &&
        fromGemini &&
        overwriteTarget &&
        overwriteTarget.until > Date.now() &&
        extOf(item && item.filename) === extOf(overwriteTarget.name)
    ) {
        name = overwriteTarget.name;
        conflictAction = 'overwrite';
        overwriteTarget = null;
    }
    const cleanPrefix = sanitizePrefix(prefix || '', '', 64);
    if (!cleanPrefix || !fromGemini) {
        if (own) suggest({ filename: name, conflictAction: conflictAction });
        else suggest();
        return;
    }
    suggest({ filename: cleanPrefix + '/' + name, conflictAction: conflictAction });
}

function onDeterminingFilenameHandler(item, suggest) {
    // Another extension's download: no opinion, answered synchronously. (Merely being
    // registered can still cost that extension its filename in some Chromium builds,
    // which is why this listener is only registered during our own runs; see
    // enableFilenameHook.)
    if (!item || isForeignExtensionDownload(item)) {
        suggest();
        return false;
    }
    // First point where Gemini's blob:null download carries its suggested filename.
    try {
        noteDownload(item);
    } catch {}
    if (!isOwnDownload(item) && !isGeminiDownload(item)) {
        // Ordinary download from any other site: untouched, synchronously.
        suggest();
        return false;
    }
    // Ours or Gemini's. The folder prefix may need restoring after a service-worker
    // restart; only these downloads ever wait for that.
    if (downloadPrefix || sessionHydrated) {
        applyDownloadSuggestion(downloadPrefix, item, suggest);
        return false;
    }
    sessionReadyPromise.then(
        () => applyDownloadSuggestion(downloadPrefix, item, suggest),
        () => suggest()
    );
    return true;
}

// The listener is registered ONLY while this extension needs it: a Gemini run is
// active (a folder prefix is set) or our own chrome.downloads.download() saves are
// pending. In this Chromium build, any registered onDeterminingFilename listener of
// a more recently installed extension, even one that only calls an empty suggest(),
// makes Chrome discard other extensions' requested filenames. Idle = not registered.
function filenameEvent() {
    return chrome.downloads && chrome.downloads.onDeterminingFilename;
}
function filenameHookEnabled() {
    const ev = filenameEvent();
    try {
        return !!ev && typeof ev.hasListener === 'function' && ev.hasListener(onDeterminingFilenameHandler);
    } catch {
        return false;
    }
}
function enableFilenameHook() {
    const ev = filenameEvent();
    if (!ev || filenameHookEnabled()) return;
    try {
        ev.addListener(onDeterminingFilenameHandler);
    } catch {}
}
function disableFilenameHook() {
    const ev = filenameEvent();
    if (!ev || typeof ev.removeListener !== 'function') return;
    try {
        while (filenameHookEnabled()) ev.removeListener(onDeterminingFilenameHandler);
    } catch {}
}
// Stale own-save entries (filename event never came) must not keep the hook alive.
const PENDING_OWN_MAX_AGE_MS = 60000;
function prunePendingOwn() {
    const cutoff = Date.now() - PENDING_OWN_MAX_AGE_MS;
    for (const map of [pendingOwnById, pendingOwnByUrl]) {
        for (const [k, v] of map) if (!v || !v.at || v.at < cutoff) map.delete(k);
    }
}
// Called whenever a reason to keep the hook may have ended.
function maybeDisableFilenameHook() {
    prunePendingOwn();
    if (downloadPrefix || pendingOwnById.size || pendingOwnByUrl.size) return;
    disableFilenameHook();
}

// Service-worker restart: nothing is registered at load. Once session state is back,
// re-enable only if a run is still active. During a run the content script re-sends
// set_download_prefix before every click, which wakes the worker and enables the
// hook before Gemini's download starts.
sessionReadyPromise.then(() => {
    if (downloadPrefix) enableFilenameHook();
});

// Clean up tracking if a tab is closed, navigated, or debugger is detached by the user.
chrome.debugger.onDetach.addListener((source) => {
    if (source && source.tabId != null) {
        attachedTabs.delete(source.tabId);
        persistAttachedTabs();
        clearPrefixForTab(source.tabId);
        clearWaitersForTab(source.tabId);
    }
});
chrome.tabs.onRemoved.addListener((tabId) => {
    attachedTabs.delete(tabId);
    persistAttachedTabs();
    clearPrefixForTab(tabId);
    clearWaitersForTab(tabId);
});
chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
    if (changeInfo.status === 'loading') {
        try {
            chrome.debugger.detach({ tabId: tabId }, () => {
                if (chrome.runtime.lastError) {
                }
            });
        } catch {}
        attachedTabs.delete(tabId);
        persistAttachedTabs();
        clearPrefixForTab(tabId);
        clearWaitersForTab(tabId);
    }
});
