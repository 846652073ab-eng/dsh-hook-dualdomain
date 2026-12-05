// measure.mjs - compare a prompt with and without the injected rule block
import { extractLayer } from "./prompt-layer.mjs";

export function diffPrompts(a, b) {
  const A = String(a || '');
  const B = String(b || '');
  const n = Math.min(A.length, B.length);
  let i = 0;
  while (i < n && A[i] === B[i]) i++;
  return {
    aLen: A.length,
    bLen: B.length,
    deltaChars: B.length - A.length,
    deltaLines: B.split('\n').length - A.split('\n').length,
    firstDiffAt: i,
  };
}

export function abCompare(pair) {
  const withRule = String(pair.withRule || '');
  const withoutRule = String(pair.withoutRule || '');
  const d = diffPrompts(withoutRule, withRule);
  const layer = extractLayer(withRule);
  const tail = withRule.slice(withoutRule.length);
  return {
    deltaChars: d.deltaChars,
    deltaLines: d.deltaLines,
    firstDiffAt: d.firstDiffAt,
    hasMarker: layer !== null,
    markerVersion: layer ? layer.version : null,
    injectedAtTail: withRule.startsWith(withoutRule),
    tailChars: tail.length,
  };
}