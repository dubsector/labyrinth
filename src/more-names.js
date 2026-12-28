// More names that bots ask a made-up company for. Nothing new stands behind them:
// each is a second name for something the company has already, or a file in the
// style of its other files. Only where the whole company is made up (world.js), so
// on any other site these addresses stay the site's own.
//
// The rules at the top of decoys.js hold here too. A service account file is the
// kind that has no private key in it, and what stands in its place is one of our
// marked passwords (lures.js), which opens the API like the others do.
import { kindIn } from "./attacks.js";
import { fileDecoy, isServerPath, serverDecoy, writtenAt } from "./decoys.js";
import { graphqlAsked, graphqlReply, GRAPHQL_PATHS } from "./graphql.js";
import { frontPage } from "./parts.js";
import { has, mailOf, world } from "./world.js";

const API = /^\/api\/?$/;
// Where the API begins, as many files here have it. A plain visit gets what the API says of itself.
const BASE = /^\/api\/v1\/?$/;
const GQL = /^\/api\/gql\/?$/;
const SCRIPT = /^\/(?:api\/)?config\.js$/;
const ACCOUNT = /^\/(?:firebase-adminsdk|serviceaccountkey|(?:(?:google|gcp)[-_])?service[-_]account(?:[-_]key)?|gcloud-service-key|vertex)\.json$/;
// Files that are there under a name much like it. The first has a date of its own,
// the others say what the file next to them says.
const LIKE = { "/.env.production.local": "/.env.production.local", "/.pypirc": "/.npmrc", "/git-credentials": "/.git-credentials" };

// A question that is sent to the GraphQL server, besides its usual names (sent.js), or null.
// At /api there is more than that, so there only what is plainly such a question counts,
// and an attack stays one.
const isQuery = (query) => typeof query === "string" && query.includes("{");
export function gqlReply(sent, pathname) {
  if (!world.story || !has("api")) return null;
  // Whatever the method, as at the usual names.
  if (GQL.test(pathname)) return { ...graphqlReply(sent), family: "graphql" };
  if (sent.method !== "POST" || !API.test(pathname)) return null;
  const one = Array.isArray(sent.json) ? sent.json[0] : sent.json;
  return isQuery(one && one.query) && !kindIn(sent.text) ? { ...graphqlReply(sent), family: "graphql" } : null;
}

const keyed = (body, key) => (key ? { body, lure: { shown: ["P1"], note: "", place: "json" }, first: body.indexOf(key) + key.length } : { body });

// The same as the script that the portal's pages load (portal-map.js), with a key.
function script(host, key) {
  const rows = { APP: world.app, VERSION: world.version, ...(has("api") && { API_URL: `https://${host}/api/v1` }), ...(has("portal") && { PORTAL: "/portal" }) };
  const lines = Object.entries(rows).map(([name, value]) => `  ${name}: ${JSON.stringify(value)},\n`);
  return `window.__env = {\n${lines.join("")}${key ? `  // Until each program has a key of its own. Goes into the header X-API-Key.\n  API_KEY: ${JSON.stringify(key)},\n` : ""}};\n`;
}

const account = (host, key) =>
  `${JSON.stringify(
    {
      type: "authorized_user",
      account: mailOf("deploy"),
      client_id: `${world.app}-deploy`,
      client_secret: key || world.word,
      ...(has("api") && { token_uri: `https://${host}/api/v1/auth/login` }),
      quota_project_id: world.app,
      refresh_token: "0".repeat(40),
    },
    null,
    2
  )}\n`;

// The answer to a GET, or null for any other name. `dress` plants in a file, as
// fileDecoy() in decoys.js takes it. `notice` is the line in what the API says of itself (parts.js).
export function moreDecoy(url, { host, planting, dress, notice = "" }) {
  const front = () => ({ ...frontPage("api", undefined, notice), kind: "rest", family: "api" });
  const { pathname } = url;
  if (!world.story) return null;
  const lower = pathname.toLowerCase();
  if (has("api")) {
    const json = graphqlAsked(url);
    if (API.test(lower)) return json && isQuery(json.query) ? { ...graphqlReply({ json }), family: "graphql" } : front();
    if (BASE.test(lower)) return front();
    if (GQL.test(lower) || (GRAPHQL_PATHS.test(lower) && !isServerPath(lower))) return { ...(json ? graphqlReply({ json }) : serverDecoy("/graphql")), family: "graphql" };
  }
  if (!has("files")) return null;
  if (Object.hasOwn(LIKE, lower)) return fileDecoy(LIKE[lower], dress);
  if (!SCRIPT.test(lower) && !ACCOUNT.test(lower)) return null;
  const key = (has("api") && planting && planting.lures.password(null, planting.who, "json")) || "";
  const when = writtenAt(lower);
  // It names the version that runs, so it is no older than that one.
  if (SCRIPT.test(lower)) return { kind: "settings", type: "text/javascript; charset=utf-8", when: Math.max(when, world.cloned), ...keyed(script(host, key), key) };
  return { kind: "json", type: "application/json; charset=utf-8", when, ...keyed(account(host, key), key) };
}
