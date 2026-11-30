/* global createImageBitmap, FileReader */
// Runs in the page's MAIN world (see manifest). Watches Gemini's own full-resolution
// image fetch (the final rd-gg/...=s0-d hop the download button makes) and reports it
// to content.js via postMessage:
//   { type: 'image', width, height }       always (lets content.js spot low-res fallbacks)
//   { type: 'jpg', dataUrl, width, height } additionally when <html data-gbd-format="jpg">
//   { type: 'savepicker' }                 if Gemini switches to a save-file dialog
// Gemini's response is passed through untouched; if anything here fails, Gemini's
// normal download still happens.
(function () {
    if (window.__gbdHookInstalled) return;
    window.__gbdHookInstalled = true;

    const FULL_RES_RE = /^https:\/\/lh3\.(googleusercontent|google)\.com\/rd-gg\/[^?]*=s0-d/i;
    const origFetch = window.fetch;

    function post(msg) {
        try {
            msg.source = 'gbd-hook';
            window.postMessage(msg, location.origin);
        } catch {}
    }
    function wantJpg() {
        return document.documentElement.getAttribute('data-gbd-format') === 'jpg';
    }
    function quality() {
        const q = parseFloat(document.documentElement.getAttribute('data-gbd-quality') || '0.92');
        return q > 0 && q <= 1 ? q : 0.92;
    }
    function active() {
        // Only do work while the extension has a run going (set by content.js).
        return document.documentElement.getAttribute('data-gbd-active') === '1';
    }

    async function inspect(resp) {
        try {
            const blob = await resp.blob();
            if (!/^image\//i.test(blob.type || '')) return;
            const bmp = await createImageBitmap(blob);
            post({ type: 'image', width: bmp.width, height: bmp.height });
            if (!wantJpg()) return;
            const canvas = document.createElement('canvas');
            canvas.width = bmp.width;
            canvas.height = bmp.height;
            const ctx = canvas.getContext('2d');
            // JPEG has no alpha: flatten onto white rather than black.
            ctx.fillStyle = '#fff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(bmp, 0, 0);
            const jpg = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', quality()));
            if (!jpg) return;
            const dataUrl = await new Promise((r) => {
                const fr = new FileReader();
                fr.onload = () => r(fr.result);
                fr.onerror = () => r(null);
                fr.readAsDataURL(jpg);
            });
            if (dataUrl) post({ type: 'jpg', dataUrl: dataUrl, width: bmp.width, height: bmp.height });
        } catch {}
    }

    window.fetch = function () {
        const p = origFetch.apply(this, arguments);
        if (!active()) return p;
        return p.then((resp) => {
            try {
                const ct = (resp.headers && resp.headers.get('content-type')) || '';
                if (resp.ok && /^image\//i.test(ct) && FULL_RES_RE.test(resp.url || '')) {
                    inspect(resp.clone());
                }
            } catch {}
            return resp;
        });
    };

    // Gemini has a (currently disabled) path that saves via a save-file dialog instead
    // of a normal download. Bulk downloading can't work that way; tell content.js.
    if (typeof window.showSaveFilePicker === 'function') {
        const origPicker = window.showSaveFilePicker;
        window.showSaveFilePicker = function () {
            if (active()) post({ type: 'savepicker' });
            return origPicker.apply(this, arguments);
        };
    }
})();
