#!/usr/bin/env node
// Convert local HTML/CSS into a long, readable single-page PDF via headless
// Chrome + CDP. The vector PDF is fetched with transferMode:"ReturnAsStream"
// and drained through IO.read so large/tall pages do NOT hang on the inline
// base64 response (the failure mode of naive Page.printToPDF over a websocket).
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const DEFAULT_WIDTH = 1100;
const DEFAULT_DENSITY = 96;

function parseArgs(argv) {
  const args = {
    inputs: [],
    width: DEFAULT_WIDTH,
    outDir: null,
    mode: "auto",
    suffix: "-single-page",
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--width") {
      args.width = Number(argv[++i]);
    } else if (arg === "--out-dir") {
      args.outDir = path.resolve(argv[++i]);
    } else if (arg === "--mode") {
      args.mode = argv[++i];
    } else if (arg === "--suffix") {
      args.suffix = argv[++i];
    } else if (arg === "--help" || arg === "-h") {
      printHelp();
      process.exit(0);
    } else {
      args.inputs.push(path.resolve(arg));
    }
  }

  if (args.inputs.length === 0) {
    printHelp();
    process.exit(1);
  }
  if (!Number.isFinite(args.width) || args.width < 320) {
    throw new Error("--width must be a number >= 320");
  }
  if (!["auto", "print", "screenshot"].includes(args.mode)) {
    throw new Error("--mode must be one of: auto, print, screenshot");
  }
  return args;
}

function printHelp() {
  console.log(`Usage:
  node html_single_page_pdf.mjs <html-file-or-directory> [more inputs...]

Options:
  --width <px>       Viewport width in CSS pixels. Default: ${DEFAULT_WIDTH}
  --out-dir <dir>    Write PDFs to this directory instead of next to inputs.
  --mode <mode>      auto | print | screenshot. Default: auto
  --suffix <suffix>  Output suffix before .pdf. Default: -single-page
`);
}

function collectHtmlFiles(inputs) {
  const files = [];
  for (const input of inputs) {
    const stats = statSync(input);
    if (stats.isDirectory()) {
      for (const entry of readdirSync(input).sort()) {
        const file = path.join(input, entry);
        if (statSync(file).isFile() && file.toLowerCase().endsWith(".html")) {
          files.push(file);
        }
      }
    } else if (stats.isFile() && input.toLowerCase().endsWith(".html")) {
      files.push(input);
    } else {
      throw new Error(`Not an HTML file or directory: ${input}`);
    }
  }
  return [...new Set(files)];
}

function outputPathFor(file, args) {
  const outDir = args.outDir ? path.resolve(args.outDir) : path.dirname(file);
  const base = path.basename(file, path.extname(file));
  const out = path.join(outDir, `${base}${args.suffix}.pdf`);
  if (path.resolve(out) === path.resolve(file)) {
    throw new Error(`Refusing to overwrite source HTML: ${file}`);
  }
  if (!out.toLowerCase().endsWith(".pdf")) {
    throw new Error(`Output must end in .pdf: ${out}`);
  }
  return out;
}

function findExecutable(name) {
  const pathEntries = (process.env.PATH ?? "").split(path.delimiter);
  for (const entry of pathEntries) {
    const candidate = path.join(entry, name);
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

function findChrome() {
  const candidates = [];
  if (process.env.CHROME_PATH) candidates.push(process.env.CHROME_PATH);

  const agentBrowserRoot = path.join(homedir(), ".agent-browser", "browsers");
  if (existsSync(agentBrowserRoot)) {
    for (const version of readdirSync(agentBrowserRoot).sort().reverse()) {
      candidates.push(
        path.join(
          agentBrowserRoot,
          version,
          "Google Chrome for Testing.app",
          "Contents",
          "MacOS",
          "Google Chrome for Testing",
        ),
      );
    }
  }

  candidates.push(
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    findExecutable("google-chrome"),
    findExecutable("google-chrome-stable"),
    findExecutable("chromium"),
    findExecutable("chromium-browser"),
  );

  return candidates.filter(Boolean).find((candidate) => existsSync(candidate));
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = spawn(process.execPath, [
      "-e",
      "const s=require('net').createServer();s.listen(0,'127.0.0.1',()=>{console.log(s.address().port);s.close();});",
    ]);
    let out = "";
    server.stdout.on("data", (chunk) => {
      out += chunk.toString();
    });
    server.on("exit", (code) => {
      if (code === 0) resolve(Number(out.trim()));
      else reject(new Error("Failed to allocate a local port"));
    });
  });
}

async function launchChrome() {
  const chrome = findChrome();
  if (!chrome) {
    throw new Error("Chrome executable not found. Set CHROME_PATH to the Chrome binary.");
  }

  const port = await freePort();
  const userDataDir = mkdtempSync(path.join(tmpdir(), "html-single-page-pdf-"));
  const proc = spawn(chrome, [
    "--headless=new",
    `--remote-debugging-port=${port}`,
    "--remote-allow-origins=*",
    "--disable-gpu",
    "--hide-scrollbars",
    "--force-color-profile=srgb",
    "--disable-background-networking",
    "--disable-component-update",
    "--disable-sync",
    "--disable-extensions",
    "--disable-features=PaintHolding",
    "--password-store=basic",
    "--use-mock-keychain",
    "--no-first-run",
    "--no-default-browser-check",
    `--user-data-dir=${userDataDir}`,
    "about:blank",
  ], { stdio: ["ignore", "ignore", "pipe"] });

  proc.stderr.on("data", () => {});

  const versionUrl = `http://127.0.0.1:${port}/json/version`;
  for (let i = 0; i < 80; i += 1) {
    try {
      const res = await fetch(versionUrl);
      if (res.ok) {
        return { proc, port, userDataDir };
      }
    } catch {
      await delay(100);
    }
  }

  proc.kill("SIGKILL");
  throw new Error("Chrome did not start DevTools in time. If this is running in a sandboxed agent session, rerun with sandbox escalation/approval.");
}

function stopChrome(chrome) {
  chrome.proc.kill("SIGKILL");
  rmSync(chrome.userDataDir, { recursive: true, force: true });
}

class CdpClient {
  constructor(wsUrl) {
    this.nextId = 1;
    this.pending = new Map();
    this.events = [];
    this.ws = new WebSocket(wsUrl);
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve, { once: true });
      this.ws.addEventListener("error", reject, { once: true });
    });
    this.ws.addEventListener("message", (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      } else if (msg.method) {
        this.events.push(msg);
      }
    });
  }

  async send(method, params = {}) {
    await this.ready;
    const id = this.nextId++;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
    });
  }

  async waitFor(method, timeoutMs = 10000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const index = this.events.findIndex((event) => event.method === method);
      if (index !== -1) {
        return this.events.splice(index, 1)[0];
      }
      await delay(50);
    }
    throw new Error(`Timed out waiting for CDP event: ${method}`);
  }

  close() {
    this.ws.close();
  }
}

async function openPage(chrome, file, width) {
  const listRes = await fetch(`http://127.0.0.1:${chrome.port}/json/new?${encodeURIComponent("about:blank")}`, {
    method: "PUT",
  });
  if (!listRes.ok) throw new Error(`Failed to create Chrome target: ${listRes.status}`);
  const target = await listRes.json();
  const page = new CdpClient(target.webSocketDebuggerUrl);
  await page.send("Page.enable");
  await page.send("Runtime.enable");
  await page.send("Emulation.setDeviceMetricsOverride", {
    width,
    height: 1000,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await page.send("Page.navigate", { url: pathToFileURL(file).href });
  await page.waitFor("Page.loadEventFired", 15000);
  // Wait for webfonts (@import Google Fonts etc.) so glyphs/layout are final.
  await page.send("Runtime.evaluate", {
    expression:
      "Promise.race([" +
      "(document.fonts && document.fonts.ready) ? document.fonts.ready : Promise.resolve()," +
      "new Promise(r => setTimeout(r, 8000))" +
      "])",
    awaitPromise: true,
  });
  await delay(300); // settle async layout (BudouX wrapping, late scripts)
  // Page.printToPDF renders under PRINT media, so measure under print media too.
  // Otherwise a page with @media print (hidden sidebars, mm spacing, A4 pagination)
  // is measured at its taller SCREEN height and the PDF gets a long blank tail.
  await page.send("Emulation.setEmulatedMedia", { media: "print" });
  // Force continuous single-page flow: neutralize page-break avoidance so a section
  // is never pushed to a phantom "page 2" that pageRanges:"1" would clip off.
  await page.send("Runtime.evaluate", {
    expression: `(() => {
      const s = document.createElement('style');
      s.setAttribute('data-single-page-pdf','');
      s.textContent = '@media print{@page{margin:12mm!important;size:auto!important}html,body{height:auto!important}*{break-inside:auto!important;page-break-inside:auto!important;break-before:auto!important;page-break-before:auto!important;break-after:auto!important;page-break-after:auto!important}}';
      (document.head||document.documentElement).appendChild(s);
    })()`,
  });
  await delay(150); // settle print-media relayout before measuring
  // Client-rendered diagrams (e.g. mermaid) draw asynchronously after load. Wait
  // until every .mermaid block has produced an <svg>, else height is measured
  // before the diagrams exist and the PDF is short/blank. No-op without .mermaid.
  for (let i = 0; i < 60; i += 1) {
    const r = await page.send("Runtime.evaluate", {
      expression: `(() => {
        const m = document.querySelectorAll('.mermaid');
        if (m.length === 0) return true;
        return document.querySelectorAll('.mermaid svg').length >= m.length;
      })()`,
      returnByValue: true,
    });
    if (r.result.value === true) break;
    await delay(250);
  }
  await delay(300); // settle final diagram layout
  const height = await page.send("Runtime.evaluate", {
    expression: `(() => {
      const body = document.body;
      const html = document.documentElement;
      return Math.ceil(Math.max(
        body ? body.scrollHeight : 0,
        body ? body.offsetHeight : 0,
        html ? html.clientHeight : 0,
        html ? html.scrollHeight : 0,
        html ? html.offsetHeight : 0
      ));
    })()`,
    returnByValue: true,
  });
  const heightPx = Math.max(1, Number(height.result.value) + 4);
  await page.send("Emulation.setDeviceMetricsOverride", {
    width,
    height: heightPx,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await delay(100);
  return { page, targetId: target.id, heightPx };
}

// Drain a CDP IO stream handle (base64 chunks) into a Buffer.
async function readStream(page, handle) {
  const chunks = [];
  for (;;) {
    const r = await page.send("IO.read", { handle, size: 1 << 20 });
    if (r.data) chunks.push(Buffer.from(r.data, r.base64Encoded ? "base64" : "utf8"));
    if (r.eof) break;
  }
  await page.send("IO.close", { handle });
  return Buffer.concat(chunks);
}

async function printPdf(page, outPath, widthPx, heightPx) {
  // Uniform page margin so single-page PDFs have breathing room (matches the
  // injected @page margin). The paper is enlarged by 2×margin on each axis so the
  // full-width/full-height content still fits 1:1 inside the margin box (no clip,
  // no scale). Content width was laid out at widthPx, so content area == widthPx.
  const MARGIN_IN = 12 / 25.4; // 12mm; keep in sync with injected @page margin
  // ReturnAsStream avoids the giant inline base64 response that hangs the
  // websocket for tall/large pages. Drain via IO.read instead.
  const { stream } = await page.send("Page.printToPDF", {
    printBackground: true,
    preferCSSPageSize: false,
    paperWidth: widthPx / 96 + 2 * MARGIN_IN,
    paperHeight: heightPx / 96 + 2 * MARGIN_IN,
    marginTop: MARGIN_IN,
    marginRight: MARGIN_IN,
    marginBottom: MARGIN_IN,
    marginLeft: MARGIN_IN,
    pageRanges: "1",
    scale: 1,
    transferMode: "ReturnAsStream",
  });
  if (!stream) throw new Error("printToPDF returned no stream handle");
  writeFileSync(outPath, await readStream(page, stream));
}

async function screenshotPdf(page, outPath, widthPx, heightPx, tempDir) {
  const screenshot = await page.send("Page.captureScreenshot", {
    format: "png",
    fromSurface: true,
    captureBeyondViewport: true,
    clip: {
      x: 0,
      y: 0,
      width: widthPx,
      height: heightPx,
      scale: 1,
    },
  });
  const pngPath = path.join(tempDir, `${path.basename(outPath, ".pdf")}.png`);
  writeFileSync(pngPath, Buffer.from(screenshot.data, "base64"));

  const magick = findExecutable("magick") ?? findExecutable("convert");
  if (!magick) {
    throw new Error("ImageMagick is required for screenshot PDF fallback. Install `magick` or rerun with --mode print.");
  }
  await run(magick, [pngPath, "-units", "PixelsPerInch", "-density", String(DEFAULT_DENSITY), outPath]);
}

async function pageCount(pdfPath) {
  const pdfinfo = findExecutable("pdfinfo");
  if (pdfinfo) {
    try {
      const out = await run(pdfinfo, [pdfPath], { capture: true });
      const match = out.match(/^Pages:\s+(\d+)/m);
      if (match) return Number(match[1]);
    } catch {
      // Fall through to the lightweight parser.
    }
  }

  const text = readFileSync(pdfPath, "latin1");
  const matches = text.match(/\/Type\s*\/Page\b/g);
  return matches ? matches.length : null;
}

function sidecarPath(outPath, suffix) {
  return path.join(path.dirname(outPath), `${path.basename(outPath, ".pdf")}${suffix}.pdf`);
}

async function convertOne(chrome, file, args) {
  const outPath = outputPathFor(file, args);
  mkdirSync(path.dirname(outPath), { recursive: true });
  const tempDir = mkdtempSync(path.join(tmpdir(), "html-single-page-pdf-file-"));
  const { page, heightPx } = await openPage(chrome, file, args.width);
  const result = {
    input: file,
    output: outPath,
    widthPx: args.width,
    heightPx,
    mode: args.mode,
    pages: null,
    fallback: null,
  };

  try {
    if (args.mode === "screenshot") {
      await screenshotPdf(page, outPath, args.width, heightPx, tempDir);
      result.pages = await pageCount(outPath);
      return result;
    }

    await printPdf(page, outPath, args.width, heightPx);
    result.pages = await pageCount(outPath);

    if (args.mode === "auto" && result.pages && result.pages > 1) {
      const chromeLongPath = sidecarPath(outPath, "-chrome-long");
      writeFileSync(chromeLongPath, readFileSync(outPath));
      await screenshotPdf(page, outPath, args.width, heightPx, tempDir);
      result.fallback = "screenshot";
      result.chromeLongOutput = chromeLongPath;
      result.pages = await pageCount(outPath);
    }

    return result;
  } finally {
    page.close();
    rmSync(tempDir, { recursive: true, force: true });
  }
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: options.capture ? ["ignore", "pipe", "pipe"] : "inherit" });
    let stdout = "";
    let stderr = "";
    if (options.capture) {
      child.stdout.on("data", (chunk) => {
        stdout += chunk.toString();
      });
      child.stderr.on("data", (chunk) => {
        stderr += chunk.toString();
      });
    }
    child.on("exit", (code) => {
      if (code === 0) resolve(stdout);
      else reject(new Error(`${command} ${args.join(" ")} failed with code ${code}${stderr ? `: ${stderr}` : ""}`));
    });
  });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const files = collectHtmlFiles(args.inputs);
  if (files.length === 0) {
    throw new Error("No .html files found");
  }

  const chrome = await launchChrome();
  const results = [];
  try {
    for (const file of files) {
      results.push(await convertOne(chrome, file, args));
    }
  } finally {
    stopChrome(chrome);
  }

  console.log(JSON.stringify(results, null, 2));
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
