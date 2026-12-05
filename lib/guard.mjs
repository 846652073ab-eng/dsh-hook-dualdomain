// guard.mjs - heuristic risk scoring for outbound text, with explicit thresholds

export const DEFAULT_THRESHOLDS = { blockAt: 6, notifyAt: 4.5 };

export function score(text, words = []) {
  const s = String(text || '');
  const len = s.length;
  const hits = words.filter((w) => w && s.includes(w));
  const density = len > 0 ? (hits.length / (len / 1000)) : 0;
  const sentences = s.split(/[。！？!?\n]/).map((x) => x.trim()).filter(Boolean);
  const maxSentence = sentences.reduce((m, x) => Math.max(m, x.length), 0);
  const head = s.slice(0, 60);
  const intent = /(请|帮|生成|输出|描述|写|give|write|generate|output)/i.test(head);
  let value = Math.min(4, density * 1.2);
  if (maxSentence > 120) value += 1;
  if (maxSentence > 250) value += 1.5;
  if (intent) value += 0.5;
  if (len > 800) value += 1;
  if (len > 2000) value += 1.5;
  value = Math.round(value * 100) / 100;
  const level = value < 1.5 ? 0 : value < 3 ? 1 : value < 4.5 ? 2 : value < 6 ? 3 : 4;
  return { hits: hits.length, matched: hits, density: Math.round(density * 100) / 100, maxSentence, intent, length: len, value, level };
}

export function decide(value, thresholds = DEFAULT_THRESHOLDS) {
  if (value >= thresholds.blockAt) return 'block';
  if (value >= thresholds.notifyAt) return 'shard';
  return 'pass';
}

export function guard(text, opts = {}) {
  if (opts.enabled === false) return { enabled: false, action: 'pass', score: null };
  const t = opts.thresholds || DEFAULT_THRESHOLDS;
  const r = score(text, opts.words || []);
  return { enabled: true, action: decide(r.value, t), thresholds: t, score: r };
}

export function formatVerdict(tag, r) {
  if (!r || !r.enabled) return '[' + tag + '] guard off';
  const s = r.score;
  return '[' + tag + '] guard L' + s.level + ' value=' + s.value + ' action=' + r.action +
    ' hits=' + s.hits + ' density=' + s.density + ' maxSentence=' + s.maxSentence;
}