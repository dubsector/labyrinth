// What the browser does with a table on a dashboard page: sorting, the filter
// box, the count of rows shown, how wide its columns are and which are there,
// and saving the table as it stands (filtered
// and sorted) as CSV or JSON, without asking the server for anything. Also
// the bar of controls those need above each table.
//
// Almost every cell was chosen by a scanner: the path, the user agent, the
// header names. A spreadsheet runs a cell that begins like a formula, so the
// CSV made here never lets one begin that way (see csvCell).

// The controls above a table: the filter box (for a table with enough rows to
// want one), how many rows are shown out of how many there are, and the two
// buttons. id is the table's, which must also carry data-file, the name a
// saved copy gets. cut is a sentence for a list the server cut short. Only
// text of our own making is passed in here.
export function tableTools(id, count, { filter = true, cut = "" } = {}) {
  return (
    `<div class="tools" data-for="${id}">` +
    (filter ? `<input type="search" placeholder="Filter this list" aria-label="Filter this list">` : "") +
    `<span class="shown" role="status">${count} of ${count} rows</span>` +
    `<button type="button" class="btn" data-as="csv" aria-label="Save this list as CSV">CSV</button>` +
    `<button type="button" class="btn" data-as="json" aria-label="Save this list as JSON">JSON</button>` +
    (cut ? `<span class="cut">${cut}</span>` : "") +
    `</div>`
  );
}

// The part with no page in it: plain functions over values. It is kept as
// text because the page carries it inline, and the tests run this same text
// in Node (see test/export.test.mjs), so what is tested is
// what the browser gets. String.raw keeps every backslash as written.
export const EXPORT_LIB = String.raw`
// One CSV field, by RFC 4180: quoted when it holds a quote, a comma or a line
// break, with quotes doubled. A number stays a number. Text that a
// spreadsheet would take for a formula (it starts with =, +, -, @, a tab or
// a carriage return) gets an apostrophe in front, which makes it text again.
function csvCell(value) {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  if (typeof value === "boolean") return value ? "true" : "false";
  let s = typeof value === "string" ? value : JSON.stringify(value);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
// headers: the column names. rows: one array of values per row, in the same
// order. Lines end in CR LF, the last one too.
function toCsv(headers, rows) {
  const lines = [headers.map(csvCell).join(",")];
  for (const row of rows) lines.push(headers.map((_, i) => csvCell(row[i])).join(","));
  return lines.join("\r\n") + "\r\n";
}
// The same as an array of objects, keyed by column name.
function toObjects(headers, rows) {
  return rows.map((row) => Object.fromEntries(headers.map((name, i) => [name, row[i] === undefined ? null : row[i]])));
}
function toJson(headers, rows) {
  return JSON.stringify(toObjects(headers, rows), null, 1) + "\n";
}
// What a table cell is worth outside the page. kind is its column's: "n" for
// a number, "t" for a time (unix seconds, written out as ISO 8601 in UTC),
// anything else for text. raw is the cell's own machine value when it has
// one (what it sorts by), shown is the text on screen.
function cellValue(kind, raw, shown) {
  if (kind === "n") {
    if (raw === undefined) return shown;
    if (raw === "") return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : raw;
  }
  if (kind === "t") {
    const t = Number(raw);
    return raw && Number.isFinite(t) ? new Date(t * 1000).toISOString() : shown;
  }
  return raw === undefined ? shown : raw;
}
// Rows that arrived as one JSON object per line. The first row names the
// columns; a line that is not an object is left out.
function ndjsonRows(text) {
  let headers = null;
  const rows = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    let row;
    try {
      row = JSON.parse(line);
    } catch {
      continue;
    }
    if (!row || typeof row !== "object" || Array.isArray(row)) continue;
    if (!headers) headers = Object.keys(row);
    rows.push(headers.map((name) => row[name]));
  }
  return { headers: headers || [], rows };
}
`;

// The part that touches the page: sorting, the filter box, the count of rows
// shown, and the buttons. Text from the page only ever goes back in through
// textContent, so nothing a scanner sent can turn into markup here either.
export const TABLE_JS = String.raw`
// What the owner made of a table's columns: how wide, and which are away. It is
// kept by this browser alone, because a big screen and a phone want different
// things, and it holds nothing but the names of columns and numbers.
const COLUMNS_KEPT = "labyrinth-columns";
const roomy = matchMedia("(min-width:641px)");
function keptColumns() {
  try {
    const all = JSON.parse(localStorage.getItem(COLUMNS_KEPT));
    return all && typeof all === "object" && !Array.isArray(all) ? all : {};
  } catch {
    return {};
  }
}
function adjustable(table, tools) {
  // The page can come back out of a copy that had all this already (report.js).
  for (const old of [...table.querySelectorAll(".edge"), ...tools.querySelectorAll(".columns")]) old.remove();
  const id = table.id.replace(/-?[0-9]+$/, "");
  const heads = [...table.tHead.rows[0].cells];
  const names = heads.map((th) => th.dataset.key || th.textContent.trim());
  const fixed = heads.map((th) => th.dataset.x === "skip");
  const was = keptColumns()[id] || {};
  // Which columns are there is the owner's choice once they made one. Until then
  // those that say the least go first, one by one, while the table is too wide.
  let chosen = was.chosen === true || (Array.isArray(was.away) && was.away.length > 0);
  let wider = was.wider === true;
  const wide = new Map(Object.entries(was.wide || {}).filter(([name, w]) => names.includes(name) && w >= 40 && w <= 4000));
  const away = new Set((Array.isArray(was.away) ? was.away : []).filter((name) => names.includes(name) && !fixed[names.indexOf(name)]));
  const sheet = document.head.querySelector('style[data-columns="' + table.id + '"]') || document.createElement("style");
  sheet.dataset.columns = table.id;
  document.head.append(sheet);
  const cells = "#" + CSS.escape(table.id) + "#" + CSS.escape(table.id) + ">*>tr:not(.more)>";
  const visible = () => names.map((name, i) => i).filter((i) => !away.has(names[i]));
  const boxes = [];
  const edges = [];

  function draw() {
    const on = visible();
    const last = on[on.length - 1];
    let css = "";
    names.forEach((name, i) => {
      const nth = cells + ":nth-child(" + (i + 1) + ")";
      if (away.has(name)) css += nth + "{display:none}";
      else if (wide.has(name)) {
        const w = wide.get(name) + "px";
        // The last one also takes what room is left over.
        css += "@media (min-width:641px){" + nth + "{min-width:" + w + ";" + (i === last ? "width:100%;max-width:0" : "width:" + w + ";max-width:" + w) + "}" +
          cells.slice(0, -1) + ">td:nth-child(" + (i + 1) + "){overflow:hidden;text-overflow:ellipsis}" +
          // A badge that no longer fits beside its address goes under it.
          cells.slice(0, -1) + ">td:nth-child(" + (i + 1) + ") .ip{flex-wrap:wrap}}";
      }
    });
    sheet.textContent = css;
    for (const row of table.querySelectorAll(":scope>tbody>tr.more")) row.cells[0].colSpan = on.length;
    boxes.forEach((box) => {
      box.checked = !away.has(box.value);
      box.disabled = box.checked && on.length < 2;
    });
    edges.forEach(([edge, i]) => edge.setAttribute("aria-valuenow", Math.round(wide.get(names[i]) || heads[i].offsetWidth)));
  }
  const room = table.parentElement;
  const spills = () => room.clientWidth > 0 && room.scrollWidth > room.clientWidth + 1;
  function keep() {
    wider = wide.size > 0 && spills();
    const all = keptColumns();
    if (wide.size || chosen) all[id] = { wide: Object.fromEntries(wide), away: chosen ? [...away] : [], ...(chosen ? { chosen } : {}), ...(wider ? { wider } : {}) };
    else delete all[id];
    try {
      localStorage.setItem(COLUMNS_KEPT, JSON.stringify(all));
    } catch {
      // It holds until the page is left, then.
    }
  }
  // The first change of a width fixes the others where they are, so that only
  // the edge that is pulled moves. A last column that is cut anyway may give way.
  function hold() {
    const on = visible();
    const now = on.map((i) => heads[i].getBoundingClientRect().width);
    on.forEach((i, at) => {
      if (wide.has(names[i])) return;
      const cut = at === on.length - 1 && table.querySelector(":scope>tbody>tr:not(.more)>td:nth-child(" + (i + 1) + ").line");
      wide.set(names[i], Math.ceil(cut ? Math.min(now[at], 288) : now[at]));
    });
  }
  function resize(i, w) {
    wide.set(names[i], Math.round(Math.min(4000, Math.max(48, w))));
    draw();
  }
  // As wide as what is in it.
  function fit(i) {
    hold();
    const extra = document.createElement("style");
    extra.textContent = cells + ":nth-child(" + (i + 1) + "){white-space:nowrap!important}" + cells + ":nth-child(" + (i + 1) + ") .ip{flex-wrap:nowrap!important}";
    document.head.append(extra);
    const range = document.createRange();
    let most = 0;
    for (const row of table.querySelectorAll(":scope>*>tr:not(.more)")) {
      const cell = row.cells[i];
      if (!cell || row.hidden) continue;
      const inner = cell.tagName === "TH" ? cell.querySelector("button") || cell : cell;
      range.selectNodeContents(inner);
      const style = getComputedStyle(inner);
      const arrow = cell.hasAttribute("aria-sort") ? 20 : 0;
      most = Math.max(most, range.getBoundingClientRect().width + parseFloat(style.paddingLeft) + parseFloat(style.paddingRight) + arrow + 2);
    }
    extra.remove();
    resize(i, Math.ceil(most));
    keep();
  }

  // On a phone every table is pushed sideways anyway, so there all of it stays.
  function spare() {
    if (chosen || !roomy.matches) return;
    const least = names.filter((name, i) => heads[i].dataset.spare).sort((a, b) => heads[names.indexOf(a)].dataset.spare - heads[names.indexOf(b)].dataset.spare);
    for (const name of least) {
      if (!spills()) return;
      away.add(name);
      draw();
    }
  }

  heads.forEach((th, i) => {
    if (fixed[i]) return;
    const edge = document.createElement("span");
    edge.className = "edge";
    edge.tabIndex = 0;
    edge.title = "Drag to change the width, double-click to fit";
    for (const [name, value] of [["role", "separator"], ["aria-orientation", "vertical"], ["aria-label", "Width of " + names[i]], ["aria-valuemin", 48], ["aria-valuemax", 4000]]) edge.setAttribute(name, value);
    let from = null;
    edge.addEventListener("pointerdown", (event) => {
      if (event.button) return;
      event.preventDefault();
      edge.focus({ preventScroll: true });
      edge.setPointerCapture(event.pointerId);
      from = { x: event.clientX, w: th.getBoundingClientRect().width, moved: false };
    });
    edge.addEventListener("pointermove", (event) => {
      if (!from || (!from.moved && Math.abs(event.clientX - from.x) < 3)) return;
      if (!from.moved) hold();
      from.moved = true;
      resize(i, from.w + event.clientX - from.x);
    });
    const done = () => {
      if (from && from.moved) keep();
      from = null;
    };
    edge.addEventListener("pointerup", done);
    edge.addEventListener("pointercancel", done);
    edge.addEventListener("dblclick", () => fit(i));
    edge.addEventListener("keydown", (event) => {
      const step = { ArrowLeft: -16, ArrowRight: 16 }[event.key];
      if (event.key === "Enter") fit(i);
      else if (step) {
        const w = th.getBoundingClientRect().width;
        hold();
        resize(i, w + step);
        keep();
      } else return;
      event.preventDefault();
    });
    th.append(edge);
    edges.push([edge, i]);
  });

  const menu = document.createElement("details");
  menu.className = "columns";
  const press = document.createElement("summary");
  press.className = "btn";
  press.textContent = "Columns";
  const list = document.createElement("div");
  names.forEach((name, i) => {
    if (fixed[i]) return;
    const label = document.createElement("label");
    const box = document.createElement("input");
    box.type = "checkbox";
    box.value = name;
    box.addEventListener("change", () => {
      if (box.checked) away.delete(name);
      else away.add(name);
      chosen = true;
      draw();
      keep();
    });
    boxes.push(box);
    label.append(box, heads[i].textContent.trim());
    list.append(label);
  });
  const reset = document.createElement("button");
  reset.type = "button";
  reset.className = "btn";
  reset.textContent = "Back to default";
  reset.addEventListener("click", () => {
    wide.clear();
    away.clear();
    chosen = false;
    draw();
    spare();
    keep();
  });
  list.append(reset);
  menu.append(press, list);
  menu.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !menu.open) return;
    menu.open = false;
    press.focus();
  });
  document.onpointerdown = (event) => {
    for (const open of document.querySelectorAll(".columns[open]")) if (!open.contains(event.target)) open.open = false;
  };
  tools.insertBefore(menu, tools.querySelector("button[data-as]"));

  // What a narrow column cuts off is there in full when pointed at.
  table.tBodies[0].addEventListener("mouseover", (event) => {
    const td = event.target.closest("td");
    if (td && roomy.matches && !td.title && td.scrollWidth > td.clientWidth) td.title = td.textContent.trim();
  });
  draw();
  if (!wide.size) spare();
  // Widths from when the table held less, or from a bigger screen, can push its last
  // columns out of sight. Where all of it fits without them they are left out this time.
  // Somebody who made it wider than the page on purpose keeps it so.
  if (wide.size && !wider && spills()) {
    const had = [...wide];
    wide.clear();
    draw();
    spare();
    if (spills()) {
      if (!chosen) away.clear();
      for (const [name, w] of had) wide.set(name, w);
      draw();
    }
  }
}
const order = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
const today = () => new Date().toISOString().slice(0, 10);
function save(name, type, text) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type }));
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}
for (const table of document.querySelectorAll("table[data-file]")) {
  const body = table.tBodies[0];
  const tools = document.querySelector('[data-for="' + table.id + '"]');
  if (!body || !tools) continue;
  // A row can have a second one with more about it, opened from the first. It
  // goes wherever its row goes, and is not counted, sorted or saved.
  const more = new Map([...body.rows].filter((row) => row.className === "more").map((row) => [row.previousElementSibling, row]));
  const main = () => [...body.rows].filter((row) => row.className !== "more");
  const settle = (row) => { if (more.has(row)) more.get(row).hidden = row.hidden || !row.classList.contains("open"); };
  for (const row of more.keys()) row.querySelector("details").addEventListener("toggle", (event) => {
    row.classList.toggle("open", event.target.open);
    settle(row);
  });
  for (const button of table.querySelectorAll("th button")) {
    button.addEventListener("click", () => {
      const th = button.parentElement;
      const was = th.getAttribute("aria-sort");
      const down = was ? was === "ascending" : "desc" in button.dataset;
      for (const other of table.querySelectorAll("th[aria-sort]")) other.removeAttribute("aria-sort");
      th.setAttribute("aria-sort", down ? "descending" : "ascending");
      const key = (row) => { const c = row.cells[th.cellIndex]; return c.dataset.v ?? c.textContent; };
      const rows = main().map((row) => [key(row), row]);
      // Blanks stay at the bottom whichever way the column is sorted.
      rows.sort(([a], [b]) => (a === "") - (b === "") || (down ? order.compare(b, a) : order.compare(a, b)));
      body.append(...rows.flatMap(([, row]) => (more.has(row) ? [row, more.get(row)] : [row])));
    });
  }
  const shown = tools.querySelector(".shown");
  const filter = tools.querySelector("input");
  if (filter) filter.addEventListener("input", () => {
    const want = filter.value.trim().toLowerCase();
    let n = 0;
    const all = main();
    for (const row of all) {
      const text = row.textContent + (more.has(row) ? " " + more.get(row).textContent : "");
      if (!(row.hidden = !text.toLowerCase().includes(want))) n++;
      settle(row);
    }
    if (shown) shown.textContent = n + " of " + all.length + " rows";
  });
  // The table as it stands: every row the filter lets through, hidden by
  // nothing else, in the order they are now in.
  const columns = [...table.tHead.rows[0].cells]
    .map((th, i) => ({ i, kind: th.dataset.x || "", name: th.dataset.key || th.textContent.trim() }))
    .filter((c) => c.kind !== "skip");
  const headers = columns.map((c) => c.name);
  const rows = () => main().filter((row) => !row.hidden)
    .map((row) => columns.map((c) => cellValue(c.kind, row.cells[c.i].dataset.v, row.cells[c.i].textContent)));
  for (const button of tools.querySelectorAll("button[data-as]")) {
    button.addEventListener("click", () => {
      const name = table.dataset.file + "-" + today();
      if (button.dataset.as === "csv") save(name + ".csv", "text/csv;charset=utf-8", toCsv(headers, rows()));
      else save(name + ".json", "application/json", toJson(headers, rows()));
    });
  }
  // Once the rest of the script is through: it writes the times out longer.
  queueMicrotask(() => adjustable(table, tools));
}
// The raw data as CSV: the same lines the NDJSON link downloads, fetched here
// and rewritten with the same rules as any other CSV on the page.
for (const button of document.querySelectorAll("button[data-raw]")) {
  const status = button.parentElement.querySelector("[role=status]");
  button.addEventListener("click", async () => {
    button.disabled = true;
    status.textContent = "Fetching. A long range can take a while.";
    try {
      const res = await fetch(button.dataset.raw, { credentials: "same-origin" });
      if (!res.ok) throw new Error(res.status === 403 ? "your session has ended, reload the page to sign in again" : "the server answered " + res.status);
      const found = ndjsonRows(await res.text());
      if (found.rows.length) save(button.dataset.file + "-" + today() + ".csv", "text/csv;charset=utf-8", toCsv(found.headers, found.rows));
      status.textContent = found.rows.length ? found.rows.length.toLocaleString() + " rows saved." : "Nothing was recorded in this range.";
    } catch (err) {
      status.textContent = "Could not make the CSV: " + err.message + ".";
    }
    button.disabled = false;
  });
}
`;
