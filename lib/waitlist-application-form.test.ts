import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  APPLICATION_FORM_QUESTION_MAX,
  fieldCatalogForOwner,
  labelsForRequestedDocs,
  labelsForRequestedFields,
  missingFieldsForEntry,
  mintApplicationPublicToken,
  normalizeApplicationAnswers,
  normalizeApplicationFormQuestions,
  normalizeRequestedDocs,
  normalizeRequestedFields,
  parsePublicApplicationPresetBody,
} from "./waitlist-application-form";

describe("waitlist-application-form", () => {
  it("normalizes question definitions and caps count", () => {
    const raw = Array.from({ length: APPLICATION_FORM_QUESTION_MAX + 3 }, (_, i) => ({
      label: ` Q${i} `,
      type: i % 2 === 0 ? "yes_no" : "number",
      required: true,
      enabled: true,
    }));
    const qs = normalizeApplicationFormQuestions(raw);
    assert.equal(qs.length, APPLICATION_FORM_QUESTION_MAX);
    assert.equal(qs[0]?.label, "Q0");
    assert.equal(qs[0]?.type, "yes_no");
    assert.match(qs[0]?.id || "", /^q_[a-f0-9]+$/i);
  });

  it("builds catalog with presets + enabled custom questions", () => {
    const qs = normalizeApplicationFormQuestions([
      { id: "q_abc123", label: "Chair style", type: "text", required: false, enabled: true },
      { id: "q_off000", label: "Hidden", type: "text", required: false, enabled: false },
    ]);
    const catalog = fieldCatalogForOwner(qs);
    assert.ok(catalog.some((f) => f.key === "email"));
    assert.ok(catalog.some((f) => f.key === "q_abc123"));
    assert.ok(!catalog.some((f) => f.key === "q_off000"));
  });

  it("filters requested fields to catalog keys", () => {
    const qs = normalizeApplicationFormQuestions([
      { id: "q_abc123", label: "Chair style", type: "text", required: false, enabled: true },
    ]);
    const fields = normalizeRequestedFields(
      ["email", "email", "bogus", "q_abc123", "applicationBusinessName"],
      qs,
    );
    assert.deepEqual(fields, ["email", "q_abc123", "applicationBusinessName"]);
  });

  it("detects missing requested fields including custom answers", () => {
    const qs = normalizeApplicationFormQuestions([
      { id: "q_abc123", label: "Chair style", type: "text", required: false, enabled: true },
    ]);
    const missing = missingFieldsForEntry(
      {
        email: "a@b.com",
        phone: null,
        applicationAnswers: { q_abc123: "" },
      },
      ["email", "phone", "q_abc123"],
      qs,
    );
    assert.deepEqual(missing, ["phone", "q_abc123"]);
  });

  it("validates custom answers by type", () => {
    const qs = normalizeApplicationFormQuestions([
      { id: "q_yes001", label: "Insured?", type: "yes_no", required: true, enabled: true },
      { id: "q_num001", label: "Chairs", type: "number", required: false, enabled: true },
    ]);
    const bad = normalizeApplicationAnswers({ q_yes001: "maybe" }, qs);
    assert.equal(bad.ok, false);
    const good = normalizeApplicationAnswers({ q_yes001: "yes", q_num001: "3" }, qs);
    assert.equal(good.ok, true);
    if (good.ok) {
      assert.equal(good.answers.q_yes001, true);
      assert.equal(good.answers.q_num001, 3);
    }
  });

  it("parses preset body for requested fields", () => {
    const parsed = parsePublicApplicationPresetBody(
      {
        email: "ProsPect@Salon.COM",
        applicationMonthlyBudget: "1250.5",
        applicationLicenseState: "on",
      },
      ["email", "applicationMonthlyBudget", "applicationLicenseState"],
    );
    assert.equal(parsed.ok, true);
    if (parsed.ok) {
      assert.equal(parsed.patch.email, "prospect@salon.com");
      assert.equal(parsed.patch.applicationMonthlyBudget, 1250.5);
      assert.equal(parsed.patch.applicationLicenseState, "on");
    }
  });

  it("labels requested fields for email copy", () => {
    const qs = normalizeApplicationFormQuestions([
      { id: "q_abc123", label: "Preferred chair", type: "text", required: false, enabled: true },
    ]);
    assert.deepEqual(labelsForRequestedFields(["email", "q_abc123"], qs), [
      "Email",
      "Preferred chair",
    ]);
  });

  it("mints opaque hex tokens", () => {
    const a = mintApplicationPublicToken();
    const b = mintApplicationPublicToken();
    assert.match(a, /^[a-f0-9]{48}$/);
    assert.notEqual(a, b);
  });

  it("normalizes requested waitlist documents", () => {
    const docs = normalizeRequestedDocs(["doc_license", { key: "doc_insurance" }, "nope", "doc_license"]);
    assert.deepEqual(
      docs.map((d) => d.key),
      ["doc_license", "doc_insurance"],
    );
    assert.deepEqual(labelsForRequestedDocs(docs), [
      "Professional license",
      "Liability insurance / COI",
    ]);
  });
});
