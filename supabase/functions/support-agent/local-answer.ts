/**
 * Answers a question from the published knowledge base, without a language model.
 *
 * The assistant's first choice is always the model, which reads the question
 * properly and writes a tailored reply. This is the fallback for when the model
 * cannot be reached — no key, no credit, or the service is down — so that a
 * question the knowledge base already answers does not become a ticket a person
 * has to pick up.
 *
 * Matching is deliberately conservative. A weak match escalates to a human, which
 * is the right outcome; a confident wrong answer is not.
 */

export type AnswerArticle = {
  title: string;
  summary?: string | null;
  body: string;
  category: string;
  keywords?: string[] | null;
};

export type LocalAnswer = {
  reply: string;
  category: string;
  title: string;
};

/**
 * Signals that money or access has already gone wrong. An article explaining how
 * something normally works is the wrong answer to these, and they are the cases a
 * person must handle, so they never match locally.
 */
const NEEDS_A_PERSON = [
  'failed', 'failure', 'declined', 'reversed', 'reversal',
  'deducted', 'overcharged', 'double charged', 'charged twice', 'wrong amount',
  'not received', 'never received', "didn't receive", 'did not receive',
  'not arrived', 'never arrived', 'cannot pay', "can't pay", 'unable to pay',
  'payment not working', 'payment not reflecting', 'payment not showing',
  'not credited', 'payout delayed', 'payout not received', 'stuck payout',
];

// Transaction disputes, security concerns and explicit human requests must
// never be answered by a generic how-to article.
const HUMAN_REQUESTS = [
  'speak to a human', 'talk to a human', 'speak to someone', 'talk to someone',
  'talk to a person', 'talk to support', 'speak to support', 'agent',
  'representative', 'human agent', 'real person', 'refund',
  'money missing', 'payment missing', 'payout missing', 'fraud', 'scam',
  'hacked', 'unauthorised', 'unauthorized', 'someone accessed my account',
  'wrong bank account', 'wrong payout account',
];

export function requiresHumanReview(question: string): boolean {
  const text = question.toLowerCase();
  return NEEDS_A_PERSON.some((signal) => text.includes(signal)) ||
    HUMAN_REQUESTS.some((signal) => text.includes(signal));
}

/** Words too common to say anything about which article is meant. */
const STOPWORDS = new Set([
  'about', 'after', 'again', 'against', 'also', 'and', 'any', 'are', 'because',
  'been', 'before', 'being', 'both', 'but', 'can', 'cannot', 'could', 'did',
  'does', 'doing', 'done', 'down', 'each', 'else', 'even', 'ever', 'every',
  'for', 'from', 'get', 'gets', 'getting', 'had', 'has', 'have', 'having',
  'her', 'here', 'hers', 'him', 'his', 'how', 'into', 'its', 'just', 'like',
  'make', 'many', 'may', 'more', 'most', 'much', 'must', 'need', 'not', 'now',
  'off', 'once', 'only', 'other', 'our', 'ours', 'out', 'over', 'own', 'please',
  'same', 'she', 'should', 'some', 'still', 'such', 'than', 'that', 'the',
  'work', 'works', 'using', 'use', 'show', 'help', 'explain',
  'their', 'them', 'then', 'there', 'these', 'they', 'this', 'those', 'through',
  'too', 'under', 'until', 'very', 'want', 'wants', 'was', 'were', 'what',
  'when', 'where', 'which', 'while', 'who', 'whom', 'why', 'will', 'with',
  'would', 'you', 'your', 'yours',
]);

function canonicalWord(word: string): string {
  if (word.endsWith('ies') && word.length > 4) return `${word.slice(0, -3)}y`;
  if (word.endsWith('es') && word.length > 4 && /(?:ches|shes|sses|xes|zes)$/.test(word)) return word.slice(0, -2);
  if (word.endsWith('s') && word.length > 3 && !word.endsWith('ss')) return word.slice(0, -1);
  const aliases: Record<string, string> = {
    mpesa: 'mpesa', cows: 'cow', cattle: 'cow', calves: 'calf',
    livestock: 'animal', agrovet: 'supplier', vendor: 'supplier',
    rider: 'driver', courier: 'delivery', withdraw: 'payout',
    withdrawal: 'payout', charged: 'charge', charging: 'charge',
    billed: 'billing', signin: 'login', synced: 'sync', syncing: 'sync',
    synchronise: 'sync', synchronize: 'sync', tracking: 'track', tracked: 'track',
    delivered: 'deliver', delivering: 'deliver', booking: 'book', booked: 'book',
    recording: 'record', recorded: 'record', buying: 'buy', bought: 'buy',
  };
  return aliases[word] ?? word;
}

function tokenize(text: string): string[] {
  return text.toLowerCase()
    .replace(/m[ -]?pesa/g, ' mpesa ')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .map(canonicalWord)
    .filter((word) => word.length > 2 && !STOPWORDS.has(word));
}

/**
 * How common each word is across the knowledge base. A word nearly every article
 * uses ("app", "dairiq") says nothing about which one is meant; a word only one
 * article uses says a great deal. Without this, a generic word sitting in a title
 * outweighs the single distinctive word that identifies the right answer.
 */
function rarityIndex(articles: AnswerArticle[]): Map<string, number> {
  const documentFrequency = new Map<string, number>();

  for (const article of articles) {
    const words = new Set([
      ...tokenize(article.title),
      ...tokenize(`${article.summary ?? ''} ${article.body}`),
      ...(article.keywords ?? []).flatMap((keyword) => tokenize(keyword)),
    ]);
    for (const word of words) {
      documentFrequency.set(word, (documentFrequency.get(word) ?? 0) + 1);
    }
  }

  const rarity = new Map<string, number>();
  for (const [word, count] of documentFrequency) {
    rarity.set(word, count <= 1 ? 3 : count <= 4 ? 2 : 1);
  }
  return rarity;
}

/**
 * The part of an article to answer with: its opening, which is written as the
 * direct answer, extended to the next paragraph when the opening is thin.
 */
function answerText(body: string): string {
  const paragraphs = body
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (paragraphs.length === 0) return '';

  let answer = paragraphs[0];
  if (answer.length < 200 && paragraphs[1]) {
    answer = `${answer}\n\n${paragraphs[1]}`;
  }

  if (answer.length > 600) {
    const clipped = answer.slice(0, 600);
    const lastStop = Math.max(
      clipped.lastIndexOf('. '),
      clipped.lastIndexOf('! '),
      clipped.lastIndexOf('? ')
    );
    answer = lastStop > 200 ? clipped.slice(0, lastStop + 1) : `${clipped.trimEnd()}…`;
  }

  return answer;
}

export function findLocalAnswer(
  question: string,
  articles: AnswerArticle[]
): LocalAnswer | null {
  const tokens = tokenize(question);
  if (tokens.length === 0) return null;

  const asked = question.toLowerCase();

  // Money or access that has already gone wrong goes to a person, never to an
  // article that explains how the thing normally works.
  if (requiresHumanReview(question)) return null;

  const rarity = rarityIndex(articles);
  const scored: { article: AnswerArticle; score: number; topic: number }[] = [];

  for (const article of articles) {
    const keywords = (article.keywords ?? []).map((k) => k.toLowerCase());
    const keywordTokens = new Set(keywords.flatMap((keyword) => tokenize(keyword)));
    const titleTokens = new Set(tokenize(article.title));
    const bodyTokens = new Set(
      tokenize(`${article.summary ?? ''} ${article.body}`)
    );

    let score = 0;

    // A phrase from the article's keywords appearing whole in the question is the
    // strongest signal available, and a longer phrase is the more specific one.
    for (const phrase of keywords) {
      if (phrase.length > 3 && asked.includes(phrase)) {
        score += 4 + phrase.split(/\s+/).length * 2;
      }
    }

    for (const token of tokens) {
      const weight = rarity.get(token) ?? 1;
      if (keywordTokens.has(token)) score += 3 * weight;
      else if (titleTokens.has(token)) score += 2 * weight;
      else if (bodyTokens.has(token)) score += 1 * weight;
    }

    // How much of the question this article recognises. Question-relative rather
    // than vocabulary-relative, so a long article is not penalised for being long
    // and a short one is not rewarded for being short.
    const topic = tokens.filter(
      (token) =>
        titleTokens.has(token) ||
        keywordTokens.has(token)
    ).length;

    scored.push({ article, score, topic });
  }

  scored.sort((a, b) => b.score - a.score || b.topic - a.topic);

  const best = scored[0];

  // Two gates. The article must have recognised the substance of the question, and
  // there must be real weight behind the match. A one-word question such as "What is
  // DairiQ?" is allowed, but only on a strong score. Anything less and a person
  // answers instead.
  if (!best || best.topic < 1) return null;
  if (best.topic === 1 && best.score < 9) return null;
  if (best.score < 7) return null;
  if (best.topic / tokens.length < 0.5) return null;

  // A close runner-up means the question is not clear enough to answer from the
  // knowledge base alone. Escalating is right.
  const runnerUp = scored[1];
  if (runnerUp && best.score - runnerUp.score < 3) return null;

  const reply = answerText(best.article.body);
  if (!reply) return null;

  return { reply, category: best.article.category, title: best.article.title };
}
