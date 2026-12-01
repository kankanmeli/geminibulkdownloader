// Downloads started by OTHER extensions (and ordinary site downloads) must never be
// renamed, delayed or tracked by this extension. Since 5.3.2 the
// onDeterminingFilename listener is only registered while a run is active or our own
// saves are pending: merely being registered can cost other extensions their
// filenames in some Chromium builds.
// Each scenario loads a fresh background.js with its own mocked chrome.*, so a
// service-worker restart is simulated by loading it again.
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const BG = path.join(ROOT, 'extension', 'background.js');
const SELF_ID = 'self-extension-id';

let pass = 0,
    fail = 0;
const check = (n, c, e) => {
    if (c) {
        pass++;
        console.log('PASS', n);
    } else {
        fail++;
        console.log('FAIL', n, e === undefined ? '' : JSON.stringify(e));
    }
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// A chrome.events-like object with a real listener registry.
function makeEvent() {
    const ls = [];
    return {
        ls,
        addListener: (fn) => ls.push(fn),
        removeListener: (fn) => {
            const i = ls.indexOf(fn);
            if (i >= 0) ls.splice(i, 1);
        },
        hasListener: (fn) => ls.includes(fn)
    };
}

// `session` seeds chrome.storage.session; `asyncSession` makes session reads resolve
// later, like a real cold start.
function loadBackground({ session = {}, asyncSession = false } = {}) {
    const env = {
        onMessage: null,
        filename: makeEvent(),
        onRemoved: null,
        onUpdated: null,
        onDetach: null,
        downloads: [],
        nextId: 100
    };
    global.chrome = {
        runtime: {
            id: SELF_ID,
            lastError: null,
            onMessage: { addListener: (fn) => (env.onMessage = fn) },
            getManifest: () => ({ version: '0.0.0' })
        },
        debugger: {
            attach() {},
            sendCommand() {},
            detach: (t, cb) => cb && cb(),
            onDetach: { addListener: (fn) => (env.onDetach = fn) }
        },
        action: { setBadgeText() {}, setBadgeBackgroundColor() {} },
        downloads: {
            search: (q, cb) => cb([]),
            // Holds the callback so a test can deliver the id before or after the
            // filename event, like Chrome may.
            download(opts, cb) {
                env.downloads.push({ opts, cb, id: env.nextId++ });
            },
            cancel: (id, cb) => cb && cb(),
            removeFile: (id, cb) => cb && cb(),
            erase: (q, cb) => cb && cb(),
            onCreated: { addListener() {} },
            onChanged: { addListener() {} },
            onDeterminingFilename: env.filename
        },
        storage: {
            session: {
                get(k, cb) {
                    const out = Object.assign({}, session);
                    if (asyncSession) setTimeout(() => cb(out), 20);
                    else cb(out);
                },
                set(o, cb) {
                    Object.assign(session, o);
                    if (cb) cb();
                }
            },
            local: { get: (k, cb) => cb({}), set: (o, cb) => cb && cb() }
        },
        tabs: {
            onRemoved: { addListener: (fn) => (env.onRemoved = fn) },
            onUpdated: { addListener: (fn) => (env.onUpdated = fn) }
        }
    };
    delete require.cache[require.resolve(BG)];
    require(BG);
    env.listeners = () => env.filename.ls.length;
    env.send = (req, tabId = 7) =>
        new Promise((resolve) =>
            env.onMessage(req, { tab: { id: tabId, url: 'https://gemini.google.com/app/x' } }, resolve)
        );
    // Fires the filename event at every registered listener (like Chrome); records the
    // suggestion and whether it came synchronously. No listener = Chrome alone decides.
    env.determine = (item) => {
        const res = { registered: env.listeners() > 0, called: false, sync: false, args: undefined, ret: undefined };
        let inCall = true;
        res.done = new Promise((resolve) => {
            if (!res.registered) return resolve();
            for (const fn of env.filename.ls.slice()) {
                res.ret = fn(item, (...a) => {
                    res.called = true;
                    res.sync = inCall;
                    res.args = a.length ? a[0] : undefined;
                    resolve();
                });
            }
        });
        inCall = false;
        return res;
    };
    return env;
}

const JPEG_A = 'data:image/jpeg;base64,/9j/AAAA';
const JPEG_B = 'data:image/jpeg;base64,/9j/CCCC';
const JPEG_FOREIGN = 'data:image/jpeg;base64,/9j/BBBB';
const geminiItem = (id) => ({
    id,
    url: 'blob:null/1b07c69d-690e-a6e2-0000-000000000000',
    filename: 'Gemini_Generated_Image_abc123.png',
    referrer: ''
});

async function run() {
    // A. Idle: no listener at all, so other extensions' downloads are Chrome's alone.
    {
        const env = loadBackground();
        await wait(5);
        check('A idle: no onDeterminingFilename listener', env.listeners() === 0, env.listeners());
        const foreign = env.determine({
            id: 1,
            url: 'blob:https://labs.google/f06268df',
            filename: 'f06268df.jpg',
            byExtensionId: 'other'
        });
        check('A idle: foreign download never reaches us', !foreign.registered && !foreign.called);
    }

    // B. Run start registers exactly once; finishing/cancelling/closing unregisters.
    {
        const env = loadBackground();
        await env.send({ command: 'set_download_prefix', prefix: 'Chat' });
        await env.send({ command: 'set_download_prefix', prefix: 'Chat' });
        await env.send({ command: 'set_download_prefix', prefix: 'Chat' });
        check('B run start: registered exactly once', env.listeners() === 1, env.listeners());
        env.onRemoved(7);
        check('B tab closed: unregistered', env.listeners() === 0, env.listeners());

        await env.send({ command: 'set_download_prefix', prefix: 'Chat' });
        env.onUpdated(7, { status: 'loading' });
        check('B tab navigated: unregistered', env.listeners() === 0, env.listeners());

        await env.send({ command: 'set_download_prefix', prefix: 'Chat' });
        env.onDetach({ tabId: 7 });
        check('B debugger detached: unregistered', env.listeners() === 0, env.listeners());

        // Finished / cancelled: content sends detach; prefix kept briefly, then cleared.
        await env.send({ command: 'set_download_prefix', prefix: 'Chat' });
        await env.send({ command: 'detach' });
        check('B run finished: still registered for the last file', env.listeners() === 1, env.listeners());
        await wait(8300);
        check('B run finished: unregistered after the delay', env.listeners() === 0, env.listeners());
    }

    // C. Worker restart: re-registered only if a run is still active.
    {
        const active = loadBackground({
            session: { geminiDownloadPrefix: 'My Chat_20261201', geminiDownloadPrefixTabId: 7 },
            asyncSession: true
        });
        check('C restart, active run: not registered before session restore', active.listeners() === 0);
        await wait(40);
        check('C restart, active run: re-registered', active.listeners() === 1, active.listeners());
        const res = active.determine(geminiItem(11));
        await res.done;
        check(
            'C restart: Gemini download gets the restored prefix',
            res.args && res.args.filename === 'My Chat_20261201/Gemini_Generated_Image_abc123.png',
            res.args
        );
        const idle = loadBackground({ session: {}, asyncSession: true });
        await wait(40);
        check('C restart, no run: not registered', idle.listeners() === 0, idle.listeners());
    }

    // D. While enabled: foreign data:/blob: downloads get no suggestion, synchronously,
    //    and don't take our queued names; our own saves keep their names in both
    //    id-delivery orders, with foreign downloads interleaved.
    {
        const env = loadBackground();
        await env.send({ command: 'set_download_prefix', prefix: 'Chat' });
        const saveA = env.send({ command: 'save_jpg', dataUrl: JPEG_A, pngName: 'Gemini_Generated_Image_aaa.png' });
        const fData = env.determine({ id: 50, url: JPEG_FOREIGN, filename: 'X/test.jpg', byExtensionId: 'other' });
        check('D foreign data:image/jpeg: no filename', fData.called && fData.args === undefined, fData.args);
        check('D foreign data:image/jpeg: synchronous, returns false', fData.sync && fData.ret === false, fData.ret);
        const fBlob = env.determine({
            id: 51,
            url: 'blob:https://labs.google/abc',
            filename: 'abc.jpg',
            byExtensionId: 'other'
        });
        check('D foreign blob: no filename, synchronous', fBlob.args === undefined && fBlob.sync && fBlob.ret === false);
        // (a) filename event before the download() callback (matched by exact data URL)
        const dA = env.downloads[0];
        const a = env.determine({ id: dA.id, url: JPEG_A, filename: 'download.jpeg', byExtensionId: SELF_ID });
        check(
            'D own save keeps its name (event before id)',
            a.args && a.args.filename === 'Chat/Gemini_Generated_Image_aaa.jpg' && a.args.conflictAction === 'uniquify',
            a.args
        );
        dA.cb(dA.id);
        await saveA;
        // (b) download() callback first (matched by id), foreign download in between
        const saveB = env.send({ command: 'save_jpg', dataUrl: JPEG_B, pngName: 'Gemini_Generated_Image_bbb.png' });
        const dB = env.downloads[1];
        dB.cb(dB.id);
        await saveB;
        const between = env.determine({ id: 52, url: JPEG_FOREIGN, filename: 'X/test.jpg', byExtensionId: 'other' });
        check('D foreign in between: untouched', between.args === undefined && between.sync, between.args);
        const b = env.determine({ id: dB.id, url: JPEG_B, filename: 'download.jpeg', byExtensionId: SELF_ID });
        check('D own save keeps its name (id first)', b.args && b.args.filename === 'Chat/Gemini_Generated_Image_bbb.jpg', b.args);
        // Gemini's own download and an ordinary site download during the run.
        const g = env.determine(geminiItem(60));
        check('D Gemini download gets the prefix', g.args && g.args.filename === 'Chat/Gemini_Generated_Image_abc123.png', g.args);
        const site = env.determine({ id: 61, url: 'https://example.com/file.zip', filename: 'file.zip', referrer: 'https://example.com/' });
        check('D site download: no suggestion, synchronous', site.args === undefined && site.sync && site.ret === false);
        const siteData = env.determine({ id: 62, url: JPEG_FOREIGN, filename: 'pic.jpg', referrer: '' });
        check('D site data:image download: not organized', siteData.args === undefined && siteData.sync, siteData.args);
    }

    // E. Own save without a run: hook on for the save, off once its name is applied.
    {
        const env = loadBackground();
        const save = env.send({ command: 'save_jpg', dataUrl: JPEG_A, pngName: 'Gemini_Generated_Image_aaa.png' });
        check('E own save pending: registered', env.listeners() === 1, env.listeners());
        const d = env.downloads[0];
        d.cb(d.id);
        await save;
        const own = env.determine({ id: d.id, url: JPEG_A, filename: 'download.jpeg', byExtensionId: SELF_ID });
        check('E own save named (no folder outside a run)', own.args && own.args.filename === 'Gemini_Generated_Image_aaa.jpg', own.args);
        await wait(5);
        check('E own save done: unregistered', env.listeners() === 0, env.listeners());
    }

    console.log(`\nRESULT ${pass} passed, ${fail} failed`);
    process.exit(fail ? 1 : 0);
}
run().catch((e) => {
    console.error(e);
    process.exit(2);
});
