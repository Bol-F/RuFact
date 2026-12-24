import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { API_ENDPOINTS, openApiDocument } from "#src/modules/api-docs/domain/api-docs.ts";
import { extractDocument } from "#src/modules/documents/server/extract-document.ts";
import { SEARCH_TOPICS } from "#src/shared/search-topics.ts";

const endpoint = (path) => API_ENDPOINTS.find((item) => item.path === path);

test("every example on the API page is an answer the site can really give", async () => {
  for (const { path, answer } of API_ENDPOINTS) assert.doesNotThrow(() => JSON.parse(answer), path);

  const review = JSON.parse(endpoint("/api/analyze").answer).geminiReview;
  const sources = review.sources.map((source) => source.id);
  assert.deepEqual(sources, ["source-1"]);
  for (const claim of review.claims) for (const { sourceId } of claim.evidence) assert.ok(sources.includes(sourceId));

  const extracted = await extractDocument(new File(["A plain text."], "note.txt", { type: "text/plain" }));
  assert.deepEqual(Object.keys(JSON.parse(endpoint("/api/extract").answer)).sort(), Object.keys(extracted).sort());
});

test("the API description lists the topics the check accepts", () => {
  const { properties } = openApiDocument().paths["/api/analyze"].post.requestBody.content["application/json"].schema;
  assert.deepEqual(properties.topic.enum, [...SEARCH_TOPICS]);
  assert.ok(properties.topic.enum.includes(properties.topic.default));
});
