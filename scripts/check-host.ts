/** Can this host run the paper worker? Prints one line per requirement; exits 1 when a required one fails. No keys, public endpoints only. */
import { statfsSync } from "node:fs";
import { freemem, totalmem } from "node:os";

const get = async (url: string) => {
  const started = Date.now();
  const response = await fetch(url, { signal: AbortSignal.timeout(8_000) });
  return { status: response.status, ms: Date.now() - started, body: response.ok ? await response.json() as Record<string, unknown> : null };
};
let failed = false;
const line = (ok: boolean, required: boolean, text: string) => { if (!ok && required) failed = true; console.log(`${ok ? "OK  " : required ? "FAIL" : "WARN"} ${text}`); };

async function main() {
  const [major] = process.versions.node.split(".").map(Number);
  line(major >= 22, true, `Node ${process.versions.node} (needs 22 or newer)`);
  line(totalmem() >= 0.9e9, true, `Memory ${(totalmem() / 1e9).toFixed(1)} GB, ${(freemem() / 1e9).toFixed(1)} GB free (needs 1 GB)`);
  const disk = statfsSync(".");
  line(disk.bavail * disk.bsize >= 5e9, true, `Disk ${(disk.bavail * disk.bsize / 1e9).toFixed(0)} GB free (needs 5 GB)`);
  for (const [name, url, required] of [
    ["Binance spot", "https://data-api.binance.vision/api/v3/time", true],
    ["Gate futures", "https://api.gateio.ws/api/v4/futures/usdt/contracts/BTC_USDT", true],
    ["Binance futures (Gate is used without it)", "https://fapi.binance.com/fapi/v1/time", false],
  ] as const) {
    try {
      const { status, ms, body } = await get(url);
      line(status === 200, required, `${name}: HTTP ${status}, ${ms} ms`);
      if (name === "Binance spot" && typeof body?.serverTime === "number") {
        const skew = Math.abs(Date.now() - ms / 2 - body.serverTime);
        line(skew < 1_000, true, `Clock ${skew.toFixed(0)} ms from the exchange (needs below 1000; enable NTP)`);
      }
    } catch (error) { line(false, required, `${name}: ${error instanceof Error ? error.message : "unreachable"}`); }
  }
  process.exit(failed ? 1 : 0);
}
void main();
