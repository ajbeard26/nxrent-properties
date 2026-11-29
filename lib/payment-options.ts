export type OwnerPaymentSettings = {
  paymentMode?: OwnerPaymentMode;
  acceptCashPayments: boolean;
  acceptSquarePayments: boolean;
  acceptStripePayments: boolean;
  acceptStripeAch?: boolean;
  acceptSquareAch?: boolean;
  squareApplicationId?: string | null;
  squareAccessToken?: string | null;
  squareLocationId?: string | null;
  squareViaOAuthConnect?: boolean;
  squareAchApplicationId?: string | null;
  squareAchAccessToken?: string | null;
  stripePublishableKey?: string | null;
  stripeSecretKey?: string | null;
  stripeWebhookSecret?: string | null;
};

export type OwnerPaymentMode = "OWNER_DIRECT" | "PLATFORM_COLLECT";
export type OwnerCollectionMethod = "CASH" | "SQUARE" | "STRIPE";
export type TenantCheckoutMethod = "CASH" | "SQUARE" | "STRIPE" | "ACH";
export type OwnerDirectOnlineProcessor = "none" | "square" | "stripe";

/** Shown to owners and renters when bank (ACH) checkout is enabled (Stripe only). */
export const STRIPE_ACH_SETTLEMENT_NOTICE =
  "Bank (ACH) payments typically take 1–3 business days to process. Invoices update once Stripe confirms the transfer.";

export function resolveOwnerDirectOnlineProcessor(
  settings: Pick<OwnerPaymentSettings, "acceptSquarePayments" | "acceptStripePayments"> &
    Partial<Pick<OwnerPaymentSecretsHint, "stripeSecretKeySet" | "squareAccessTokenSet">>,
): OwnerDirectOnlineProcessor {
  if (settings.acceptStripePayments) return "stripe";
  if (settings.acceptSquarePayments) return "square";
  return "none";
}

export function ownerDirectProcessorPatch(
  processor: OwnerDirectOnlineProcessor,
): Pick<
  OwnerPaymentSettings,
  "acceptSquarePayments" | "acceptStripePayments" | "acceptStripeAch" | "acceptSquareAch"
> {
  if (processor === "square") {
    return {
      acceptSquarePayments: true,
      acceptStripePayments: false,
      acceptStripeAch: false,
      acceptSquareAch: false,
    };
  }
  if (processor === "stripe") {
    return {
      acceptSquarePayments: false,
      acceptStripePayments: true,
      acceptStripeAch: true,
      acceptSquareAch: false,
    };
  }
  return {
    acceptSquarePayments: false,
    acceptStripePayments: false,
    acceptStripeAch: false,
    acceptSquareAch: false,
  };
}

/**
 * NXRENT Payments (PLATFORM_COLLECT) is retired. Leftover DB rows must not
 * block owner-direct Square/Stripe checkout.
 */
function isPlatformCollectMode(_settings: OwnerPaymentSettings): boolean {
  void _settings;
  return false;
}

/** Normalize owner payment settings for checkout / Collections. */
export function resolveOwnerPaymentSettings(settings: OwnerPaymentSettings): OwnerPaymentSettings {
  return {
    ...settings,
    paymentMode: "OWNER_DIRECT",
    acceptSquareAch: false,
  };
}

export function hasSquareConfig(settings: OwnerPaymentSettings) {
  return Boolean(settings.squareApplicationId?.trim() && settings.squareAccessToken?.trim() && settings.squareLocationId?.trim());
}

/** Publishable + secret — enough to create PaymentIntents and load Stripe.js. */
export function hasStripeKeys(settings: OwnerPaymentSettings) {
  return Boolean(settings.stripePublishableKey?.trim() && settings.stripeSecretKey?.trim());
}

/** Square location IDs are opaque tokens — not emails or free text. */
export function isLikelySquareLocationId(raw: string | null | undefined): boolean {
  const id = raw?.trim() ?? "";
  if (!id || id.includes("@")) return false;
  return /^[A-Za-z0-9_-]+$/.test(id) && id.length >= 4;
}

type OwnerPaymentSecretsHint = OwnerPaymentSettings & {
  squareAccessTokenSet?: boolean;
  stripeSecretKeySet?: boolean;
  stripeWebhookSecretSet?: boolean;
};

/** Treat server-stored secrets and unsaved token fields as configured for live UI previews. */
export function resolveOwnerPaymentSettingsWithSecrets(
  settings: OwnerPaymentSecretsHint,
  pending?: {
    squareAccessToken?: string;
    stripeSecretKey?: string;
    stripeWebhookSecret?: string;
  },
): OwnerPaymentSettings {
  const squareAccessToken =
    pending?.squareAccessToken?.trim() ||
    (settings.squareAccessTokenSet ? settings.squareAccessToken?.trim() || "__stored__" : "") ||
    null;
  const stripeSecretKey =
    pending?.stripeSecretKey?.trim() ||
    (settings.stripeSecretKeySet ? settings.stripeSecretKey?.trim() || "__stored__" : "") ||
    null;
  const stripeWebhookSecret =
    pending?.stripeWebhookSecret?.trim() ||
    (settings.stripeWebhookSecretSet ? settings.stripeWebhookSecret?.trim() || "__stored__" : "") ||
    null;
  return {
    ...settings,
    squareAccessToken,
    stripeSecretKey,
    stripeWebhookSecret,
  };
}

export function ownerProviderStatusFromSettings(
  settings: OwnerPaymentSettings & OwnerStripeConnectGate,
): { squareReady: boolean; stripeReady: boolean } {
  return {
    squareReady: Boolean(settings.acceptSquarePayments && hasSquareConfig(settings)),
    stripeReady: ownerProviderStripeReady(settings),
  };
}

/**
 * Renter portal Stripe (card + optional ACH): in NXRENT collects mode this is always on (marketplace keys).
 * Owner-direct mode requires the salon’s own Stripe keys and accept flag.
 */
function stripeOnTenantPortal(settings: OwnerPaymentSettings): boolean {
  if (isPlatformCollectMode(settings)) return false;
  if (!settings.acceptStripePayments) return false;
  return hasStripeKeys(settings);
}

/**
 * Legacy Square bank-on-file used only for autopay before ACH retirement.
 * Autopay cron skips these until the renter re-enrolls with a Square card.
 */
export function isRetiredSquareAchAutopayMethod(tenant: {
  paymentProvider?: string | null;
  paymentMethod?: string | null;
  squareBankAuthToken?: string | null;
  squareBankAccountId?: string | null;
  squareCardId?: string | null;
}): boolean {
  return (
    tenant.paymentProvider === "SQUARE" &&
    tenant.paymentMethod === "ACH" &&
    Boolean(tenant.squareBankAuthToken?.trim()) &&
    Boolean(tenant.squareBankAccountId?.trim()) &&
    !tenant.squareCardId?.trim()
  );
}

/** True when a Square ACH bank token is on file (with or without a card). */
export function hasLegacySquareAchBankOnFile(tenant: {
  paymentProvider?: string | null;
  paymentMethod?: string | null;
  squareBankAuthToken?: string | null;
  squareBankAccountId?: string | null;
}): boolean {
  return (
    tenant.paymentProvider === "SQUARE" &&
    tenant.paymentMethod === "ACH" &&
    Boolean(tenant.squareBankAuthToken?.trim()) &&
    Boolean(tenant.squareBankAccountId?.trim())
  );
}

/** Which processor handles renter ACH checkout (Stripe only; Square ACH removed). */
export function resolveAchCheckoutProvider(
  settings: OwnerPaymentSettings,
): "stripe" | null {
  if (stripeOnTenantPortal(settings) && settings.acceptStripeAch) {
    return "stripe";
  }
  return null;
}

/** Owner Collections: Stripe at the chair only when owner-direct and keys configured. */
function stripeOnOwnerCollection(settings: OwnerPaymentSettings): boolean {
  if (isPlatformCollectMode(settings)) return false;
  if (!settings.acceptStripePayments) return false;
  return hasStripeKeys(settings);
}

export function getOwnerCollectionMethods(settings: OwnerPaymentSettings): OwnerCollectionMethod[] {
  const methods: OwnerCollectionMethod[] = [];
  if (settings.acceptCashPayments) methods.push("CASH");
  if (settings.acceptSquarePayments && hasSquareConfig(settings)) {
    methods.push("SQUARE");
  }
  if (stripeOnOwnerCollection(settings)) methods.push("STRIPE");
  return methods;
}

type OwnerStripeConnectGate = OwnerPaymentSettings & {
  stripeConnectAccountId?: string | null;
  stripeConnectChargesEnabled?: boolean;
  stripeConnectPayoutsEnabled?: boolean;
};

/** PLATFORM_COLLECT retired — Connect never blocks owner-direct renter checkout. */
export function stripeConnectBlocksRenterCheckout(_owner: OwnerStripeConnectGate): boolean {
  void _owner;
  return false;
}

export function ownerStripeConnectReady(owner: OwnerStripeConnectGate): boolean {
  return Boolean(
    owner.stripeConnectAccountId?.trim() &&
      owner.stripeConnectChargesEnabled &&
      owner.stripeConnectPayoutsEnabled,
  );
}

/** Stripe provider readiness for owner settings / dashboard (owner-direct keys). */
function ownerProviderStripeReady(owner: OwnerPaymentSettings & OwnerStripeConnectGate): boolean {
  if (!owner.acceptStripePayments) return false;
  return hasStripeKeys(owner);
}

export function tenantCheckoutAllowsMethod(
  settings: OwnerPaymentSettings,
  method: TenantCheckoutMethod,
): boolean {
  return getTenantCheckoutMethods(settings).includes(method);
}

export function getTenantCheckoutMethods(settings: OwnerPaymentSettings): TenantCheckoutMethod[] {
  const methods: TenantCheckoutMethod[] = [];
  if (settings.acceptCashPayments) methods.push("CASH");
  if (settings.acceptSquarePayments && hasSquareConfig(settings)) {
    methods.push("SQUARE");
  }
  if (stripeOnTenantPortal(settings)) {
    methods.push("STRIPE");
    if (settings.acceptStripeAch) {
      methods.push("ACH");
    }
  }
  return methods;
}

export function formatCollectionMethod(method: string) {
  switch (method) {
    case "CASH":
      return "Cash";
    case "SQUARE":
      return "Square";
    case "STRIPE":
      return "Stripe";
    case "CARD":
      return "Card";
    case "ACH":
      return "Bank (ACH)";
    case "CHECK":
      return "Check";
    case "ZELLE":
      return "Zelle";
    case "VENMO":
      return "Venmo";
    case "CASH_APP":
      return "Cash App";
    case "MANUAL":
      return "Manual";
    default:
      return method.charAt(0) + method.slice(1).toLowerCase();
  }
}
