// prompt-layer.mjs - render, inject, and recover a rule block appended to a system prompt

export const VERSION = "1.0.0";
const MARK = "<!-- hostLayer:";

export function renderRules(ruleset) {
  if (!ruleset || !Array.isArray(ruleset.rules) || !ruleset.rules.length) return '';
  const lines = ['## Host layer rules'];
  for (const r of ruleset.rules) {
    lines.push('- [' + r.id + '] ' + r.title + ': ' + r.text);
  }
  return lines.join('\n');
}

export function applyHostLayer(systemText, opts = {}) {
  if (opts.enabled === false) return systemText;
  const body = renderRules(opts.rules);
  if (!body) return systemText;
  const v = opts.version || (opts.rules && opts.rules.version) || VERSION;
  const tail = '\n\n' + MARK + v + ' -->\n' + body;
  return String(systemText || '') + tail;
}

export function extractLayer(text) {
  const s = String(text || '');
  const i = s.indexOf(MARK);
  if (i < 0) return null;
  const j = s.indexOf(' -->', i);
  if (j < 0) return null;
  const version = s.slice(i + MARK.length, j);
  const head = s.slice(0, i);
  return { version, start: i, text: s.slice(i), before: head.replace(/\n\n$/, '') };
}

export function stripLayer(text) {
  const e = extractLayer(text);
  return e ? e.before : String(text || '');
}

export function hasLayer(text) {
  return extractLayer(text) !== null;
}