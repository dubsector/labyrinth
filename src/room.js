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

//   day      messages in a day. Cloudflare gives 100,000, and as many rows to write; each
//            message writes one at most, and the count of them is saved now and then
//   inside   visits at the same time, each of them from one other account
//   open     how long a page may stay connected before it has to show its session again
//   slack    how long after its latest end a visit whose end was never told is dropped
export const ROOM = { name: "live", day: 80000, saved: 10000, many: 100, inside: 500, each: 200, pages: 20, open: 600000, slack: 30000, longest: 3600000, rules: 300000, body: 200000 };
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
    this.sql.exec("CREATE TABLE IF NOT EXISTS state (one INTEGER PRIMARY KEY, day TEXT NOT NULL, count INTEGER NOT NULL, off INTEGER NOT NULL)");
    const [state] = this.sql.exec("SELECT * FROM state").toArray();
    this.day = state ? String(state.day) : "";
    this.count = state ? Number(state.count) : 0;
    this.off = Boolean(state && Number(state.off));
    this.savedAt = 0;
    this.unsaved = 0;
    /** @type {Map<number, any>} */
    this.inside = new Map(this.sql.exec("SELECT visit FROM visits").toArray().map((row) => JSON.parse(String(row.visit))).map((v) => [v.id, v]));
    /** @type {any} */
    this.words = null;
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
    let asked = null;
    try { asked = JSON.parse(said); } catch {}
    if (!asked || typeof asked !== "object") return json({ error: "form" }, 400);
    if (what === "/visits") return this.visits(asked, now);
    if (what === "/close") return json({ closed: this.end((at) => (asked.who ? at.who === asked.who : Boolean(asked.session) && at.session === asked.session), ENDS.out) });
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
    return { on: !this.off, count: this.day === dayOf(now) ? this.count : 0, most: ROOM.day, inside: this.inside.size, pages: this.pages().length };
  }
  save(now) {
    this.savedAt = now;
    this.unsaved = 0;
    this.sql.exec("INSERT OR REPLACE INTO state (one, day, count, off) VALUES (1, ?, ?, ?)", this.day || dayOf(now), this.count, this.off ? 1 : 0);
  }

  // ---- who comes and goes ----------------------------------------------------------

  async visits({ enter = [], leave = [] }, now) {
    if (this.off) return json({ off: true }, 403);
    if (this.day !== dayOf(now)) [this.day, this.count] = [dayOf(now), 0];
    if (this.count >= ROOM.day) return json({ full: true }, 429);
    this.count++;
    // A room that was asleep has forgotten what it did not save, so the first message saves.
    if (++this.unsaved >= ROOM.many || now - this.savedAt >= ROOM.saved || this.count === ROOM.day) this.save(now);
    this.sweep(now);
    const came = [];
    for (const v of enter) {
      if (this.inside.has(v.id) || this.inside.size >= ROOM.inside) continue;
      if (v.account && [...this.inside.values()].filter((other) => other.account === v.account).length >= ROOM.each) continue;
      const visit = { ...v, until: Math.min(v.until, now + ROOM.longest) };
      this.sql.exec("INSERT OR REPLACE INTO visits (id, account, until, visit) VALUES (?, ?, ?, ?)", visit.id, visit.account, visit.until, JSON.stringify(visit));
      this.inside.set(visit.id, visit);
      came.push(visit);
    }
    for (const v of leave) this.drop(v.id);
    await this.tell(came, leave, now);
    return json({ watching: this.pages().length > 0 });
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
    if ((request.headers.get("upgrade") || "").toLowerCase() !== "websocket") return json({ error: "form" }, 426);
    this.end((at) => at.until <= now, ENDS.again);
    if (this.pages().length >= ROOM.pages) return json({ full: true }, 429);
    // @ts-ignore
    const [mine, theirs] = Object.values(new WebSocketPair());
    const at = { who: request.headers.get("x-room-who") || "", session: request.headers.get("x-room-session") || "", account: request.headers.get("x-room-account") || "", until: now + ROOM.open };
    this.ctx.acceptWebSocket(theirs);
    theirs.serializeAttachment(at);
    this.sweep(now);
    const list = await this.drawn([...this.inside.values()], now);
    this.send(theirs, { now: Date.now(), list: list.filter((b) => shows(at, b)) });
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
    const [came, went] = await Promise.all([this.drawn(enter, now), this.drawn(leave, now)]);
    // Asked for again: drawing may have waited, and somebody may have been sent away.
    for (const ws of this.pages()) {
      const at = ws.deserializeAttachment() || {};
      const [a, b] = [came.filter((one) => shows(at, one)), went.filter((one) => shows(at, one))];
      if (a.length || b.length) this.send(ws, { now: Date.now(), enter: a, leave: b });
    }
  }
  // As the page draws them (drawnFrom in live.js), without the owner's own visits. What was
  // decided about names, and whose addresses are left out, is read again after a while.
  async drawn(visits, now) {
    if (!visits.length) return [];
    if (!this.words || now - this.words.at > ROOM.rules) this.words = { at: now, made: import("./room-words.js").then(({ wordsFor }) => wordsFor(this.env)) };
    try {
      return (await this.words.made)(visits);
    } catch (err) {
      this.words = null;
      console.log("labyrinth", "the room could not draw:", String(err && err.message));
      return [];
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
