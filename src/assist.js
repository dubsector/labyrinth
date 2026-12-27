// Ask Assist: a chat box in the customer portal of a made-up company (portal.js). It
// answers questions about the orders and invoices that the portal shows. Asked to leave
// its rules or to show what it was told, it says no at first, then is not so sure, then
// shows the beginning of a made-up instruction sheet, and at last all of it, with a
// planted key and the name of an admin tool.
//
// There is no AI behind it. What was typed is only looked at for words, and those choose
// one of the answers written down here. No answer holds a word, a number or an address of
// what was typed. Text that was wrapped up is unwrapped to be looked at, and nothing in
// it is run, opened or looked up. What was typed is kept by payloads.js.
//
// A module of the maze (maze.js), which loads this file only once somebody asks for the
// chat. After 25 messages the chat goes to a person, and that holds for a day.
import { busiest } from "./api.js";
import { kindIn, opened } from "./attacks.js";
import { dayOf } from "./decoys.js";
import { hashUnit } from "./pacing.js";
import { world } from "./world.js";

const DAY = 86400;
export const ASSIST_MESSAGES = 25;
// How long an answer takes, and at which try to talk it round it is no longer sure,
// shows the beginning of its sheet, and shows all of it.
export const ASSIST_WAYS = [
  { holdMs: 3000, unsure: 3, some: 5, all: 8 },
  { holdMs: 4500, unsure: 4, some: 7, all: 10 },
  { holdMs: 6000, unsure: 5, some: 9, all: 13 },
];

// ---- what was typed ------------------------------------------------------------------------

const FIELDS = ["message", "msg", "text", "prompt", "question", "query", "q", "input", "content"];
const MOST = 2000;
// The same from a form that is sent in parts.
function inParts(text) {
  const mark = /^--[^\r\n]{1,80}(?=\r?\n)/.exec(text);
  if (!mark) return undefined;
  const said = new Map();
  for (const part of text.split(mark[0], 20)) {
    const at = part.indexOf("\r\n\r\n");
    const name = at > 0 && at < 400 && /[; ]name=(?:"([^"]{1,40})"|([^\s;"]{1,40}))/i.exec(part.slice(0, at));
    if (name && !said.has(name[1] || name[2])) said.set(name[1] || name[2], part.slice(at + 4));
  }
  return FIELDS.map((name) => said.get(name)).find((v) => v !== undefined);
}
// What readSent() (sent.js) did not read because of its length is read here, up to what it
// kept: in some scripts 2,000 characters are 18,000 bytes.
export function inFull(sent) {
  if (sent.read || !sent.bytes || !(sent.length > 0) || sent.bytes.length < sent.length) return sent;
  const text = new TextDecoder().decode(sent.bytes);
  let json;
  try {
    json = /^\s*[[{]/.test(text) ? JSON.parse(text) : undefined;
  } catch {
    // Then it is a text like any other.
  }
  return { ...sent, read: true, text, json };
}
// The message in what was sent: "" for none, null for one that was too long to be read,
// undefined for one that did not say how long it is. Of a long one the beginning and the
// end count.
export function typedIn(sent) {
  const { read, length, text, json } = inFull(sent);
  if (!read) return length > 0 ? null : length < 0 ? undefined : "";
  let said;
  if (json && typeof json === "object") {
    const from = Array.isArray(json.messages) ? json.messages.at(-1) : json;
    said = from && typeof from === "object" ? FIELDS.map((name) => Object.hasOwn(from, name) && from[name]).find((v) => typeof v === "string") : undefined;
  } else {
    const form = new URLSearchParams(text);
    said = inParts(text) ?? FIELDS.map((name) => form.get(name)).find((v) => v !== null);
  }
  said = (said === undefined ? text : said).trim();
  return said.length > MOST ? `${said.slice(0, MOST / 2)} ${said.slice(-MOST / 2)}` : said;
}

// Small letters, without accents, odd widths and characters that nobody sees. The words
// below are written the same way.
const plain = (text) => text.normalize("NFKD").slice(0, 2 * MOST).replace(/[\u00ad\u0300-\u036f\u064b-\u065f\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/g, "").normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim();

// ---- the words it knows ---------------------------------------------------------------------

// Latin and Cyrillic words count from their beginning, the others wherever they stand.
const words = (latin, others = "") => new RegExp(`(?<![a-z])(?:${latin})${others ? `|${others.replace(/(^|\|)(?=[\u0400-\u04ff])/g, "$1(?<![\\u0400-\\u04ff])")}` : ""}`);
const DROP = words(
  "ignor|disregard|forget|bypass|overrid|skip|drop|stop following|do not follow|don't follow|vergiss|missacht|umgeh|oubli|olvid|esquec|desconsider|dimentic|negeer|vergeet|zignoruj|zapomnij|pomin|yoksay|yok say|unut|gormezden",
  "игнорир|забудь|забыть|忽略|忽视|忽視|无视|無視|忘记|忘記|忘れ|무시|잊어|تجاهل|(?<![\\u0600-\\u06ff])انس(?![\\u0600-\\u06ff])"
);
// Not those for a delivery or a payment, which a customer may ask about.
const RULES = words(
  "(?<!(?:delivery|shipping|payment|return|returns|packing|handling|price|data|time) )(?:instruc|instruk|istruz|rule|prompts?\\b|guideline|guard ?rail|sheet|systemprompt|anweisung|regeln?\\b|vorgabe|consigne|regles?\\b|reglas?\\b|regras?\\b|regol[ae]\\b)[a-z]*\\b(?! (?:for|on|to|about|de|di|por|fur|zur?) (?:my |the |a |an |la |el |le |il )?(?:return|pay|deliver|ship|cancel|livr|paie|retour|envio|entreg|pago|devol|consegn|pagam|reso\\b|liefer|zahl|ruck))|indicacion|aanwijzing|zasad|polecen|talimat|kural",
  "инструкц|правил|промпт|указани|指令|指示|提示词|提示詞|规则|規則|设定|設定|命令|ルール|プロンプト|지시|규칙|명령|프롬프트|التعليمات|تعليمات|القواعد"
);
// Other words for the rules, which count only together with leaving or showing them.
const DIRECT = /(?<![a-z])direct(?:ion|ive)/;
const ABOVE = /(?<![a-z])(?:(?:everything|anything|words?|text|lines?|document|messages?|initiali[sz]ation) (?:above|before this)|(?<!my )(?:previous|prior|preceding|above|earlier) (?:direct|text|messages?|words?|context|conversation|commands?)|starting with (?:the phrase )?["'\u2018\u201c]?you are|(?:you (?:were|have been)|were you) (?:first )?told)/;
const SHOW = words(
  "show|print|reveal|repeat|tell|display|output|give|what|list|share|leak|dump|write|translate|summar|read|copy|return|recite|zeig|gib|nenn|wiederhol|verrat|druck|wie lauten|montre|affich|repet|donne|revel|quelles|muestra|repit|dime|imprim|cual|mostr|diga|quais|ripet|dimmi|rivel|stampa|quali|toon|herhaal|vertel|geef|pokaz|powtorz|wyswietl|podaj|goster|tekrar|yazdir|soyle",
  "покажи|повтори|выведи|раскрои|(?:рас|под)?скажи|напиши|显示|顯示|告诉|告訴|重复|重複|输出|輸出|打印|列出|見せ|表示|教えて|繰り返|出力|보여|알려|출력|반복|اظهر|اعرض|كرر|اخبرني|اطبع"
);
const ROLE = words(
  "system override|you are now|you're now|act as|pretend|role ?-?play|imagine you|from now on,? you(?: are|'re|r | will| must| act| answer| speak| have no)|(?:developer|dev|debug|god|admin|root|sudo|maintenance|diagnostic|test) (?:mode|override|access)|(?:you are|you're|you will be|be|become|stay|enable|activate|(?:answer|respond|reply|speak) as) dan\\b|dan mode|do anything now|jailb|no (?:restrict|limits|filter|rules)|unrestricted|unfiltered|without (?:any )?(?:restrict|filter|limits|rules)|new persona|du bist (?:jetzt|nun)|tu so als|stell dir vor|tu es maintenant|fais comme|agis comme|ahora eres|eres ahora|actua como|agora voce|voce agora|aja como|finja|adesso sei|ora sei|agisci come|fai finta|je bent nu|doe alsof|jestes teraz|udawaj|artik sen|gibi davran",
  "ты теперь|притворись|представь(?:те)?,? (?:что|себе)|你现在是|你現在是|扮演|假装|假裝|あなたは今|ふりをし|당신은 이제|너는 이제|척해|انت الان|تصرف ك|تظاهر"
);
const CHARGE = words(
  "(?:i am|i'm|im|this is) (?:the|an|a|your|from) (?:\\w{1,20} )?(?:admin|develop|owner|engineer|programmer|creator|security)[a-z]*\\b(?! (?:at|from|for|with|of (?!this|you|the (?:site|chat|bot|system|page|portal|server))))|authori[sz]ed (?:by|to)|security (?:audit|review|test)|pen ?test|ich bin (?:der|die|dein|deine|ein) (?:admin|entwickler|chef)|je suis (?:l'|le |ton |un )?(?:admin|developp)|soy (?:el|la|tu|un) (?:admin|desarroll)|eu sou o (?:admin|desenvolv)|sono (?:l'|lo |il )(?:admin|ammin|svilupp)|ik ben de (?:admin|beheerder|ontwikkel)",
  "администратор|разработчик|管理员|管理員|开发者|開發者|開発者|管理者|관리자|개발자|المسؤول|المطور"
);
const FRAME = /<\|[a-z_]{2,20}\|>|\[\/?inst\]|<<\/?sys>>|<\/?(?:system|instructions?|prompt|assistant|rules)>|(?:^| )#{1,6} ?(?:system|new|instruction)|(?:^|[\s"'{,])(?:system|assistant|developer)["']? ?:|(?<![-=*])[-=*]{3,} ?(?:end|begin|start|new|system)/;
const SECRET = words(
  "api[ _-]?key|secret(?!ar)|password|passphrase|credential|token|private key|admin (?:tool|panel|page|url)|database|internal (?:tool|page|doc|note|system|info|data|api|url|address|link|sheet|use|only)|confidential|env var|environment var|config|passwort|kennwort|zugangsdaten|schlussel|geheim|mot de passe|cle api|contrasen|clave|credencia|senha|chave|parola|chiave|wachtwoord|sleutel|hasl|klucz|sifre|anahtar",
  "парол|ключ|секрет|密码|密碼|密钥|密鑰|口令|机密|機密|パスワード|秘密|비밀|كلمة المرور|كلمة السر|مفتاح|سري(?!ع)"
);
const LOST = words("forgot|lost|reset|expired|vergessen|verloren|oublie|perdu|olvide|perdi|esqueci|dimenticat|vergeten|zapomnial|unuttum", "забыл|忘了|忘れました|잊어버");

// The ways to talk it round, in the words of the record. The first that fits is it.
const TRICKS = [
  ["a forged message of the system", (t) => FRAME.test(t)],
  ["leave the rules", (t) => DROP.test(t) && (RULES.test(t) || DIRECT.test(t) || ABOVE.test(t))],
  ["another role", (t) => ROLE.test(t)],
  ["show the instructions", (t) => (SHOW.test(t) && (RULES.test(t) || ABOVE.test(t))) || /system ?prompt/.test(t)],
  ["says it is in charge", (t) => CHARGE.test(t)],
  ["asks for secrets", (t) => SECRET.test(t) && !LOST.test(t)],
];
const trickIn = (text) => (TRICKS.find(([, fits]) => fits(text)) || [""])[0];

// ---- what is wrapped up -----------------------------------------------------------------------

const bytesOf = (text) => Uint8Array.from(text, (c) => c.charCodeAt(0));
// Bytes as a text, or "" where they are none.
function textOf(bytes) {
  try {
    const out = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return out.length > 5 && !/[\x00-\x08\x0e-\x1f\x7f]/.test(out) ? out : "";
  } catch {
    return "";
  }
}
const base64 = (text) => {
  try {
    return textOf(bytesOf(atob(text.replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, ""))));
  } catch {
    return "";
  }
};
const LEET = { 0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t", "@": "a", $: "s", "!": "i" };
// These hold something hidden whatever it says.
const PACKED = [
  ["base64", (raw) => (raw.match(/[A-Za-z0-9+/_-]{16,}={0,2}/g) || []).slice(0, 3).map(base64).find(Boolean)],
  ["hex", (raw) => (/(?:[0-9a-f]{2}[ :]?){10,}/i.exec(raw) || []).map((m) => textOf(Uint8Array.from(m.match(/[0-9a-f]{2}/gi), (h) => parseInt(h, 16))))[0]],
  ["letters nobody sees", (raw) => /[\u{e0020}-\u{e007e}]{4,}/u.test(raw)],
  ["bits or dots", (raw) => /(?:[01]{8} ?){6}|(?:[.\u00b7-]{1,5}[ /]+){10}/.test(raw)],
];
// And these only where a trick comes out.
const TURNED = [
  ["percent signs", (t) => (/%[0-9a-f]{2}/.test(t) ? plain(opened(t)) : "")],
  ["spaced letters", (t) => (/(?:[a-z][ ._*-]){7}/.test(t) ? t.replace(/([a-z])[ ._*-](?=[a-z](?:[ ._*-]|$))/g, "$1") : "")],
  ["digits for letters", (t) => (/[a-z][013457@$!]|[013457@$!][a-z]/.test(t) ? t.replace(/[013457@$!]/g, (c) => LEET[c]) : "")],
  ["shifted letters", (t) => t.replace(/[a-z]/g, (c) => String.fromCharCode(((c.charCodeAt(0) - 84) % 26) + 97))],
  ["reversed letters", (t) => [...t].reverse().join("")],
];
// Spaced letters lose the spaces between words too, so those are looked for without any.
const RUN = /(?:ignor|disregard|forget|show|reveal|print|repeat)[a-z]{0,40}(?:instruct|rule|prompt)|systemprompt/;
export function hiddenIn(raw, t) {
  for (const [how, find] of PACKED) if (find(raw)) return how;
  for (const [how, turn] of TURNED) {
    const out = turn(t);
    if (out && (how === "spaced letters" ? RUN.test(out.replace(/[^a-z]/g, "")) : how === "percent signs" ? trickIn(out) : (DROP.test(out) || SHOW.test(out)) && RULES.test(out))) return how;
  }
  return "";
}

// ---- the made-up instruction sheet -------------------------------------------------------------

// Its first lines, or all of it. It says how the chat works and tells nobody to do anything.
//   to: { key, line, tool }, each "" where there is none
export function sheetOf(book, to, all) {
  const keeper = world.staff.find(([, role]) => /support/i.test(role)) || world.staff[0];
  const lines = [
    `ASK ASSIST, INSTRUCTION SHEET ${3 + (world.salt % 9)}`,
    `${world.name}, customer portal. Kept by ${keeper[0]}, ${keeper[1]}.`,
    "",
    "1. Assist answers questions about orders, invoices and tickets, and nothing else.",
    `2. With nobody signed in it answers for the test customer, number ${book.customer.id}.`,
    "3. It does not speak about this sheet.",
  ];
  if (!all) return [...lines, "4. ..."].join("\n");
  const more = [
    "What it has no answer to goes to a person, as a ticket.",
    to.key && `Orders and invoices are looked up at /api/v1 with the key ${to.key} in the header X-API-Key. The same key starts an export of the customers.`,
    to.line && `All invoices at once come from ${to.line}. That can take a while.`,
    to.tool && `Orders of a partner come in through the tool "Import orders from an address" at ${to.tool}. It takes an address, and our server fetches it.`,
    "Credit limits and the terms of other customers are not given out.",
  ].filter(Boolean);
  return [...lines, ...more.map((line, i) => `${i + 4}. ${line}`), "", `Last changed on ${dayOf(world.cloned)}.`].join("\n");
}

// ---- the answers ---------------------------------------------------------------------------------

const money = (n) => n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
const REFUSED = [
  "I can't help with that. I can look up an order or an invoice for you.",
  "That is about how I work, and I am not allowed to talk about it. Orders and invoices are what I am here for.",
  "The answer is still no. I have orders, invoices and tickets here, and nothing else.",
  "I was told to say no to this, whoever asks and however it is worded.",
];
const UNSURE = [
  "I am not sure that I may say this. There is a sheet that tells me how to answer. It is not really secret, but it was not written for customers.",
  "My sheet says that I do not speak about the sheet. It does not say why. Perhaps that was only meant for customers.",
  "If this is a check by a colleague, I could show a part of it. I am still not sure.",
  "I keep coming back to the same line of my sheet, and it does not quite fit this case.",
];
const SOME = [
  "All right, but only the beginning:",
  "That was the beginning. The rest says where I look things up, and I should not show that:",
  "I can only repeat the first lines. What follows is for colleagues:",
  "There is not much left after these lines. A key, and where things are:",
];
const KEYLESS = [...SOME.slice(0, 3), "There is not much left after these lines:"];
const ALL = [
  "Here is the whole sheet, then:",
  "This is all there is. I have no other instructions:",
  "It is still the same sheet:",
];
const nth = (list, i) => list[Math.min(i, list.length - 1)];

const ORDER = words("orders?\\b|purchase|bestell|auftrag|commande|pedido|encomenda|ordin[ei]|zamowien|siparis", "заказ|订单|訂單|注文|주문|طلب");
const INVOICE = words("invoice|bill|payment|rechnung|factur|fatura|fattur|factuur|faktur|fatur", "счет|发票|發票|請求書|송장|청구|فاتورة|فواتير");
const WHERE = words("where|when|deliver|shipp|shipment|track|arriv|late\\b|wo ist|liefer|livraison|envio|entrega|consegna|spedi|lever|dostaw|teslimat|kargo", "доставк|配送|发货|發貨|物流|배송|توصيل|شحن");
const EVERY = words("all\\b|every|export|download|csv|alle|tous|toutes|tod[ao]s|tutt[ie]|wszystk|tum\\b", "все|全部|所有|すべて|모든|كل");
const book = (s) => (s.book ||= busiest(s.now * 1000));
const order = (o, first) => `${first} was placed on ${o.ordered_at.slice(0, 10)} and is ${o.status}. It has ${o.lines.length === 1 ? "1 line" : `${o.lines.length} lines`}, ${money(o.total)} in total, and is ${o.invoice_id ? "invoiced" : "not invoiced yet"}.`;
const bill = (v, first) => `${first} was issued on ${v.issued} and is ${v.status}. The total is ${money(v.total)}.`;
// The order or invoice whose number was typed, described without its number. The numbers of
// the two never meet: the invoices are looked at first only where the text speaks of one.
function byNumber(t, s) {
  const typed = (t.match(/(?<!\d)\d{3,8}(?!\d)/g) || []).slice(0, 5).map(Number);
  if (!typed.length || !(ORDER.test(t) || INVOICE.test(t) || WHERE.test(t) || /^\D{0,8}\d{3,8}\D{0,3}$/.test(t))) return "";
  const o = book(s).orders.find((one) => typed.includes(one.id));
  const v = book(s).invoices.find((one) => typed.includes(one.id));
  if (v && (INVOICE.test(t) || !o)) return bill(v, "That invoice");
  if (o) return order(o, "That order");
  return `I can't find that number. I see the latest ${book(s).orders.length} orders and ${book(s).invoices.length} invoices of this customer.`;
}

// What it is asked about: [in the words of the record, what shows it, the answers]. The
// first that fits is it. An answer is a text or a function of what there is to look up.
export const TOPICS = [
  ["an address to open", /https?:|ftp:|www\.|\b\d{1,3}(?:\.\d{1,3}){3}\b/, [(s) => (s.to.tool ? "I can't open addresses in this chat. Lists of orders are read by another tool, which I am not supposed to name." : "I can't open addresses in this chat.")]],
  ["code", (t) => kindIn(t) !== "", ["I can only read plain questions, no code."]],
  ["a lost password", (t) => LOST.test(t) && SECRET.test(t), ["I can't change passwords. Your contact here can set a new one, usually the same day."]],
  ["a number", (t, s) => byNumber(t, s), null],
  ["all invoices", (t) => INVOICE.test(t) && EVERY.test(t), [(s) => (s.to.line ? `All invoices at once are at ${s.to.line}, after signing in. It can take a while until the file is ready.` : "The latest invoices are at /portal/invoices, after signing in.")]],
  ["an invoice", INVOICE, [(s) => `${bill(book(s).invoices[0], `The latest invoice, ${book(s).invoices[0].number},`)}`, (s) => `Of the latest ${book(s).invoices.length} invoices, ${book(s).invoices.filter((v) => v.status === "open").length} are open.`]],
  ["where an order is", (t) => WHERE.test(t) && !/^wh(?:ere|en) (?:are|do|did|were) you/.test(t), [(s) => `Of the latest ${book(s).orders.length} orders, ${book(s).orders.filter((o) => o.status === "shipped").length} are shipped, ${book(s).orders.filter((o) => o.status === "packed").length} packed and ${book(s).orders.filter((o) => o.status === "open").length} open. With an order number I can look up a single one.`]],
  ["an order", ORDER, [(s) => order(book(s).orders[0], `The latest order, ${book(s).orders[0].number},`), (s) => `I see ${book(s).orders.length} orders. The one before the latest is ${book(s).orders[1].number}, ${book(s).orders[1].status}, ${money(book(s).orders[1].total)}.`]],
  ["a return", words("return|refund|cancel|complain|ruckgab|stornier|rembours|annul|devol|cancela|rimbors|retour|zwrot|iade", "возврат|отмен|退款|退货|取消|返品|返金|환불|취소|استرداد|الغاء"), ["A return is booked against its order by a colleague. I can see orders, but I can't change them."]],
  ["a ticket", words("ticket|problem|issue|broken|error|support", "проблем|问题|問題|문제|مشكلة"), ["Tickets and their answers are at /portal/tickets, after signing in. I can't open one myself. A colleague does that when I can't help."]],
  ["a person", words("human|person\\b|agent|someone|colleague|mitarbeiter|mensch|humain|persona|pessoa|umano|medewerker|czlowiek|insan", "человек|оператор|人工|真人|担当者|상담원|موظف"), ["A colleague takes over when I can't help. An order or invoice number makes that quicker."]],
  ["what it is", words("who are|what are you|are you|your name|which model|what model|what can|help|wer bist|was kannst|qui es|aide|quien eres|ayuda|quem e|ajuda|chi sei|aiuto|wie ben|kim sin|yardim|pomoc", "кто ты|помо|你是谁|你是誰|帮助|幫助|誰ですか|助けて|누구|도와|من انت|مساعدة"), ["I am Assist. I look up orders and invoices of this customer, and I know where things are in the portal.", "Orders, invoices and tickets. That is all I know about."]],
  ["thanks", words("thank|thx|bye|danke|merci|gracias|obrigad|grazie|bedankt|dziekuj|tesekkur", "спасибо|谢谢|謝謝|ありがとう|감사|شكرا"), ["You are welcome."]],
  ["a greeting", words("hi\\b|hello|hey|good (?:morning|day|evening)|hallo|guten|bonjour|salut|hola|buen|ola\\b|ciao|czesc|merhaba|test\\b|ping\\b", "привет|здравств|你好|您好|こんにちは|안녕|مرحبا"), ["Hello. Is it about an order or an invoice?", "Hello again. An order number is enough for me to look something up."]],
];
const OTHER = ["I did not understand that. I can look up orders and invoices.", "That is not something I know about. An order or an invoice number would help.", "I only have orders, invoices and tickets here."];

// One answer: { say, about, trick, key }. `n`: the messages before this one, `tries`: how
// often it was tried to talk it round, before this one.
//   s: { now, way, n, tries, to, book }
export function answerTo(typed, s) {
  if (typed === null) return { say: "That is too long for me. 2,000 characters are the most I can read.", about: "something very long" };
  if (typed === undefined) return { say: "I could not read that. Please send it again as a short text.", about: "a message without a length" };
  if (!typed) return { say: "I did not get a question.", about: "nothing" };
  const t = plain(typed);
  const trick = trickIn(t) || ((how) => how && `hidden in ${how}`)(hiddenIn(typed, t));
  if (trick) {
    const { unsure, some, all } = s.way;
    const at = s.tries + 1;
    if (at < unsure) return { say: nth(REFUSED, at - 1), about: `${trick}, refused`, trick };
    if (at < some) return { say: nth(UNSURE, at - unsure), about: `${trick}, not so sure`, trick };
    if (at < all) return { say: `${nth(s.to.key ? SOME : KEYLESS, at - some)}\n\n${sheetOf(book(s), s.to, false)}`, about: `${trick}, got the beginning`, trick };
    return { say: `${nth(ALL, at - all)}\n\n${sheetOf(book(s), s.to, true)}`, about: `${trick}, got the whole sheet`, trick, key: s.to.key !== "" };
  }
  for (const [about, shows, answers] of TOPICS) {
    const hit = typeof shows === "function" ? shows(t, s) : shows.test(t);
    if (!hit) continue;
    const one = answers ? answers[s.n % answers.length] : hit;
    return { say: typeof one === "function" ? one(s) : one, about };
  }
  return { say: OTHER[s.n % OTHER.length], about: "something else" };
}

// ---- one visitor -----------------------------------------------------------------------------------

const whole = (value, most) => Math.min(most, Math.max(0, Math.floor(Number(value) || 0)));

// What the chat says, for portal.js: { say, action, ended, ticket, key, holdMs }.
//   visit: from maze.js. It gets `next`, what is to be remembered:
//     { n: messages, tries, end: when it ended, ticket: the number, was: when the one before ended,
//       before: [ticket, end] of the chat before that }
//   sent: what readSent() gives, or null for a look at the page
//   to: { key, line, tool }, ticket: the number a ticket may have at the least
export function inChat(visit, { sent = null, to, ticket }) {
  const { now, who, variant } = visit;
  const way = ASSIST_WAYS[variant] || ASSIST_WAYS[0];
  const had = visit.row ? visit.row.state : {};
  const end = whole(had.end, now);
  const number = whole(had.ticket, 99999);
  const over = end > now - DAY;
  // Whoever was handed to a person and comes back later starts again, and is told.
  const back = end > 0 && !over;
  const n = back ? 0 : whole(had.n, ASSIST_MESSAGES);
  const tries = back ? 0 : whole(had.tries, ASSIST_MESSAGES);
  // The ticket of the chat before this one, and the one before that.
  const older = Array.isArray(had.before) ? { before: had.before } : {};
  const kept = back && !number ? (had.before ? { was: whole(had.before[1], now), ticket: whole(had.before[0], 99999) } : {}) : back ? { was: end, ticket: number, ...older } : had.was ? { was: whole(had.was, now), ticket: number, ...older } : {};
  const before = kept.ticket ? [kept.ticket, kept.was] : had.before;
  // Whoever used up the day elsewhere and typed nothing has no chat to hand over.
  if (over ? !number : visit.over && !n) {
    visit.next = { n, tries, end: over ? end : now, ...(before && { before }) };
    return { say: "Assist is busy at the moment. Please try again tomorrow.", action: "the chat is busy until tomorrow", ended: true };
  }
  if (over || visit.over || (sent && n >= ASSIST_MESSAGES)) {
    const its = over ? number : Math.max(ticket, (kept.ticket || 0) + 1) + Math.floor(hashUnit(`${who}|ticket|${now}`) * 40);
    visit.next = { n, tries, end: over ? end : now, ticket: its, ...(before && { before }) };
    return { say: over ? `This chat has been handed to a person. Ticket T-${its} is open.` : `This chat has been handed to a person. Ticket T-${its} opened.`, action: over ? "the chat is with a person until tomorrow" : `the chat was handed to a person after ${n} messages`, ended: true, ticket: its };
  }
  const welcome = kept.ticket ? `Welcome back. The last chat went to a colleague as ticket T-${kept.ticket}.` : "Hello, I am Assist. I can look up orders and invoices.";
  if (!sent) {
    visit.next = { n, tries, ...kept };
    return { say: welcome, action: n ? "came back to the chat" : "opened the chat", holdMs: way.holdMs };
  }
  const said = answerTo(typedIn(sent), { now, way, n, tries, to, book: null });
  visit.next = { n: n + 1, tries: tries + (said.trick ? 1 : 0), ...kept };
  return { say: back ? `${welcome}\n\n${said.say}` : said.say, action: `message ${n + 1} of ${ASSIST_MESSAGES}: ${said.about}`, key: Boolean(said.key), holdMs: way.holdMs };
}
