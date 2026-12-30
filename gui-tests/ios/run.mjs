#!/usr/bin/env node
// Markdown editing on an iPhone: taps, focus, keyboard, caret and scrolling, against a model of iOS (model.js).
// LOCAL ONLY: not in CI, not in `npm run suite`. See README.md.
//   npm run test:ios                         all scenarios in Chromium and WebKit
//   npm run test:ios -- --engine webkit      one engine
//   npm run test:ios -- --grep "table"       scenarios whose name matches
//   npm run test:ios -- --base-url <url>     an app already served there (a development-mode build: window.kubus)
//   npm run test:ios -- --log                each scenario's timeline, also of those that pass
//   npm run test:ios -- --shard 1/2          half of them
//   npm run test:ios -- --workers 4 --list
import { spawn, execSync } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync, readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { scenarios, Driver } from "./scenarios.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../..");
const args = process.argv.slice(2);
const opt = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
const grep = new RegExp(opt("grep", "."), "i");
const engines = opt("engine", "chromium,webkit").split(",");
const workers = Number(opt("workers", 5));
const port = Number(opt("port", 1447));
const base = opt("base-url", `http://localhost:${port}`).replace(/\/$/, "");

// --shard 1/2: one half of them, so a run can be split over several.
const [shard, shards] = opt("shard", "1/1").split("/").map(Number);
const picked = scenarios.filter((s) => grep.test(s.name)).filter((_, i) => i % shards === shard - 1);
if (args.includes("--list")) {
  for (const s of picked) console.log(s.name);
  process.exit(0);
}

/** Playwright: the repo's own if it has one, else the one inside the global playwright-cli. */
function playwright() {
  const require = createRequire(import.meta.url);
  try {
    return require("playwright-core");
  } catch {
    const global = execSync("npm root -g").toString().trim();
    for (const dir of [global, "/usr/lib/node_modules"]) {
      const at = join(dir, "@playwright/cli/node_modules/playwright-core");
      if (existsSync(at)) return require(at);
    }
    throw new Error("No Playwright found: npm install -g @playwright/cli");
  }
}

const vite = (a, o = {}) => spawn(process.execPath, [join(root, "node_modules/vite/bin/vite.js"), ...a], { cwd: root, ...o });
let server = null;
async function serve() {
  if (args.includes("--base-url")) return;
  const out = join(root, "gui-tests/.build-ios");
  const t0 = Date.now();
  let text = "";
  const build = vite(["build", "--config", "app/vite.config.ts", "--mode", "development", "--outDir", out, "--emptyOutDir"], { env: { ...process.env, NODE_ENV: "development" } });
  build.stdout.on("data", (d) => (text += d));
  build.stderr.on("data", (d) => (text += d));
  if (await new Promise((r) => build.on("close", r))) throw new Error(`The build failed:\n${text.slice(-3000)}`);
  console.log(`Built in ${Math.round((Date.now() - t0) / 1000)} s`);
  server = vite(["preview", "--config", "app/vite.config.ts", "--outDir", out, "--port", String(port), "--strictPort"], { stdio: "ignore" });
  for (let i = 0; i < 60; i++) {
    if (await fetch(base).then((r) => r.ok, () => false)) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Nothing answers at ${base}`);
}

// The GUI suite's own seeding and content (plain scripts sharing one scope).
const seedInPage = new Function(`${readFileSync(join(here, "../lib/data.js"), "utf8")}\nreturn __seedInPage;`)();
const model = readFileSync(join(here, "model.js"), "utf8");

async function runOne(engine, s) {
  // A profile of its own on disk: WebKit has no OPFS (the app's database) in a private context.
  const profile = mkdtempSync(join(tmpdir(), "kubus-ios-"));
  // A browser may fail to start on a busy machine: tried again, then the scenario counts as failed.
  const launch = () => pw[engine].launchPersistentContext(profile, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1, reducedMotion: "reduce" });
  let context;
  try {
    context = await launch().catch(launch);
  } catch (e) {
    return { engine, name: s.name, problems: [`the browser didn't start: ${e.message.split("\n")[0]}`], log: [], ms: 0 };
  }
  const d = new Driver({ context, engine, base, seedInPage, model, ios: s.ios });
  const t0 = Date.now();
  try {
    await Promise.race([
      (async () => {
        await d.start(s);
        await s.run(d);
      })(),
      new Promise((_, no) => setTimeout(() => no(new Error("Timed out after 45 s")), 45000)),
    ]);
  } catch (e) {
    d.problems.push(`${e.message.split("\n").slice(0, 3).join(" ")}`);
  }
  const log = await d.page?.evaluate(() => window.__ios?.log ?? []).catch(() => []);
  if (d.problems.length) {
    mkdirSync(join(root, "gui-tests/report-ios"), { recursive: true });
    await d.page?.screenshot({ path: join(root, "gui-tests/report-ios", `${engine}-${s.name.replace(/[^a-z0-9]+/gi, "-")}.png`) }).catch(() => {});
  }
  await context.close().catch(() => {});
  rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
  return { engine, name: s.name, problems: d.problems, log: log ?? [], ms: Date.now() - t0 };
}

const pw = playwright();
let failed = 0;
const results = [];
try {
  await serve();
  const t0 = Date.now();
  const queue = picked.flatMap((s) => engines.map((engine) => ({ engine, s })));
  await Promise.all(Array.from({ length: workers }, async () => {
    for (let job; (job = queue.shift()); ) {
      const r = await runOne(job.engine, job.s);
      results.push(r);
      if (r.problems.length) failed++;
      console.log(`${r.problems.length ? "FAIL" : "ok  "} ${r.engine.padEnd(8)} ${r.name} (${(r.ms / 1000).toFixed(1)} s)`);
      for (const p of r.problems) console.log(`       - ${p}`);
      if (args.includes("--log")) for (const l of r.log) console.log(`         ${l}`);
    }
  }));
  mkdirSync(join(root, "gui-tests/report-ios"), { recursive: true });
  writeFileSync(join(root, "gui-tests/report-ios/results.json"), JSON.stringify(results, null, 1));
  console.log(`\n${results.length - failed} of ${results.length} passed in ${Math.round((Date.now() - t0) / 1000)} s`);
} finally {
  server?.kill();
}
process.exit(failed ? 1 : 0);
