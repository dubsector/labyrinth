// How long the Activity page takes to build, in Node: 500 made-up rows for
// every table, 50 runs, the median. Run it before and after a change to
// anything that runs per row: "node tools/bench.mjs".
import { report } from "../src/report.js";
import { world, answers, runner } from "./fixtures.mjs";

const ROWS = 500;
const RUNS = 50;
const now = Math.floor(Date.UTC(2026, 11, 20, 14) / 1000);
const results = answers(world({ now, probes: ROWS, wide: true }), { recent: ROWS });
const run = runner(results);
const options = { dataset: "labyrinth", base: "/lab", exportBase: "/lab/export", range: "7d", site: "", rules: null, except: "" };

let size = 0;
const once = async () => {
  const start = performance.now();
  size = (await report(run, options)).length;
  return performance.now() - start;
};
// A few runs first, so the timing is of warmed-up code.
for (let i = 0; i < 10; i++) await once();
const times = [];
for (let i = 0; i < RUNS; i++) times.push(await once());
times.sort((a, b) => a - b);
const at = (share) => times[Math.min(RUNS - 1, Math.floor(RUNS * share))].toFixed(2);
console.log(`activity page, ${ROWS} rows per table, ${RUNS} runs: median ${at(0.5)} ms, fastest ${times[0].toFixed(2)} ms, 90th percentile ${at(0.9)} ms, ${size} characters`);
