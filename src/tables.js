// What the browser does with a table on a dashboard page: sorting, the filter
// box, the count of rows shown, and saving the table as it stands (filtered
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
