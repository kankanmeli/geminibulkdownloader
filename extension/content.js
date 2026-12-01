// @ts-nocheck
// Gemini Bulk Downloader - Content Script (v5.3.2)

(function () {
    if (typeof window.__geminiBulkCleanup === 'function') {
        try {
            window.__geminiBulkCleanup();
        } catch {}
    }

    const existingRoot = document.getElementById('gemini-ext-root');
    if (existingRoot) {
        try {
            chrome.runtime.id;
            return;
        } catch {
            existingRoot.remove();
        }
    }

    const U = typeof GeminiBulkUtils !== 'undefined' ? GeminiBulkUtils : null;

    const CONFIG = {
        maxWaitMs: 35000,
        backoffBase: 5000,
        backoffCap: 30000,
        maxRetries: 3,
        pollMs: 500,
        postClickMs: 1000,
        scrollStepFactor: 1.5,
        scrollDelayMs: 400,
        settleMs: 800,
        maxLogLines: 500,
        maxDownloadedKeys: 2000,
        lowResMinWidth: 512,
        lowResWaitMs: 4000,
        galleryModalWaitMs: 8000,
        downloadStartWaitMs: 45000,
        scrollSettleMs: 350,
        // Full-res downloads have been 2x the on-page preview; a file under this ratio
        // is Gemini's lower-resolution fallback.
        lowResRatio: 1.2,
        lowResRetryPasses: 2,
        lowResRetryDelayMs: 60000,
        busyWaitMs: 60000,
        signalWaitMs: 2500,
        jpgWaitMs: 6000,
        jpgConvertWaitMs: 20000,
        geminiFailRetryMs: 3000,
        chromeBlockedMs: 6000,
        maxJpgDataUrl: 80 * 1024 * 1024,
        maxFileMap: 2000
    };

    // --- i18n (panel only; selectors are locale-independent) ---
    const STRINGS = {
        en: {
            title: 'Gemini Auto-Pilot',
            mainBtn: '⬇️ Auto-Pilot Pro',
            start: 'Start Queue',
            load: 'Load All',
            pause: 'Pause',
            resume: 'Resume',
            force: 'Force DL',
            skip: 'Skip',
            stop: 'Stop',
            stopped: 'Stopped.',
            paused: 'Paused.',
            retry: 'Retry Failed',
            select: 'Select',
            selecting: 'Selecting...',
            downloadSel: 'Download Selected',
            openFolder: 'Open Folder',
            formatPng: 'Format: PNG',
            formatJpg: 'Format: JPG',
            retryLowRes: 'Retry Low-res',
            checkUpdates: 'Check for updates',
            checkingUpdates: 'Checking GitHub...',
            upToDate: 'Up to date.',
            updateFailed: "Couldn't reach GitHub.",
            updateAvailable: 'Update available: v{latest} (you have v{current})',
            chromeBlocked:
                'Chrome is blocking further downloads from Gemini. Click the download icon in the address bar, choose "Always allow", then press Start again.',
            tabHidden:'Waiting: keep the Gemini tab visible (background tabs cannot be clicked).',
            lowres: 'Low-res',
            savePickerStop: 'Gemini opened a save dialog instead of downloading; bulk download stopped.',
            reset: 'Reset',
            clearDedupe: 'Clear Dedupe',
            ready: 'Ready. Click Load All or Start.',
            done: 'Done',
            skipped: 'Skipped',
            failed: 'Failed',
            pending: 'Pending',
            downloading: 'Downloading',
            lowres: 'Low-res',
            left: 'Left',
            rate: 'Rate',
            eta: 'ETA',
            complete: 'All downloads finished!',
            noSelection: 'No images selected.',
            noImages: 'No images found.',
            noImagesTryLoad: "No images found. Try 'Load All'?"
        },
        es: {
            title: 'Gemini Auto-Pilot',
            mainBtn: '⬇️ Auto-Pilot Pro',
            start: 'Iniciar cola',
            load: 'Cargar todo',
            pause: 'Pausar',
            resume: 'Reanudar',
            force: 'Forzar',
            skip: 'Saltar',
            stop: 'Detener',
            stopped: 'Detenido.',
            paused: 'Pausado.',
            retry: 'Reintentar fallidos',
            select: 'Seleccionar',
            selecting: 'Seleccionando...',
            downloadSel: 'Descargar seleccion',
            openFolder: 'Abrir carpeta',
            reset: 'Reiniciar',
            clearDedupe: 'Limpiar duplicados',
            ready: 'Listo. Carga todo o inicia.',
            done: 'Hecho',
            skipped: 'Omitido',
            failed: 'Fallido',
            pending: 'Pendiente',
            downloading: 'Descargando',
            lowres: 'Baja resolucion',
            left: 'Restante',
            rate: 'Ritmo',
            eta: 'Tiempo',
            complete: 'Todas las descargas terminadas.',
            noSelection: 'No hay imagenes seleccionadas.',
            noImages: 'No se encontraron imagenes.',
            noImagesTryLoad: "No se encontraron imagenes. ¿Intentar 'Cargar todo'?"
        },
        fr: {
            title: 'Gemini Auto-Pilot',
            mainBtn: '⬇️ Auto-Pilot Pro',
            start: 'Demarrer',
            load: 'Tout charger',
            pause: 'Pause',
            resume: 'Reprendre',
            force: 'Forcer',
            skip: 'Passer',
            stop: 'Arreter',
            stopped: 'Arrete.',
            paused: 'En pause.',
            retry: 'Reessayer',
            select: 'Selectionner',
            selecting: 'Selection...',
            downloadSel: 'Telecharger selection',
            openFolder: 'Ouvrir dossier',
            reset: 'Reinitialiser',
            clearDedupe: 'Vider doublons',
            ready: 'Pret. Chargez ou demarrez.',
            done: 'Termine',
            skipped: 'Ignore',
            failed: 'Echec',
            pending: 'En attente',
            downloading: 'Telechargement',
            lowres: 'Basse resolution',
            left: 'Restant',
            rate: 'Debit',
            eta: 'Temps',
            complete: 'Telechargements termines.',
            noSelection: 'Aucune image selectionnee.',
            noImages: 'Aucune image trouvee.',
            noImagesTryLoad: "Aucune image trouvee. Essayer 'Tout charger' ?"
        },
        de: {
            title: 'Gemini Auto-Pilot',
            mainBtn: '⬇️ Auto-Pilot Pro',
            start: 'Start',
            load: 'Alle laden',
            pause: 'Pause',
            resume: 'Weiter',
            force: 'Erzwingen',
            skip: 'Uberspringen',
            stop: 'Stopp',
            stopped: 'Gestoppt.',
            paused: 'Pausiert.',
            retry: 'Fehlgeschlagene',
            select: 'Auswahlen',
            selecting: 'Auswahl...',
            downloadSel: 'Auswahl laden',
            openFolder: 'Ordner offnen',
            reset: 'Zurucksetzen',
            clearDedupe: 'Duplikate leeren',
            ready: 'Bereit. Laden oder starten.',
            done: 'Fertig',
            skipped: 'Ubersprungen',
            failed: 'Fehler',
            pending: 'Ausstehend',
            downloading: 'Wird heruntergeladen',
            lowres: 'Niedrige Auflosung',
            left: 'Rest',
            rate: 'Rate',
            eta: 'Zeit',
            complete: 'Alle Downloads fertig.',
            noSelection: 'Keine Bilder ausgewahlt.',
            noImages: 'Keine Bilder gefunden.',
            noImagesTryLoad: "Keine Bilder gefunden. 'Alle laden' versuchen?"
        },
        hi: {
            title: 'Gemini Auto-Pilot',
            mainBtn: '⬇️ Auto-Pilot Pro',
            start: 'Queue shuru karein',
            load: 'Sab load karein',
            pause: 'Rokеin',
            resume: 'Jari rakhein',
            force: 'Force DL',
            skip: 'Skip',
            stop: 'Band karein',
            stopped: 'Ruka hua.',
            paused: 'Roka gaya.',
            retry: 'Failed retry',
            select: 'Chunein',
            selecting: 'Chun rahe hain...',
            downloadSel: 'Chune hue download',
            openFolder: 'Folder kholein',
            reset: 'Reset',
            clearDedupe: 'Dedupe clear',
            ready: 'Taiyar. Load ya Start dabayein.',
            done: 'Ho gaya',
            skipped: 'Chhoda',
            failed: 'Fail',
            pending: 'Lambit',
            downloading: 'Download ho raha hai',
            lowres: 'Kam resolution',
            left: 'Bacha',
            rate: 'Rate',
            eta: 'Samay',
            complete: 'Sab downloads poore.',
            noSelection: 'Koi image nahi chuni.',
            noImages: 'Koi image nahi mili.',
            noImagesTryLoad: "Koi image nahi mili. 'Sab load karein' try karein?"
        },
        ja: {
            title: 'Gemini Auto-Pilot',
            mainBtn: '⬇️ Auto-Pilot Pro',
            start: '開始',
            load: 'すべて読み込む',
            pause: '一時停止',
            resume: '再開',
            force: '強制DL',
            skip: 'スキップ',
            stop: '停止',
            stopped: '停止しました。',
            paused: '一時停止中。',
            retry: '失敗を再試行',
            select: '選択',
            selecting: '選択中...',
            downloadSel: '選択をDL',
            openFolder: 'フォルダを開く',
            reset: 'リセット',
            clearDedupe: '重複を消去',
            ready: '準備完了。読み込むか開始してください。',
            done: '完了',
            skipped: 'スキップ',
            failed: '失敗',
            pending: '保留中',
            downloading: 'ダウンロード中',
            lowres: '低解像度',
            left: '残り',
            rate: '速度',
            eta: '予想',
            complete: 'すべて完了しました。',
            noSelection: '画像が選択されていません。',
            noImages: '画像が見つかりません。',
            noImagesTryLoad: '画像が見つかりません。「すべて読み込む」を試しますか？'
        }
    };
    function t(key) {
        const lang = (navigator.language || 'en').slice(0, 2).toLowerCase();
        return (STRINGS[lang] && STRINGS[lang][key]) || STRINGS.en[key] || key;
    }

    // --- RUN CONTROLLER ---
    const run = {
        id: 0,
        running: false,
        paused: false,
        skipRequested: false,
        fastForward: false,
        stopRequested: false,
        selectedOnly: false,
        startedAt: 0,
        activeTarget: null,
        outcomes: new Map(),
        targetKeys: new Set(),
        // Images Gemini saved at lower resolution ("try again later"); retried in later passes.
        lowres: new Map(),
        lowresPasses: 0,
        lowresPass: false
    };
    function bumpRunId() {
        run.id += 1;
        return run.id;
    }
    function runActive(id) {
        return run.running && run.id === id;
    }
    function outcomeCounts() {
        const counts = { done: 0, skipped: 0, failed: 0, total: run.outcomes.size };
        for (const state of run.outcomes.values()) {
            if (counts[state] != null) counts[state]++;
        }
        return counts;
    }
    function finishWithOutcome() {
        if (run.lowres.size && run.lowresPasses < CONFIG.lowResRetryPasses && !run.stopRequested) {
            scheduleLowResPass();
            return;
        }
        if (run.targetKeys.size) {
            for (const key of run.targetKeys) {
                if (!run.outcomes.has(key)) run.outcomes.set(key, 'failed');
            }
        }
        const counts = outcomeCounts();
        const lowres = run.lowres.size;
        const partial = counts.failed + counts.skipped + lowres;
        const summary = partial
            ? `Finished: ${counts.done} done${lowres ? ` (${lowres} kept at low-res)` : ''}, ${counts.failed} failed, ${counts.skipped} skipped.`
            : t('complete');
        log(summary);
        finishRun(summary, partial === 0, counts);
        if (partial) {
            updateBadge('!', counts.failed ? '#EF4444' : '#F59E0B');
            showToast(summary);
        }
    }

    // Gemini said "try again later" for some images: wait, then re-download only those,
    // overwriting the low-res file in place.
    async function scheduleLowResPass() {
        const myRun = run.id;
        run.lowresPasses++;
        const waitMs = CONFIG.lowResRetryDelayMs * run.lowresPasses;
        log(
            `${run.lowres.size} image(s) saved at low-res. Retrying in ${Math.round(waitMs / 1000)}s (pass ${run.lowresPasses}/${CONFIG.lowResRetryPasses}).`
        );
        let end = Date.now() + waitMs;
        while (Date.now() < end) {
            if (!runActive(myRun)) return;
            if (run.stopRequested) {
                finishRun(t('stopped'), false);
                return;
            }
            if (run.paused) end += 500;
            else statusText.innerText = `Low-res retry in ${Math.ceil((end - Date.now()) / 1000)}s...`;
            await sleep(500);
        }
        if (!runActive(myRun)) return;
        let count = 0;
        for (const x of getTargets()) {
            const k = x.getAttribute('data-ext-key') || imageKey(x);
            if (!run.lowres.has(k)) continue;
            run.outcomes.delete(k);
            ['data-ext-done', 'data-ext-skipped', 'data-ext-failed', 'data-ext-retries'].forEach((a) =>
                x.removeAttribute(a)
            );
            setStatus(x, 'pending');
            count++;
        }
        if (!count) {
            // The low-res images are no longer on the page (navigation/re-render).
            run.lowresPasses = CONFIG.lowResRetryPasses;
            finishWithOutcome();
            return;
        }
        run.lowresPass = true;
        if (galleryMode) processGalleryQueue();
        else processQueue();
    }
    let galleryMode = false;
    let selectionMode = false;
    let totalFound = 0;
    let downloadedKeys = new Set();
    let runStatus = Object.create(null);
    let logLines = [];

    // --- BUTTON CACHE ---
    let cachedButtons = null;
    let buttonsDirty = true;
    let buttonObserver = null;

    // --- STORAGE ---
    // Chat identity without query/hash, so "?hl=en-IN" (or none) is the same chat.
    function pageHref() {
        return location.origin + location.pathname;
    }
    function storageKey() {
        return U && U.storageKey ? U.storageKey(pageHref()) : 'gemini-dl-progress:' + pageHref();
    }

    // key -> Gemini filename we saved, so "already downloaded" can check the disk.
    const FILE_MAP_KEY = 'gemini-dl-files';
    let fileMap = Object.create(null);
    function loadFileMap() {
        return new Promise((resolve) => {
            try {
                chrome.storage.local.get(FILE_MAP_KEY, (res) => {
                    const v = !chrome.runtime.lastError && res ? res[FILE_MAP_KEY] : null;
                    fileMap =
                        v && typeof v === 'object' && !Array.isArray(v)
                            ? Object.assign(Object.create(null), v)
                            : Object.create(null);
                    resolve();
                });
            } catch {
                resolve();
            }
        });
    }
    function rememberFile(key, name) {
        if (!key || !name) return;
        delete fileMap[key];
        fileMap[key] = String(name).split(/[\\/]/).pop();
        const keys = Object.keys(fileMap);
        for (let i = 0; i < keys.length - CONFIG.maxFileMap; i++) delete fileMap[keys[i]];
        try {
            chrome.storage.local.set({ [FILE_MAP_KEY]: fileMap }, () => void chrome.runtime.lastError);
        } catch {}
    }
    function clearFileMap() {
        fileMap = Object.create(null);
        try {
            chrome.storage.local.remove(FILE_MAP_KEY, () => void chrome.runtime.lastError);
        } catch {}
    }
    function downloadedKeySetKey() {
        return U && U.downloadedKeySetKey ? U.downloadedKeySetKey() : 'gemini-dl-downloaded';
    }
    function loadRunStatus() {
        return new Promise((resolve) => {
            try {
                if (chrome && chrome.storage && chrome.storage.local) {
                    chrome.storage.local.get(storageKey(), (res) => {
                        if (chrome.runtime.lastError) {
                            resolve(runStatus);
                            return;
                        }
                        const v = res ? res[storageKey()] : null;
                        runStatus =
                            v && typeof v === 'object' && !Array.isArray(v)
                                ? Object.assign(Object.create(null), v)
                                : Object.create(null);
                        resolve(runStatus);
                    });
                    return;
                }
            } catch {}
            runStatus = Object.create(null);
            resolve(runStatus);
        });
    }
    function saveRunStatus(key, status) {
        if (!key) return;
        runStatus[key] = status;
        try {
            if (chrome && chrome.storage && chrome.storage.local) {
                const obj = {};
                obj[storageKey()] = runStatus;
                chrome.storage.local.set(obj, () => {
                    if (chrome.runtime.lastError) {
                    }
                });
            }
        } catch {}
    }
    function clearRunStatus() {
        runStatus = Object.create(null);
        try {
            if (chrome && chrome.storage && chrome.storage.local) {
                chrome.storage.local.remove(storageKey(), () => {
                    if (chrome.runtime.lastError) {
                    }
                });
            }
        } catch {}
    }
    function loadDownloadedKeys() {
        return new Promise((resolve) => {
            try {
                if (chrome && chrome.storage && chrome.storage.local) {
                    chrome.storage.local.get(downloadedKeySetKey(), (res) => {
                        if (chrome.runtime.lastError) {
                            resolve();
                            return;
                        }
                        const arr = res && Array.isArray(res[downloadedKeySetKey()]) ? res[downloadedKeySetKey()] : [];
                        downloadedKeys = new Set(arr);
                        resolve();
                    });
                    return;
                }
            } catch {}
            resolve();
        });
    }
    function persistDownloadedKeys() {
        try {
            let arr = Array.from(downloadedKeys);
            if (U && U.pruneKeys) {
                arr = U.pruneKeys(arr, CONFIG.maxDownloadedKeys);
            } else if (arr.length > CONFIG.maxDownloadedKeys) {
                arr = arr.slice(arr.length - CONFIG.maxDownloadedKeys);
            }
            downloadedKeys = new Set(arr);
            if (chrome && chrome.storage && chrome.storage.local) {
                const obj = {};
                obj[downloadedKeySetKey()] = arr;
                chrome.storage.local.set(obj, () => {
                    if (chrome.runtime.lastError) {
                    }
                });
            }
        } catch {}
    }
    function clearDownloadedKeys() {
        downloadedKeys = new Set();
        try {
            if (chrome && chrome.storage && chrome.storage.local) {
                chrome.storage.local.remove(downloadedKeySetKey(), () => {
                    if (chrome.runtime.lastError) {
                    }
                });
            }
        } catch {}
    }
    function imageKey(target) {
        try {
            const card = target.closest && target.closest('[data-test-id="image-card"]');
            if (card) {
                const thumb = card.querySelector('img');
                const thumbSrc = thumb && (thumb.getAttribute('src') || thumb.src);
                if (thumbSrc) {
                    const stable = 'gallery:' + thumbSrc;
                    return U && U.imageKey ? U.imageKey(pageHref(), stable) : pageHref() + '::img::' + stable;
                }
            }
            const turnContainer =
                target.closest &&
                target.closest(
                    '[id^="model-response-message-contentr_"], [id^="message-content-id-"], .conversation-container[id]'
                );
            let turnId = '';
            if (turnContainer && turnContainer.id) {
                turnId = turnContainer.id.replace(/^(message-content-id-|model-response-message-content)?(r_)?/, '');
            }
            const img =
                target.closest(
                    'single-image, generated-image, [data-image-attachment-index], [data-test-id="image-card"]'
                ) || target.parentElement;
            const attachIdx = img ? img.getAttribute('data-image-attachment-index') || '' : '';
            const orderIdx = target.getAttribute('data-ext-idx') || '';
            let finalIdx = turnId
                ? 'turn:' + turnId + (attachIdx ? ':' + attachIdx : '')
                : [orderIdx, attachIdx].filter(Boolean).join('|');
            if (!finalIdx) {
                const thumb = (img && img.querySelector('img')) || null;
                if (thumb && thumb.src) finalIdx = 'src:' + thumb.src;
            }
            return U && U.imageKey ? U.imageKey(pageHref(), finalIdx) : pageHref() + '::img::' + finalIdx;
        } catch {
            return (U && U.imageKey ? U.imageKey(pageHref(), '') : pageHref() + '::') + Math.random();
        }
    }

    // --- GEMINI SIGNALS (per click) ---
    // Gemini downloads one image at a time and reports the result in a short pop-up
    // (English UI): "Image downloaded", "Downloaded. For higher resolution, try again
    // later." (lower-res fallback) or "Couldn't download image.". page-hook.js reports
    // the real size of the full-res file it saw and, in JPG mode, a JPEG copy.
    const SNACK_SEL =
        'mat-snack-bar-container, simple-snack-bar, .mat-mdc-snack-bar-container, .cdk-live-announcer-element';
    const signals = { active: false, snack: null, image: null, jpg: null, savePicker: false };
    let snackSeen = new WeakMap();
    function classifySnack(txt) {
        if (!txt || txt.length > 300) return null;
        if (/couldn.?t download image/i.test(txt)) return 'failed';
        if (/higher resolution,? try again later/i.test(txt)) return 'lowres';
        if (/image downloaded/i.test(txt)) return 'ok';
        return null;
    }
    function scanSnacks() {
        try {
            document.querySelectorAll(SNACK_SEL).forEach((box) => {
                const txt = (box.textContent || '').trim();
                if (snackSeen.get(box) === txt) return;
                snackSeen.set(box, txt);
                const kind = classifySnack(txt);
                // failed/lowres outrank a plain "downloaded".
                if (kind && !(kind === 'ok' && signals.snack)) signals.snack = kind;
            });
        } catch {}
    }
    function resetSignals() {
        hookTrace = [];
        signals.active = true;
        signals.snack = null;
        signals.image = null;
        signals.jpg = null;
        signals.savePicker = false;
        // Pop-ups already on screen belong to the previous image.
        snackSeen = new WeakMap();
        try {
            document.querySelectorAll(SNACK_SEL).forEach((b) => snackSeen.set(b, (b.textContent || '').trim()));
        } catch {}
    }
    function setHookActive(on) {
        if (on) document.documentElement.setAttribute('data-gbd-active', '1');
        else document.documentElement.removeAttribute('data-gbd-active');
    }

    function invalidateButtons() {
        buttonsDirty = true;
        cachedButtons = null;
    }
    function startButtonObserver() {
        if (buttonObserver) return;
        let pending = false;
        buttonObserver = new MutationObserver((mutations) => {
            if (signals.active) scanSnacks();
            const hasExternal = mutations.some((m) => {
                const t = m.target;
                const el = t && t.nodeType === 1 ? t : t && t.parentElement;
                if (!el || !el.closest) return false;
                return !el.closest('#gemini-ext-root') && !el.closest('.gemini-dl-status');
            });
            if (!hasExternal) return;
            if (pending) return;
            pending = true;
            setTimeout(() => {
                pending = false;
                buttonsDirty = true;
            }, 150);
        });
        try {
            buttonObserver.observe(document.body, { childList: true, subtree: true, characterData: true });
        } catch {}
    }
    function stopButtonObserver() {
        if (buttonObserver) {
            try {
                buttonObserver.disconnect();
            } catch {}
            buttonObserver = null;
        }
        invalidateButtons();
    }

    // --- UI ---
    const root = document.createElement('div');
    root.id = 'gemini-ext-root';
    root.style.cssText = `position: fixed; bottom: 20px; right: 20px; z-index: 999999; font-family: 'Google Sans', Roboto, sans-serif; pointer-events: none;`;

    const mainBtn = document.createElement('button');
    mainBtn.innerText = t('mainBtn');
    mainBtn.style.cssText = `background: #b31412; color: white; border: none; padding: 12px 24px; border-radius: 24px; font-weight: 500; font-size: 14px; cursor: pointer; box-shadow: 0 4px 8px rgba(0,0,0,0.2); transition: transform 0.2s; pointer-events: auto;`;
    mainBtn.onmouseover = () => (mainBtn.style.transform = 'scale(1.05)');
    mainBtn.onmouseout = () => (mainBtn.style.transform = 'scale(1)');

    const panel = document.createElement('div');
    panel.style.cssText = `background: #111827; color: white; width: 380px; max-height: 82vh; overflow-y: auto; padding: 16px; border-radius: 12px; margin-bottom: 12px; box-shadow: 0 10px 25px rgba(0,0,0,0.5); display: none; flex-direction: column; gap: 10px; border: 1px solid #374151; pointer-events: auto;`;

    const header = document.createElement('div');
    header.style.display = 'flex';
    header.style.justifyContent = 'space-between';
    header.style.alignItems = 'center';
    const title = document.createElement('div');
    let extVersion = '';
    try {
        extVersion = chrome.runtime.getManifest().version;
    } catch {}
    title.innerText = `${t('title')} v${extVersion}`;
    title.style.fontWeight = 'bold';
    const closeBtn = document.createElement('div');
    closeBtn.innerText = '✕';
    closeBtn.style.cursor = 'pointer';
    closeBtn.style.color = '#9CA3AF';
    closeBtn.style.pointerEvents = 'auto';
    closeBtn.onclick = () => {
        panel.style.display = 'none';
        mainBtn.style.display = 'block';
    };
    header.appendChild(title);
    header.appendChild(closeBtn);
    panel.appendChild(header);

    // Update notice: unpacked installs don't auto-update, so we compare with GitHub.
    const updateLine = document.createElement('div');
    updateLine.style.cssText = 'font-size: 11px; color: #9CA3AF; display: flex; gap: 8px; align-items: center;';
    const updateText = document.createElement('span');
    const updateCheck = document.createElement('a');
    updateCheck.href = '#';
    updateCheck.innerText = t('checkUpdates');
    updateCheck.style.cssText = 'color: #60A5FA; cursor: pointer; text-decoration: underline;';
    updateLine.appendChild(updateText);
    updateLine.appendChild(updateCheck);
    panel.appendChild(updateLine);
    let updateUrl = '';
    function showUpdate(res, manual) {
        if (!res || res.status !== 'success') {
            if (manual) updateText.innerText = t('updateFailed');
            return;
        }
        updateUrl = res.url || '';
        if (res.newer) {
            updateText.replaceChildren();
            const a = document.createElement('a');
            a.href = updateUrl;
            a.target = '_blank';
            a.rel = 'noopener';
            a.innerText = t('updateAvailable').replace('{latest}', res.latest).replace('{current}', res.current);
            a.style.cssText = 'color: #FBBF24; font-weight: 600;';
            updateText.appendChild(a);
            if (manual || !updateLine.dataset.announced) log(a.innerText + ' ' + updateUrl);
            updateLine.dataset.announced = '1';
        } else if (res.error && manual) {
            updateText.innerText = t('updateFailed');
        } else if (manual || res.latest) {
            updateText.innerText = t('upToDate');
        }
    }
    function checkUpdate(manual) {
        if (manual) updateText.innerText = t('checkingUpdates');
        sendMessagePromise({ command: 'check_update', force: !!manual }).then((res) => showUpdate(res, manual));
    }
    updateCheck.onclick = (e) => {
        e.preventDefault();
        checkUpdate(true);
    };

    const statusText = document.createElement('div');
    statusText.innerText = t('ready');
    statusText.style.fontSize = '13px';
    statusText.style.color = '#D1D5DB';
    panel.appendChild(statusText);

    // Rich stats: 2 rows x 3 columns
    const statsDiv = document.createElement('div');
    statsDiv.style.cssText = `display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 4px; background: #1F2937; padding: 8px; border-radius: 6px; font-size: 12px; text-align: center; border: 1px solid #374151;`;
    function createStatItem(label, valueId) {
        const wrapper = document.createElement('div');
        wrapper.style.display = 'flex';
        wrapper.style.flexDirection = 'column';
        const lbl = document.createElement('span');
        lbl.innerText = label;
        lbl.style.color = '#9CA3AF';
        lbl.style.fontSize = '10px';
        const val = document.createElement('span');
        val.id = valueId;
        val.innerText = '-';
        val.style.fontWeight = 'bold';
        val.style.color = '#fff';
        wrapper.appendChild(lbl);
        wrapper.appendChild(val);
        return wrapper;
    }
    statsDiv.appendChild(createStatItem(t('done'), 'stat-done'));
    statsDiv.appendChild(createStatItem(t('skipped'), 'stat-skipped'));
    statsDiv.appendChild(createStatItem(t('failed'), 'stat-failed'));
    statsDiv.appendChild(createStatItem(t('left'), 'stat-left'));
    statsDiv.appendChild(createStatItem(t('rate'), 'stat-rate'));
    statsDiv.appendChild(createStatItem(t('eta'), 'stat-eta'));
    panel.appendChild(statsDiv);

    const logBox = document.createElement('div');
    logBox.style.cssText = `height: 110px; background: #000; border: 1px solid #374151; font-family: monospace; font-size: 11px; color: #10B981; overflow-y: auto; padding: 8px; border-radius: 6px; white-space: pre-wrap; pointer-events: auto;`;
    panel.appendChild(logBox);

    function log(msg) {
        const time = new Date().toLocaleTimeString().split(' ')[0];
        logLines.push(`[${time}] ${msg}`);
        if (logLines.length > CONFIG.maxLogLines) logLines = logLines.slice(logLines.length - CONFIG.maxLogLines);
        logBox.innerText = logLines.join('\n');
        logBox.scrollTop = logBox.scrollHeight;
    }

    const controls = document.createElement('div');
    controls.style.display = 'grid';
    controls.style.gridTemplateColumns = '1fr 1fr';
    controls.style.gap = '8px';

    function createBtn(text, bg, onClick) {
        const b = document.createElement('button');
        b.innerText = text;
        b.style.cssText = `background: ${bg}; color: white; border: none; padding: 8px; border-radius: 6px; cursor: pointer; font-weight: 600; font-size: 12px; pointer-events: auto;`;
        b.onclick = onClick;
        return b;
    }

    const startBtn = createBtn(t('start'), '#4F46E5', startQueue);
    const loadBtn = createBtn(t('load'), '#374151', autoScrollScan);
    const pauseBtn = createBtn(t('pause'), '#F59E0B', togglePause);
    pauseBtn.disabled = true;
    pauseBtn.style.opacity = '0.5';
    const skipBtn = createBtn(t('skip'), '#6B7280', () => {
        if (!startBtn.disabled) return;
        run.skipRequested = true;
        log('Skipping current image...');
    });
    const stopBtn = createBtn(t('stop'), '#DC2626', () => {
        if (startBtn.disabled) {
            run.stopRequested = true;
            run.paused = false;
            log('Stopped by user.');
            statusText.innerText = t('stopped');
            finishRun(t('stopped'), false);
        }
    });
    const forceBtn = createBtn(t('force'), '#059669', () => {
        if (!startBtn.disabled) return;
        run.fastForward = true;
        log('Fast forwarding timer...');
    });
    const retryFailedBtn = createBtn(t('retry'), '#7C3AED', retryFailed);
    const selectBtn = createBtn(t('select'), '#2563EB', toggleSelectionMode);
    const downloadSelBtn = createBtn(t('downloadSel'), '#0EA5E9', downloadSelected);
    const openFolderBtn = createBtn(t('openFolder'), '#475569', () => {
        sendMessagePromise({ command: 'open_downloads_folder' });
    });
    // --- OUTPUT FORMAT (PNG = Gemini's file as-is; JPG = full-res re-encode via page-hook.js) ---
    let outputFormat = 'png';
    const formatBtn = createBtn(t('formatPng'), '#0F766E', () => {
        if (run.running) return;
        applyFormat(outputFormat === 'jpg' ? 'png' : 'jpg', true);
    });
    function applyFormat(fmt, persist) {
        outputFormat = fmt === 'jpg' ? 'jpg' : 'png';
        document.documentElement.setAttribute('data-gbd-format', outputFormat);
        formatBtn.innerText = t(outputFormat === 'jpg' ? 'formatJpg' : 'formatPng');
        if (persist) {
            try {
                chrome.storage.local.set({ geminiOutputFormat: outputFormat });
            } catch {}
            log(`Output format: ${outputFormat.toUpperCase()}.`);
        }
    }
    try {
        chrome.storage.local.get('geminiOutputFormat', (res) => {
            if (!chrome.runtime.lastError && res) applyFormat(res.geminiOutputFormat, false);
        });
    } catch {}
    let hookTrace = [];
    // Messages from page-hook.js. Only accepted while a run is waiting on a click, and
    // validated, since any script in the page's main world could post them.
    function onHookMessage(e) {
        const d = e.data;
        if (!d || d.source !== 'gbd-hook') return;
        // Diagnostics: remembered per click and reported if no JPG ends up arriving.
        const note = (why) => {
            hookTrace.push(`${d.type}:${why}`);
            if (hookTrace.length > 10) hookTrace.shift();
        };
        if (e.source !== window) return note('foreign-source');
        if (!run.running || !signals.active) return note(run.running ? 'between-clicks' : 'no-run');
        note('ok');
        const w = Number(d.width);
        const h = Number(d.height);
        if (d.type === 'image') {
            if (w > 0 && h > 0 && w < 20000 && h < 20000) signals.image = { width: w, height: h };
        } else if (d.type === 'jpg') {
            if (
                outputFormat === 'jpg' &&
                !signals.jpg &&
                typeof d.dataUrl === 'string' &&
                d.dataUrl.length < CONFIG.maxJpgDataUrl &&
                /^data:image\/jpeg;base64,/.test(d.dataUrl)
            ) {
                signals.jpg = { dataUrl: d.dataUrl, width: w, height: h };
            }
        } else if (d.type === 'savepicker') {
            signals.savePicker = true;
        }
    }
    window.addEventListener('message', onHookMessage);

    const resetBtn = createBtn(t('reset'), '#B91C1C', resetRun);
    const clearDedupeBtn = createBtn(t('clearDedupe'), '#92400E', () => {
        clearDownloadedKeys();
        clearFileMap();
        log('Dedupe history cleared.');
    });
    const retryLowResBtn = createBtn(t('retryLowRes'), '#C2410C', retryLowRes);

    [
        startBtn,
        loadBtn,
        pauseBtn,
        forceBtn,
        skipBtn,
        stopBtn,
        retryFailedBtn,
        retryLowResBtn,
        selectBtn,
        downloadSelBtn,
        openFolderBtn,
        formatBtn,
        resetBtn,
        clearDedupeBtn
    ].forEach((b) => controls.appendChild(b));
    panel.appendChild(controls);
    root.appendChild(panel);
    root.appendChild(mainBtn);
    document.body.appendChild(root);
    mainBtn.onclick = () => {
        mainBtn.style.display = 'none';
        panel.style.display = 'flex';
        checkUpdate(false); // cached for 12 h in the background
    };

    // --- HELPERS ---
    function sleep(ms) {
        return new Promise((r) => setTimeout(r, ms));
    }
    function isContextValid() {
        try {
            return !!(chrome && chrome.runtime && chrome.runtime.id);
        } catch {
            return false;
        }
    }
    function sendMessagePromise(msg) {
        return new Promise((resolve) => {
            if (!isContextValid()) {
                resolve(null);
                return;
            }
            try {
                chrome.runtime.sendMessage(msg, (resp) => {
                    if (chrome.runtime.lastError) resolve(null);
                    else resolve(resp);
                });
            } catch {
                resolve(null);
            }
        });
    }
    function updateBadge(text, color) {
        if (!isContextValid()) return;
        try {
            chrome.runtime.sendMessage({ command: 'update_badge', text: text, color: color || '#b31412' }, () => {
                if (chrome.runtime.lastError) {
                    /* receiver gone; nothing to do */
                }
            });
        } catch {}
    }

    function togglePause() {
        run.paused = !run.paused;
        pauseBtn.innerText = run.paused ? t('resume') : t('pause');
        pauseBtn.style.background = run.paused ? '#10B981' : '#F59E0B';
        log(run.paused ? 'Paused.' : 'Resuming...');
        refreshStats();
    }

    function formatTime(ms) {
        if (U && U.formatTime) return U.formatTime(ms);
        if (ms < 0) ms = 0;
        const s = Math.floor(ms / 1000);
        return `${Math.floor(s / 60)}m ${s % 60}s`;
    }
    function backoffDelay(retries) {
        return U && U.backoffDelay
            ? U.backoffDelay(retries, CONFIG.backoffBase, CONFIG.backoffCap)
            : Math.min(CONFIG.backoffCap, CONFIG.backoffBase * Math.pow(2, Math.max(0, retries - 1)));
    }

    // --- DOM ADAPTER ---
    function getStatusContainer(target) {
        return (
            target.closest(
                'single-image, generated-image, [data-image-attachment-index], .generated-image, [data-test-id="image-card"]'
            ) || target.parentElement
        );
    }
    function setStatus(target, status) {
        if (!target) return;
        target.setAttribute('data-ext-status', status);
        const container = getStatusContainer(target);
        if (!container) return;
        let span = container.querySelector('.gemini-dl-status');
        if (!span) {
            span = document.createElement('span');
            span.className = 'gemini-dl-status';
            span.style.cssText =
                'position:absolute; top:6px; left:6px; z-index:5; pointer-events:none; font-size:10px; font-weight:600; padding:2px 6px; border-radius:4px; color:#fff; display:inline-block;';
            container.appendChild(span);
            try {
                if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
            } catch {}
        }
        const colors = {
            pending: '#6B7280',
            downloading: '#F59E0B',
            done: '#10B981',
            skipped: '#9CA3AF',
            failed: '#EF4444',
            lowres: '#F97316'
        };
        span.style.background = colors[status] || '#6B7280';
        const statusLabel = t(status);
        span.innerText =
            statusLabel && statusLabel !== status ? statusLabel : status.charAt(0).toUpperCase() + status.slice(1);
    }
    function getRetries(btn) {
        return parseInt((btn && btn.getAttribute('data-ext-retries')) || '0', 10);
    }
    function incRetries(btn) {
        const n = getRetries(btn) + 1;
        if (btn) btn.setAttribute('data-ext-retries', String(n));
        return n;
    }

    function clickPointClear(target, x, y) {
        try {
            if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) return false;
            const hit = document.elementFromPoint(x, y);
            if (!hit) return false;
            if (hit === target || target.contains(hit)) return true;
            if (hit.closest && hit.closest('#gemini-ext-root')) return false;
            return false;
        } catch {
            return true;
        }
    }

    function isButtonReady(btn) {
        if (!btn) return false;
        if (btn.disabled) return false;
        if (btn.getAttribute('aria-disabled') === 'true') return false;
        const cls = (
            (btn.className || '') +
            ' ' +
            ((btn.parentElement && btn.parentElement.className) || '')
        ).toLowerCase();
        if (cls.includes('disabled')) return false;
        const rect = btn.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
    }

    function getButtons(opts) {
        const includeDialog = !!(opts && opts.includeDialog);
        const searchRoot = (opts && opts.root) || document;
        if (!includeDialog && !opts && !buttonsDirty && cachedButtons) return cachedButtons;
        const preferred = Array.from(
            // Exact id only: "download-dropdown-button" / "download-spinner" (split-button
            // variant) must never be clicked as if they were the save button.
            searchRoot.querySelectorAll('[data-test-id="download-generated-image-button"]')
        )
            .map((w) => (w.tagName === 'BUTTON' ? w : w.querySelector('button') || w))
            .filter((b) => {
                if (!b || b.closest('#gemini-ext-root')) return false;
                if (!includeDialog && b.closest('mat-dialog-container, dialog, [role="dialog"]')) return false;
                const r = b.getBoundingClientRect ? b.getBoundingClientRect() : null;
                return r && r.width > 0 && r.height > 0;
            });
        const result = preferred.length
            ? preferred
            : (function () {
                  const allElements = Array.from(searchRoot.querySelectorAll('button, a, [role="button"]'));
                  return allElements.filter((el) => {
                      if (el.closest('#gemini-ext-root')) return false;
                      if (!includeDialog && el.closest('mat-dialog-container, dialog, [role="dialog"]')) return false;
                      const aria = el.getAttribute('aria-label') || '';
                      const title = el.getAttribute('title') || '';
                      const tooltip = el.getAttribute('data-tooltip') || '';
                      const text = el.innerText || el.textContent || '';
                      const isDownload =
                          U && U.isDownloadLabel
                              ? U.isDownloadLabel({ aria: aria, title: title, tooltip: tooltip, text: text })
                              : /download/i.test(aria + title + tooltip + text);
                      if (!isDownload) return false;
                      const rect = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
                      return rect && rect.width > 0 && rect.height > 0;
                  });
              })();
        const unique = Array.from(new Set(result));
        unique.forEach((b, i) => {
            if (!b.getAttribute('data-ext-idx')) b.setAttribute('data-ext-idx', String(i));
        });
        if (!includeDialog && !opts) {
            cachedButtons = unique;
            buttonsDirty = false;
        }
        return unique;
    }

    // --- GALLERY (My Stuff) ---
    function isGalleryPage() {
        return (
            location.pathname.startsWith('/images') ||
            location.pathname.startsWith('/library') ||
            !!document.querySelector('[data-test-id="images-page-container"]')
        );
    }
    function getGalleryCards() {
        let cards = Array.from(document.querySelectorAll('[data-test-id="image-card"][role="button"]'));
        if (!cards.length) cards = Array.from(document.querySelectorAll('.image-card[data-test-id="image-card"]'));
        if (!cards.length) cards = Array.from(document.querySelectorAll('[data-test-id="image-card"]'));
        if (!cards.length) cards = Array.from(document.querySelectorAll('button[aria-label^="Preview or open"]'));
        // keep innermost candidates only (host + inner share the test-id)
        let innermost = cards.filter((c) => !cards.some((o) => o !== c && c.contains(o)));
        // /images now shows Google's own sample ideas (gstatic.com) in the same card
        // element; they are not the user's images and must never be "downloaded".
        innermost = innermost.filter((c) => {
            const img = c.querySelector('img');
            const src = (img && (img.getAttribute('src') || img.src)) || '';
            return !/^https:\/\/[^/]*gstatic\.com\//i.test(src);
        });
        const visible = innermost.filter((c) => {
            const r = c.getBoundingClientRect();
            return r.width > 0 && r.height > 0;
        });
        visible.forEach((c, i) => {
            if (!c.getAttribute('data-ext-idx')) c.setAttribute('data-ext-idx', String(i));
        });
        return visible;
    }
    function getTargets() {
        return galleryMode ? getGalleryCards() : getButtons();
    }

    // --- PER-IMAGE STATE ---
    function isTerminal(target) {
        if (!target) return true;
        const state = {
            done: target.getAttribute('data-ext-done') === 'true',
            skipped: target.getAttribute('data-ext-skipped') === 'true',
            failed: target.getAttribute('data-ext-failed') === 'true'
        };
        return U && U.isTerminalState ? U.isTerminalState(state) : state.done || state.skipped || state.failed;
    }
    function markTerminal(target, state) {
        if (!target) return;
        try {
            const key = target.getAttribute('data-ext-key') || imageKey(target);
            run.outcomes.set(key, state);
        } catch {}
        target.removeAttribute('data-ext-skipped');
        target.removeAttribute('data-ext-failed');
        if (state === 'done') target.setAttribute('data-ext-done', 'true');
        else if (state === 'skipped') target.setAttribute('data-ext-skipped', 'true');
        else if (state === 'failed') target.setAttribute('data-ext-failed', 'true');
        const border = { done: '#34a853', skipped: '#6B7280', failed: '#EF4444' }[state] || '#ea4335';
        target.style.border = `2px solid ${border}`;
        target.style.backgroundColor =
            { done: 'rgba(52, 168, 83, 0.1)', skipped: 'rgba(107, 114, 128, 0.1)', failed: 'rgba(239, 68, 68, 0.1)' }[
                state
            ] || '';
        setStatus(target, state);
    }

    // --- SELECTION MODE ---
    function isSelected(target) {
        if (!target) return false;
        if (target.getAttribute('data-ext-selected') === 'true') return true;
        const c = getStatusContainer(target);
        return !!(c && c.getAttribute('data-ext-selected') === 'true');
    }
    function toggleSelectionMode() {
        if (run.running) return;
        selectionMode = !selectionMode;
        selectBtn.innerText = selectionMode ? t('selecting') : t('select');
        selectBtn.style.background = selectionMode ? '#1D4ED8' : '#2563EB';
        log(selectionMode ? 'Selection mode on. Click images to select.' : 'Selection mode off.');
        if (!selectionMode) {
            getTargets().forEach((target) => {
                target.setAttribute('data-ext-selected', 'false');
                const c = getStatusContainer(target);
                if (c) {
                    c.setAttribute('data-ext-selected', 'false');
                    c.style.outline = '';
                }
            });
        }
    }
    function handleSelectionClick(e) {
        // During a run, every click inside an image is our own download click.
        if (!selectionMode || run.running) return;
        const targets = getTargets();
        for (const target of targets) {
            const c = getStatusContainer(target);
            if (c && c.contains(e.target)) {
                e.preventDefault();
                e.stopPropagation();
                const now = !isSelected(target);
                target.setAttribute('data-ext-selected', now ? 'true' : 'false');
                c.setAttribute('data-ext-selected', now ? 'true' : 'false');
                c.style.outline = now ? '3px solid #3B82F6' : '';
                return;
            }
        }
    }
    document.addEventListener('click', handleSelectionClick, true);

    function refreshStats(countsOverride) {
        const counts = countsOverride || outcomeCounts();
        const total = countsOverride
            ? counts.total
            : run.selectedOnly
              ? totalFound
              : Math.max(totalFound, counts.total);
        const done = counts.done;
        const skipped = counts.skipped;
        const failed = counts.failed;
        const left = Math.max(0, total - done - skipped - failed);
        const processed = done + skipped + failed;
        const elapsedSec = run.startedAt ? (Date.now() - run.startedAt) / 1000 : 0;
        const rate = elapsedSec > 0 ? (processed / elapsedSec) * 60 : 0;
        const etaMs = rate > 0 ? (left / rate) * 60 * 1000 : 0;
        const set = (id, val) => {
            const el = document.getElementById(id);
            if (el) el.innerText = val;
        };
        set('stat-done', done);
        set('stat-skipped', skipped);
        set('stat-failed', failed);
        set('stat-left', left);
        set('stat-rate', rate > 0 ? `${rate.toFixed(1)}/m` : '-');
        set('stat-eta', etaMs > 0 ? formatTime(etaMs) : '-');
        if (run.paused) updateBadge('II', '#F59E0B');
        else if (left > 0) updateBadge(String(left), '#b31412');
        else updateBadge('', '#b31412');
    }

    // --- LOW-RES DETECTION ---
    function imageForTarget(target) {
        try {
            const c =
                target.closest(
                    'single-image, generated-image, [data-image-attachment-index], .generated-image, [data-test-id="image-card"]'
                ) || target.parentElement;
            return c ? c.querySelector('img') : null;
        } catch {
            return null;
        }
    }
    function isLowRes(target) {
        const img = imageForTarget(target);
        if (!img) return false;
        const w = img.naturalWidth || 0;
        return w > 0 && w < CONFIG.lowResMinWidth;
    }
    async function waitForHighRes(target) {
        if (!isLowRes(target)) return true;
        setStatus(target, 'lowres');
        log('Low-res detected; waiting for full-size...');
        const start = Date.now();
        while (Date.now() - start < CONFIG.lowResWaitMs) {
            await sleep(CONFIG.pollMs);
            if (!isLowRes(target)) return true;
        }
        log('Low-res persisted; proceeding anyway.');
        return false;
    }

    // --- REAL DEDUPE (chrome.downloads) ---
    // Chrome's "file exists" record is stale for files deleted outside Chrome until it
    // re-checks (seconds). Ask once per run, only if some image here has a recorded file.
    async function primeFileCheck(targets, myRun) {
        const any = targets.some((x) => fileMap[x.getAttribute('data-ext-key') || imageKey(x)]);
        if (!any) return;
        statusText.innerText = 'Checking which images are still on disk...';
        const r = await sendMessagePromise({ command: 'prime_file_check' });
        if (runActive(myRun) && r && r.waitedMs != null) log(`Checked files on disk (${Math.round(r.waitedMs / 100) / 10}s).`);
    }

    // Gemini's on-page image is a blob: URL that never matches the saved download, so
    // dedupe by the Gemini filename we recorded for this image, and check the disk.
    async function isAlreadyDownloaded(target) {
        try {
            const key = target.getAttribute('data-ext-key') || imageKey(target);
            const name = fileMap[key];
            if (!name) return false;
            const resp = await sendMessagePromise({ command: 'check_file', name: name });
            return !!(resp && resp.found);
        } catch {
            return false;
        }
    }

    // --- TOAST / NOTIFICATION ---
    function showToast(msg) {
        try {
            const el = document.createElement('div');
            el.innerText = msg;
            el.style.cssText =
                'position:fixed; bottom:24px; left:50%; transform:translateX(-50%); background:#111827; color:#fff; padding:10px 16px; border-radius:8px; z-index:1000000; font-size:13px; box-shadow:0 6px 18px rgba(0,0,0,.4); border:1px solid #374151;';
            document.body.appendChild(el);
            setTimeout(() => {
                try {
                    el.remove();
                } catch {}
            }, 6000);
        } catch {}
    }

    function getChatScroller() {
        return (
            document.querySelector('infinite-scroller.chat-history, [data-test-id="chat-history-container"]') ||
            document.querySelector('.chat-history-scroll-container infinite-scroller') ||
            document.querySelector('infinite-scroller') ||
            document.scrollingElement ||
            document.documentElement ||
            window
        );
    }

    // --- SCAN ---
    async function autoScrollScan() {
        if (run.running) return;
        log('Scrolling to top...');
        startBtn.disabled = true;
        loadBtn.disabled = true;
        loadBtn.innerText = 'Scanning...';
        try {
            const scroller = getChatScroller();
            const isWindow =
                scroller === window || scroller === document.documentElement || scroller === document.scrollingElement;
            if (isWindow) window.scrollTo(0, 0);
            else scroller.scrollTop = 0;
            await sleep(CONFIG.settleMs);
            log('Scrolling down...');
            let totalHeight = isWindow ? document.body.scrollHeight : scroller.scrollHeight;
            let currentScroll = 0;
            const clientHeight = isWindow ? window.innerHeight : scroller.clientHeight;
            const step = Math.max(100, Math.floor((clientHeight || 500) * CONFIG.scrollStepFactor));
            let iterations = 0;
            const maxIterations = 2000;
            while (currentScroll < totalHeight && iterations < maxIterations) {
                if (run.stopRequested || !isContextValid()) {
                    log('Scan stopped.');
                    break;
                }
                if (isWindow) window.scrollTo(0, currentScroll);
                else scroller.scrollTop = currentScroll;
                await sleep(CONFIG.scrollDelayMs);
                currentScroll += step;
                totalHeight = isWindow ? document.body.scrollHeight : scroller.scrollHeight;
                iterations++;
            }
            if (isWindow) window.scrollTo(0, document.body.scrollHeight);
            else scroller.scrollTop = scroller.scrollHeight;
            await sleep(CONFIG.settleMs);

            const btns = getButtons();
            const cards = isGalleryPage() ? getGalleryCards() : [];
            galleryMode = btns.length === 0 && cards.length > 0;
            const targets = galleryMode ? cards : btns;
            totalFound = targets.length;
            targets.forEach((x) => {
                x.style.border = '2px solid #ea4335';
                setStatus(x, 'pending');
            });

            log(`Scan done. Found ${totalFound} ${galleryMode ? 'gallery card(s)' : 'item(s)'}.`);
            statusText.innerText = galleryMode
                ? `Ready. Found ${totalFound} gallery cards.`
                : `Ready. Found ${totalFound} items.`;
            refreshStats();
        } catch (e) {
            log('Scan error: ' + (e && e.message ? e.message : e));
        } finally {
            startBtn.disabled = false;
            loadBtn.disabled = false;
            loadBtn.innerText = t('load');
        }
    }

    // --- LIFECYCLE ---
    function finishRun(message, doneFlag, countsOverride) {
        bumpRunId();
        run.running = false;
        run.paused = false;
        run.skipRequested = false;
        run.fastForward = false;
        run.stopRequested = false;
        run.lowresPass = false;
        stopButtonObserver();
        // Never leave the panel hidden (it is hidden around each click).
        root.style.visibility = '';
        signals.active = false;
        setHookActive(false);
        if (run.activeTarget) {
            try {
                if (run.activeTarget.getAttribute('data-ext-status') === 'downloading') {
                    setStatus(run.activeTarget, 'pending');
                    run.activeTarget.style.border = '2px solid #ea4335';
                    run.activeTarget.style.backgroundColor = '';
                }
            } catch {}
            run.activeTarget = null;
        }
        if (galleryMode) {
            try {
                const openModal = document.querySelector(
                    '[role="dialog"], [aria-modal="true"], .modal-dialog, dialog[open], .test-modal, mat-dialog-container'
                );
                if (openModal) dismissGalleryModal();
            } catch {}
        }
        try {
            if (isContextValid()) chrome.runtime.sendMessage({ command: 'detach' });
        } catch {}
        if (doneFlag) clearRunStatus();
        if (message) statusText.innerText = message;
        startBtn.disabled = false;
        startBtn.style.opacity = '1';
        startBtn.innerText = t('start');
        loadBtn.disabled = false;
        pauseBtn.disabled = true;
        pauseBtn.style.opacity = '0.5';
        pauseBtn.innerText = t('pause');
        pauseBtn.style.background = '#F59E0B';
        retryFailedBtn.disabled = false;
        refreshStats(countsOverride);
        run.selectedOnly = false;
        if (doneFlag) {
            updateBadge('OK', '#10B981');
            showToast(t('complete'));
        }
    }

    function currentPrefix() {
        const raw = (document.title || 'Gemini').replace(/ - Google Gemini.*/i, '').trim();
        const safe =
            U && U.sanitizePrefix
                ? U.sanitizePrefix(raw, 'Gemini', 50).replace(/[. _]+$/, '') || 'Gemini'
                : raw
                      .replace(/[\x00-\x1F\x7F\\/:*?"<>|]+/g, '_')
                      .replace(/[. ]+$/, '')
                      .slice(0, 50) || 'Gemini';
        const d = new Date();
        const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
        return `${safe}_${stamp}`;
    }

    async function startQueue() {
        if (run.running) return;
        run.running = true;
        const myRun = bumpRunId();
        run.outcomes.clear();
        run.targetKeys.clear();
        run.lowres.clear();
        run.lowresPasses = 0;
        run.lowresPass = false;
        run.paused = false;
        run.skipRequested = false;
        run.fastForward = false;
        run.stopRequested = false;
        run.startedAt = Date.now();
        // Selection marks stay, but selection mode must not swallow our download clicks.
        if (selectionMode) {
            selectionMode = false;
            selectBtn.innerText = t('select');
            selectBtn.style.background = '#2563EB';
        }
        setHookActive(true);
        startBtn.innerText = t('start');
        startBtn.disabled = true;
        startBtn.style.opacity = '0.5';
        pauseBtn.disabled = false;
        pauseBtn.style.opacity = '1';
        loadBtn.disabled = true;
        retryFailedBtn.disabled = true;

        try {
            await loadDownloadedKeys();
            await loadFileMap();
            if (!runActive(myRun)) return;
            const prefixResp = await sendMessagePromise({ command: 'set_download_prefix', prefix: currentPrefix(), format: outputFormat });
            if (!runActive(myRun)) return;
            if (prefixResp && prefixResp.status === 'busy') {
                log('Another Gemini run is already organizing downloads.');
                finishRun('Another run is active. Finish it first.', false);
                return;
            }

            const btns = getButtons();
            const cards = isGalleryPage() ? getGalleryCards() : [];
            galleryMode = btns.length === 0 && cards.length > 0;
            const targets = run.selectedOnly ? getTargets().filter(isSelected) : getTargets();
            totalFound = targets.length;
            if (totalFound === 0) {
                log(run.selectedOnly ? t('noSelection') : t('noImagesTryLoad'));
                finishRun(run.selectedOnly ? t('noSelection') : t('noImages'), false);
                return;
            }

            targets.forEach((x) => {
                x.style.border = '2px solid #ea4335';
                setStatus(x, 'pending');
            });

            await loadRunStatus();
            if (!runActive(myRun)) return;
            let resumed = 0;
            for (const x of targets) {
                x.removeAttribute('data-ext-skipped');
                x.removeAttribute('data-ext-failed');
                const k = imageKey(x);
                x.setAttribute('data-ext-key', k);
                run.targetKeys.add(k);
                if (runStatus[k] === 'done' || downloadedKeys.has(k)) {
                    markTerminal(x, 'done');
                    resumed++;
                } else if (runStatus[k] === 'lowres') {
                    // Saved at low-res last time: try again, replacing that file.
                    run.lowres.set(k, { fileId: null });
                    setStatus(x, 'lowres');
                } else if (runStatus[k] === 'failed') {
                    setStatus(x, 'failed');
                } else if (runStatus[k] === 'skipped') {
                    setStatus(x, 'skipped');
                }
            }
            if (resumed) log(`Resumed: ${resumed} already done.`);
            await primeFileCheck(targets, myRun);
            if (!runActive(myRun)) return;

            log(`Detected ${totalFound} ${galleryMode ? 'gallery cards' : 'images'}. Starting...`);
            statusText.innerText = `Detected ${totalFound}. Starting...`;
            refreshStats();
            startButtonObserver();
            if (galleryMode) processGalleryQueue();
            else processQueue();
        } catch (e) {
            if (!runActive(myRun)) return;
            log('Start error: ' + (e && e.message ? e.message : String(e)));
            finishRun('Error — stopped. Click Start to resume.', false);
            updateBadge('!', '#EF4444');
        }
    }

    async function interruptibleSleep(ms, myRun) {
        const step = 200;
        let elapsed = 0;
        while (elapsed < ms) {
            if (!runActive(myRun) || run.stopRequested || run.skipRequested || run.fastForward) {
                break;
            }
            await sleep(Math.min(step, ms - elapsed));
            elapsed += step;
        }
    }

    async function waitForModalDismissed(timeoutMs = 3000) {
        const start = Date.now();
        while (Date.now() - start < timeoutMs) {
            const modal = document.querySelector(
                '[role="dialog"], [aria-modal="true"], .modal-dialog, dialog[open], mat-dialog-container'
            );
            if (!modal) return true;
            await sleep(100);
        }
        return false;
    }

    // --- CLICK + CONFIRM (shared by chat and gallery queues) ---
    let waitSeq = 0;
    function previewWidth(target) {
        const img = imageForTarget(target);
        return (img && img.naturalWidth) || 0;
    }
    function baseName(p) {
        return String(p || '')
            .split(/[\\/]/)
            .pop();
    }
    // Gemini allows one full-size download at a time and, while it runs, disables every
    // download button - including the one being downloaded (verified live). Include
    // dialogs, where the gallery's button lives.
    function geminiBusy() {
        try {
            return getButtons({ includeDialog: true }).some(
                (b) => b.disabled || b.getAttribute('aria-disabled') === 'true'
            );
        } catch {
            return false;
        }
    }
    async function waitForDownloadOrSignal(clickAt, myRun) {
        const waitId = 'w' + ++waitSeq + '-' + clickAt;
        let settled = false;
        const download = sendMessagePromise({
            command: 'wait_for_download',
            since: clickAt,
            timeout: CONFIG.downloadStartWaitMs,
            waitId: waitId
        }).then((r) => ({ download: r }));
        let okSeenAt = 0;
        const watcher = (async () => {
            while (!settled) {
                // Gemini says "Image downloaded" but Chrome recorded nothing: Chrome's
                // "download multiple files" prompt is holding it. Every later image would
                // fail the same way, so stop and tell the user.
                if (signals.snack === 'ok' && !okSeenAt) okSeenAt = Date.now();
                if (okSeenAt && Date.now() - okSeenAt > CONFIG.chromeBlockedMs) return { chromeBlocked: true };
                await sleep(250);
                if (settled) return null;
                if (!runActive(myRun)) return { aborted: true };
                if (run.stopRequested) return { aborted: true };
                if (run.skipRequested) return { skipped: true };
                if (signals.savePicker) return { savePicker: true };
                if (signals.snack === 'failed') return { geminiFailed: true };
            }
            return null;
        })();
        const r = await Promise.race([download, watcher]);
        settled = true;
        if (!r || !r.download) sendMessagePromise({ command: 'cancel_wait', waitId: waitId });
        return r || { aborted: true };
    }
    // The 45 s wait ran out. If Gemini is still busy with this image, the download is just
    // slow: wait for it rather than re-clicking (which would duplicate it, or credit it to
    // the next image).
    async function secondChance(target, clickAt, myRun) {
        const start = Date.now();
        while (geminiBusy() && Date.now() - start < CONFIG.busyWaitMs) {
            if (!runActive(myRun) || signals.snack === 'failed' || run.skipRequested || run.stopRequested) return null;
            statusText.innerText = 'Gemini is still preparing the image...';
            await sleep(500);
        }
        if (!runActive(myRun)) return null;
        const r = await sendMessagePromise({
            command: 'wait_for_download',
            since: clickAt,
            timeout: 3000,
            waitId: 'w' + ++waitSeq + '-late'
        });
        return r && r.found ? r.download || {} : null;
    }

    // A hidden (background) tab isn't rendered: simulated clicks never reach Gemini's
    // button and timers are throttled. Wait, event-driven, until the tab is visible.
    function waitVisible(myRun) {
        if (!document.hidden) return Promise.resolve(true);
        log(t('tabHidden'));
        statusText.innerText = t('tabHidden');
        updateBadge('II', '#F59E0B');
        return new Promise((resolve) => {
            const check = () => {
                if (!runActive(myRun) || run.stopRequested) {
                    cleanup();
                    resolve(false);
                } else if (!document.hidden) {
                    cleanup();
                    log('Tab visible again; resuming.');
                    resolve(true);
                }
            };
            const iv = setInterval(check, 1000);
            const cleanup = () => {
                clearInterval(iv);
                document.removeEventListener('visibilitychange', check);
            };
            document.addEventListener('visibilitychange', check);
        });
    }

    // Clicks clickEl (target's download button) and reports what happened:
    // done | lowres | geminiFailed | nodl | clickError | savepicker | aborted
    async function clickAndConfirm(target, clickEl, label, myRun, rescroll, key) {
        if (!(await waitVisible(myRun)) || !runActive(myRun)) return { status: 'aborted' };
        if (rescroll) {
            clickEl.scrollIntoView({ behavior: 'instant', block: 'center' });
            await sleep(CONFIG.scrollSettleMs);
            if (!runActive(myRun)) return { status: 'aborted' };
        }
        const prevVisibility = root.style.visibility;
        let overwriteName = '';
        // Our fixed panel (bottom-right) can cover Gemini's right-aligned download button.
        root.style.visibility = 'hidden';
        try {
            let rect = clickEl.getBoundingClientRect();
            let x = rect.left + rect.width / 2;
            let y = rect.top + rect.height / 2;
            // Gemini's scroller can shift content after scrollIntoView; re-scroll until clickable.
            for (let i = 0; rescroll && i < 5 && !clickPointClear(clickEl, x, y); i++) {
                clickEl.scrollIntoView({ behavior: 'instant', block: 'center' });
                await sleep(CONFIG.scrollSettleMs);
                if (!runActive(myRun)) return { status: 'aborted' };
                rect = clickEl.getBoundingClientRect();
                x = rect.left + rect.width / 2;
                y = rect.top + rect.height / 2;
            }
            // Re-assert the chat folder every click: dismissing Chrome's debugging banner
            // detaches the debugger, which clears it in the background.
            await sendMessagePromise({ command: 'set_download_prefix', prefix: currentPrefix() });
            // Retrying a low-res image: replace exactly the file saved last time.
            const lowEntry = key ? run.lowres.get(key) : null;
            if (lowEntry && lowEntry.fileId != null) {
                const ar = await sendMessagePromise({ command: 'expect_overwrite', replaceId: lowEntry.fileId });
                overwriteName = ar && ar.armed ? ar.name : '';
                if (!runActive(myRun)) return { status: 'aborted' };
            }
            resetSignals();
            const clickAt = Date.now();
            let response;
            if (!clickPointClear(clickEl, x, y)) {
                log(`${label}: button covered; using DOM click.`);
                try {
                    clickEl.click();
                } catch {}
                response = { status: 'success' };
            } else {
                response = await sendMessagePromise({ command: 'simulate_click', x: x, y: y });
            }
            root.style.visibility = prevVisibility;
            if (!runActive(myRun)) return { status: 'aborted' };
            if (!response || response.status !== 'success') {
                return { status: 'clickError', msg: response ? response.msg : 'Unknown' };
            }

            const r = await waitForDownloadOrSignal(clickAt, myRun);
            if (r.aborted || !runActive(myRun)) return { status: 'aborted' };
            if (r.skipped) return { status: 'skipped' };
            if (r.chromeBlocked) return { status: 'chromeBlocked' };
            if (r.savePicker) return { status: 'savepicker' };
            if (r.geminiFailed) return { status: 'geminiFailed' };
            // "found" is authoritative even if the record is missing (then no PNG removal).
            let download = r.download && r.download.found ? r.download.download || {} : null;
            if (!download) {
                download = await secondChance(target, clickAt, myRun);
                if (!runActive(myRun) || run.stopRequested) return { status: 'aborted' };
                if (run.skipRequested) return { status: 'skipped' };
                if (signals.snack === 'failed') return { status: 'geminiFailed' };
                if (!download) return { status: 'nodl' };
                log(`${label}: download arrived late; counted.`);
            }

            // Gemini's result pop-up follows the download by ~0.5 s.
            const t0 = Date.now();
            while (!signals.snack && Date.now() - t0 < CONFIG.signalWaitMs) {
                await sleep(150);
                if (!runActive(myRun)) return { status: 'aborted' };
            }
            // Without Gemini's verdict, the size report is the only evidence: give it a moment.
            const t2 = Date.now();
            while (signals.snack !== 'ok' && !signals.image && Date.now() - t2 < 1500) {
                await sleep(150);
                if (!runActive(myRun)) return { status: 'aborted' };
            }
            const preview = previewWidth(target);
            const size = signals.image;
            const sizeLow = !!(size && preview > 0 && size.width < preview * CONFIG.lowResRatio);
            // Gemini's own "Image downloaded" is authoritative; the size check only decides
            // when no verdict was seen (e.g. Gemini reworded its messages).
            const low = signals.snack === 'lowres' || (signals.snack !== 'ok' && sizeLow);
            const lowReason = signals.snack === 'lowres' ? "Gemini's low-res message" : sizeLow ? 'size check' : '';

            let savedName = baseName(download.filename);
            let fileId = download.id;
            if (outputFormat === 'jpg') {
                const t1 = Date.now();
                // If the hook already reported this image, it is mid-conversion (the first
                // large image in a fresh tab took > 6 s): wait longer before giving up.
                const jpgWait = () => (signals.image ? CONFIG.jpgConvertWaitMs : CONFIG.jpgWaitMs);
                while (!signals.jpg && Date.now() - t1 < jpgWait()) {
                    await sleep(150);
                    if (!runActive(myRun)) return { status: 'aborted' };
                }
                if (signals.jpg) {
                    const sr = await sendMessagePromise({
                        command: 'save_jpg',
                        dataUrl: signals.jpg.dataUrl,
                        replaceId: download.id,
                        pngName: download.filename,
                        overwriteName: overwriteName
                    });
                    if (sr && sr.status === 'success') {
                        savedName = sr.filename;
                        fileId = sr.id;
                        log(`${label}: saved JPG ${signals.jpg.width}x${signals.jpg.height}.`);
                        if (sr.ambiguous) {
                            log(`${label}: another Gemini download arrived at the same time; PNG kept to be safe.`);
                        }
                    } else {
                        log(`${label}: JPG save failed; PNG kept. ${(sr && sr.msg) || ''}`);
                    }
                } else {
                    const trace = hookTrace.length ? hookTrace.join(', ') : 'none';
                    log(
                        `${label}: no JPG copy arrived; PNG kept. (hook: ${trace}; hook active=${document.documentElement.getAttribute('data-gbd-active')}, format=${document.documentElement.getAttribute('data-gbd-format')})`
                    );
                }
                signals.jpg = null;
            }
            return {
                status: low ? 'lowres' : 'done',
                download: download,
                savedName: savedName,
                fileId: fileId,
                replacedLowRes: !!overwriteName,
                width: size ? size.width : 0,
                lowReason: lowReason
            };
        } finally {
            root.style.visibility = prevVisibility;
            signals.active = false;
            // Never leave an overwrite armed: if this click produced no file, the next
            // image's file would otherwise replace this image's low-res copy.
            if (overwriteName) sendMessagePromise({ command: 'expect_overwrite' });
        }
    }

    // Records a clickAndConfirm result on the target. Returns 'abort' if the run ended.
    async function applyClickOutcome(target, key, label, res, myRun) {
        run.activeTarget = null;
        if (res.status === 'skipped') {
            run.skipRequested = false;
            log(`${label}: skipped.`);
            markTerminal(target, 'skipped');
            saveRunStatus(key, 'skipped');
            return runActive(myRun) ? 'ok' : 'abort';
        }
        if (res.status === 'done' || res.status === 'lowres') {
            markTerminal(target, 'done');
            if (res.status === 'lowres') {
                setStatus(target, 'lowres');
                run.lowres.set(key, { fileId: res.fileId });
                saveRunStatus(key, 'lowres');
                log(`${label}: saved at low-res (${res.width || '?'}px, ${res.lowReason}); will retry later.`);
            } else {
                const wasLow = run.lowres.delete(key);
                log(
                    wasLow
                        ? res.replacedLowRes
                            ? `${label}: full-res saved over the low-res copy.`
                            : `${label}: full-res saved (low-res copy kept alongside).`
                        : `${label}: downloaded.`
                );
                saveRunStatus(key, 'done');
                downloadedKeys.add(key);
                persistDownloadedKeys();
                rememberFile(key, res.savedName);
            }
            refreshStats();
            await sleep(CONFIG.postClickMs);
            return runActive(myRun) ? 'ok' : 'abort';
        }
        const retries = incRetries(target);
        const why =
            res.status === 'geminiFailed'
                ? "Gemini couldn't download the image"
                : res.status === 'clickError'
                  ? 'debugger error: ' + (res.msg || 'Unknown')
                  : 'click sent but no download started';
        log(`${label}: ${why} (retry ${retries}).`);
        if (retries >= CONFIG.maxRetries) {
            log(`Failed ${label} after ${retries} attempts.`);
            markTerminal(target, 'failed');
            saveRunStatus(key, 'failed');
            updateBadge('!', '#EF4444');
            await sleep(1000);
            return runActive(myRun) ? 'ok' : 'abort';
        }
        setStatus(target, 'pending');
        statusText.innerText = 'Retrying...';
        await interruptibleSleep(
            res.status === 'geminiFailed' ? CONFIG.geminiFailRetryMs : backoffDelay(retries),
            myRun
        );
        return runActive(myRun) ? 'ok' : 'abort';
    }

    // --- NORMAL QUEUE ---
    async function processQueue() {
        const myRun = run.id;
        try {
            while (true) {
                if (!runActive(myRun)) return;
                if (!isContextValid()) {
                    finishRun('Extension reloaded — stopped. Refresh to resume.', false);
                    return;
                }
                if (run.stopRequested) {
                    finishRun('Stopped.', false);
                    return;
                }
                while (run.paused) {
                    statusText.innerText = 'Paused.';
                    await sleep(1000);
                    if (!runActive(myRun)) return;
                    if (run.stopRequested) {
                        finishRun('Stopped.', false);
                        return;
                    }
                    if (run.skipRequested) break;
                }

                const wasDirty = buttonsDirty;
                const currentButtons = getButtons();
                if (wasDirty && !run.selectedOnly && currentButtons.length > totalFound)
                    totalFound = currentButtons.length;

                const scoped = run.selectedOnly
                    ? currentButtons.filter((btn) =>
                          run.targetKeys.has(btn.getAttribute('data-ext-key') || imageKey(btn))
                      )
                    : currentButtons;
                const nextTarget = scoped.find((btn) => {
                    const key = btn.getAttribute('data-ext-key') || imageKey(btn);
                    return !run.outcomes.has(key) && !isTerminal(btn);
                });
                if (!nextTarget) {
                    finishWithOutcome();
                    return;
                }

                const nextKey = nextTarget.getAttribute('data-ext-key') || imageKey(nextTarget);
                nextTarget.setAttribute('data-ext-key', nextKey);
                const itemNum = run.outcomes.size + 1;
                refreshStats();

                nextTarget.scrollIntoView({ behavior: 'instant', block: 'center' });
                await sleep(CONFIG.scrollSettleMs);
                if (!runActive(myRun)) return;
                nextTarget.style.border = '3px solid #fbbc04';
                setStatus(nextTarget, 'downloading');

                const waitStart = Date.now();
                let ready = isButtonReady(nextTarget);
                let skippedNow = false;

                while (!ready && Date.now() - waitStart < CONFIG.maxWaitMs) {
                    if (!runActive(myRun)) return;
                    while (run.paused) {
                        await sleep(1000);
                        if (!runActive(myRun)) return;
                        if (run.stopRequested) {
                            finishRun('Stopped.', false);
                            return;
                        }
                        if (run.skipRequested) break;
                    }
                    if (run.stopRequested) {
                        finishRun('Stopped.', false);
                        return;
                    }
                    if (run.skipRequested) {
                        run.skipRequested = false;
                        skippedNow = true;
                        break;
                    }
                    if (run.fastForward) {
                        run.fastForward = false;
                        ready = true;
                        break;
                    }

                    const elapsedMs = Date.now() - waitStart;
                    const leftMs = Math.max(0, CONFIG.maxWaitMs - elapsedMs);
                    statusText.innerText = `Img ${itemNum}: Waiting for high-res... ${Math.ceil(leftMs / 1000)}s`;
                    await sleep(CONFIG.pollMs);
                    if (!runActive(myRun)) return;
                    ready = isButtonReady(nextTarget);
                }

                if (run.skipRequested) {
                    run.skipRequested = false;
                    skippedNow = true;
                }
                if (run.stopRequested) {
                    finishRun('Stopped.', false);
                    return;
                }

                const key = nextKey;

                if (skippedNow) {
                    log(`Skipped Image ${itemNum}.`);
                    markTerminal(nextTarget, 'skipped');
                    saveRunStatus(key, 'skipped');
                    await sleep(0);
                    continue;
                }

                if (!ready) {
                    const retries = incRetries(nextTarget);
                    log(`Img ${itemNum}: not ready (retry ${retries}).`);
                    if (retries >= CONFIG.maxRetries) {
                        log(`Skipped Image ${itemNum} after ${retries} timeouts.`);
                        markTerminal(nextTarget, 'skipped');
                        saveRunStatus(key, 'skipped');
                        await sleep(1000);
                        continue;
                    }
                    statusText.innerText = 'Not ready. Retrying...';
                    await sleep(backoffDelay(retries));
                    continue;
                }

                await waitForHighRes(nextTarget);
                if (!runActive(myRun)) return;
                run.activeTarget = nextTarget;
                setStatus(nextTarget, 'downloading');

                if (await isAlreadyDownloaded(nextTarget)) {
                    if (!runActive(myRun)) return;
                    log(`Img ${itemNum}: already in Downloads, skipping.`);
                    markTerminal(nextTarget, 'done');
                    saveRunStatus(key, 'done');
                    run.activeTarget = null;
                    await sleep(0);
                    continue;
                }
                if (!runActive(myRun)) return;

                log(`Img ${itemNum}: Clicking via Debugger...`);
                statusText.innerText = `Img ${itemNum}: DOWNLOADING...`;

                const res = await clickAndConfirm(nextTarget, nextTarget, `Img ${itemNum}`, myRun, true, key);
                if (res.status === 'aborted' || !runActive(myRun)) return;
                if (res.status === 'savepicker' || res.status === 'chromeBlocked') {
                    const msg = t(res.status === 'savepicker' ? 'savePickerStop' : 'chromeBlocked');
                    log(msg);
                    setStatus(nextTarget, 'pending');
                    finishRun(msg, false);
                    updateBadge('!', '#EF4444');
                    showToast(msg);
                    return;
                }
                const handled = await applyClickOutcome(nextTarget, key, `Img ${itemNum}`, res, myRun);
                if (handled === 'abort') return;
            }
        } catch (e) {
            if (!runActive(myRun)) return;
            log('Error: ' + (e && e.message ? e.message : String(e)));
            finishRun('Error — stopped. Click Start to resume.', false);
            updateBadge('!', '#EF4444');
        }
    }

    // --- GALLERY QUEUE (open card -> download in modal -> close) ---
    async function dismissGalleryModal() {
        await sendMessagePromise({ command: 'simulate_key', key: 'Escape' });
        await sleep(400);
        try {
            const modal = document.querySelector(
                '[role="dialog"], [aria-modal="true"], .modal-dialog, dialog[open], .test-modal'
            );
            if (modal) {
                const closeBtn = modal.querySelector(
                    'button[aria-label*="close" i], button[data-test-id*="close" i], button.close, [data-test-id="modal-close-button"]'
                );
                if (closeBtn && typeof closeBtn.click === 'function') {
                    closeBtn.click();
                    await sleep(300);
                }
            }
        } catch {}
    }

    async function processGalleryQueue() {
        const myRun = run.id;
        try {
            while (true) {
                if (!runActive(myRun)) return;
                if (!isContextValid()) {
                    finishRun('Extension reloaded — stopped.', false);
                    return;
                }
                if (run.stopRequested) {
                    finishRun('Stopped.', false);
                    return;
                }
                while (run.paused) {
                    statusText.innerText = 'Paused.';
                    await sleep(1000);
                    if (!runActive(myRun)) return;
                    if (run.stopRequested) {
                        finishRun('Stopped.', false);
                        return;
                    }
                    if (run.skipRequested) break;
                }

                const cards = getGalleryCards();
                const scoped = run.selectedOnly
                    ? cards.filter((c) => run.targetKeys.has(c.getAttribute('data-ext-key') || imageKey(c)))
                    : cards;
                const next = scoped.find((c) => {
                    const key = c.getAttribute('data-ext-key') || imageKey(c);
                    return !run.outcomes.has(key) && !isTerminal(c);
                });
                if (!next) {
                    finishWithOutcome();
                    return;
                }

                const itemNum = run.outcomes.size + 1;
                refreshStats();

                next.scrollIntoView({ behavior: 'instant', block: 'center' });
                await sleep(CONFIG.scrollSettleMs);
                if (!runActive(myRun)) return;
                run.activeTarget = next;
                setStatus(next, 'downloading');
                const key = next.getAttribute('data-ext-key') || imageKey(next);
                next.setAttribute('data-ext-key', key);

                if (await isAlreadyDownloaded(next)) {
                    if (!runActive(myRun)) return;
                    log(`Card ${itemNum}: already in Downloads, skipping.`);
                    markTerminal(next, 'done');
                    saveRunStatus(key, 'done');
                    run.activeTarget = null;
                    continue;
                }
                if (!runActive(myRun)) return;

                await waitForModalDismissed(2000);
                if (!runActive(myRun)) return;
                next.click();
                let dlBtn = null;
                let waited = 0;
                while (!dlBtn && waited < CONFIG.galleryModalWaitMs) {
                    if (!runActive(myRun)) return;
                    if (run.stopRequested) {
                        finishRun('Stopped.', false);
                        return;
                    }
                    if (run.paused) {
                        statusText.innerText = 'Paused.';
                        await sleep(500);
                        continue;
                    }
                    await sleep(400);
                    waited += 400;
                    const modal = document.querySelector(
                        '[role="dialog"], [aria-modal="true"], .modal-dialog, dialog[open], .test-modal, mat-dialog-container'
                    );
                    const btns = getButtons({ includeDialog: true, root: modal || document });
                    dlBtn = btns.find(isButtonReady) || btns[0] || null;
                }
                if (!dlBtn) {
                    log(`Card ${itemNum}: no download button in modal.`);
                    markTerminal(next, 'failed');
                    saveRunStatus(key, 'failed');
                    run.activeTarget = null;
                    await dismissGalleryModal();
                    continue;
                }

                let ready = isButtonReady(dlBtn);
                let waitedReady = 0;
                while (!ready && waitedReady < CONFIG.maxWaitMs) {
                    if (!runActive(myRun)) return;
                    if (run.stopRequested) {
                        finishRun('Stopped.', false);
                        return;
                    }
                    if (run.paused) {
                        statusText.innerText = 'Paused.';
                        await sleep(500);
                        continue;
                    }
                    if (run.skipRequested) {
                        run.skipRequested = false;
                        break;
                    }
                    await sleep(CONFIG.pollMs);
                    waitedReady += CONFIG.pollMs;
                    ready = isButtonReady(dlBtn);
                }

                if (ready) {
                    const res = await clickAndConfirm(next, dlBtn, `Card ${itemNum}`, myRun, false, key);
                    if (res.status === 'aborted' || !runActive(myRun)) return;
                    await dismissGalleryModal();
                    if (res.status === 'savepicker' || res.status === 'chromeBlocked') {
                        const msg = t(res.status === 'savepicker' ? 'savePickerStop' : 'chromeBlocked');
                        log(msg);
                        setStatus(next, 'pending');
                        finishRun(msg, false);
                        updateBadge('!', '#EF4444');
                        showToast(msg);
                        return;
                    }
                    const handled = await applyClickOutcome(next, key, `Card ${itemNum}`, res, myRun);
                    if (handled === 'abort') return;
                    continue;
                } else {
                    log(`Card ${itemNum}: download not ready.`);
                    markTerminal(next, 'skipped');
                    saveRunStatus(key, 'skipped');
                }
                run.activeTarget = null;
                await dismissGalleryModal();
                if (!runActive(myRun)) return;
            }
        } catch (e) {
            if (!runActive(myRun)) return;
            log('Gallery error: ' + (e && e.message ? e.message : String(e)));
            finishRun('Error — stopped. Click Start to resume.', false);
        }
    }

    function retryFailed() {
        return retryWhere('failed');
    }
    function retryLowRes() {
        return retryWhere('lowres');
    }
    async function retryWhere(kind) {
        if (run.running) return;
        // Lock the controls before the first await, so the run can't look finished (or be
        // started twice) while saved progress loads.
        startBtn.disabled = true;
        retryFailedBtn.disabled = true;
        // After a reload, statuses live only in saved progress, not on the page yet.
        await loadRunStatus();
        if (run.running) return;
        const targets = getTargets();
        let count = 0;
        run.targetKeys.clear();
        // Keep which file each low-res image was saved to, so the retry overwrites it.
        const prevLow = new Map(run.lowres);
        run.lowres.clear();
        for (const x of targets) {
            const savedKey = x.getAttribute('data-ext-key') || imageKey(x);
            const matches =
                kind === 'lowres'
                    ? x.getAttribute('data-ext-status') === 'lowres' || runStatus[savedKey] === 'lowres'
                    : x.getAttribute('data-ext-failed') === 'true' ||
                      x.getAttribute('data-ext-status') === 'failed' ||
                      runStatus[savedKey] === 'failed';
            if (matches) {
                const k = x.getAttribute('data-ext-key') || imageKey(x);
                try {
                    run.outcomes.delete(k);
                } catch {}
                x.removeAttribute('data-ext-done');
                x.removeAttribute('data-ext-failed');
                x.removeAttribute('data-ext-retries');
                x.style.border = '2px solid #ea4335';
                x.style.backgroundColor = '';
                setStatus(x, 'pending');
                run.targetKeys.add(k);
                if (kind === 'lowres') run.lowres.set(k, prevLow.get(k) || { fileId: null });
                count++;
            }
        }
        if (count === 0) {
            log(kind === 'lowres' ? 'No low-res images to retry.' : 'No failed images to retry.');
            startBtn.disabled = false;
            retryFailedBtn.disabled = false;
            return;
        }
        log(`Retrying ${count} ${kind === 'lowres' ? 'low-res' : 'failed'} image(s).`);
        statusText.innerText = `Retrying ${count}...`;
        run.running = true;
        const myRun = bumpRunId();
        // A manual low-res retry is a single pass (no automatic extra passes).
        run.lowresPass = kind === 'lowres';
        run.lowresPasses = kind === 'lowres' ? CONFIG.lowResRetryPasses : 0;
        if (selectionMode) {
            selectionMode = false;
            selectBtn.innerText = t('select');
            selectBtn.style.background = '#2563EB';
        }
        setHookActive(true);
        await loadFileMap();
        await primeFileCheck(targets.filter((x) => run.targetKeys.has(x.getAttribute('data-ext-key') || imageKey(x))), myRun);
        if (!runActive(myRun)) return;
        // Only the images being retried: after a reload nothing else carries an outcome,
        // so without this scope the queue would re-download every image.
        run.selectedOnly = true;
        totalFound = count;
        run.paused = false;
        run.stopRequested = false;
        run.skipRequested = false;
        run.fastForward = false;
        run.startedAt = Date.now();
        startBtn.disabled = true;
        startBtn.style.opacity = '0.5';
        pauseBtn.disabled = false;
        pauseBtn.style.opacity = '1';
        loadBtn.disabled = true;
        retryFailedBtn.disabled = true;
        startButtonObserver();
        await sendMessagePromise({ command: 'set_download_prefix', prefix: currentPrefix(), format: outputFormat });
        if (!runActive(myRun)) return;
        if (galleryMode) processGalleryQueue();
        else processQueue();
    }

    function downloadSelected() {
        if (run.running) return;
        const targets = getTargets();
        const selected = targets.filter(isSelected);
        if (!selected.length) {
            log(t('noSelection'));
            return;
        }
        run.selectedOnly = true;
        log(`Downloading ${selected.length} selected image(s).`);
        startQueue();
    }

    function resetRun() {
        bumpRunId();
        if (run.running) finishRun('Stopped.', false);
        run.outcomes.clear();
        run.targetKeys.clear();
        clearRunStatus();
        clearDownloadedKeys();
        totalFound = 0;
        logLines = [];
        logBox.innerText = '';
        getTargets().forEach((x) => {
            ['data-ext-done', 'data-ext-skipped', 'data-ext-failed', 'data-ext-retries', 'data-ext-selected'].forEach(
                (a) => x.removeAttribute(a)
            );
            x.style.border = '';
            x.style.backgroundColor = '';
            const c = getStatusContainer(x);
            if (c) {
                c.style.outline = '';
                c.setAttribute('data-ext-selected', 'false');
            }
            setStatus(x, 'pending');
        });
        statusText.innerText = t('ready');
        refreshStats();
        updateBadge('', '#b31412');
        log('Reset complete.');
    }

    // --- SPA NAVIGATION ---
    let lastHref = location.href;
    const spaNavInterval = setInterval(() => {
        if (!isContextValid()) {
            clearInterval(spaNavInterval);
            return;
        }
        if (location.href === lastHref) return;
        lastHref = location.href;
        if (run.running) finishRun('Page changed — stopped.', false);
        invalidateButtons();
        galleryMode = false;
        selectionMode = false;
        selectBtn.innerText = t('select');
        selectBtn.style.background = '#2563EB';
        statusText.innerText = t('ready');
        updateBadge('', '#b31412');
        log('Page changed; ready for the new view.');
    }, 1000);

    function fullCleanup() {
        try {
            clearInterval(spaNavInterval);
        } catch {}
        bumpRunId();
        run.running = false;
        run.stopRequested = false;
        stopButtonObserver();
        try {
            document.removeEventListener('click', handleSelectionClick, true);
            window.removeEventListener('message', onHookMessage);
        } catch {}
        setHookActive(false);
        try {
            window.removeEventListener('beforeunload', handleUnload);
            window.removeEventListener('pagehide', handleUnload);
        } catch {}
        try {
            if (isContextValid()) chrome.runtime.sendMessage({ command: 'detach' });
        } catch {}
        updateBadge('', '#b31412');
        const rootEl = document.getElementById('gemini-ext-root');
        if (rootEl) {
            try {
                rootEl.remove();
            } catch {}
        }
    }
    function handleUnload() {
        fullCleanup();
    }
    window.__geminiBulkCleanup = fullCleanup;

    try {
        window.addEventListener('beforeunload', handleUnload);
        window.addEventListener('pagehide', handleUnload);
    } catch {}

    updateBadge('', '#b31412');
})();
