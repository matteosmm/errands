import type { Category } from '@/types/models';

import type { VoiceLanguage, VoiceUnderstanding } from '@/lib/api/voice';

/**
 * On-device understanding for voice search.
 *
 * The voice-search Edge Function (Claude) is the real interpreter. This is the
 * safety net for when it cannot be reached — not deployed yet, not configured,
 * or the phone is on a flaky connection — so a spoken request still turns into
 * usable filters instead of an error. It is deliberately simple: a small
 * Icibemba/English vocabulary, kwacha amounts, a list of Zambian places and the
 * category names that come from the database.
 */

/**
 * Icibemba verbs turn up with or without their infinitive prefix — "ukucapa",
 * "kucapa", "capa", "ukwipika", "kwipika" — so stems match all of them.
 */
const verb = (...stems: string[]) => `\\b(?:u?kw?u?)?(?:${stems.join('|')})\\b`;
const words = (...patterns: string[]) => new RegExp(patterns.join('|'), 'i');

/** Icibemba (and common English) work words → English search terms and a category. */
const VOCABULARY: { match: RegExp; keywords: string[]; category?: string; local?: string }[] = [
  { match: words(verb('capa'), '\\bifyakufwala\\b', '\\blaundry\\b', '\\bwash(ing)? clothes\\b'), keywords: ['laundry', 'washing', 'clothes'], category: 'household', local: 'ukucapa' },
  { match: words(verb('ipika'), '\\bcook(ing)?\\b', '\\bchef\\b'), keywords: ['cooking', 'cook'], category: 'household', local: 'ukwipika' },
  { match: words(verb('sunga abana'), '\\babana\\b', '\\bnanny\\b', '\\bbaby ?sit', '\\bchild(minding|care| care)\\b'), keywords: ['childminding', 'nanny', 'children'], category: 'household', local: 'ukusunga abana' },
  { match: words(verb('pyanga'), '\\bclean(ing|er)?\\b', '\\bsweep(ing)?\\b', '\\bmop(ping)?\\b'), keywords: ['cleaning', 'cleaner', 'sweeping'], category: 'cleaning', local: 'ukupyanga' },
  { match: words(verb('samba imbale'), '\\bimbale\\b', '\\bdishes\\b'), keywords: ['dishes', 'cleaning'], category: 'household', local: 'ukusamba imbale' },
  { match: words(verb('lima'), '\\bgarden(ing|er)?\\b', '\\blawn\\b', '\\bslash(ing)?\\b', '\\bweed(ing)?\\b', '\\bfarm(ing)?\\b'), keywords: ['gardening', 'garden', 'lawn'], category: 'gardening', local: 'ukulima' },
  { match: words(verb('twala', 'senda'), '\\bdeliver(y|ies|ing)?\\b', '\\bparcel\\b', '\\bcourier\\b', '\\brider\\b'), keywords: ['delivery', 'parcel', 'courier'], category: 'delivery', local: 'ukutwala' },
  { match: words(verb('leta')), keywords: ['delivery', 'pickup'], category: 'delivery', local: 'ukuleta' },
  { match: words(verb('shita'), '\\bshop(ping)?\\b', '\\bgrocer(y|ies)\\b', '\\bmarket run\\b'), keywords: ['shopping', 'groceries'], category: 'shopping', local: 'ukushita' },
  { match: words(verb('lungika'), '\\brepair(s|ing)?\\b', '\\bfix(ing)?\\b', '\\bhandyman\\b', '\\bmechanic\\b'), keywords: ['repair', 'fix', 'handyman'], category: 'repairs', local: 'ukulungika' },
  { match: words(verb('kuula'), '\\bconstruction\\b', '\\bbuild(ing|er)?\\b', '\\bbrick(s|layer|laying)?\\b', '\\bpiece ?work\\b', '\\bcement\\b', '\\bconcrete\\b'), keywords: ['construction', 'building', 'piece work'], category: 'construction', local: 'ukukuula' },
  { match: /\bmov(e|ing|ers)\b|\bheavy lifting\b|\bload(ing)?\b|\bcarry(ing)?\b/i, keywords: ['moving', 'lifting', 'loading'], category: 'moving' },
  { match: /\bmotoka\b|\bcar wash\b|\bwash(ing)? (a |the )?car\b/i, keywords: ['car wash', 'car'], category: 'household', local: 'motoka' },
  { match: /\bdriv(er|ing|e)\b|\btransport\b|\bride\b|\bpick ?up\b|\bdrop ?off\b|\btaxi\b/i, keywords: ['driver', 'transport', 'ride'], category: 'transport' },
  { match: /\belectric(al|ian)?\b|\bwiring\b|\bsocket\b|\bzesco\b/i, keywords: ['electrical', 'electrician', 'wiring'], category: 'electrical' },
  { match: /\bplumb(er|ing)\b|\bpipe(s)?\b|\btap(s)?\b|\bdrain\b|\bgeyser\b|\bamenshi\b/i, keywords: ['plumbing', 'plumber', 'pipes'], category: 'plumbing', local: 'amenshi' },
  { match: /\bpaint(ing|er)?\b/i, keywords: ['painting', 'painter'], category: 'painting' },
  { match: /\bphone(s)?\b|\bcomputer(s)?\b|\blaptop\b|\btech(nology|nician)?\b|\binstall(ation)?\b/i, keywords: ['technology', 'phone', 'computer'], category: 'technology' },
  { match: /\btutor(ing)?\b|\bteach(er|ing)?\b|\btyping\b|\bresearch\b|\bhomework\b|\bassignment\b/i, keywords: ['tutoring', 'typing', 'teaching'], category: 'academic' },
  { match: /\bevent(s)?\b|\bwedding\b|\bfuneral\b|\bcater(ing|er)?\b|\busher(ing)?\b|\bparty\b/i, keywords: ['event', 'catering', 'ushering'], category: 'events' },
  { match: /\bifyakulya\b|\bfood\b/i, keywords: ['food'], local: 'ifyakulya' },
  { match: /\bumusalu\b|\bvegetables?\b/i, keywords: ['vegetables'], category: 'shopping', local: 'umusalu' },
];

/** Places people name in requests. Matched case-insensitively as whole words. */
const PLACES = [
  'Lusaka', 'Kabwata', 'Chilenje', 'Matero', 'Kalingalinga', 'Chelstone', 'Woodlands', 'Kabulonga', 'Mtendere',
  'Chawama', 'Kanyama', 'Garden', 'Roma', 'Olympia', 'Northmead', 'Rhodes Park', 'Emmasdale', 'Chainda',
  'Kalikiliki', 'Libala', 'Longacres', 'Ibex Hill', 'Chalala', 'Makeni', 'Bauleni', 'Mandevu', 'Chunga',
  'Kamwala', 'Avondale', 'Meanwood', 'Lilayi', 'Chazanga', 'Ng\'ombe', 'Mutendere', 'George', 'Misisi',
  'Jack', 'Linda', 'John Laing', 'Kaunda Square', 'Kitwe', 'Ndola', 'Kabwe', 'Chingola', 'Mufulira',
  'Luanshya', 'Livingstone', 'Chipata', 'Kasama', 'Solwezi', 'Mansa', 'Mongu', 'Choma', 'Mazabuka',
  'Kafue', 'Chongwe', 'Kalulushi', 'Chililabombwe', 'Mpika', 'Kapiri Mposhi', 'Nakonde', 'Monze',
];

const HIRE_HELP = /\b(i need (someone|somebody|a person|help)|looking for (someone|somebody|a person)|need (a|an) (cleaner|plumber|electrician|driver|painter|mechanic|tutor|nanny|builder)|umuntu (wa|uku|ukwa)|nalefwaya umuntu|ndefwaya umuntu|hire)\b/i;
const FIND_WORK = /\b(i (want|need|am looking for|'m looking for) (a )?(job|work|piece ?work)|looking for (a )?(job|work)|incito|imilimo|ukubomba|any (jobs?|work))\b/i;

const BEMBA_HINTS = /\b(ndefwaya|nalefwaya|incito|imilimo|ukubomba|lelo|mailo|bwangu|pepi|ku|mu|ya|na|umuntu|ifya|uku[a-z]+|ama kwacha|indalama)\b/i;

const NUMBER_WORDS: Record<string, number> = {
  umwanda: 100,
  'imyanda ibili': 200,
  'imyanda itatu': 300,
  'imyanda ine': 400,
  'imyanda isano': 500,
  ikana: 1000,
};

/** Words that carry no search meaning on their own. */
const STOP_WORDS = new Set([
  'i', 'a', 'an', 'the', 'to', 'for', 'of', 'in', 'on', 'at', 'near', 'and', 'or', 'some', 'any', 'want', 'need', 'looking',
  'look', 'find', 'me', 'my', 'is', 'are', 'am', 'im', 'job', 'jobs', 'work', 'today', 'tomorrow', 'now', 'please',
  'around', 'about', 'k', 'kwacha', 'pay', 'paying', 'that', 'this', 'with', 'there', 'here', 'someone', 'somebody',
  'ndefwaya', 'nalefwaya', 'incito', 'imilimo', 'ya', 'ku', 'mu', 'na', 'lelo', 'mailo', 'bwangu', 'pepi', 'umuntu',
  'ukubomba', 'nomba', 'kuli', 'ifya', 'ama', 'pa', 'under', 'below', 'above', 'over', 'least', 'most', 'than', 'less',
  'more', 'near', 'nearby', 'close', 'by', 'do', 'can', 'could', 'who', 'will', 'be', 'it', 'get', 'got', 'just',
  'hello', 'hi', 'hey', 'thanks', 'thank', 'okay', 'yes', 'what', 'where', 'when', 'have', 'has', 'like', 'would',
]);

function detectLanguage(text: string, hint: VoiceLanguage): VoiceUnderstanding['language'] {
  const bemba = BEMBA_HINTS.test(text);
  const english = /\b(the|i|want|need|looking|work|job|near|today|around)\b/i.test(text);
  if (hint === 'bem') return english ? 'mixed' : 'bem';
  if (bemba && english) return 'mixed';
  if (bemba) return 'bem';
  return 'en';
}

function readAmounts(text: string): number[] {
  const amounts: number[] = [];
  const lowered = text.toLowerCase();

  // "K200", "K 1,500", "ZMW 300", "300 kwacha"
  for (const match of lowered.matchAll(/(?:\bk|\bzmw)\s?(\d[\d,]*)|(\d[\d,]*)\s?(?:kwacha|zmw|ama kwacha)\b/g)) {
    const value = Number((match[1] ?? match[2] ?? '').replace(/,/g, ''));
    if (Number.isFinite(value) && value > 0) amounts.push(value);
  }
  // "around 300", "pays 150", "under 500" — recognisers often drop the K.
  if (amounts.length === 0) {
    for (const match of lowered.matchAll(/\b(?:around|about|under|below|over|above|least|most|pays?|paying|for|budget|than)\s+(\d[\d,]*)\b/g)) {
      const value = Number(match[1].replace(/,/g, ''));
      if (Number.isFinite(value) && value >= 10) amounts.push(value);
    }
  }
  if (amounts.length === 0) {
    for (const [word, value] of Object.entries(NUMBER_WORDS)) {
      if (new RegExp(`\\b${word}\\b`).test(lowered)) amounts.push(value);
    }
  }
  return amounts.slice(0, 2);
}

function readBudget(text: string): { budgetMin: number | null; budgetMax: number | null } {
  const amounts = readAmounts(text);
  if (amounts.length === 0) return { budgetMin: null, budgetMax: null };
  if (amounts.length === 2) {
    const [a, b] = amounts;
    return { budgetMin: Math.min(a, b), budgetMax: Math.max(a, b) };
  }
  const [amount] = amounts;
  const lowered = text.toLowerCase();
  if (/\b(under|below|less than|at most|max(imum)?|not more than)\b/.test(lowered)) return { budgetMin: null, budgetMax: amount };
  if (/\b(at least|over|above|more than|min(imum)?|from)\b/.test(lowered)) return { budgetMin: amount, budgetMax: null };
  // "Around K300" → roughly 250–350.
  const spread = Math.max(10, Math.round(amount * 0.15));
  return { budgetMin: Math.max(0, amount - spread), budgetMax: amount + spread };
}

function readUrgency(text: string): VoiceUnderstanding['urgency'] {
  const lowered = text.toLowerCase();
  if (/\b(now|right away|urgent(ly)?|asap|bwangu|immediately)\b/.test(lowered)) return 'now';
  if (/\b(today|lelo|tonight|this (morning|afternoon|evening))\b/.test(lowered)) return 'today';
  if (/\b(tomorrow|mailo|this week|weekend)\b/.test(lowered)) return 'this_week';
  return 'flexible';
}

function readArea(text: string): string | null {
  for (const place of PLACES) {
    const pattern = new RegExp(`\\b${place.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
    if (pattern.test(text)) return place;
  }
  // "in Foo", "ku Foo", "at Foo" with a capitalised word the list does not know.
  const named = text.match(/\b(?:in|at|near|ku|mu|around)\s+([A-Z][a-z]{2,}(?:\s[A-Z][a-z]{2,})?)/);
  return named ? named[1] : null;
}

function titleCase(value: string) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

/**
 * Turns a transcript into the same shape the server returns, so the rest of
 * the voice screen does not need to know which one answered.
 */
export function understandLocally(
  transcript: string,
  hint: VoiceLanguage,
  categories: Pick<Category, 'id' | 'slug' | 'name'>[],
  heard: string[] = [],
): VoiceUnderstanding {
  const text = transcript.replace(/\s+/g, ' ').trim();
  const language = detectLanguage(text, hint);

  const keywords: string[] = [];
  const localKeywords: string[] = [];
  const slugs: string[] = [];

  for (const entry of VOCABULARY) {
    if (!entry.match.test(text)) continue;
    keywords.push(...entry.keywords);
    if (entry.local && language !== 'en') localKeywords.push(entry.local);
    if (entry.category) slugs.push(entry.category);
  }

  // Category names said outright ("plumbing", "events") count too.
  const lowered = text.toLowerCase();
  for (const category of categories) {
    if (category.slug === 'other') continue;
    if (lowered.includes(category.name.toLowerCase()) || new RegExp(`\\b${category.slug}\\b`).test(lowered)) {
      slugs.push(category.slug);
    }
  }

  // Anything else meaningful the vocabulary did not cover.
  const area = readArea(text);
  const areaWords = new Set((area ?? '').toLowerCase().split(' '));
  const matchedVocabulary = keywords.length > 0;
  const leftovers = lowered
    .replace(/[^\p{L}\p{N}' ]/gu, ' ')
    .split(/\s+/)
    .filter(
      (word) =>
        word.length >= 4 &&
        !STOP_WORDS.has(word) &&
        !areaWords.has(word) &&
        !/\d/.test(word) &&
        // Already covered: a vocabulary word ("piece" of "piece work"), or a
        // Icibemba form the vocabulary translated.
        !keywords.some((keyword) => keyword.includes(word)) &&
        !VOCABULARY.some((entry) => entry.match.test(word)),
    );
  for (const word of leftovers) keywords.push(word);

  const uniqueSlugs = [...new Set(slugs)].slice(0, 3);
  const bySlug = new Map(categories.map((category) => [category.slug, category]));
  const categoryIds = uniqueSlugs.map((slug) => bySlug.get(slug)?.id).filter((id): id is string => Boolean(id));

  const { budgetMin, budgetMax } = readBudget(text);
  const urgency = readUrgency(text);
  const intent: VoiceUnderstanding['intent'] = HIRE_HELP.test(text) ? 'hire_help' : FIND_WORK.test(text) || uniqueSlugs.length ? 'find_work' : 'unclear';

  // The spoken work ("Laundry") reads better than its broad category ("Household").
  const workName = matchedVocabulary
    ? titleCase(keywords[0])
    : uniqueSlugs.length
      ? (bySlug.get(uniqueSlugs[0])?.name ?? titleCase(uniqueSlugs[0]))
      : null;
  const when = urgency === 'now' ? ' now' : urgency === 'today' ? ' today' : urgency === 'this_week' ? ' this week' : '';
  const where = area ? ` in ${area}` : ' nearby';
  const summary = workName ? `${workName} work${where}${when}` : `Open errands${where}${when}`;

  const matchedSomething = uniqueSlugs.length > 0 || matchedVocabulary || Boolean(area);

  return {
    language,
    transcript: text,
    english: language === 'en' ? text : summary,
    summary,
    intent,
    categories: uniqueSlugs,
    categoryIds,
    keywords: [...new Set(keywords)].slice(0, 6),
    localKeywords: [...new Set(localKeywords)].slice(0, 4),
    area,
    budgetMin,
    budgetMax,
    urgency,
    confidence: uniqueSlugs.length > 0 ? 'medium' : 'low',
    followUp: matchedSomething ? null : 'What kind of work is it — for example laundry, delivery or building?',
    heard,
  };
}
