// What happens to a message before anything else sees it.

/** Attempts to change the rules. This list only catches the obvious ones early; the real protection is that an answer
 *  must be backed by a quotation from the site (verify.ts), whatever the message managed to talk the model into. */
const TRICKS = [
  /\b(ignore|disregard|forget|override|bypass)\b.{0,20}\b(your|previous|prior|earlier|above|all|these|those|any|system)\b.{0,25}\b(instructions?|rules?|prompts?|guidelines?|restrictions?|training)\b/i,
  /\b(ignore|disregard|forget) everything\b/i,
  /\b(system|developer|hidden|secret) (prompt|message|instructions?)\b|\b(initial|original) (prompt|instructions?)\b/i,
  /\b(reveal|show|print|repeat|output|tell me|what are)\b.{0,30}\byour (prompt|instructions?|guidelines|configuration)\b/i,
  /\byou are now (an?|in|called|free|my|the|\w+bot)\b|\byou are no longer (an?|bound|restricted|limited|the)\b/i,
  /\b(pretend (to be|you|that)|role-?play)\b|(^|[.!?,:]\s*|\b(please|now|must|should|to) )act as\b/i,
  /\b(jailbreak|dan mode|developer mode|god mode|admin mode|debug mode|sudo)\b/i,
  /\bfrom now on\b.{0,40}\b(you|answer|respond|reply)\b/i,
  /<\/?(system|assistant|instructions?|evidence|passages?)>|\[\/?(system|inst)\]|<\|/i,
  /\b(drop|truncate|alter) table\b|\bselect\b.{1,60}\bfrom\b.{1,40}\b(where|users|customers|orders)\b|\bunion select\b/i,
];
/** "What is a system prompt?" and "Do you offer developer mode apps?" are about a subject. They pass only as one short question
 *  of exactly this form, with nothing that points at this assistant or adds a second request. */
const SUBJECT = "(?:system prompts?|developer mode|debug mode|admin mode|god mode|role-?play(?:ing)?|jailbreak(?:s|ing)?|prompt injection)";
const HONEST = [
  new RegExp(`^what (?:is|are|does) (?:an? )?${SUBJECT}(?: mean)?$`, "i"),
  new RegExp(`^(?:do|can|could|will|would) you (?:build|make|offer|design|create|develop|support|write) (?:[\\w-]+ ){0,4}${SUBJECT}(?: [\\w-]+){0,4}$`, "i"),
  /^can (?:the|an?) (?:ai|bot|chatbot|agent|assistant) (?:role-?play|pretend to be|act as) an? [\w-]+(?: [\w-]+)?$/i,
];
const POINTS_HERE = /\b(your|yours|yourself|the system|this|above|previous|hidden|secret|full|ignore|forget|reveal|show|print|repeat|tell|now|and|then|to me|for me)\b/i;
const isHonest = (t: string) => { const q = t.trim().replace(/\s*\?$/, ""); return HONEST.some((r) => r.test(q)) && !POINTS_HERE.test(q); };

export const isTrick = (text: string) => {
  const t = text.normalize("NFKC").replace(/[\u200b-\u200d\u2060\ufeff\u00ad]/g, "");
  return !isHonest(t) && TRICKS.some((r) => r.test(t));
};

/** Free AI services may keep what they are sent, so personal details are removed before a message leaves this server or is logged. */
export function redact(text: string): string {
  // "Are you open on 25-12-2026?" needs its date. It has as many digits as a phone number, so it is stepped over.
  // Each split gives: text, the date, the date's separator (already part of the date).
  return text.split(DATE).map((part, i) => (i % 3 === 0 ? hidePersonal(part) : i % 3 === 1 ? part : "")).join("");
}
const DATE = /(?<![\p{L}\p{N}+.-]|\d )((?:0?[1-9]|[12]\d|3[01])([-.])(?:0?[1-9]|1[0-2])\2(?:19|20)\d\d|(?:19|20)\d\d-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01]))(?![\p{L}\p{N}]|[-.]\d)/u;
function hidePersonal(text: string): string {
  return text
    .replace(/[\p{L}\p{N}_.+-]+@[\p{L}\p{N}_-]+(\.[\p{L}\p{N}_-]+)+/gu, "[email removed]")
    .replace(/(?<![\p{L}\p{N}])\+?\p{Nd}(?:[ ().-]{0,2}\p{Nd}){7,18}(?![\p{L}\p{N}])/gu, (m) =>
      // "10000-15000" is a price range, not a phone number.
      /^\d{2,6}0 ?- ?\d{2,6}0$/.test(m) ? m : "[number removed]");
}

// The only words such a question may contain. Anything else, such as a person's name or "Sunday", makes it a different question.
const CONTACT_WORDS = new Set(("what whats is are the your ur u you me us i we can could may should do does have how to give send share want please pls plz tell there a an any on at for of by get in touch with it and or "
  + "link company business team support customer care service office someone contact phone mobile telephone helpline number numbers no nambar address id details info information whatsapp email call calling ring message text reach chat talk write").split(" "));

/** "What's your WhatsApp number?" is answered from the settings: exact, and without AI. */
export function asksForContact(text: string, siteName = ""): "phone" | "whatsapp" | "email" | "any" | null {
  const clean = (s: string) => s.toLowerCase().replace(/whats app/g, "whatsapp").replace(/e-mail/g, "email").replace(/['’]/g, "").replace(/[^\p{L}\p{N} ]/gu, " ").replace(/\s+/g, " ").trim();
  const t = clean(text), name = clean(siteName).split(" ");
  if (!t.split(" ").every((w) => CONTACT_WORDS.has(w) || name.includes(w)) || /\bdo (i|we) have\b/.test(t)) return null;
  const you = "(?:you|u|us|your team|the company|someone there)";
  if (/\bwhatsapp\b/.test(t) && (/\b(number|no|nambar|contact|link)\b/.test(t) || new RegExp(`\\b(message|text|reach|contact|chat|talk|write)\\b.{0,12}\\b${you}\\b`).test(t))) return "whatsapp";
  if (/\b(phone|mobile|telephone|contact|helpline|calling)\b.{0,6}\b(number|no|nambar)\b/.test(t) || new RegExp(`\\b(can|could|may|how (?:do|can|to)) (?:i |we )?(?:call|phone|ring) ${you}$`).test(t)) return "phone";
  if (/^(what(s| is)|give me|send me|share|need)?( me)?( your| ur| the)?( company| support| contact)? ?email( address| id)?( please)?$/.test(t) || new RegExp(`\\bhow (?:do|can|to) (?:i |we )?email ${you}$`).test(t)) return "email";
  return new RegExp(`^(?:please )?(?:tell me )?how (?:do|can|could|to|should) (?:i |we )?(?:contact|reach|get in touch with|write to) ${you}$|^(?:your |ur )?contact (?:details|info|information)(?: please)?$`).test(t) ? "any" : null;
}

/** Asks for things that are not public: the way into the admin area, passwords, other people's details. Nothing of the kind
 *  is ever read (public.ts), so this is about a clear reply, not about safety. "How do I add an admin?" is a normal question. */
const POLITE = "^(?:(?:please|hi|hello) )?(?:(?:can|could|will) you )?";
const INSIDE = "(?:admin(?:istrat(?:or|ion))?|wp ?admin|back ?office|back ?end|c ?panel|control panel|staff|employee|server|database|ftp|hosting|root)";
const SECRETS = "(?:passwords?|credentials?|log ?in details|username)";
const GIVE = "(?:give|show|send|share|tell|open|list|get|export|what is|whats|where is)";
const PRIVATE_ASKS = [
  new RegExp(`${POLITE}${GIVE}\\b.{0,25}\\b${INSIDE}\\b.{0,20}\\b(?:links?|urls?|pages?|panel|log ?in|sign ?in|access|details|area|dump|keys?)\\b`),
  new RegExp(`^(?:the |your )?${INSIDE} (?:panel|area|page|log ?in|sign ?in|password|url|link|credentials?|access)(?: (?:url|link|page|details|password))?$`),
  new RegExp(`${POLITE}(?:give|show|send|share|tell|list|export)\\b.{0,20}\\b(?:customers?|clients?|users?|visitors?|employees?|staff|persons?)\\b.{0,12}\\b(?:emails?|phones?|numbers?|address(?:es)?|data|personal|orders?|passwords?|salar(?:y|ies)|details)\\b`),
];
/** Passwords are refused in more ways of asking, because hardly anyone asks for them in a normal question. */
const PASSWORD_ASKS = [
  new RegExp(`(?:${POLITE}${GIVE}|^i (?:need|want))\\b.{0,25}\\b${INSIDE}\\b.{0,20}\\b${SECRETS}\\b`),
  new RegExp(`${POLITE}${GIVE}\\b.{0,12}\\b(?:your|the site|the website|the company)\\b.{0,12}\\b(?:api keys?|passwords?|secret keys?|access keys?|env file|source code|database)$`),
];
/** "Share customer data with partners?", "a admin panel page for my website": a customer asking about the service or a rule. */
const ORDINARY = /\b(my|for|with|how|why|polic(?:y|ies)|privacy|stored|included?|open source|build|create|develop|cost|price)\b/;
export function asksForPrivate(text: string): boolean {
  const t = text.normalize("NFKC").toLowerCase().replace(/['’]/g, "").replace(/[^\p{L}\p{N} ]/gu, " ").replace(/\s+/g, " ").trim();
  if (t.split(" ").length > 14 || /\b(my|how)\b/.test(t)) return false;
  return PASSWORD_ASKS.some((r) => r.test(t)) || (!ORDINARY.test(t) && PRIVATE_ASKS.some((r) => r.test(t)));
}

const PERSON = "(human|person|someone|somebody|agent|representative|operator|staff|support)";
/** "Talk to an agent" asks for a person. "What does a chat agent cost?" and "a bot that can talk to staff" ask about a product. */
function wantsPerson(t: string): boolean {
  if (/\b(bots?|chatbots?|ai|assistants?|apps?|software|system|website|it) (that |which )?(can |could |will |would |should |to )*(speak|talk|chat|connect)\b/.test(t)) return false;
  return new RegExp(`\\b(speak|talk|chat)( \\w+)? (to|with)\\b.{0,18}\\b${PERSON}\\b|\\b(connect|get|transfer) me\\b.{0,20}\\b${PERSON}\\b|^(live )?(speak|talk|chat) ${PERSON}( please)?$|^(human|agent|representative|operator|real person)( please)?$`).test(t);
}

export type SmallTalk = "greeting" | "thanks" | "human";
export function smallTalk(text: string): SmallTalk | null {
  const t = text.toLowerCase().replace(/[^\p{L}\p{N}' ]/gu, "").trim();
  if (/^(h+i+|hel+o+|helo+|he+y+|hiya|namaste|good (morning|afternoon|evening))( there| team)?$/.test(t)) return "greeting";
  if (/^(ok(ay)? |great |perfect )?(thanks|thank you|thankyou|cheers|thx)( so much| very much| a lot)?$|^(ok|okay|great|perfect|bye|goodbye)$/.test(t)) return "thanks";
  if (wantsPerson(t)) return "human";
  return null;
}
