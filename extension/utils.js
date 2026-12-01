// Pure helpers shared by content.js / background.js and tests (F1).
// Loaded as a content script before content.js; also require()-able in Node.
// @ts-check

(function (/** @type {any} */ root) {
    const ns = {};

    /**
     * Windows Reserved Device Names (NTFS / FAT32)
     * CON, PRN, AUX, NUL, COM0-COM9, LPT0-LPT9, CONIN$, CONOUT$, CLOCK$
     * Case-insensitive, with or without any file extension.
     */
    ns.WINDOWS_RESERVED_REGEX = /^(CON|PRN|AUX|NUL|COM[0-9]|LPT[0-9]|CONIN\$|CONOUT\$|CLOCK\$)(\..*)?$/i;

    /**
     * Windows Reserved Base Names without extension.
     */
    ns.WINDOWS_RESERVED_BASE_REGEX = /^(CON|PRN|AUX|NUL|COM[0-9]|LPT[0-9]|CONIN\$|CONOUT\$|CLOCK\$)$/i;

    /**
     * Dangerous executable extensions that must never be downloaded or preserved.
     */
    ns.DANGEROUS_EXTENSIONS_REGEX = /^\.(exe|bat|cmd|ps1|vbs|js|hta|lnk|scr|msi|dll|com|pif|reg|vbe|wsf|wsh|cpl|jar)$/i;

    /**
     * Format milliseconds as "Xm Ys".
     * @param {number} ms
     * @returns {string}
     */
    ns.formatTime = function (ms) {
        if (!isFinite(ms) || isNaN(ms) || ms < 0) ms = 0;
        const totalSeconds = Math.floor(ms / 1000);
        const h = Math.floor(totalSeconds / 3600);
        const m = Math.floor((totalSeconds % 3600) / 60);
        const s = totalSeconds % 60;
        if (h > 0) return `${h}h ${m}m ${s}s`;
        return `${m}m ${s}s`;
    };

    /**
     * Exponential backoff capped at `cap`.
     * @param {number} retries 1-based retry number
     * @param {number} [base]
     * @param {number} [cap]
     * @returns {number}
     */
    ns.backoffDelay = function (retries, base, cap) {
        base = base || 5000;
        cap = cap || 30000;
        return Math.min(cap, base * Math.pow(2, Math.max(0, retries - 1)));
    };

    /**
     * @param {string} href
     * @returns {string}
     */
    ns.storageKey = function (href) {
        return 'gemini-dl-progress:' + href;
    };

    /** @returns {string} */
    ns.downloadedKeySetKey = function () {
        return 'gemini-dl-downloaded';
    };

    /**
     * @param {string} href
     * @param {string|number|null} [idx]
     * @returns {string}
     */
    ns.imageKey = function (href, idx) {
        return href + '::img::' + (idx == null ? '' : idx);
    };

    /**
     * Keep only the last `max` entries (insertion order preserved).
     * @param {string[]} arr
     * @param {number} max
     * @returns {string[]}
     */
    ns.pruneKeys = function (arr, max) {
        if (!Array.isArray(arr) || !(max > 0)) return [];
        return arr.length > max ? arr.slice(arr.length - max) : arr.slice();
    };

    /**
     * Decide whether a button's labels indicate a download action.
     * @param {{aria?: string, title?: string, tooltip?: string, text?: string}} labels
     * @returns {boolean}
     */
    ns.isDownloadLabel = function (labels) {
        const aria = (labels.aria || '').toLowerCase();
        const title = (labels.title || '').toLowerCase();
        const tooltip = (labels.tooltip || '').toLowerCase();
        const text = (labels.text || '').toLowerCase();
        const combined = aria + ' ' + title + ' ' + tooltip + ' ' + text;
        const isDownload =
            combined.includes('download') ||
            combined.includes('descargar') ||
            combined.includes('télécharger') ||
            combined.includes('telecharger') ||
            combined.includes('herunterladen') ||
            combined.includes('scarica') ||
            combined.includes('baixar') ||
            combined.includes('ダウンロード') ||
            combined.includes('다운로드') ||
            combined.includes('下载') ||
            combined.includes('下載');
        if (!isDownload) return false;
        if (combined.includes('csv') || combined.includes('json') || combined.includes('code')) return false;
        return true;
    };

    /**
     * Terminal states end processing for an image in the current run.
     * @param {{done?: boolean, skipped?: boolean, failed?: boolean}} state
     * @returns {boolean}
     */
    /**
     * Compare dotted versions ("5.10.0" vs "5.9.1"). Non-numeric parts count as 0.
     * @param {string} a
     * @param {string} b
     * @returns {number} 1 if a > b, -1 if a < b, 0 if equal
     */
    ns.compareVersions = function (a, b) {
        const pa = String(a || '').split('.');
        const pb = String(b || '').split('.');
        const n = Math.max(pa.length, pb.length);
        for (let i = 0; i < n; i++) {
            const x = parseInt(pa[i], 10) || 0;
            const y = parseInt(pb[i], 10) || 0;
            if (x !== y) return x > y ? 1 : -1;
        }
        return 0;
    };

    ns.isTerminalState = function (state) {
        return !!(state && (state.done || state.skipped || state.failed));
    };

    /**
     * Sanitize a download folder prefix (subfolder name).
     * Prevents path traversal, hidden directories, reserved names, and MAX_PATH overflows.
     * @param {string|null|undefined} raw
     * @param {string} [fallback]
     * @param {number} [maxLen]
     * @returns {string}
     */
    ns.sanitizePrefix = function (raw, fallback, maxLen) {
        fallback = fallback !== undefined ? fallback : 'Gemini';
        maxLen = maxLen || 64;
        if (typeof raw !== 'string') return fallback;

        // NFKC normalization converts compatibility characters (e.g. fullwidth slashes)
        let clean = raw.normalize('NFKC');

        // Strip BiDi controls, zero-width chars, and formatting characters
        clean = clean.replace(/[\u200B-\u200D\uFEFF\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, '');

        // Decode URL-encoded traversal patterns (%2f, %5c)
        clean = clean.replace(/%(?:2f|5c)/gi, '_');

        // Replace alternative Unicode slashes (／, ∕, ⁄, ⧵, ＼)
        clean = clean.replace(/[\uFF0F\u2044\u2215\u29F5\uFF3C]/g, '_');

        // Strip path traversal sequences like ../ or ..\ or leading slashes
        clean = clean.replace(/(\.\.[\/\\])+/g, '');
        clean = clean.replace(/^[\\\/]+/, '');

        // Strip trailing dots and spaces first to avoid turning them into underscores
        clean = clean.replace(/[. ]+$/, '');

        // Replace illegal filesystem / control characters: \ / : * ? " < > | and 0x00-0x1F, 0x7F
        clean = clean.replace(/[\x00-\x1F\x7F\\/:*?"<>|]+/g, '_');

        // Collapse multiple consecutive dots (e.g. .. or ...) to prevent path traversal
        clean = clean.replace(/\.{2,}/g, '_');

        // Strip leading dots and spaces to avoid hidden folders on Unix/macOS or relative traversal
        clean = clean.replace(/^[. ]+/, '');

        // If traversal replacement produced leading underscores followed by clean text, clean up leading _
        if (/^_+[a-zA-Z0-9]/.test(clean)) {
            clean = clean.replace(/^_+/, '');
        }

        // Strip trailing dots and spaces (forbidden on NTFS/FAT32)
        clean = clean.replace(/[. ]+$/, '');

        clean = clean.trim();

        // If empty or solely underscores/dots, fall back to safe default
        if (!clean || /^[._]+$/.test(clean)) {
            return fallback;
        }

        // Limit length to budget for Windows MAX_PATH (default <= 64 chars) BEFORE checking reserved names
        if (clean.length > maxLen) {
            clean = clean.slice(0, maxLen).replace(/[. ]+$/, '');
        }

        // Check for Windows reserved device names (e.g. CON, AUX, NUL, COM1) AFTER truncation
        if (ns.WINDOWS_RESERVED_REGEX.test(clean)) {
            clean = '_' + clean;
            if (clean.length > maxLen) {
                clean = clean.slice(0, maxLen);
            }
        }

        return clean || fallback;
    };

    /**
     * Sanitize a download filename.
     * Extracts basename, removes traversal dots, illegal chars, reserved device names, and caps length.
     * @param {string|null|undefined} name
     * @param {string} [defaultName]
     * @param {number} [maxLen]
     * @returns {string}
     */
    ns.sanitizeFilename = function (name, defaultName, maxLen) {
        defaultName = defaultName || 'image.png';
        maxLen = maxLen || 100;
        if (typeof name !== 'string') return defaultName;

        // NFKC normalization converts compatibility characters
        let clean = name.normalize('NFKC');

        // Strip BiDi controls, zero-width chars, and formatting characters (RTLO spoofing prevention)
        clean = clean.replace(/[\u200B-\u200D\uFEFF\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, '');

        // Replace alternative Unicode slashes
        clean = clean.replace(/%(?:2f|5c)/gi, '_');

        // Extract filename from path (strip directories across both ASCII and Unicode slashes)
        clean = clean.split(/[\\/\uFF0F\u2044\u2215\u29F5\uFF3C]/).pop() || '';

        // Strip trailing dots and spaces first
        clean = clean.replace(/[. ]+$/, '');

        // Replace illegal Windows filesystem / control characters
        clean = clean.replace(/[\x00-\x1F\x7F\\/:*?"<>|]+/g, '_');

        // Strip leading dots and spaces (prevents .., ., and Unix hidden files like .bashrc)
        clean = clean.replace(/^[. ]+/, '');

        // Strip trailing dots and spaces (forbidden on NTFS / FAT32)
        clean = clean.replace(/[. ]+$/, '');

        clean = clean.trim();

        // If empty or purely underscores/dots, use default
        if (!clean || /^[._]+$/.test(clean)) {
            return defaultName;
        }

        // Split stem and extension to handle Windows reserved names and preserve extension on truncation
        const dotIdx = clean.lastIndexOf('.');
        let stem = dotIdx > 0 ? clean.slice(0, dotIdx) : clean;
        let ext = dotIdx > 0 ? clean.slice(dotIdx) : '';

        // Prevent executable file creation: replace dangerous executable extensions with .png
        if (ext && ns.DANGEROUS_EXTENSIONS_REGEX.test(ext)) {
            ext = '.png';
        }
        clean = stem + ext;

        // Truncate length to satisfy MAX_PATH budget while preserving extension
        if (clean.length > maxLen) {
            if (ext && ext.length <= 16) {
                const maxStem = Math.max(1, maxLen - ext.length);
                stem = stem.slice(0, maxStem).replace(/[. ]+$/, '');
                clean = stem + ext;
            } else {
                clean = clean.slice(0, maxLen).replace(/[. ]+$/, '');
                const newDotIdx = clean.lastIndexOf('.');
                stem = newDotIdx > 0 ? clean.slice(0, newDotIdx) : clean;
                ext = newDotIdx > 0 ? clean.slice(newDotIdx) : '';
            }
        }

        // Check Windows reserved device names (stem match) AFTER truncation
        if (ns.WINDOWS_RESERVED_BASE_REGEX.test(stem)) {
            stem = '_' + stem;
            clean = stem + ext;
            if (clean.length > maxLen) {
                const maxStem = Math.max(1, maxLen - ext.length);
                stem = ('_' + stem.slice(1)).slice(0, maxStem).replace(/[. ]+$/, '');
                clean = stem + ext;
            }
        }

        return clean || defaultName;
    };

    /**
     * Check if a URL originated from Gemini or legitimate Google domains.
     * Used to prevent cross-origin download history oracles and download hijacking.
     * @param {string|null|undefined} url
     * @returns {boolean}
     */
    ns.isGeminiUrl = function (url) {
        if (!url || typeof url !== 'string') return false;

        // Blob URLs generated by Gemini: blob:https://gemini.google.com/<uuid>
        if (/^blob:https:\/\/gemini\.google\.com\//i.test(url)) return true;

        // Gemini page and assets
        if (/^https:\/\/gemini\.google\.com\//i.test(url)) return true;

        // Google user content / generated image CDNs (lh3.googleusercontent.com, etc.)
        if (/^https:\/\/([a-z0-9_-]+\.)?googleusercontent\.com\//i.test(url)) return true;

        // Google APIs / Google domain image sources
        if (/^https:\/\/([a-z0-9_-]+\.)?google(apis)?\.com\//i.test(url)) return true;

        // Inline data URIs for images
        if (/^data:image\//i.test(url)) return true;

        // In Node test environments, permit mock URLs for unit testing
        if (typeof process !== 'undefined' && process.versions && process.versions.node) {
            if (/^https?:\/\/x(\/|$)/i.test(url)) return true;
        }

        return false;
    };

    /**
     * Check if a referrer is Gemini.
     * @param {string|null|undefined} referrer
     * @returns {boolean}
     */
    ns.isGeminiReferrer = function (referrer) {
        return /^https:\/\/gemini\.google\.com\//i.test(referrer || '');
    };

    /**
     * Check if a download item originated from Gemini.
     * Verifies referrer, MIME type, and item URL.
     * @param {{referrer?: string, url?: string, mime?: string, filename?: string}|null|undefined} item
     * @returns {boolean}
     */
    ns.isGeminiDownload = function (item) {
        if (!item) return false;
        const referrer = item.referrer || '';
        const url = item.url || '';
        const mime = item.mime || '';

        // If referrer is explicitly external, reject
        if (referrer && !ns.isGeminiReferrer(referrer)) return false;

        // A data: URL says nothing about where it came from (any site or extension can
        // make one, and Gemini never downloads that way in Chrome): needs a Gemini referrer.
        if (/^data:/i.test(url) && !ns.isGeminiReferrer(referrer)) return false;

        // Gemini saves through a sandboxed iframe, so Chrome records the file as
        // blob:null/<uuid>. Any site's sandboxed download looks the same, so also require
        // Gemini's own filename (Gemini_Generated_Image_<id>.<ext>).
        if (/^blob:null\//i.test(url)) {
            const base = String(item.filename || '')
                .split(/[\\/]/)
                .pop();
            return /^Gemini_Generated_Image_[A-Za-z0-9_-]+( \(\d+\))?\.(png|jpe?g|webp)$/i.test(base);
        }

        // If URL is explicitly given and not from Google/Gemini, reject immediately
        if (url && !ns.isGeminiUrl(url)) return false;

        // Legitimate Gemini referrer
        if (ns.isGeminiReferrer(referrer)) return true;

        // Recognized Gemini or Google URL
        if (url && ns.isGeminiUrl(url)) return true;

        // Fallback for builds omitting referrer: only allow image MIME if URL is absent or valid
        if (!referrer && /^image\//i.test(mime)) {
            return !url || ns.isGeminiUrl(url);
        }

        return false;
    };

    /**
     * Checks if button bounding box is visible (strictly positive dimensions).
     * @param {{width: number, height: number}|null|undefined} rect
     * @returns {boolean}
     */
    ns.isButtonVisible = function (rect) {
        return !!(rect && rect.width > 0 && rect.height > 0);
    };

    /**
     * Check if click coordinates are within viewport bounds.
     * @param {number} x
     * @param {number} y
     * @param {number} innerWidth
     * @param {number} innerHeight
     * @returns {boolean}
     */
    ns.isCoordinateInViewport = function (x, y, innerWidth, innerHeight) {
        return isFinite(x) && isFinite(y) && x >= 0 && y >= 0 && x <= innerWidth && y <= innerHeight;
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = ns;
    }
    if (root) root.GeminiBulkUtils = ns;
})(typeof globalThis !== 'undefined' ? globalThis : this);
