// Keeps the maintainer benchmarks polite on a PC that is in use:
// one test browser at a time, at most 3 tabs, enough free memory, low priority.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const GB = 1024 ** 3;
export const MAX_TABS = 3;
export const START_FREE_GB = 4;
export const PAUSE_FREE_GB = 2;
const LOCK = path.join(os.tmpdir(), "adgecko-blockbench.lock");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const freeGB = () => Math.round((os.freemem() / GB) * 10) / 10;
export const tabs = (n) => Math.max(1, Math.min(MAX_TABS, Number(n) || MAX_TABS));
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };
export async function waitForMemory(gb, maxMs, label) {
  const end = Date.now() + maxMs; let said = false;
  while (freeGB() < gb) {
    if (!said) { console.log(`${label}: ${freeGB()} GB free, waiting for ${gb} GB`); said = true; }
    if (Date.now() > end) throw new Error(`only ${freeGB()} GB free, ${gb} GB needed`);
    await sleep(5000);
  }
}
export async function startGuard() {
  try { fs.writeFileSync(LOCK, String(process.pid), { flag: "wx" }); } catch {
    const pid = Number(fs.readFileSync(LOCK, "utf8"));
    if (pid && alive(pid)) throw new Error(`another benchmark runs (process ${pid}); one at a time`);
    fs.writeFileSync(LOCK, String(process.pid));
  }
  process.on("exit", () => { try { fs.rmSync(LOCK, { force: true }); } catch { /* next run takes it over */ } });
  // The browser inherits this, so the owner's own programs go first.
  try { os.setPriority(0, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* not fatal */ }
  await waitForMemory(START_FREE_GB, 15 * 60000, "start");
}
