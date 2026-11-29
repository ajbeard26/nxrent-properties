import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  AGREEMENT_MERGE_TAG_GROUPS,
  AGREEMENT_MERGE_TAGS,
  applyMergeTags,
  extractMergeTags,
} from "@/lib/agreements/merge-tags";

describe("agreement merge tags", () => {
  it("exposes renter phone in the supported tags and quick-field key", () => {
    assert.equal(AGREEMENT_MERGE_TAGS.includes("renter_phone"), true);
    assert.equal(
      AGREEMENT_MERGE_TAG_GROUPS.find((group) => group.label === "Renter")?.tags.includes("renter_phone"),
      true,
    );
  });

  it("extracts and safely resolves renter phone", () => {
    const html = "<p>Call {{renter_phone}}</p>";
    assert.deepEqual(extractMergeTags(html), ["renter_phone"]);
    assert.equal(
      applyMergeTags(html, { renter_phone: "+1 (555) 123-4567 & office" }),
      "<p>Call +1 (555) 123-4567 &amp; office</p>",
    );
  });

  it("leaves renter phone visible when no phone is available", () => {
    assert.equal(applyMergeTags("<p>{{renter_phone}}</p>", { renter_phone: "" }), "<p>{{renter_phone}}</p>");
  });
});
