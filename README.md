[English](#english) | [日本語](#日本語)

---

## English

### skills-html-single-page-pdf

> Local HTML → one continuous-page vector PDF, without the Chrome printToPDF pitfalls

A [Claude Code](https://claude.ai/code) skill (and a standalone Node script) that turns local HTML/CSS into a long, readable **single-page** PDF. It exists because hand-rolling `chrome --headless --print-to-pdf` rediscovers the same traps every time: WebSocket message-size hangs on tall pages, `@media print` height mismatches (blank tails / clipped last sections), webfonts racing the measurement, mermaid diagrams measured before they draw, and macOS having no `timeout` command. The bundled script solves all of them.

Highlights:

- **One continuous page** — measures the real document height under print media and sizes the paper to the content (no pagination)
- **Tall/large pages** — fetches the PDF via `ReturnAsStream` + `IO.read`, so huge pages don't hang the websocket
- **Webfonts & client-rendered diagrams** — waits for `document.fonts.ready` and mermaid `<svg>` before measuring
- **Vector first** — selectable text; `--mode auto` falls back to a full-page screenshot PDF only when Chrome insists on paginating
- **Never overwrites sources** — output is always `<name>-single-page.pdf` next to the input

#### Requirements

- Node.js (built-in modules only — no `npm install`)
- Google Chrome / Chromium (auto-detected; override with `CHROME_PATH=/path/to/chrome`)
- Optional: `poppler` (`pdfinfo`/`pdffonts`) for verification, ImageMagick for the screenshot fallback

#### Install

```bash
git clone https://github.com/torifo/skills-html-single-page-pdf /tmp/skills-html-single-page-pdf
cp -r /tmp/skills-html-single-page-pdf/html-single-page-pdf ~/.claude/skills/
```

#### Usage

Ask Claude Code to "export this HTML as PDF", or run standalone:

```bash
node ~/.claude/skills/html-single-page-pdf/scripts/html_single_page_pdf.mjs report.html
node ~/.claude/skills/html-single-page-pdf/scripts/html_single_page_pdf.mjs ./reports/ --width 1100 --out-dir /tmp/pdfs
```

The script prints a JSON summary (`output`, `heightPx`, `pages`, `fallback`). Verify with `pdfinfo out.pdf` (Pages: 1).

#### Related

- [`skills-ja-lint`](https://github.com/torifo/skills-ja-lint) — lint Japanese HTML *before* exporting, so CJK spacing gaps don't get baked into the PDF

---

## 日本語

### skills-html-single-page-pdf

> ローカル HTML → 1枚もの縦長ベクター PDF。Chrome printToPDF の落とし穴を全部回避

ローカルの HTML/CSS を、読みやすい**単一連続ページ**の PDF に変換する [Claude Code](https://claude.ai/code) スキル（単体の Node スクリプトとしても動作）です。`chrome --headless --print-to-pdf` を手組みすると毎回同じ罠を踏み直します — 縦長ページでの WebSocket ハング、`@media print` の高さ不一致（末尾の空白／最終セクション欠け）、webfont と計測の競合、mermaid 描画前の計測、macOS に `timeout` コマンドがない問題。同梱スクリプトはこれらを全て解決済みです。

特徴：

- **単一連続ページ** — print メディア下で実文書高さを計測し、内容にぴったりの紙サイズで出力（ページ分割なし）
- **縦長・巨大ページ対応** — PDF を `ReturnAsStream`＋`IO.read` で取得し、ハングしない
- **webfont・クライアント描画図対応** — `document.fonts.ready` と mermaid の `<svg>` 生成を待ってから計測
- **ベクター優先** — テキスト選択可能。`--mode auto` は Chrome がどうしても分割する場合のみ全画面スクリーンショット PDF にフォールバック
- **ソースを絶対に上書きしない** — 出力は常に入力の隣の `<name>-single-page.pdf`

#### 必要環境

- Node.js（ビルトインモジュールのみ — `npm install` 不要）
- Google Chrome / Chromium（自動探索。`CHROME_PATH=/path/to/chrome` で指定可）
- 任意: 検証用に `poppler`（`pdfinfo`/`pdffonts`）、スクリーンショットフォールバック用に ImageMagick

#### インストール

```bash
git clone https://github.com/torifo/skills-html-single-page-pdf /tmp/skills-html-single-page-pdf
cp -r /tmp/skills-html-single-page-pdf/html-single-page-pdf ~/.claude/skills/
```

#### 使い方

Claude Code に「この HTML を PDF 化して」と頼むか、単体実行：

```bash
node ~/.claude/skills/html-single-page-pdf/scripts/html_single_page_pdf.mjs report.html
node ~/.claude/skills/html-single-page-pdf/scripts/html_single_page_pdf.mjs ./reports/ --width 1100 --out-dir /tmp/pdfs
```

スクリプトは JSON サマリ（`output`・`heightPx`・`pages`・`fallback`）を出力します。`pdfinfo out.pdf` で Pages: 1 を確認してください。

#### 関連

- [`skills-ja-lint`](https://github.com/torifo/skills-ja-lint) — PDF 化の**前に**日本語 HTML を lint（CJK の隙間が PDF に焼き付くのを防ぐ）

---

## License / ライセンス

[MIT](LICENSE) © 2026 torifo
