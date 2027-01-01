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

// ---- settings files where the copies and the builds lie ----------------------------------------

// Bots go through long lists of such files on backup. and ci. as well, each under many names. Where one is no bait
// by the list, it is answered here with plain made-up values, as slowly as any other file. Nothing is planted in
// them, so what comes of a planted key still says which file it lay in.
const STAGE = "(?:local|dev|development|staging|stage|test|testing|uat|qa|prod|production|live)";
const FOLDER = "(?:(?:app|api|aws|backend|config|htdocs|httpdocs|public|server|src|web|www)/)?";
const named = (text) => new RegExp(`^/${text}$`);
const DOTENV = named(`(?:${FOLDER}(?:\\.env(?:\\.(?:\\d{1,2}|${STAGE}(?:\\.(?:local|\\d))?))?|\\.environment|env\\.local)|config/env(?:ironment)?)`);
const JSONS = named(`(?:api/v1/)?${FOLDER}(?:(?:env|config|settings|runtime-config|app-config|firebase-config|appsettings|ormconfig)(?:[.-]${STAGE})?|(?:anthropic|openai|sendgrid|mailgun|stripe|twilio)(?:-(?:config|credentials))?)\\.json`);
const SCRIPTS = named(`(?:api/v1/)?(?:env|config|settings|runtime-config)(?:[.-]${STAGE})?\\.js`);
const COMPOSE = named(`(?:docker-)?compose(?:[.-]${STAGE})?\\.ya?ml`);
const SPRING = named(`(?:config/)?(?:(?:application|bootstrap)(?:-${STAGE})?\\.(?:ya?ml|properties)|(?:storage|settings|config|database)\\.ya?ml)`);
// Another name, for a file that is written like this one.
const ALSO = { "/api/v1/settings": "/settings.json", "/wp-config.txt": "/wp-config.php" };
const STAGES = { dev: "development", stage: "staging", test: "testing", prod: "production", live: "production" };

// What the file of a service has in it, by the name of the file. No value has the form of a real key.
const SERVICE = /^(anthropic|openai|sendgrid|mailgun|stripe|twilio|firebase-config|ormconfig)(?=[.-])/;
const SERVICES = {
  anthropic: () => ({ api_key: world.word, workspace: world.app, max_tokens: 1024, timeout: 60, max_retries: 2 }),
  openai: () => ({ api_key: world.word, organization: world.app, project: world.app, temperature: 0.2, timeout: 60 }),
  sendgrid: () => ({ api_key: world.word, from: { email: mailOf("noreply"), name: world.app }, templates: { invoice: "invoice", reset: "password-reset" }, sandbox_mode: false }),
  mailgun: () => ({ api_key: world.word, domain: world.home || "example.com", from: mailOf("noreply"), webhook_signing_key: world.word, region: "us" }),
  stripe: (stage) => ({ publishable_key: world.word, secret_key: world.word, webhook_secret: world.word, currency: "usd", livemode: stage === "production" }),
  twilio: () => ({ account_sid: world.app, auth_token: world.word, messaging_service: `${world.app}-messages`, status_callback: `https://${world.home || "example.com"}/hooks/sms`, region: "us1" }),
  "firebase-config": () => ({ apiKey: world.word, authDomain: world.home || "example.com", projectId: world.app, storageBucket: `${world.app}-files`, messagingSenderId: "0", appId: world.app }),
  ormconfig: (stage) => ({ type: "mysql", host: "127.0.0.1", port: 3306, username: world.app, password: world.word, database: world.app, synchronize: false, logging: stage !== "production", entities: ["dist/**/*.entity.js"], migrations: ["dist/migrations/*.js"] }),
};

const compose = (when) => `# Written by the deploy job on ${new Date(when * 1000).toISOString().slice(0, 10)}.
services:
  app:
    image: ${world.app}:${world.version}
    restart: unless-stopped
    ports:
      - "127.0.0.1:8080:8080"
    environment:
      APP_ENV: production
      DB_HOST: db
      DB_DATABASE: ${world.app}
      DB_USERNAME: ${world.app}
      DB_PASSWORD: ${world.word}
    depends_on:
      - db
  db:
    image: mysql:8.0
    restart: unless-stopped
    environment:
      MYSQL_DATABASE: ${world.app}
      MYSQL_USER: ${world.app}
      MYSQL_PASSWORD: ${world.word}
    volumes:
      - db:/var/lib/mysql
volumes:
  db:
`;

// The file, or null for any other name.
export function settingsDecoy(pathname, host) {
  const lower = pathname.toLowerCase();
  if (!world.story || !has("files")) return null;
  const as = Object.hasOwn(ALSO, lower) ? ALSO[lower] : lower;
  const when = writtenAt(lower);
  if (SCRIPTS.test(lower)) return { kind: "settings", type: "text/javascript; charset=utf-8", body: script(host, ""), when: Math.max(when, world.cloned) };
  if (COMPOSE.test(lower)) return { kind: "yml", type: "text/plain; charset=utf-8", body: compose(when), when };
  if (as === lower && ![DOTENV, JSONS, SPRING].some((names) => names.test(lower))) return null;
  // It says what it is for, where its name does.
  const [, word] = new RegExp(`[.-](${STAGE})(?=[.]|$)`).exec(lower.slice(lower.lastIndexOf("/"))) || [];
  const stage = word && (STAGES[word] || word);
  const [, service] = (JSONS.test(lower) && SERVICE.exec(lower.slice(lower.lastIndexOf("/") + 1))) || [];
  if (service) return { kind: "settings", type: "application/json; charset=utf-8", body: `${JSON.stringify(SERVICES[service](stage || "production"), null, 2)}\n`, when };
  const made = fileDecoy(as, null);
  return stage && typeof made.body === "string" ? { ...made, body: made.body.replace(/^(APP_ENV=|  "env": ")production/m, (_, start) => start + stage) } : made;
}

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
