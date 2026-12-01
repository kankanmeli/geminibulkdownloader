# Gemini Bulk Image Downloader (Auto-Pilot Pro) — v5.3.2

A Chrome extension (Manifest V3) that downloads every generated image in a Google Gemini chat at full resolution, one after another, without you clicking each download button.

It clicks Gemini's own **"Download full size"** button for each image, so you get exactly the file Gemini gives you (for example 2816×1536 or 2400×1792 PNG), optionally converted to a full-resolution JPG. The clicks are sent through Chrome's Debugger API so they count as real clicks, which Gemini and Chrome require to start a download.

> Not affiliated with, sponsored by, or endorsed by Google. For personal use; please follow Google's Terms of Service.

## What it does

- **Downloads a whole chat:** **Load All** scrolls through the chat so Gemini loads every image, then **Start Queue** downloads them one at a time.
- **Full resolution:** uses Gemini's own download (about 2× the size of the preview shown in the chat).
- **PNG or JPG:** a **Format** toggle (remembered). JPG mode converts Gemini's full-size image at 92% quality, about 1.5 MB instead of about 10 MB, and keeps Gemini's filename. The PNG is removed only when the extension is sure which file it belongs to; otherwise it is kept.
- **One folder per chat:** files are saved to `Downloads/<chat title>_<YYYYMMDD>/` (names are cleaned for Windows/macOS/Linux).
- **Follows Gemini's own result messages** (English UI):
  - "Couldn't download image." → retried after a few seconds.
  - "Downloaded. For higher resolution, try again later." → Gemini saved a smaller copy; the image is marked **Low-res**, retried automatically after 1 and then 2 more minutes, and the small file is replaced in place. **Retry Low-res** retries by hand.
- **Skips images you already have:** remembers each image's filename and skips it while that file is still on disk. Delete a file and the next run downloads it again.
- **Resumes:** progress is saved per chat, so a stopped or interrupted run continues where it left off.
- **Controls:** Pause/Resume, Skip (also works while waiting on a download), Force DL (stop waiting for the download button to become ready and click now), Stop, Retry Failed, Retry Low-res.
- **Select mode:** click images to pick them, then **Download Selected**.
- **Update notice:** when you open the panel (at most every 12 hours) it checks this repository for a newer version and shows "Update available" with a link. **Check for updates** checks now.
- **Status labels** on each image (Pending, Downloading, Low-res, Done, Skipped, Failed) and a toolbar badge (remaining count, `II` paused, `OK` done, `!` problem).

## Install

1. Download this repository (**Code → Download ZIP**) and unzip it, or clone it.
2. Open `chrome://extensions` (also works in Chromium-based browsers such as Edge, Brave and BrowserOS).
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and choose the `extension` folder inside the project (about 150 KB).

To update: download the new version, replace the folder's files, then click the extension's **reload** button on `chrome://extensions` and refresh the Gemini tab.

## Use

1. Open a Gemini chat that contains generated images.
2. Click the red **⬇️ Auto-Pilot Pro** button (bottom right) to open the panel.
3. Optional: click **Format** to choose PNG or JPG.
4. Click **Load All**, wait for "Scan done", then click **Start Queue**.
5. Keep the Gemini tab **visible** until the run finishes (see notes).
6. **Open Folder** shows your downloads.
   - **Reset** clears the run's progress (files already on disk are still skipped).
   - **Clear Dedupe** forgets saved files, so everything downloads again.

## Good to know

- **Debugging banner:** Chrome shows "…started debugging this browser" during a run. That's expected; it's how the extension sends real clicks. If you close the banner, the run continues (the extension reconnects on the next click).
- **Keep the tab visible.** Chrome doesn't draw background tabs, so clicks can't reach the button. The run pauses with "keep the Gemini tab visible" and resumes on its own when you switch back.
- **"Download multiple files" prompt.** If Chrome asks whether gemini.google.com may download multiple files, choose **Always allow**. Otherwise Chrome silently holds every further download; the extension detects this and stops with a message.
- **Speed:** about 4–6 seconds per image; most of that is Gemini preparing the full-size file. Gemini only downloads one image at a time.
- **Language:** Gemini's messages are recognised in English. In another UI language, low-res detection falls back to comparing the file's size with the preview.
- **Library page:** the Library (`gemini.google.com/library`) can be used, but Gemini's own Library download gives smaller files (for example 1408×768 instead of 2816×1536 from the chat) that all share the name `Gemini_Generated_Image.jpeg`. For full-size files, download from the chats. Google's sample images on `/images` are ignored.
- **4K / "Maximum size":** Gemini has a hidden 2K/4K size menu that Google enables per account. When it is not enabled, the extension downloads Gemini's normal full size.
- **Panel language:** the panel follows your browser language (English, Spanish, French, German, Hindi, Japanese); labels added in 5.2.0 are English only.

## Permissions

| Permission | Why |
|---|---|
| `debugger` | Send real mouse clicks (and Escape) to Gemini's download button. |
| `downloads` | Confirm each download started, put files in the chat's folder, check whether a saved file still exists, save JPG copies, open the downloads folder. Only files named `Gemini_Generated_Image_*` are looked up or changed. |
| `storage` | Remember run progress, saved filenames and the PNG/JPG setting. |
| `activeTab`, host access to `https://gemini.google.com/*` | Run only on Gemini. |
| Read access to `raw.githubusercontent.com/kankanmeli/geminibulkdownloader/*` | Update check: reads the version number in this repository's `extension/manifest.json`. Nothing is sent except the request itself. |

A small script (`page-hook.js`) runs inside the Gemini page. It only watches Gemini's own full-size image request during a run, to report the image's size and, in JPG mode, make the JPG copy. It passes Gemini's response through unchanged.

## How it works (short)

1. `content.js` adds the panel, finds each image's `download-generated-image-button`, scrolls it into view and asks the background script to click it.
2. Gemini fetches the full-size image and saves it through a sandboxed frame (Chrome records it as `blob:null/…` with the name `Gemini_Generated_Image_<id>.png`).
3. `background.js` recognises that download, credits it to that click only, and puts it in the chat's folder.
4. The panel reads Gemini's result message ("Image downloaded", low-res or failure) and, in JPG mode, saves the JPG copy and removes that PNG.

## Development

Requires Node.js 22.15 or newer (CI uses Node 24).

```bash
npm install
npm test           # 147 tests in 5 suites (utils, background, integration, security, concurrency)
npm run lint
npm run typecheck
```

Version bumps: edit `package.json`, then run `npm run sync-version`.

| Path | Purpose |
|---|---|
| `extension/manifest.json` | Manifest V3 configuration |
| `extension/background.js` | Service worker: clicks, download tracking, folders, JPG save, dedupe |
| `extension/content.js` | Panel and download queue |
| `extension/page-hook.js` | In-page helper for image size and JPG conversion |
| `extension/utils.js` | Shared helpers (filename safety, keys, checks); unit-tested |
| `tests/` | Node + jsdom test suites |
| `AGENTS.md` | Technical handoff notes (architecture, Gemini behaviour relied on, known limitations) |
| `CHANGELOG.md` | Release history |

## License

MIT — see `LICENSE`.
