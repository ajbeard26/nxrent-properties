/** Workspace + portal wording when agreements are framed as lease/rental vs license. */

export type AgreementTerminology = "LEASE" | "LICENSE";

export function normalizeAgreementTerminology(raw: unknown): AgreementTerminology {
  return raw === "LICENSE" ? "LICENSE" : "LEASE";
}

/** Fallback governing-law paragraph when owner leaves custom note blank. */
export function buildGoverningLawLine(
  note: string | null | undefined,
  primaryState: string | null | undefined,
): string {
  const n = note?.trim();
  if (n) return n;
  const st = primaryState?.trim();
  if (st) {
    return `This agreement is governed by the laws of the State of ${st}. Venue and jurisdiction shall be as required by applicable law or as the parties may agree in writing.`;
  }
  return "Governing law, venue, and dispute resolution may be specified in a written addendum signed by both parties, or as otherwise required by applicable law.";
}

export function portalAgreementLabels(t: AgreementTerminology) {
  if (t === "LICENSE") {
    return {
      accountPageSubtitle: "Your profile, billing snapshot, and license agreement in one place.",
      overviewAlertTitle: "License agreement waiting for you",
      agreementCardTitle: "License agreement",
      acknowledgeButton: "I acknowledge this license agreement",
      noAgreementBody:
        "There is no license agreement on file for your portal yet. If you expect one, contact your salon.",
      termEndLabel: "Agreement end",
      documentsBlurb:
        "Files and links your owner shared with you, plus uploads (headshot, license, insurance, agreement-related).",
    };
  }
  return {
    accountPageSubtitle: "Your profile, billing snapshot, and lease in one place.",
    overviewAlertTitle: "Lease agreement waiting for you",
    agreementCardTitle: "Lease agreement",
    acknowledgeButton: "I acknowledge this agreement",
    noAgreementBody: "There is no lease agreement on file for your portal yet. If you expect one, contact your salon.",
    termEndLabel: "Lease end",
    documentsBlurb:
      "Files and links your owner shared with you, plus uploads (headshot, license, insurance, lease-related).",
  };
}
