/**
 * One-click local run: stop the previous run, install and build when something changed, start worker + web, open the browser.
 * Double-click start.bat (Windows) or start.command (macOS), or run `npm run local`. Plain JavaScript: it runs before npm install.
 */
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join, resolve } from "node:path";

const fail = (text) => { console.error(`\n${text}`); process.exit(1); };
const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 22 || (major === 22 && minor < 13)) fail(`Node ${process.versions.node} is too old. Install Node 22 LTS or newer from https://nodejs.org`);

process.chdir(resolve(import.meta.dirname, ".."));
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const node = (...args) => spawnSync(process.execPath, args, { stdio: "inherit" }).status === 0;
const read = (file) => { try { return readFileSync(file, "utf8"); } catch { return ""; } };

mkdirSync("data", { recursive: true });
if (!existsSync(".env.local")) {
  writeFileSync(".env.local", `OPERATOR_TOKEN=${randomBytes(24).toString("hex")}\n`, { mode: 0o600 });
  console.log("Created .env.local. It holds the operator token that Settings asks for.");
}
process.loadEnvFile(".env.local");

/** Writing our pid tells the previous launcher to shut down: it polls this file. */
const OWNER = "data/start-local.pid";
writeFileSync(OWNER, String(process.pid));
await stopWorker();

const hash = (paths) => {
  const sum = createHash("sha256");
  const add = (path) => { sum.update(path); sum.update(readFileSync(path)); };
  for (const path of paths) {
    if (/\.\w+$/.test(path)) add(path);
    else for (const entry of readdirSync(path, { recursive: true, withFileTypes: true }).filter((item) => item.isFile()).map((item) => join(item.parentPath, item.name)).sort()) add(entry);
  }
  return sum.digest("hex");
};
const STAMPS = "data/start-local.json";
const stamps = JSON.parse(read(STAMPS) || "{}");
const step = (name, value, ready, label, work) => {
  if (stamps[name] === value && ready) return;
  console.log(`\n${label}`);
  if (!work()) fail(`${label} failed. The messages above say why.`);
  stamps[name] = value;
  writeFileSync(STAMPS, JSON.stringify(stamps));
};
const packages = hash(["package-lock.json"]) + process.version;
step("packages", packages, existsSync("node_modules/next"), "Installing packages (first run takes a few minutes)", () => spawnSync("npm ci --include=dev", { stdio: "inherit", shell: true }).status === 0);
step("build", packages + hash(["app", "components", "lib", "next.config.js", "postcss.config.js", "tailwind.config.js", "tsconfig.json"]), existsSync(".next/BUILD_ID"), "Building the app", () => node("node_modules/next/dist/bin/next", "build"));

console.log("\nChecking this computer");
if (!node("--import", "tsx", "scripts/check-host.ts")) console.warn("Something required failed. The app still starts, but without market data it will not trade.");

const port = await freePort();
const children = new Map();
let stopping = false;
start("worker", ["--import", "tsx", "worker/index.ts"]);
start("web", ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", String(port)]);
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, stop);
setInterval(() => { if (read(OWNER) !== String(process.pid)) { console.log("A newer start took over."); stop(); } }, 1_000);

const url = `http://localhost:${port}`;
for (let i = 0; i < 60 && !stopping; i++) {
  if (await fetch(url).then((response) => response.ok, () => false)) { ready(); break; }
  await sleep(500);
}

function ready() {
  console.log(`\nRunning: ${url}  (PAPER, no real orders)\nKeep this window open and the computer awake. Ctrl+C stops it; trades resume on the next start.\n`);
  if (process.env.BROWSER === "none") return;
  const [command, args] = process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] : [process.platform === "darwin" ? "open" : "xdg-open", [url]];
  spawn(command, args, { stdio: "ignore" }).on("error", () => {});
}

function start(name, args) {
  const child = spawn(process.execPath, args, { stdio: "inherit" });
  children.set(name, child);
  child.on("exit", (code) => {
    children.delete(name);
    if (stopping) { if (children.size === 0) process.exit(0); return; }
    console.error(`${name} stopped (code ${code}); restarting in 10 seconds`);
    setTimeout(() => { if (!stopping) start(name, args); }, 10_000);
  });
}

function stop() {
  if (stopping) return;
  stopping = true;
  console.log("Stopping; the worker finishes its current step first.");
  if (children.size === 0) process.exit(0);
  for (const child of children.values()) child.kill("SIGTERM");
}

/** The worker refreshes its lock every minute, so a fresh lock with a live pid is ours and not some other program. */
async function stopWorker() {
  const file = resolve(process.env.AT14_DB ?? "data/at14-abc.db");
  if (!existsSync(file)) return;
  const { DatabaseSync } = await import("node:sqlite");
  const holder = () => {
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      const [pid, time] = String(db.prepare("SELECT value FROM meta WHERE key = 'lock'").get()?.value ?? "0:0").split(":").map(Number);
      if (!pid || Date.now() - time > 5 * 60_000) return 0;
      try { process.kill(pid, 0); return pid; } catch { return 0; }
    } finally { db.close(); }
  };
  const pid = holder();
  if (!pid) return;
  console.log("Stopping the previous run");
  process.kill(pid, "SIGTERM");
  for (let i = 0; i < 100; i++) { if (!holder()) return; await sleep(1_000); }
  fail(`The previous worker (pid ${pid}) did not stop. Restart the computer or end that process, then start again.`);
}

/** Port 3000, waiting a moment for the previous run to release it; the next free one when another program has it. */
async function freePort() {
  const free = (candidate) => new Promise((done) => {
    const server = createServer().once("error", () => done(false));
    server.listen(candidate, "127.0.0.1", () => server.close(() => done(true)));
  });
  for (let i = 0; i < 10; i++) { if (await free(3000)) return 3000; await sleep(1_000); }
  for (let candidate = 3001; candidate < 3020; candidate++) if (await free(candidate)) return candidate;
  return fail("Ports 3000 to 3019 are all in use.");
}
