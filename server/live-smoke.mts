// Explicit development-only smoke. Never imported by either plugin entry.
import { mkdir, mkdtemp, writeFile, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createNotebookProcess } from "./process";
import { spawnProcess } from "@amble/plugin/server";

const started = Date.now();
const app = fileURLToPath(new URL("../../../", import.meta.url));
const base = path.join(app, "output/research-marimo-smoke");
await mkdir(base, { recursive: true });
const root = await mkdtemp(path.join(base, "notebook-"));
const file = path.join(root, "research.py");
const pythonDirectory = path.join(
  app,
  "output/research-marimo-venv",
  process.platform === "win32" ? "Scripts" : "bin",
);
const key =
  Object.keys(process.env).find((candidate) => candidate.toLowerCase() === "path") ?? "PATH";
process.env[key] = `${pythonDirectory}${path.delimiter}${process.env[key] ?? ""}`;
await writeFile(
  file,
  `import marimo

__generated_with = "0.25.1"
app = marimo.App()

@app.cell
def _():
    import marimo as mo
    return (mo,)

@app.cell
def _(mo):
    signal = mo.ui.slider(start=0, stop=10, step=1, value=3, label="Signal")
    signal
    return (signal,)

@app.cell
def _(mo, signal):
    mo.md(f"Signal value: {signal.value}")
    return

@app.cell
def _(mo):
    mo.Html('<svg xmlns="http://www.w3.org/2000/svg" width="240" height="100" aria-label="Research plot"><path d="M10 90 L60 60 L110 75 L160 20 L220 10" stroke="blue" fill="none" /></svg>')
    return

@app.cell
def _(mo):
    mo.md("Persistence before")
    return

if __name__ == "__main__":
    app.run()
`,
);
const notebook = createNotebookProcess({
  spawn: ((...args: Parameters<typeof spawnProcess>) => {
    const child = spawnProcess(...args);
    const diagnostic = (chunk: Buffer) =>
      console.log(chunk.toString("utf8").replace(/[a-f0-9]{64}/g, "[SESSION_TOKEN_REDACTED]"));
    child.stdout?.on("data", diagnostic);
    child.stderr?.on("data", diagnostic);
    return child;
  }) as typeof spawnProcess,
});
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
try {
  await notebook.start(root, file);
  console.log(JSON.stringify({ phase: "started", state: notebook.status(), root }));
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await page.goto(notebook.open(), { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(3000);
  console.log((await page.locator("body").ariaSnapshot()).slice(0, 9000));
  await page.screenshot({ path: path.join(root, "editor-initial.png"), fullPage: true });
  const runAll = page.getByRole("button", { name: /run all/i }).first();
  if (await runAll.isVisible()) await runAll.click();
  else
    await page.keyboard.press(process.platform === "darwin" ? "Meta+Shift+r" : "Control+Shift+r");
  await page.getByText("Signal value: 3", { exact: true }).waitFor({ timeout: 30000 });
  const slider = page.getByRole("slider").first();
  await slider.focus();
  await slider.press("ArrowRight");
  await page.getByText("Signal value: 4", { exact: true }).waitFor({ timeout: 10000 });
  await page.locator('svg[aria-label="Research plot"]').waitFor();
  const editors = page.locator(".cm-content");
  const target = editors.filter({ hasText: "Persistence before" }).first();
  await target.click();
  await page.keyboard.press(process.platform === "darwin" ? "Meta+a" : "Control+a");
  await page.keyboard.insertText("Persistence after");
  await page.keyboard.press(process.platform === "darwin" ? "Meta+s" : "Control+s");
  const savedDeadline = Date.now() + 10000;
  while (!(await readFile(file, "utf8")).includes("Persistence after")) {
    if (Date.now() > savedDeadline) throw new Error("Editor did not persist the edited .py cell");
    await page.waitForTimeout(100);
  }
  await page.screenshot({ path: path.join(root, "editor-widget-edited.png"), fullPage: true });
  await browser.close();
  browser = undefined;
  await notebook.stop();
  if (notebook.status() !== "stopped") throw new Error("Owned notebook did not stop");
  await notebook.start(root, file);
  browser = await chromium.launch({ headless: true });
  const recovered = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await recovered.goto(notebook.open(), { waitUntil: "domcontentloaded" });
  await recovered
    .getByText("Persistence after", { exact: true })
    .last()
    .waitFor({ timeout: 15000 });
  await recovered.keyboard.press(
    process.platform === "darwin" ? "Meta+Shift+r" : "Control+Shift+r",
  );
  await recovered.getByText("Signal value: 3", { exact: true }).waitFor({ timeout: 15000 });
  await recovered.screenshot({ path: path.join(root, "editor-restarted.png"), fullPage: true });
  await browser.close();
  browser = undefined;
  await notebook.stop();
  console.log(
    JSON.stringify({
      result: "PASS",
      widget: "3 to 4",
      plot: "upstream SVG rendered",
      persistence: "edited Python cell saved",
      stopped: true,
      durationSeconds: (Date.now() - started) / 1000,
      root,
    }),
  );
} finally {
  await browser?.close();
  await notebook.stop();
}
