// @ts-check
// The room behind the Live page: a Durable Object that knows who is in the maze right now.
// Every trap says when a visit begins and when it is over (beside.js), and the room passes
// both on to the pages that are open. All it holds is who is inside. The record of a visit
// is written elsewhere, as ever (record.js), and without a room the page works as it did.
//
// Cloudflare counts the time a room is busy. One that only waits can be put to sleep and
// costs none, with its connections kept. So there is no timer in here and no connection
// that is held awake: what is overdue is looked at whenever something else happens.
//
// This file is loaded with every request of the Worker, so it brings nothing along: what
// draws a visit is fetched once somebody watches.

//   day      uses in a day. Cloudflare gives 100,000 requests and as many rows to write, so a
//            message is one use at least, and one for each row it writes. A visit that comes
//            in pays for the row of its end as well: whoever is inside can always be let out
//   one      how many of them one other account may have, and others: all of those together
//   many     so many uses at most are saved ahead, as a room that slept forgets the rest
//   inside   visits at the same time, theirs of all other accounts, each of one of those
//   open     how long a page may stay connected before it has to show its session again
//   slack    how long after its latest end a visit whose end was never told is dropped
export const ROOM = { name: "live", day: 80000, one: 30000, others: 40000, many: 100, inside: 500, theirs: 300, each: 200, pages: 20, open: 600000, slack: 30000, longest: 3600000, rules: 300000, own: 30000, body: 200000 };
// Why a page's connection was ended: its time is up, it may not listen any more, or it is off.
export const ENDS = { again: 4001, out: 4003, off: 4004 };

const dayOf = (now) => new Date(now).toISOString().slice(0, 10);
const json = (body, status = 200) => Response.json(body, { status });

export class LiveRoom {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.sql = ctx.storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS visits (id INTEGER PRIMARY KEY, account INTEGER NOT NULL, until INTEGER NOT NULL, visit TEXT NOT NULL)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS state (one INTEGER PRIMARY KEY, day TEXT NOT NULL, used TEXT NOT NULL, off INTEGER NOT NULL)");
    const [state] = this.sql.exec("SELECT * FROM state").toArray();
    this.day = state ? String(state.day) : "";
    // Uses by account, 0 for this one, and up to where they are saved already.
    /** @type {Record<string, number>} */
    this.saved = state ? JSON.parse(String(state.used)) : {};
    this.used = { ...this.saved };
    this.ahead = 1;
    this.off = Boolean(state && Number(state.off));
    /** @type {Map<number, any>} */
    this.inside = new Map(this.sql.exec("SELECT visit FROM visits").toArray().map((row) => JSON.parse(String(row.visit))).map((v) => [v.id, v]));
    /** @type {any} */
    this.words = null;
    /** @type {any} */
    this.own = null;
    // How often connections were ended from outside, for one that is just being made.
    this.ends = 0;
  }

  // Only the Workers that are bound to the room can call it. It has no address.
  async fetch(request) {
    const what = new URL(request.url).pathname;
    const now = Date.now();
    if (what === "/socket") return this.join(request, now);
    if (what === "/state") return json(this.said(now));
    if (request.method !== "POST") return json({ error: "form" }, 405);
    const said = await request.text();
    if (said.length > ROOM.body) return json({ error: "large" }, 413);
    /** @type {{ enter?: any[], leave?: any[], who?: string, session?: string, account?: number, on?: boolean } | null} */
    let asked = null;
    try { asked = JSON.parse(said); } catch {}
    if (!asked || typeof asked !== "object") return json({ error: "form" }, 400);
    if (what === "/visits") return this.visits(asked, now);
    this.ends++;
    if (what === "/close") return json({ closed: this.end((at) => (asked.who ? at.who === asked.who : Boolean(asked.session) && at.session === asked.session), ENDS.out) });
    // What an account said is not to be believed any more, or belongs to it no longer.
    if (what === "/forget") {
      const those = [...this.inside.values()].filter((v) => v.account && v.account === asked.account);
      for (const v of those) this.drop(v.id);
      // The pages come back at once, and see who is left.
      if (those.length) this.end(() => true, ENDS.again);
      return json({ forgot: those.length });
    }
    if (what === "/switch") {
      this.off = asked.on !== true;
      if (this.off) {
        this.sql.exec("DELETE FROM visits");
        this.inside.clear();
        this.end(() => true, ENDS.off);
      }
      this.save(now);
      return json(this.said(now));
    }
    return json({ error: "nothing" }, 404);
  }

  said(now) {
    return { on: !this.off, count: this.day === dayOf(now) ? this.total() : 0, most: ROOM.day, inside: this.inside.size, pages: this.pages().length };
  }
  save(now) {
    this.sql.exec("INSERT OR REPLACE INTO state (one, day, used, off) VALUES (1, ?, ?, ?)", this.day || dayOf(now), JSON.stringify(this.saved), this.off ? 1 : 0);
  }
  total() {
    return Object.values(this.used).reduce((sum, n) => sum + n, 0);
  }
  // What is saved is never less than what was used, and never much more than twice that.
  use(account, n, now) {
    this.used[account] = (this.used[account] || 0) + n;
    if (this.used[account] <= (this.saved[account] || 0)) return;
    // Saving is a use too.
    this.used[account]++;
    this.ahead = Math.min(ROOM.many, this.ahead * 2);
    this.saved[account] = this.used[account] + this.ahead;
    this.save(now);
  }

  // ---- who comes and goes ----------------------------------------------------------

  /** @type {(asked: { enter?: any[], leave?: any[] }, now: number) => Promise<Response>} */
  async visits({ enter = [], leave = [] }, now) {
    if (this.off) return json({ off: true }, 403);
    if (this.day !== dayOf(now)) [this.day, this.used, this.saved] = [dayOf(now), {}, {}];
    if (this.total() >= ROOM.day) {
      // The pages would go on saying that they are live.
      this.end(() => true, ENDS.off);
      return json({ full: true }, 429);
    }
    this.sweep(now);
    // One message is always of one account.
    const account = Number((enter[0] || leave[0] || {}).account) || 0;
    // Another account can't use up what is here for all. What has left may always be told.
    const spent = account > 0 && (this.used[account] >= ROOM.one || this.total() - (this.used[0] || 0) >= ROOM.others);
    const came = [];
    for (const v of spent ? [] : enter) {
      if (this.inside.has(v.id) || this.inside.size >= ROOM.inside) continue;
      if (account) {
        const theirs = [...this.inside.values()].filter((other) => other.account);
        if (theirs.length >= ROOM.theirs || theirs.filter((other) => other.account === account).length >= ROOM.each) continue;
      }
      const visit = { ...v, until: Math.min(v.until, now + ROOM.longest) };
      this.sql.exec("INSERT OR REPLACE INTO visits (id, account, until, visit) VALUES (?, ?, ?, ?)", visit.id, visit.account, visit.until, JSON.stringify(visit));
      this.inside.set(visit.id, visit);
      came.push(visit);
    }
    for (const v of leave) this.drop(v.id);
    this.use(account, Math.max(1, came.length * 2), now);
    await this.tell(came, leave, now);
    return json({ watching: !spent && this.pages().length > 0 });
  }
  drop(id) {
    if (this.inside.delete(id)) this.sql.exec("DELETE FROM visits WHERE id = ?", id);
  }
  // The word that somebody has left can get lost. Nobody stays longer than they can.
  sweep(now) {
    for (const v of [...this.inside.values()]) if (v.until + ROOM.slack < now) this.drop(v.id);
  }

  // ---- the pages -------------------------------------------------------------------

  // The dashboard has looked at who asks, and says so in these headers (live.js).
  async join(request, now) {
    if (this.off) return json({ off: true }, 403);
    if (this.day === dayOf(now) && this.total() >= ROOM.day) return json({ full: true }, 429);
    if ((request.headers.get("upgrade") || "").toLowerCase() !== "websocket") return json({ error: "form" }, 426);
    const ends = this.ends;
    const draw = await this.ready(now);
    // Much can happen while that is read. Whoever was sent away meanwhile, or whatever was
    // switched off, is looked at anew when the page asks again. From here on nothing waits.
    if (!draw || ends !== this.ends) return json({ error: "later" }, 503);
    this.end((at) => at.until <= now, ENDS.again);
    if (this.pages().length >= ROOM.pages) return json({ full: true }, 429);
    this.sweep(now);
    // @ts-ignore
    const [mine, theirs] = Object.values(new WebSocketPair());
    const at = { who: request.headers.get("x-room-who") || "", session: request.headers.get("x-room-session") || "", account: request.headers.get("x-room-account") || "", until: Math.min(now + ROOM.open, Number(request.headers.get("x-room-until")) || 0) };
    this.ctx.acceptWebSocket(theirs);
    theirs.serializeAttachment(at);
    this.send(theirs, { now: Date.now(), list: draw([...this.inside.values()]).filter((b) => shows(at, b)) });
    // @ts-ignore
    return new Response(null, { status: 101, webSocket: mine });
  }
  send(ws, body) {
    try {
      ws.send(JSON.stringify(body));
    } catch {
      // Gone in this very moment.
    }
  }
  // Those that are connected. One that is just being closed may still be on the list.
  pages() {
    return this.ctx.getWebSockets().filter((ws) => ws.readyState === undefined || ws.readyState === 1);
  }
  // Ends the connections that it says so of, and how many those were.
  end(which, code) {
    let n = 0;
    for (const ws of this.pages()) {
      if (!which(ws.deserializeAttachment() || {})) continue;
      n++;
      try {
        ws.close(code, "");
      } catch {}
    }
    return n;
  }
  async tell(enter, leave, now) {
    this.end((at) => !(at.until > now), ENDS.again);
    if (!(enter.length || leave.length) || !this.pages().length) return;
    const draw = await this.ready(now);
    // They go by the records until it can be read again.
    if (!draw) return void this.end(() => true, ENDS.again);
    const [came, went] = [draw(enter), draw(leave)];
    // Asked for again: drawing may have waited, and somebody may have been sent away.
    for (const ws of this.pages()) {
      const at = ws.deserializeAttachment() || {};
      const [a, b] = [came.filter((one) => shows(at, one)), went.filter((one) => shows(at, one))];
      if (a.length || b.length) this.send(ws, { now: Date.now(), enter: a, leave: b });
    }
  }
  // As the page draws them (drawnFrom in live.js), without the owner's own visits. What was
  // decided about names is read again after a while, and much sooner whose addresses are left
  // out. Null where that can't be read, as nobody knows then whom it would show.
  async ready(now) {
    const words = import("./room-words.js");
    if (!this.words || now - this.words.at > ROOM.rules) this.words = { at: now, made: words.then(({ wordsFor }) => wordsFor(this.env)) };
    if (!this.own || now - this.own.at > ROOM.own) this.own = { at: now, made: words.then(({ ownOf }) => ownOf(this.env)) };
    try {
      const [draw, own] = await Promise.all([this.words.made, this.own.made]);
      return (visits) => draw(visits, own);
    } catch (err) {
      this.words = this.own = null;
      console.log("labyrinth", "the room could not draw:", String(err && err.message));
      return null;
    }
  }

  // A page has nothing to say.
  webSocketMessage(ws) {
    ws.close(1008, "");
  }
  webSocketClose(ws) {
    try {
      ws.close();
    } catch {}
  }
  webSocketError() {}
}
// Whether a page that shows one account, or this one, or all of them shows this visit.
const shows = (at, b) => !at.account || at.account === "all" || String(b.account || "home") === at.account;
