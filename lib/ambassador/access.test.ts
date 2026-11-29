import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isAmbassadorPartnerStatus,
  isOwnAmbassadorResource,
} from "@/lib/ambassador/access";

describe("ambassador partner access / IDOR", () => {
  it("only APPROVED/ACTIVE partners may enter Partner Center APIs", () => {
    assert.equal(isAmbassadorPartnerStatus("APPROVED"), true);
    assert.equal(isAmbassadorPartnerStatus("ACTIVE"), true);
    assert.equal(isAmbassadorPartnerStatus("APPLIED"), false);
    assert.equal(isAmbassadorPartnerStatus("SUSPENDED"), false);
    assert.equal(isAmbassadorPartnerStatus("REJECTED"), false);
  });

  it("rejects foreign profileId (partner cannot read another ambassador)", () => {
    assert.equal(isOwnAmbassadorResource("prof_a", "prof_a"), true);
    assert.equal(isOwnAmbassadorResource("prof_a", "prof_b"), false);
    assert.equal(isOwnAmbassadorResource("prof_a", null), false);
    assert.equal(isOwnAmbassadorResource(null, "prof_a"), false);
  });
});
