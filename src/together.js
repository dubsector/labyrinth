// Which addresses asked for the same things in the same minutes, for the
// campaigns (gangs.js). Being there at the same time is what every scanner does
// when a name is new, so that never ties two together by itself: it takes one
// thing more, and on a name of less than an hour old it takes two.
import { networkOf } from "./budget.js";
import { oneSite, normalizeSites } from "./sites-list.js";

export const TOGETHER = { window: 120, paths: 3, share: 0.6, quiet: 3600, steady: 5, span: 30, fresh: 3600, rows: 5000, meetings: 40000, kept: 300, hours: 48, days: 14 };
const bare = (host) => String(host || "").toLowerCase().replace(/^www\./, "");
const keyOf = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);

// When each name began to answer, in seconds, by host.
export function namesSince(doc) {
  const out = new Map();
  for (const s of normalizeSites(doc).sites) {
    out.set(s.host, Math.floor(s.at / 1000));
    for (const n of s.names || []) out.set(`${n.name}.${s.host}`, Math.floor(n.at / 1000));
  }
  return out;
}

// The visits of every address: what it asked one site for until it was quiet for
// an hour. rows { ip, site, path, at }
export function visitsOf(rows) {
  const by = new Map();
  const sorted = rows.map((r) => ({ ip: String(r.ip), site: bare(r.site), path: String(r.path), at: Number(r.at) || 0 })).filter((r) => r.at > 0).sort((a, b) => a.at - b.at);
  const all = [];
  for (const r of sorted) {
    const key = `${r.ip}|${r.site}`;
    let v = by.get(key);
    if (!v || r.at - v.last > TOGETHER.quiet) {
      v = { id: all.length, ip: r.ip, site: r.site, first: r.at, last: r.at, paths: new Set() };
      by.set(key, v);
      all.push(v);
    }
    v.last = r.at;
    v.paths.add(r.path);
    r.visit = v;
  }
  return { all, steps: sorted };
}

// Whether a visit of one began and ended in the same minutes as one of the other.
export const sameWave = (mine, theirs, wave) => (mine || []).some((a) => (theirs || []).some((b) => Math.abs(a.first - b.first) <= wave && Math.abs(a.last - b.last) <= wave));

// Every two visits that were together: a Map from "ip|ip" to
// [{ site, at, paths, apart, steady }]. Two on one network are not compared.
export function meetingsOf(steps, isKnown = () => true) {
  const places = new Map();
  for (const s of steps) {
    if (!isKnown(s.ip)) continue;
    const key = `${s.site}\n${s.path}`;
    if (places.has(key)) places.get(key).push(s);
    else places.set(key, [s]);
  }
  const nets = new Map();
  const net = (ip) => (nets.has(ip) ? nets.get(ip) : (nets.set(ip, networkOf(ip)), nets.get(ip)));
  const met = new Map();
  let left = TOGETHER.meetings;
  // What fewest asked for first, so that a rush for the front page cannot use up
  // all there is.
  for (const list of [...places.values()].sort((a, b) => a.length - b.length)) {
    for (let i = 0; i < list.length && left > 0; i++) {
      for (let j = i + 1; j < list.length && list[j].at - list[i].at <= TOGETHER.window; j++) {
        if (--left < 0) break;
        const [a, b] = list[i].ip < list[j].ip ? [list[i], list[j]] : [list[j], list[i]];
        if (a.ip === b.ip || net(a.ip) === net(b.ip)) continue;
        const key = `${a.visit.id}|${b.visit.id}`;
        if (!met.has(key)) met.set(key, { a: a.visit, b: b.visit, gaps: new Map() });
        const { gaps } = met.get(key);
        const had = gaps.get(a.path);
        if (!had || Math.abs(b.at - a.at) < Math.abs(had.gap)) gaps.set(a.path, { gap: b.at - a.at, at: a.at });
      }
    }
  }
  const out = new Map();
  for (const { a, b, gaps } of met.values()) {
    if (gaps.size < TOGETHER.paths || gaps.size < TOGETHER.share * Math.min(a.paths.size, b.paths.size)) continue;
    const all = [...gaps.values()];
    const each = all.map((g) => g.gap);
    const when = all.map((g) => g.at);
    const apart = each.map(Math.abs).sort((x, y) => x - y)[Math.floor(each.length / 2)];
    const at = Math.min(...when);
    // Two that each ask for everything at once are always in step, so it only
    // means something over some time.
    const steady = Math.max(...each) - Math.min(...each) <= TOGETHER.steady && Math.max(...when) - at >= TOGETHER.span;
    const key = keyOf(a.ip, b.ip);
    if (!out.has(key)) out.set(key, []);
    out.get(key).push({ site: a.site, at, paths: [...gaps.keys()], apart, steady });
  }
  return out;
}

// What two that were together have beside that: null when it is not enough, or
// { n, paths, apart, times, at, sure }. sure: more than one provider's minutes.
//   held  what an earlier run found about them: { at, times, paths, apart, sure, ok }
export function togetherness(meetings, { sameProvider, rare, since = new Map(), held = null }) {
  const met = [...(meetings || [])].sort((a, b) => a.at - b.at);
  let times = 0;
  let before = null;
  for (const m of [...(held ? [{ at: held.at, site: held.site }] : []), ...met]) {
    if (!before || m.at - before.at >= TOGETHER.quiet || oneSite(m.site) !== oneSite(before.site)) {
      if (!before || m.at > before.at) times++;
      before = m;
    }
  }
  times = Math.max(times + (held ? held.times - 1 : 0), 1);
  let best = null;
  for (const m of met) {
    const few = m.paths.some((path) => rare.has(path));
    const beside = [sameProvider, few, times > 1, m.steady].filter(Boolean).length;
    const added = since.get(m.site) || 0;
    const isNew = m.at >= added && m.at - added < TOGETHER.fresh;
    const one = { site: m.site, at: m.at, paths: m.paths.length, apart: m.apart, times, ok: beside >= (isNew ? 2 : 1), sure: few || times > 1 || m.steady };
    if (!best || one.ok > best.ok || (one.ok === best.ok && (one.sure > best.sure || (one.sure === best.sure && one.paths > best.paths)))) best = one;
  }
  if (!best && held) return { ...held, times };
  if (best && held && held.ok && !best.ok) return { ...held, times };
  return best;
}

// What is kept of it between runs, so that a campaign outlasts these two days.
export function cleanTies(list, now = Infinity) {
  const whole = (value) => Math.max(0, Math.round(Number(value) || 0));
  return (Array.isArray(list) ? list : [])
    .filter((t) => t && typeof t === "object" && /^[0-9a-f:.]{3,45}\|[0-9a-f:.]{3,45}$/.test(t.pair) && whole(t.at) && (now === Infinity || now - whole(t.at) < TOGETHER.days * 86400))
    .slice(0, TOGETHER.kept)
    .map((t) => ({ pair: t.pair, site: bare(t.site).replace(/[^a-z0-9.-]/g, "").slice(0, 253), at: whole(t.at), paths: whole(t.paths), apart: whole(t.apart), times: Math.max(1, whole(t.times)), ok: t.ok === true, sure: t.sure === true }));
}
export const pairOf = keyOf;
