import "../../helpers/no-network.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { assessSource, isReviewCurrent } from "#src/modules/sources/domain/authority.ts";
import { RegistryBuildError } from "../../../scripts/build-registry.mjs";
import { compiled, reviewedDraft, today, healthClaim } from "../../helpers/reviewed-registry.mjs";

const healthUrl = "https://gov.uz/oz/ssv/news/1";
const president = "https://president.uz/oz/lists/view/1";
const decree = { ...healthClaim, attributedTo: "uz.president", topic: "presidential_acts", claimType: "official_decision" };

function invalid(change, message) {
  const source = reviewedDraft();
  change(source.raw);
  assert.throws(() => compiled(source), (error) => error instanceof RegistryBuildError && message.test(error.message));
}

test("approval requires distinct reviewers, evidence and strict calendar dates", () => {
  invalid(r => { r.review.reviewers = ["Alice  Walker", "  ALICE Walker "]; }, /distinct/u);
  invalid(r => { r.review.reviewers = ["A", " "]; }, /reviewers/u);
  invalid(r => { r.review.evidence = []; }, /review.evidence/u);
  invalid(r => { r.review.evidence[0].note = ""; }, /review.evidence/u);
  invalid(r => { r.review.evidence[0].retrieved_at = "2027-01-01"; }, /review.evidence/u);
  invalid(r => { r.review.evidence[0].url = "https://someone@review.example/"; }, /review.evidence/u);
  invalid(r => { r.review.reviewed_at = "2026-02-30"; }, /reviewed_at/u);
  invalid(r => { r.review.expires_at = "2026-12-14"; }, /expires_at/u);
  invalid(r => { r.channels[0].checked_at = "2026-12-16"; }, /subsequent review/u);
  invalid(r => { r.channels[0].official = true; r.channels[0].verification = "self-only"; }, /linked-from-official/u);
  invalid(r => { r.valid_from = "2026-01-02"; r.valid_to = "2026-01-01"; }, /valid_to/u);
});

test("lineage uses reviewed ID links, enforces inclusive disjoint periods and normalizes both directions", () => {
  const from = reviewedDraft();
  const to = reviewedDraft("uz.iiv");
  from.raw.valid_to = "2026-11-30";
  to.raw.valid_from = "2026-12-01";
  to.raw.predecessors = [from.raw.id];
  const [next, previous] = compiled(from, to);
  assert.deepEqual(next.predecessors, ["uz.ssv"]);
  assert.deepEqual(previous.successors, ["uz.iiv"]);
  assert.throws(() => compiled(to), /invalid predecessor/u);
  from.raw.valid_to = "2026-12-01";
  assert.throws(() => compiled(from, to), /overlapping/u);
  from.raw.valid_to = null;
  assert.throws(() => compiled(from, to), /incomplete/u);
});

test("unreviewed, rejected, not yet reviewed and expired sources cannot grant official or secondary standing", () => {
  for (const id of ["uz.ssv", "media.uz.kun"]) {
    const url = id === "uz.ssv" ? healthUrl : "https://kun.uz/news";
    const source = reviewedDraft(id);
    const entries = compiled(source);
    for (const referenceDate of ["2026-12-14", "2027-01-01", "invalid"]) {
      assert.equal(isReviewCurrent(entries[0], referenceDate), false);
      const claim = { ...healthClaim, referenceDate, claimDate: "2026-12-16" };
      assert.equal(assessSource(url, claim, { entries }).standing, "context");
    }
    for (const status of ["rejected", "unreviewed"]) {
      source.raw.review.status = status;
      const result = assessSource(url, healthClaim, { entries: compiled(source) });
      assert.equal(result.standing, "context");
      assert.equal(result.group, null);
    }
  }
});

test("government authority is limited to its reviewed channel, person, dates, type, jurisdiction and subject", () => {
  const source = reviewedDraft();
  source.raw.valid_from = "2026-10-01";
  source.raw.valid_to = "2026-12-31";
  const entries = compiled(source);
  const check = (change, url = healthUrl) => assessSource(url, { ...healthClaim, ...change }, { entries });
  for (const claimDate of ["2026-10-01", "2026-12-31"]) {
    const result = check({ claimDate });
    assert.equal(result.standing, "primary");
    assert.equal(result.scope, "statement-made");
    assert.equal(result.group, "grp.uz-state");
  }
  assert.equal(check({ claimType: "quote" }).scope, "statement-made");
  assert.equal(check({ claimType: "official_decision" }).scope, "claim");
  for (const change of [
    { claimDate: "2026-09-30" }, { claimDate: "2027-01-01" }, { claimDate: "2026-11-31" },
    { jurisdiction: "TR" }, { jurisdiction: "unknown" }, { topic: "transport" }, { claimType: "event" },
    { attributedTo: null }, { attributedTo: "uz.president" }, { claimType: "quote", attributedTo: "uz.cbu" },
  ]) assert.equal(check(change).standing, "context", JSON.stringify(change));
  for (const url of [
    "https://gov.uz/oz/ssv2/news", "https://gov.uz/oz/news/ssv", "https://gov.uz:443/oz/ssv",
    "https://gov.uz.evil.example/oz/ssv", "https://ssv.uz/news", "http://gov.uz/oz/ssv",
  ]) assert.equal(check({}, url).standing, "context", url);
  source.raw.channels[0].verification = "self-only";
  assert.equal(assessSource(healthUrl, healthClaim, { entries: compiled(source) }).standing, "context");
});

test("a regional authority cannot speak for another region or all of Uzbekistan", () => {
  const entries = compiled(reviewedDraft("uz.tk.hokimiyat"));
  const check = jurisdiction => assessSource("https://tashkent.uz/uz/news", {
    ...healthClaim, topic: "regional_government", attributedTo: "uz.tk.hokimiyat", jurisdiction,
  }, { entries });
  assert.equal(check("UZ-TK").standing, "primary");
  assert.equal(check("UZ-TO").standing, "context");
  assert.equal(check("UZ").standing, "context");
});

test("reviewed media are secondary and related fact checks never become evidence", () => {
  const entries = compiled(...["media.uz.kun", "uz.uza", "factcheck.uz.factchecknet"].map(reviewedDraft));
  const media = assessSource("https://kun.uz/1", healthClaim, { entries });
  assert.equal(media.standing, "secondary");
  assert.equal(media.group, "grp.web-expert");
  const state = assessSource("https://uza.uz/1", decree, { entries });
  assert.equal(state.standing, "secondary");
  assert.equal(state.group, "grp.uz-state");
  assert.equal(assessSource("https://factchecknet.uz/1", decree, { entries }).standing, "related-check");
});

test("pinned presidential pages require the correct actor, jurisdiction and a page read", () => {
  assert.equal(assessSource(president, decree).standing, "primary");
  assert.equal(assessSource(president, decree, { provenance: "snippet" }).standing, "context");
  assert.equal(assessSource(president, { ...decree, jurisdiction: "TR" }).standing, "context");
  assert.equal(assessSource(president, { ...decree, attributedTo: "uz.ssv" }).standing, "context");
  assert.equal(assessSource(president, { ...decree, attributedTo: null, topic: "health" }).standing, "context");
  for (const claimType of ["quote", "official_statement"]) {
    const result = assessSource(president, { ...decree, claimType });
    assert.equal(result.standing, "primary");
    assert.equal(result.scope, "statement-made");
    assert.equal(assessSource(president, { ...decree, claimType, attributedTo: null }).standing, "context");
    assert.equal(assessSource(president, { ...decree, claimType, attributedTo: "uz.cbu" }).standing, "context");
  }
});

test("pinned documents are restricted to legal texts and the dated CBU exchange-rate API", () => {
  const lex = "https://lex.uz/uz/docs/-123";
  assert.equal(assessSource(lex, decree).reason, "document-found-not-read");
  assert.equal(assessSource(lex, decree, { lexExtractEnabled: true }).standing, "primary");
  assert.equal(assessSource("https://lex.uz/", decree, { lexExtractEnabled: true }).standing, "context");
  const api = `https://cbu.uz/uz/arkhiv-kursov-valyut/json/USD/${today}/`;
  const rate = { ...decree, route: "cbu", attributedTo: "uz.cbu", topic: "exchange_rates", claimType: "official_statistic" };
  const options = { provenance: "api" };
  assert.equal(assessSource(api, rate, options).standing, "primary");
  assert.equal(assessSource(api, rate).standing, "context");
  for (const change of [{ topic: "banking" }, { route: "search" }, { claimDate: "2026-12-15" }]) {
    assert.equal(assessSource(api, { ...rate, ...change }, options).standing, "context");
  }
  assert.equal(assessSource("https://cbu.uz/news", rate, options).standing, "context");
});
