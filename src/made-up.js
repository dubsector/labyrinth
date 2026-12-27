// Names nobody has. Before it starts, a scanner asks for a file that cannot
// exist, to learn whether a site says yes to everything. A trap that answers
// such a name has given itself away, so here is settled which names a real
// server could have. Everything else gets the site's own 404.
//
// The answer depends on the path and the host name and on nothing else: not on
// who asks, what they asked before, or when. The same name gets the same answer
// every time. All of it is worked out from the path; nothing is looked up.

// How likely one letter is to follow another in English and in the names of
// files and programs, against letters drawn at random. One row for each letter
// that comes first, a to z and then the start of a word; one column for each
// that follows, a to z and then the end. "m" is even odds, "a" is 16 times less
// than that. Counted over 12,800 words of program manuals.
const PAIRS = [
  "cnpncglamairmranaroskifeiak", "qmkjqjdaqgathfphapohqccajao", "qelfqeaqnapnhbteaniqmaaaeao", "nggkthfasaajeendajmfkecafaw",
  "nfnrjkibfaanlqekesrnbjhlfas", "phhiqqcauaaoegrbamkmoaaakar", "mabbsekmpaalfmlcapkemaaabaw", "tccgubaaraaijhreamiokabaias",
  "mjommlmaaadonvpkalpqalagakh", "rafatfffoahfaftjafqauaaaaao", "nfbhvifgracihjliafqkkeeaiau", "qdfltfbasadqccqfaakklfaaqar",
  "tlejtbcaraegmepradlelaaagap", "odoppjtdnahgeinfaepsjhbaear", "ijnmehjbiahoptlnasnnokmddal", "raffsedknaaqfbqnaslolacagaq",
  "kaafahfaaaajafaaahhayaaaaap", "rfkkufjaqahiliphalonkgcajar", "kamcrecnpafifcllaansnaeaiaw", "qbkdtebntaajfdofapnkjaealas",
  "mnmjmkkamabpothoaqqqbaacaaj", "sbeaxacauaabgfmaacgcdaaaaao", "sdahrdbotacjdoqdbooccbeabar", "mfpkqkahqaaekahtdgfsfeakfet",
  "jghckfdcmaailmhpaeojbagaacy", "raeexeaereeegenaaejajaaaljo", "pnqonnlknfhmolkoeornlikebaa",
].map((row) => Array.from(row, (c) => (c.charCodeAt(0) - 97) / 3 - 4));
const EDGE = 26;
// What a word of a given length scores at least. The shorter a name is, the
// less it gives away; under five letters nothing is concluded from it.
const LEAST = [0, 0, 0, 0, 0, -0.3, 0.05, 0.15, 0.25, 0.25];
const LEAST_LONG = 0.4;

function score(word) {
  let total = 0;
  let before = EDGE;
  for (let i = 0; i <= word.length; i++) {
    const next = i < word.length ? word.charCodeAt(i) - 97 : EDGE;
    total += PAIRS[before][next];
    before = next;
  }
  return total / (word.length + 1);
}

const words = (text) => text.trim().split(/\s+/);

// ---- names that are known ----------------------------------------------------

// Folders a scanner expects to find: those of the maze, of WordPress itself,
// of the tools whose hidden folders are bait, and the everyday ones.
const FOLDERS = new Set(
  words(`
  app config backup storage private secrets db old data admin logs tmp
  css js images img includes maint network user colors blue coffee ectoplasm light midnight modern ocean sunrise widgets
  id3 ixr php-compat phpmailer pomo requests simplepie sodium_compat text diff engine renderer assets block-bindings block-patterns block-supports blocks
  certificates customize fonts html-api interactivity-api l10n rest-api endpoints fields search sitemaps providers style-engine theme-compat dist codemirror
  crop imgareaselect jcrop jquery ui mediaelement plupload swfupload thickbox tinymce plugins skins themes langs utils underscore backbone vendor
  mu-plugins uploads languages upgrade upgrade-temp-backup cache w3tc-config backups backup-db ai1wm-backups updraft blogs.dir fonts et-cache litespeed wflogs
  store text-base prop-base props pristine sso cli snippets inspectionprofiles contexts machines branch checkout repository
  api apps application applications archive archives auth aws azure backend base bin blog blogs boot bootstrap bower_components build builds cert certs cfg cgi-bin client clients cloud cms code common
  components composer conf configs configuration console content contents controllers core cp cron custom dashboard database databases db_backup dbs debug default demo deploy deployment dev development
  doc docker docs documentation documents download downloads dump dumps en env error errors etc example examples export exports extensions ext external extras file files forum forums framework frontend
  functions gateway home hosting html htdocs http image import imports inc include index info infra ini install installer internal java json jobs k8s keys kubernetes lang laravel layouts lib libraries library
  libs live local locale log login mail main manage manager media member members migrations misc mobile model models module modules mvc my mysql new news node node_modules nodejs panel pages partials
  password passwords patches php phpunit portal prod production profile project projects prisma proxy public public_html python react release releases remote repo report reports resource resources
  rest root routes s3 sample samples script scripts secret secure security server servers service services session sessions setup shared shell shop site sites source sources sql sqlite src ssl staff stage staging
  static stats store style styles support svc symfony sys system systems task tasks temp template templates test testing tests theme third_party tool tools update updates upload user users util v1 v2 v3 v4
  var version versions view views vue web webapp webapps webroot webservice website wordpress work workspace wp wp1 wp2 www xml
  wp-admin wp-content wp-includes administrator phpmyadmin pma adminer dbadmin
  2fa intranet laravel nextjs supabase sendgrid bedrock kubernetes
  2023 2024 2025 2026 2027
`),
);

// Files a scanner really asks for in those folders.
const FILES = new Set(
  words(`
  index.php index.html phpinfo.php info.php php_info.php test.php login.php logout.php config.php config.inc.php configuration.php settings.php setup.php setup-config.php install.php installer.php upgrade.php
  admin.php admin-ajax.php admin-post.php admin-header.php wp-config.php wp-config-sample.php wp-load.php wp-settings.php wp-cron.php wp-login.php wp-mail.php wp-signup.php load-scripts.php load-styles.php
  version.php functions.php header.php footer.php style.css readme.txt readme.html readme.md readme license.txt license changelog.txt changelog.md changelog changelog.php error_log debug.log error.log access.log
  composer.json composer.lock package.json package-lock.json yarn.lock installed.json autoload.php autoload_classmap.php autoload_psr4.php eval-stdin.php phpunit phpunit.xml
  entries wc.db format all-wcprops dirstate requires fncache hgrc 00changelog.i 00manifest.i last-message.txt branch cache tags bookmarks undo.dirstate
  authorized_keys authorized_keys2 known_hosts known_hosts.old id_rsa id_dsa id_ecdsa id_ed25519 id_rsa.pub id_dsa.pub id_ecdsa.pub id_ed25519.pub identity environment rc
  config credentials config.json daemon.json credentials.json secrets.json dockercfg .dockercfg .dockerconfigjson ca.pem cert.pem key.pem
  sftp.json sftp-config.json settings.json launch.json tasks.json extensions.json mcp.json c_cpp_properties.json ftp-sync.json
  workspace.xml modules.xml misc.xml vcs.xml datasources.xml datasources.local.xml webservers.xml deployment.xml sshconfigs.xml sqldialects.xml encodings.xml php.xml compiler.xml jarrepositories.xml dataSources.ids .name .gitignore
  json2.js jquery.js jquery.min.js jquery-migrate.min.js wp-embed.min.js wlwmanifest.xml rss.php class-wp.php
  settings_backup.json backup.json database.json db.json data.json users.json user.json app.json env.json
  handover.md notes.md notes.txt note.txt todo.md todo.txt handover notes todo passwords.txt password.txt security.txt robots.txt
  db.php connect.php connection.php db_connect.php upload.php shell.php cmd.php up.php file.php about.php content.php radio.php mah.php wso.php alfa.php c99.php r57.php b374k.php 0byt3m1n1.php adminer.php
  phpmyadmin.sql create_tables.sql changelog.gz webconfig.txt.php web.config php.ini .user.ini .htaccess .htpasswd .ds_store
  hook.sh deploy.sh backup.sh server-status server-info status
`).map((name) => name.toLowerCase()),
);

// The review a listing dates (lures.js).
const REVIEW = /^security-review-20\d\d-(0[1-9]|1[0-2])\.md$/;

// What people call a copy or a dump they leave lying about.
const STEMS = new Set(
  words(`
  backup backups bak bkp back dump dumps db dbs database databases data site sites website web www sql mysql mysqldump mariadb postgres pgsql pg mongo sqlite config conf cfg configuration settings
  db_backup db-backup dbbackup dbdump db_dump sqldump backup_db backup-db full all latest old new export import users user admin wordpress wp wpdb joomla drupal magento laravel shop store prod production
  dev staging test local localhost server root home public public_html htdocs html app application api main master schema tables customers orders accounts emails members temp tmp 1 2 123 a b x
`),
);

// Parts of names that are real and do not read like words.
const JARGON = new Set([
  ...words(`
  xmlrpc wlwmanifest htpasswd htaccess pgpass netrc npmrc phtml graphql graphiql mysqldump phpmyadmin pgsql mssql sqlite jquery vuejs nextjs nodejs nginx nuxt vtiger ckfinder ckeditor kcfinder elfinder fckeditor
  cpanel plesk whmcs xampp webmail squirrelmail roundcube owncloud nextcloud moodle joomla drupal magento prestashop opencart typo3 umbraco dnn vbulletin phpbb mybb smf wpforms woocommerce yoast akismet jetpack
  wordfence updraftplus backwpup kirki planyo elementor elementskit revslider timthumb litespeed speedycache greenshift chatgpt openai anthropic gemini mailgun sendgrid twilio stripe paypal supabase firebase vercel netlify heroku
  fly dockerfile dockercfg kubeconfig kubectl k8s tfstate tfvars terraform ansible jenkins gitlab github gitea bitbucket circleci travis codemirror plupload simplepie phpmailer mediaelement thickbox swfobject tinymce
  imgareaselect jcrop phpunit eval stdin symfony codeigniter yii2 zend cakephp fuelphp slim adminer sqlbuddy dbadmin heapdump jolokia hystrix graylog grafana kibana logstash prometheus metabase superset airflow jupyter
  axd aspx ashx asmx jspx cfm msmtprc muttrc bashrc zshrc vimrc viminfo zprofile lesshst mysql_history psql_history rediscli s3cfg boto passwd shadow crontab httpd vhost vhosts wsdl xsd
  dirstate fncache wcprops filefuns moddofuns worksec txets ays pods aiowps wpdb wpcf7 bbpress buddypress bbs crm erp cms wsse oauth oauth2 saml ldap smtp imap ftp sftp ftpsync rsync ssh rsa dsa ecdsa ed25519
  utf8 utf8mb4 x86 x64 win32 win64 i386 amd64 arm64 h5p mp3 mp4 php5 php7 php8 ipv4 ipv6 md5 sha1 sha256 base64 oauth1 web3 b2b w3tc log4j c99 r57 b374k wso
  jan feb mar apr jun jul aug sep sept oct nov dec
  twentyten twentyeleven twentytwelve twentythirteen twentyfourteen twentyfifteen twentysixteen twentyseventeen twentynineteen twentytwenty
  twentytwentyone twentytwentytwo twentytwentythree twentytwentyfour twentytwentyfive thumbnails oxygen graphql facet tawk tawkto oceanwp sahifa jannah sydney houzez
  s2member zabbix ldap thinkphp dokuwiki tikiwiki wwwroot alfacgiapi xmrlpc yonyou forms discuz forum
  mgmt cgi pkg pkgs svc btn nav src lib tmp cfg xml yml html css js ts sh py rb pl exe dll mdb rpc rdp vpn tls ssl cdn dns nfs sqs ecs eks gcp aws
`),
  ...[...FOLDERS, ...FILES, ...STEMS].flatMap((name) => name.split(/[._-]+/)),
]);

// ---- one part of a path -------------------------------------------------------

// Words that say it is a test, with whatever stands between their letters.
const TESTING = /canary|nonexist|notexist|doesntexist|notfound|shouldnot|wildcard|soft404|foobar|asdf|qwerty|randomstring|thisfile|madeup/;
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;
const LONGEST_PIECE = 40;
const LONGEST_NAME = 64;
// A day (20261218, 18122026), one with a time behind it, or a plain number.
const YEAR = "(?:19|20)\\d\\d";
const DATE = new RegExp(`^(?:${YEAR}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\\d|3[01])(?:\\d{4}|\\d{6})?|(?:0[1-9]|[12]\\d|3[01])(?:0[1-9]|1[0-2])${YEAR})$`);

// What programs are named with: a word with one of these before or behind it.
const AFFIX = /^(?:wp|my|php|pg|sql|web|www|vpn|ssl|open|search)(?=[a-z]{3})|(?<=[a-z]{3})(?:wp|sql|sqli|php|admin|manager|vpn|dav|wiki|cms|press|root|backup|buddy|restore)$/;

// Letters only.
function wordLike(word) {
  if (JARGON.has(word) || word.length < 5) return true;
  const rest = word.replace(AFFIX, "");
  if (rest !== word && (JARGON.has(rest) || (rest.length > 3 && /[aeiouy]/.test(rest) && score(rest) >= 0))) return true;
  if (word.length >= 7 && !/[aeiouy]/.test(word)) return false;
  return score(word) >= (word.length < LEAST.length ? LEAST[word.length] : LEAST_LONG);
}

function oddPiece(piece) {
  if (!piece || JARGON.has(piece)) return false;
  if (piece.length > LONGEST_PIECE) return true;
  if (/^\d+$/.test(piece)) return piece.length > 6 && !DATE.test(piece);
  if (/^[a-z]+$/.test(piece)) return !wordLike(piece);
  if (/^[0-9a-f]+$/.test(piece) && piece.length >= 8) return true;
  if (piece.length < 5) return false;
  // Letters and digits: a word with a number before or behind it is a name
  // (backup2024, 2fa), and anything that goes back and forth is not. A short
  // word has to be one that is known, as half of all letters in threes are not.
  const [, front, word, back] = /^(\d*)([a-z]+)(\d*)$/.exec(piece) || [];
  if (!word) return true;
  const digits = front || back;
  if ((front && back) || (digits.length > 4 && !DATE.test(digits))) return true;
  return digits.length === 1 || JARGON.has(word) ? !wordLike(word) : word.length < 5 || !wordLike(word);
}

// The names a site has for itself, which may look like anything.
function ownNames(host) {
  const name = String(host || "").toLowerCase().replace(/^www\./, "");
  return name && name.length <= 253 ? new Set([name, name.replace(/\./g, "_"), name.replace(/\./g, "-"), ...name.split(/[.-]/)].filter((part) => part.length > 1)) : new Set();
}

function odd(segment, own) {
  if (FILES.has(segment) || FOLDERS.has(segment)) return false;
  if (segment.length > LONGEST_NAME || segment.endsWith(".") || !/^[a-z0-9._~@+*-]+$/.test(segment)) return true;
  if (UUID.test(segment) || TESTING.test(segment.replace(/[-_.]/g, ""))) return true;
  return segment.split(/[^a-z0-9]+/).some((piece) => !own.has(piece) && oddPiece(piece));
}
// Whether one part of a path is a name that nobody would give anything.
export const madeUp = (segment, host = "") => odd(String(segment).toLowerCase(), ownNames(host));

// The same for a whole path: one such part is enough. The parts above a file
// count as well, as a folder that cannot be there has nothing in it.
export function madeUpPath(pathname, host = "") {
  const own = ownNames(host);
  return String(pathname).toLowerCase().split("/").some((segment) => segment !== "" && odd(segment, own));
}

// ---- a path that ends in a name of its own -------------------------------------

// Files that run on, configure or were left behind on a server.
export const SERVER_FILE =
  /\.(php\d?|phtml|phar|asp|aspx|ashx|asmx|axd|jspx?|jsf|cfm|cgi|pl|action|env|ini|conf|config|cnf|cfg|ya?ml|toml|properties|tfstate|tfvars|sql|sqlite3?|db|mdb|dump|bak|backup|old|orig|save|swp|log|zip|tar|t?gz|bz2|rar|7z|pem|key|p12|pfx|jks|war|application)$/;

// More of the kind, which are looked for only in a folder that is bait.
const KEPT_FILE = /\.(crt|cer|ppk|kdbx|csv)$|^id_(rsa|dsa|ecdsa|ed25519)\.[a-z]{2,12}$/;

// What a dotenv is called after: .env.production, .env.bak.
const ENVS = new Set(
  words(`
  local dev develop development prod production staging stage test testing tests example sample dist live ci docker uat qa preview preprod demo default new old bak backup back orig save swp copy tmp temp
  php js json txt yml yaml ini conf cfg xml zip gz tar www web app api aws gcp azure fly vercel netlify heroku railway render bedrock openai anthropic config remote server secret secrets private public shared
  common base main master release beta alpha sandbox travis github gitlab mail db database mysql redis stripe
`),
);
const DOTENV = /(?:^|\/)\.env(?:\.([a-z]+))?$/;
function dotenv(lower) {
  const found = DOTENV.exec(lower);
  if (!found) return false;
  const after = found[1];
  return !after || ENVS.has(after) || (after.length >= 3 && after.length <= 12 && /[aeiouy]/.test(after) && score(after) >= 0);
}

// A copy or a dump that was left lying about, whatever folder it is in.
const LEFT = /(?:\.(?:bak|old|orig|save|swp|sql|sql\.gz|dump))+$/;

// Names that are bait wherever they are.
const NAMED = [
  /(^|\/)\.git(\/|$)/, //                .git/, .git/config, .git/HEAD: which of it is there is up to decoys.js
  /(^|\/)\.(htpasswd|htaccess|netrc|npmrc|pgpass)$/,
  /(^|\/)(id_rsa|id_dsa|id_ecdsa|id_ed25519)(\.pub)?$/,
  /(^|\/)(credentials|secrets?|passwords?)(\.(json|ya?ml|txt|xml|csv|env|ini|php|py|rb|sh|ts|m?js|toml|conf|cfg|cnf|properties|db|sqlite3?|kdbx?|xlsx?|docx?|md|log|zip|gz|tar|enc|gpg|pem|key|sql|bak|old|orig|save|swp|backup|tfvars|local|prod|dev)(20\d\d)?)?$/,
  /(^|\/)(wp-login\.php|xmlrpc\.php)(\/|$)/,
  /(^|\/)wp-config\.php(\.(bak|old|save|txt))?$/,
  /(^|\/)(config|configuration|settings|database|db)\.(php|ya?ml|json|ini|xml)$/,
  /(^|\/)(backup|backups|dump|db|database|site|www|web|public_html)\.(zip|tar|tar\.gz|tgz|rar|7z|sql|sql\.gz|gz|bak)$/,
  /(^|\/)(\.kube\/config|\.git-credentials|terraform\.tfstate(\.backup)?)$/,
  /(^|\/)\.artex_id$/, //                dropped by the Artex pentest framework
];
const named = (lower) => dotenv(lower) || NAMED.some((shape) => shape.test(lower));

// ---- a path inside a folder that is bait as a whole -------------------------------

const WHOLE = new Set(words(".svn .hg .ssh .aws .docker .vscode .idea vendor admin administrator phpmyadmin pma adminer dbadmin mysql wp-admin wp-content wp-includes"));
const wholeAt = (parts) => parts.findIndex((part, i) => WHOLE.has(part) || (part === "security" && parts[i - 1] === ".well-known"));
// The folder of one plugin or theme. Which of them exist is not known here.
const inShop = (parts, i) => i > 1 && /^(mu-)?plugins$|^themes$/.test(parts[i - 1]) && parts[i - 2] === "wp-content";
const SLUG = /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/;
const isFolder = (part) => FOLDERS.has(part) || WHOLE.has(part);

const KEY_COPY = /^id_(rsa|dsa|ecdsa|ed25519)[_-][a-z]{2,12}$/;

function inside(lower, parts, from) {
  let sure = true;
  // A name with no ending is a folder, unless it is a file known to have none.
  const last = parts.length - 1;
  const listed = lower.endsWith("/") || (!FILES.has(parts[last]) && !/[^.].*\./.test(parts[last]) && !/^\.[a-z]+$/.test(parts[last])) || last === from;
  for (let i = from + 1; i <= (listed ? last : last - 1); i++) {
    if (isFolder(parts[i])) continue;
    if (inShop(parts, i)) {
      if (parts[i].length > 50 || !SLUG.test(parts[i])) return "";
    } else if (listed && !(i === last && KEY_COPY.test(parts[i]))) return "";
    sure = false;
  }
  // An open folder is only believable where every folder on the way is known.
  if (listed) return sure ? "known" : KEY_COPY.test(parts[last]) ? "word" : "";
  const name = parts[last];
  if (FILES.has(name) || REVIEW.test(name)) return sure ? "known" : "word";
  return SERVER_FILE.test(name) || KEPT_FILE.test(name) ? "word" : "";
}

// ---- all of it together -------------------------------------------------------------

// Whether a real server could have what a path names, for the paths that only a
// scanner asks for: "known" when the name is one that is asked for or listed
// here, "word" when it is made of ordinary words that are not known, and "" when
// it is made up or is no bait at all.
export function baitName(pathname, host = "") {
  const lower = String(pathname).toLowerCase();
  if (madeUpPath(lower, host)) return "";
  if (named(lower)) return "known";
  const parts = lower.split("/").filter(Boolean);
  if (!parts.length) return "";
  if (!lower.endsWith("/") && LEFT.test(lower)) {
    const stem = parts[parts.length - 1].replace(LEFT, "");
    if (!stem || stem === ".") return "";
    return STEMS.has(stem) || FILES.has(stem) || named(`/${stem}`) || ownNames(host).has(stem) || DUMP.test(stem) ? "known" : "word";
  }
  const from = wholeAt(parts);
  return from < 0 ? "" : inside(lower, parts, from);
}
// The dumps a listing dates (decoys.js).
const DUMP = /^db-20\d{6}$/;

// The names two scanners test with: always the same word, and random digits of
// always the same length. Whoever uses one is one of theirs, from any address.
const SIGNED = /(?:^|\/)(?:(reconx)-[0-9a-f]{12}|(zzcanary)-[0-9a-f]{16})(?=$|[/.])/;
export const TESTERS = ["reconx", "zzcanary"];
export function testerOf(pathname) {
  const found = SIGNED.exec(String(pathname).toLowerCase());
  return found ? found[1] || found[2] : "";
}

// Whether a path would be bait if only its names were real: how a scanner tests
// for a trap.
export function testsTheTrap(pathname, host = "") {
  const lower = String(pathname).toLowerCase();
  if (!madeUpPath(lower, host)) return false;
  const parts = lower.split("/").filter(Boolean);
  return wholeAt(parts) >= 0 || LEFT.test(lower) || /(^|\/)\.env[^/]*$/.test(lower) || TESTING.test(lower.replace(/[-_.]/g, "")) || named(lower);
}
