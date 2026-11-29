import assert from "node:assert/strict";
import test from "node:test";
import { formatPersonMembershipLabel, resolvePersonMembership } from "./admin-person-membership";

test("formats every supported person membership", () => {
  assert.equal(
    formatPersonMembershipLabel({ isSalonOwner: true, isTeamMember: false, isRenter: false }),
    "Salon owner",
  );
  assert.equal(
    formatPersonMembershipLabel({ isSalonOwner: false, isTeamMember: true, isRenter: false }),
    "Staff",
  );
  assert.equal(
    formatPersonMembershipLabel({ isSalonOwner: false, isTeamMember: false, isRenter: true }),
    "Renter",
  );
  assert.equal(
    formatPersonMembershipLabel({ isSalonOwner: false, isTeamMember: true, isRenter: true }),
    "Staff & Renter",
  );
});

test("does not count the primary owner's own membership row as staff", () => {
  assert.deepEqual(
    resolvePersonMembership("user-1", {
      salonOwner: { id: "owner-1", userId: "user-1" },
      hasTenant: false,
      teamMemberships: [{ ownerId: "owner-1" }],
    }),
    { isSalonOwner: true, isRenter: false, isTeamMember: false },
  );
});

test("recognizes a person who is both staff and renter", () => {
  assert.deepEqual(
    resolvePersonMembership("user-2", {
      salonOwner: null,
      hasTenant: true,
      teamMemberships: [{ ownerId: "owner-1" }],
    }),
    { isSalonOwner: false, isRenter: true, isTeamMember: true },
  );
});
