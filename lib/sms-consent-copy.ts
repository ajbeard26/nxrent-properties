/** CTIA / Telnyx toll-free opt-in copy. Keep product UI, legal pages, and keyword replies in sync. */

const SMS_BRAND = "NXRENT";
export const SMS_PRIVACY_PATH = "/privacy";
export const SMS_TERMS_PATH = "/terms";
export const SMS_SUPPORT_EMAIL = "support@nxrent.com";

export const SMS_USE_CASE_SUMMARY =
  "transactional texts for verification codes, rent reminders, payment confirmations, and two-way salon inbox messages on eligible plans";

export const SMS_CONSENT_CHECKBOX = `By checking this box, this renter consents to receive transactional text messages from ${SMS_BRAND} for verification codes, rent reminders, payment confirmations, and two-way salon inbox messages on eligible plans. Reply STOP to opt out. Reply HELP for help. Standard message and data rates may apply. Message frequency varies.`;

export const SMS_PRIVACY_CHECKBOX =
  "This renter acknowledges NXRENT’s Privacy Policy. We will not share or sell mobile information with third parties for promotional or marketing purposes.";

/** STOP on recurring texts. HELP / rates / frequency live on the opt-in form and keyword replies. */
export const SMS_STOP_FOOTER = "Reply STOP to opt out.";

export const SMS_VERIFY_FOOTER =
  "Reply HELP for help. Reply STOP to opt out. Msg & data rates may apply.";

export const SMS_START_REPLY = `${SMS_BRAND}: you are opted in to ${SMS_USE_CASE_SUMMARY}. Reply STOP to opt out. Reply HELP for help. Msg & data rates may apply. Msg frequency varies. Privacy: nxrent.com/privacy Terms: nxrent.com/terms`;

export const SMS_HELP_REPLY = `${SMS_BRAND} help: ${SMS_USE_CASE_SUMMARY}. Msg frequency varies. Msg & data rates may apply. Reply STOP to opt out. Help: ${SMS_SUPPORT_EMAIL} Privacy: nxrent.com/privacy`;

export const SMS_STOP_REPLY = `${SMS_BRAND}: you are opted out of SMS. Reply START to opt back in.`;
