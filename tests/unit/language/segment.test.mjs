import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { segmentSentences, sentenceTexts } from "#src/modules/language/domain/segment.ts";

const vectors = JSON.parse(readFileSync(new URL("../../fixtures/segment.vectors.json", import.meta.url), "utf8"));

test("segment.vectors.json: every case gives the expected sentences", () => {
  assert.ok(vectors.cases.length >= 40);
  for (const { name, text, sentences } of vectors.cases) {
    assert.deepEqual(sentenceTexts(text), sentences, name);
  }
});

test("spans are trimmed, ordered, inside the text and never overlap", () => {
  for (const { name, text } of vectors.cases) {
    let previousEnd = 0;
    for (const span of segmentSentences(text)) {
      assert.ok(span.start >= previousEnd && span.start < span.end && span.end <= text.length, name);
      assert.ok(!/^\s|\s$/u.test(text.slice(span.start, span.end)), name);
      previousEnd = span.end;
    }
  }
});

test("segmentation is deterministic and linear on hostile input", () => {
  const inputs = [". ".repeat(2_500), "A. ".repeat(1_666), "1. ".repeat(1_666), "h.k. ".repeat(1_000), "!?…".repeat(1_666), "»".repeat(5_000)];
  for (const input of inputs) {
    const first = segmentSentences(input);
    let best = Infinity;
    for (let run = 0; run < 3; run += 1) {
      const started = performance.now();
      assert.deepEqual(segmentSentences(input), first);
      best = Math.min(best, performance.now() - started);
    }
    assert.ok(best < 50, `${JSON.stringify(input.slice(0, 8))}…: ${best.toFixed(1)} ms`);
  }
});

// Comments are removed before the check, so a comment that explains the rule does not count as a use.
function codeWithoutComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//gu, "").replace(/(^|[^:\\])\/\/[^\n]*/gu, "$1");
}

function relativeImports(source) {
  return [...source.matchAll(/(?:import|export)\s[^;]*?from\s+["'](\.[^"']+)["']|import\s+["'](\.[^"']+)["']/gu)].map(
    (m) => m[1] ?? m[2],
  );
}

test("static check: segment.ts and every module it imports never use Intl.Segmenter", () => {
  const seen = new Set();
  const queue = [new URL("../../../src/modules/language/domain/segment.ts", import.meta.url)];
  for (const extra of ["text-prep.ts", "uz-script.ts"]) queue.push(new URL(`../../../src/modules/language/domain/${extra}`, import.meta.url));
  while (queue.length) {
    const url = queue.shift();
    if (seen.has(url.href)) continue;
    seen.add(url.href);
    const code = codeWithoutComments(readFileSync(url, "utf8"));
    assert.ok(!/\bSegmenter\b/u.test(code), `${url.pathname} uses Intl.Segmenter`);
    for (const specifier of relativeImports(code)) {
      if (specifier.endsWith(".ts")) queue.push(new URL(specifier, url));
    }
  }
  assert.ok(seen.size >= 3);
});
