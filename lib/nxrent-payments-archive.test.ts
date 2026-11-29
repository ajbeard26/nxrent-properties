import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  nxrentConnectSnapshotHasOpenActivity,
  ownerQualifiesForNxrentPaymentsArchive,
} from "./nxrent-payments-archive";

describe("nxrent-payments-archive", () => {
  it("qualifies legacy platform collect workspaces with connect accounts", () => {
    assert.equal(
      ownerQualifiesForNxrentPaymentsArchive({
        paymentMode: "PLATFORM_COLLECT",
        nxrentPaymentsTermsAcceptedAt: null,
        stripeConnectAccountId: "acct_123",
      }),
      true,
    );
  });

  it("does not qualify unused connect accounts without activation", () => {
    assert.equal(
      ownerQualifiesForNxrentPaymentsArchive({
        paymentMode: "OWNER_DIRECT",
        nxrentPaymentsTermsAcceptedAt: null,
        stripeConnectAccountId: "acct_123",
      }),
      false,
    );
  });

  it("detects open payout activity", () => {
    assert.equal(
      nxrentConnectSnapshotHasOpenActivity({
        availableCents: 0,
        pendingCents: 100,
        currency: "usd",
        scheduleLabel: "Daily",
        scheduleInterval: "daily",
        delayDays: 2,
        recentPayouts: [],
      }),
      true,
    );
    assert.equal(
      nxrentConnectSnapshotHasOpenActivity({
        availableCents: 0,
        pendingCents: 0,
        currency: "usd",
        scheduleLabel: "Daily",
        scheduleInterval: "daily",
        delayDays: 2,
        recentPayouts: [
          {
            id: "po_1",
            amountCents: 5000,
            currency: "usd",
            status: "paid",
            method: "standard",
            automatic: true,
            createdAt: "2026-01-01T00:00:00.000Z",
            arrivalAt: "2026-01-02T00:00:00.000Z",
            failureMessage: null,
          },
        ],
      }),
      false,
    );
  });
});
