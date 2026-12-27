// A GraphQL server that is not there. It has one fixed schema and a few made-up
// rows, it only ever answers with those, and it changes nothing. What a query
// says decides which of them come back; not a word of it is repeated.
import { writtenAt, dayOf, everyAccount, openedAt } from "./decoys.js";
import { waitOf } from "./waits.js";
import { mailOf, world } from "./world.js";
import { firstTotals, keyUsed, totalInvoices } from "./api.js";

const JSON_TYPE = "application/json; charset=utf-8";
export const GRAPHQL_PATHS = /^\/(api\/|v1\/|api\/v1\/)?graphi?ql(\/(v1|console|api))?\/?$/;
const MOST_QUERIES = 5;
const MOST_TEXT = 8192;

// ---- the schema ----------------------------------------------------------------

const TYPES = {
  User: { id: "ID!", name: "String!", email: "String!", role: "String!", createdAt: "String!" },
  ApiKey: { id: "ID!", name: "String!", scope: "String!", lastUsedAt: "String", value: "String" },
  Invoice: { id: "ID!", number: "String!", status: "String!", total: "Int!", userId: "ID!" },
  AuditLog: { id: "ID!", action: "String!", actor: "String!", at: "String!" },
  Backup: { id: "ID!", file: "String!", createdAt: "String!" },
  Settings: { environment: "String!", configFile: "String!", replicaLagSeconds: "Int!" },
  PageInfo: { hasNextPage: "Boolean!", endCursor: "String" },
};
// Each question it knows, with what it gives: a list in pages, or one thing.
const ASKS = {
  users: ["User", true],
  apiKeys: ["ApiKey", true],
  invoices: ["Invoice", true],
  auditLogs: ["AuditLog", true],
  backups: ["Backup", true],
  settings: ["Settings", false],
  viewer: ["User", false],
};
const CHANGES = ["createApiKey", "updateUser", "deleteUser", "restoreBackup", "updateSettings"];

function typeOf(written) {
  const must = written.endsWith("!");
  const name = must ? written.slice(0, -1) : written;
  const plain = { kind: Object.hasOwn(TYPES, name) || name.endsWith("Page") ? "OBJECT" : "SCALAR", name, ofType: null };
  return must ? { kind: "NON_NULL", name: null, ofType: plain } : plain;
}
const listOf = (name) => ({ kind: "LIST", name: null, ofType: typeOf(name) });
const field = (name, type, args = []) => ({ name, description: null, args, type, isDeprecated: false, deprecationReason: null });
const argument = (name, type) => ({ name, description: null, type: typeOf(type), defaultValue: null });
const object = (name, fields) => ({ kind: "OBJECT", name, description: null, fields, inputFields: null, interfaces: [], enumValues: null, possibleTypes: null });

function schema() {
  const pages = Object.entries(ASKS).filter(([, [, many]]) => many);
  return {
    queryType: { name: "Query" },
    mutationType: { name: "Mutation" },
    subscriptionType: null,
    types: [
      object("Query", Object.entries(ASKS).map(([name, [type, many]]) => field(name, typeOf(many ? `${type}Page` : type), many ? [argument("first", "Int"), argument("after", "String")] : []))),
      object("Mutation", CHANGES.map((name) => field(name, typeOf("Boolean"), [argument("id", "ID")]))),
      ...Object.entries(TYPES).map(([name, fields]) => object(name, Object.entries(fields).map(([one, type]) => field(one, typeOf(type))))),
      ...pages.map(([, [type]]) => object(`${type}Page`, [field("nodes", listOf(type)), field("pageInfo", typeOf("PageInfo")), field("totalCount", typeOf("Int"))])),
      ...["ID", "String", "Int", "Boolean"].map((name) => ({ kind: "SCALAR", name, description: null, fields: null, inputFields: null, interfaces: null, enumValues: null, possibleTypes: null })),
    ],
    directives: [],
  };
}

// ---- the rows -------------------------------------------------------------------

function rowsOf(name) {
  const when = writtenAt("/backup/backup.sql");
  // A company that is all made up has an API and documents that say the same.
  const { story } = world;
  const now = Math.floor(Date.now() / 1000);
  const people = everyAccount().map(([person, before], i) => ({ id: String(i + 1), name: person, email: mailOf(person), role: i ? "member" : "admin", createdAt: dayOf(openedAt(before)) }));
  switch (name) {
    case "users":
      return people;
    case "viewer":
      return people[world.users.length - 1];
    case "apiKeys":
      return ["billing-sync", "nightly-import", "support-desk"].map((one, i) => ({ id: String(i + 1), name: one, scope: i ? "read" : "read write", lastUsedAt: story ? keyUsed(i, now * 1000) : dayOf(when - i * 86400), value: null }));
    case "invoices":
      return firstTotals().map((total, i) => ({ id: String(world.invoice + i), number: `${world.invoiceWord}-${world.invoice + i}`, status: i === 2 ? "open" : "paid", total, userId: String((i % world.users.length) + 1) }));
    case "auditLogs":
      return ["login", "export started", "export failed", "key rotated"].map((action, i) => ({ id: String(world.audit - i), action, actor: i % 2 ? "nightly-import" : "admin-panel", at: dayOf((story ? now : when) - i * 86400) }));
    case "backups":
      return ["backup.sql", "db.sql", "database.sql"].map((file, i) => ({ id: String(i + 1), file: `/backup/${file}`, createdAt: dayOf(story ? writtenAt(`/backup/${file}`) : when - i * 86400) }));
    default:
      return { environment: "production", configFile: "/config/settings.json", replicaLagSeconds: 41 + (world.salt % 30) };
  }
}

// One query: the words in it, without what stands between quotes or after a #.
// `after`: whether it asks for what follows the first page. Of a list that is longer than
// what there is here, the rest does not come.
function reply(text, after = false) {
  const bare = text.slice(0, MOST_TEXT).replace(/"[^"\n]*"/g, " ").replace(/#[^\n]*/g, " ");
  const said = new Set(bare.match(/[A-Za-z_][A-Za-z0-9_]{0,40}/g) || []);
  if (!said.size) return { action: "empty query", answer: { errors: [{ message: "Must provide query string.", extensions: { code: "BAD_REQUEST" } }] } };
  if (/^[\s,]*mutation\b/.test(bare)) {
    return { action: "change", answer: { data: null, errors: [{ message: "The primary is not reachable. This node is a read replica, and the change is kept until it is back.", extensions: { code: "READ_REPLICA", retryAfterSeconds: waitOf("primary") } }] } };
  }
  if (said.has("__schema") || said.has("__type")) return { action: "schema", answer: { data: { __schema: schema() } } };
  const asked = Object.keys(ASKS).filter((name) => said.has(name));
  if (!asked.length) {
    if (said.has("__typename")) return { action: "hello", answer: { data: { __typename: "Query" } } };
    return { action: "unknown field", answer: { errors: [{ message: 'Cannot query that field on type "Query". Known fields include "users", "apiKeys" and "settings".', extensions: { code: "BAD_USER_INPUT" } }] } };
  }
  const data = {};
  const errors = [];
  for (const name of asked) {
    const [type, many] = ASKS[name];
    const wanted = Object.keys(TYPES[type]).filter((one) => said.has(one));
    const only = (row) => Object.fromEntries((wanted.length ? wanted : ["id"]).filter((one) => one in row).map((one) => [one, row[one]]));
    const all = rowsOf(name);
    if (!many) {
      data[name] = wanted.length ? only(all) : all;
      continue;
    }
    const first = name === "users" ? world.users.length : all.length;
    const rows = after ? all.slice(first) : all.slice(0, first);
    const total = { users: world.story ? all.length : world.rows, invoices: world.story ? totalInvoices(Date.now()) : 312 + (world.salt % 200), auditLogs: 312 + (world.salt % 200) }[name] || all.length;
    if (after && total > all.length) {
      data[name] = null;
      errors.push({ message: "The replica did not answer in time.", path: [name], extensions: { code: "TIMEOUT" } });
      continue;
    }
    const more = !after && total > first;
    data[name] = { nodes: rows.map(only), pageInfo: { hasNextPage: more, endCursor: more ? "page-2" : null }, totalCount: total };
  }
  if (data.apiKeys && !after && said.has("value")) errors.push({ message: "Field apiKeys.nodes.value needs the scope keys:read.", path: ["apiKeys", "nodes", 0, "value"], extensions: { code: "FORBIDDEN" } });
  return { action: asked.join(" "), answer: { data, ...(errors.length ? { errors } : {}) } };
}

// The query in the address of a GET, or null.
export function graphqlAsked(url) {
  const query = url.searchParams.get("query");
  return query ? { query, variables: { after: /"page-2"/.test(url.searchParams.get("variables") || "") ? "page-2" : "" } } : null;
}

// sent: as readSent() gives it. A query can also come in the address of a GET.
export function graphqlReply(sent) {
  const batch = Array.isArray(sent.json);
  const asked = batch ? sent.json.slice(0, MOST_QUERIES) : [sent.json && typeof sent.json === "object" ? sent.json : { query: sent.json === undefined ? sent.text : "" }];
  const made = asked.map((one) => {
    const { query, variables } = one || {};
    return reply(typeof query === "string" ? query : "", /["']page-2\\?["']/.test(typeof query === "string" ? query.slice(0, MOST_TEXT) : "") || Boolean(variables && typeof variables === "object" && Object.values(variables).includes("page-2")));
  });
  if (!made.length) made.push(reply(""));
  const failed = made.every((one) => !one.answer.data && one.action !== "change");
  return {
    kind: "graphql",
    type: JSON_TYPE,
    ...(failed ? { status: 400 } : {}),
    body: `${JSON.stringify(batch ? made.map((one) => one.answer) : made[0].answer)}\n`,
    action: [...new Set(made.map((one) => one.action))].join(",").slice(0, 100),
    slow: !failed,
  };
}
