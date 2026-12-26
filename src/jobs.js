// Exports that have to be prepared first. Whoever asks for one is told to come
// back in half a minute, and again, for about ten minutes, until there is a
// small file. The waiting is done by the client between its requests, so it
// costs next to nothing here. Used by the made-up company's API (api.js).
//
// It ends: after nine to eleven minutes the file is there, and an hour after it
// was asked for the job is gone. Nothing is stored. A job's name holds the time
// it began, sealed for its host, and how far it is comes from the clock. What a
// copy of the Worker remembers for a while is who asked when, to give the same
// job again and to turn away whoever comes back too soon. Without it a client is
// only treated more kindly.
import { hmac } from "./hmac.js";
import { hashUnit } from "./pacing.js";

export const COME_BACK = 30;
const KIND = 5; // Seconds somebody may be early.
const GONE = 3600;
const text = new TextEncoder();
const hex = (bytes, count) => Array.from(bytes.subarray(0, count), (b) => b.toString(16).padStart(2, "0")).join("");
const seal = (secret, host, began) => hmac(secret, text.encode(`slow job|${host}|${began}`));
const NAME = /^([0-9a-f]{8})([0-9a-f]{12})$/;

const MOST = 500;
const started = new Map(); // who asked, as a hash: { job, began }
const asked = new Map(); //   job: { at, times }
function keep(map, key, value) {
  map.delete(key);
  map.set(key, value);
  if (map.size > MOST) map.delete(map.keys().next().value);
}
export const forgetJobs = () => void (started.clear(), asked.clear());

// The job for whoever shows this key: the one it has, or a new one.
export function startJob({ secret, host, key, now, look = false }) {
  const who = hex(hmac(secret, text.encode(`job of|${host}|${key}`)), 12);
  const had = started.get(who);
  const seconds = Math.floor(now / 1000);
  if (had && seconds - had.began < GONE) return { job: had.job, again: true };
  const began = seconds.toString(16).padStart(8, "0");
  const job = `${began}${hex(seal(secret, host, began), 6)}`;
  if (!look) keep(started, who, { job, began: seconds });
  return { job, again: false };
}

// How far a job is, in percent. It moves in uneven steps, and somewhere in the
// middle it stands still for longer than three visits. All of it goes by the name.
export function progressAt(name, elapsed) {
  const some = (what, most) => Math.floor(hashUnit(`${name}|${what}`) * most);
  const whole = 540 + some("whole", 121);
  if (elapsed >= whole) return 100;
  const still = 100;
  const from = Math.floor(whole * (0.25 + some("still", 40) / 100));
  const moved = elapsed < from ? elapsed : elapsed < from + still ? from : elapsed - still;
  const step = Math.floor((moved / (whole - still)) * 15);
  return Math.round((100 * step) / 15) + (step ? some(step, 5) : 0);
}

// What a job's address says: null for a name that is not one of ours, or
// { state: "gone" | "early" | "running" | "done", progress, wait, times }.
export function jobAt(name, { secret, host, now, look = false }) {
  const m = NAME.exec(name);
  if (!m) return null;
  const elapsed = Math.floor(now / 1000) - parseInt(m[1], 16);
  if (hex(seal(secret, host, m[1]), 6) !== m[2] || elapsed < 0) return null;
  if (elapsed >= GONE) return { state: "gone", progress: 0, wait: 0, times: 0 };
  const last = asked.get(name) || { at: 0, times: 0 };
  const since = Math.floor((now - last.at) / 1000);
  const progress = progressAt(name, elapsed);
  // Whoever is early hears that and nothing about how far it is.
  if (progress < 100 && since < COME_BACK - KIND) return { state: "early", progress: 0, wait: COME_BACK - since, times: last.times };
  if (!look) keep(asked, name, { at: now, times: last.times + 1 });
  return { state: progress < 100 ? "running" : "done", progress, wait: COME_BACK, times: last.times + 1 };
}
