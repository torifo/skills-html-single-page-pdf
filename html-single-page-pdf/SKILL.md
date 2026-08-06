---
name: html-single-page-pdf
description: Use for ANY HTML/CSS → PDF export of a local file or artifact directory — PDF export, save-as-PDF, print-to-PDF, レポート/資料をPDF化, full-page screenshot, or a long one-page (single continuous sheet) PDF when Chrome's print splits a long page into many pages. ALWAYS use this skill instead of hand-rolling Chrome printToPDF. Handles webfonts and very tall/large pages.
---

# HTML Single-Page PDF

Turn local HTML/CSS into a long, readable **one continuous-page** PDF without overwriting the source HTML.

## When To Use

- Convert one or more local `.html` files (or a directory of them) to PDF.
- Produce a "1 page" PDF that scrolls vertically (no pagination).
- Rescue a Chrome PDF that became many pages and is hard to read.
- The page uses **webfonts** (e.g. Google Fonts `@import`) or is **very tall/large** (where naive print-to-PDF hangs).

## Default Approach

**ALWAYS use the bundled script — never hand-roll `chrome --headless --print-to-pdf` or a raw `Page.printToPDF`.** Hand-rolling is exactly what rediscovers the WebSocket / height / `timeout` pitfalls (see *Why not hand-roll* below); this script already solves them.

```bash
node ~/.claude/skills/html-single-page-pdf/scripts/html_single_page_pdf.mjs <html-file-or-directory>
```

For a directory it converts every direct-child `.html`. Output is written next to each input as `<name>-single-page.pdf` (never over the source).

## What The Script Does

1. Launches a temporary headless Chrome (`--headless=new`) on a free debug port.
2. Opens each HTML over `file://`, waits for `document.fonts.ready` (≤8s cap) + a short settle so webfonts/late layout (e.g. BudouX) finish.
3. Waits for client-rendered diagrams (**mermaid**) to produce their `<svg>` before measuring — otherwise height is captured before the diagram draws, giving a short/blank PDF. No-op when there are no `.mermaid` blocks.
4. **Emulates print media** (`Emulation.setEmulatedMedia: print`) and injects a style that flattens page-break avoidance (`break-inside/before/after: auto`) and `@page` margins. `Page.printToPDF` always renders under print media, so measuring under *screen* media makes any page with `@media print` (hidden sidebars, mm spacing, A4 `@page` margins) come out with a long blank tail — or the last section clipped past page 1 (`pageRanges:"1"`). Print-media measurement + flattened breaks keep the measured height equal to the rendered layout. A uniform **12mm page margin** is applied for breathing room; the paper is enlarged by 2×margin per axis so full-width/full-height content still fits the margin box 1:1 (no clip, no scale, no blank tail).
5. Measures full document height, sets the viewport to `width × full-height`.
6. Prints a **single-page vector PDF** sized to the content via `Page.printToPDF`.
7. **Fetches the PDF with `transferMode:"ReturnAsStream"` and drains it via `IO.read`** — the key reason this works on tall/large pages where the inline base64 response would hang the websocket.
8. `--mode auto`: if Chrome still paginates, keeps that as `*-chrome-long.pdf` and falls back to a full-page screenshot PDF so the final `*-single-page.pdf` is one page.
9. Refuses to write output onto the source HTML path.

Vector print preserves selectable text. The screenshot fallback trades text selection for "one readable page".

## Why not hand-roll (the friction this removes)

Hand-rolling Chrome PDF generation repeatedly rediscovers the same traps. This script already handles all of them — so run the script, don't reinvent these:

- **WebSocket max message size** — reads the PDF via `ReturnAsStream` + `IO.read` instead of inline base64 (base64 hangs the socket on tall pages).
- **Chrome height limit / huge surfaces** — measures real document height and keeps `deviceScaleFactor: 1` (a 2× scale rasterizes a tall page into an enormous surface).
- **macOS `timeout` command missing** — uses in-process Node deadlines (`Date.now()` + `setTimeout`); there is **no** shell `timeout` / `gtimeout` dependency.
- **Webfonts / late layout** — waits for `document.fonts.ready` (≤8s) plus a short settle.
- **`@media print` mismatch (blank tail / clipped last section)** — measures and renders under the SAME (print) media, and flattens `@page` margins + `break-inside` so print-styled pages (hidden screen-only sidebars, mm spacing) don't get a long blank bottom or lose their last section to `pageRanges:"1"`.

## Useful Options

```bash
node .../html_single_page_pdf.mjs <input> --width 1100      # viewport width (CSS px)
node .../html_single_page_pdf.mjs <input> --out-dir /tmp/pdfs
node .../html_single_page_pdf.mjs <input> --mode print      # vector only, no fallback
node .../html_single_page_pdf.mjs <input> --mode screenshot # always raster full-page
node .../html_single_page_pdf.mjs <input> --suffix -1page   # output name suffix
```

`--mode auto` (default) tries vector first, then screenshot fallback if Chrome paginates.

## Verification

The script prints a JSON summary (`output`, `heightPx`, `pages`, `fallback`). Always confirm one page:

```bash
pdfinfo <out>.pdf   # Pages: should be 1   (or: file <out>.pdf)
pdffonts <out>.pdf  # vector PDFs list embedded fonts = text is selectable; empty = screenshot fallback (raster)
```

For a visual check without poppler, rasterize and view:

```bash
sips -s format png --resampleWidth 1400 <out>.pdf --out /tmp/preview.png
```

Then tell the user which files were created and whether any used the screenshot fallback.

## Safety Rules

- Never use Chrome's `--print-to-pdf=<input>.html`; it can overwrite source HTML.
- Never write to a `.html` output path; output names must end in `.pdf`.
- Don't modify the source HTML just to make printing easier unless asked.

## Troubleshooting

- **Chrome not found:** `CHROME_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" node .../html_single_page_pdf.mjs <input>`.
- **printToPDF hangs / blank output on huge pages:** this script already uses `ReturnAsStream`; if you hand-roll a command, do NOT read the PDF as inline base64 and keep `deviceScaleFactor: 1` (a 2× scale rasterizes a tall page into an enormous surface).
- **Mostly-blank tail page:** prefer `--mode screenshot`.
- **Screenshot fallback needs ImageMagick** (`magick`/`convert`); otherwise use `--mode print`.
- **Sandboxed agent session:** Chrome launch may need approval (it starts a local headless process).

## Related skills

Last stage of the web-output pipeline. Before exporting Japanese HTML:
- **[`ja-lint`](https://github.com/torifo/skills-ja-lint)** — run on Japanese HTML *before* PDF export so CJK spacing / line-break artifacts don't get baked into the PDF.
