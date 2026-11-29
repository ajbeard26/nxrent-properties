"use client";

import Link from "next/link";
import {
  SMS_CONSENT_CHECKBOX,
  SMS_PRIVACY_CHECKBOX,
  SMS_PRIVACY_PATH,
  SMS_TERMS_PATH,
} from "@/lib/sms-consent-copy";

function LegalHref({ href, children }: { href: string; children: string }) {
  return (
    <Link href={href} target="_blank" rel="noopener noreferrer" className="font-semibold text-blue-700 underline-offset-2 hover:underline">
      {children}
    </Link>
  );
}

export function SmsConsentFields({
  smsChecked,
  privacyChecked,
  onSmsChange,
  onPrivacyChange,
  smsDisabled,
  smsDisabledReason,
  readOnly = false,
}: {
  smsChecked: boolean;
  privacyChecked: boolean;
  onSmsChange?: (next: boolean) => void;
  onPrivacyChange?: (next: boolean) => void;
  smsDisabled?: boolean;
  smsDisabledReason?: string;
  readOnly?: boolean;
}) {
  return (
    <div className="tenant-profile-sms-consent flex flex-col gap-2">
      <label className="flex items-start gap-2.5 rounded-[12px] border border-slate-200 bg-white px-3 py-2.5">
        <input
          type="checkbox"
          className="owner-checkbox mt-0.5"
          checked={smsChecked}
          disabled={readOnly || smsDisabled}
          onChange={(e) => onSmsChange?.(e.target.checked)}
        />
        <span className="min-w-0 text-[12px] leading-relaxed text-slate-600">
          {SMS_CONSENT_CHECKBOX}{" "}
          <LegalHref href={SMS_PRIVACY_PATH}>Privacy Policy</LegalHref>
          {" · "}
          <LegalHref href={SMS_TERMS_PATH}>Terms of Service</LegalHref>
          {smsDisabled ? ` ${smsDisabledReason || "Verify the mobile number before enabling SMS."}` : ""}
        </span>
      </label>
      <label className="flex items-start gap-2.5 rounded-[12px] border border-slate-200 bg-white px-3 py-2.5">
        <input
          type="checkbox"
          className="owner-checkbox mt-0.5"
          checked={privacyChecked}
          disabled={readOnly}
          onChange={(e) => onPrivacyChange?.(e.target.checked)}
        />
        <span className="min-w-0 text-[12px] leading-relaxed text-slate-600">
          {SMS_PRIVACY_CHECKBOX}{" "}
          <LegalHref href={SMS_PRIVACY_PATH}>Privacy Policy</LegalHref>
        </span>
      </label>
    </div>
  );
}
