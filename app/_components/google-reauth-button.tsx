"use client";

import { useCallback, useEffect, useRef, useState } from "react";

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (config: Record<string, unknown>) => void;
          renderButton: (parent: HTMLElement, options: Record<string, unknown>) => void;
          prompt: (listener?: (notification: Record<string, unknown>) => void) => void;
        };
      };
    };
  }
}

const GSI_SCRIPT = "https://accounts.google.com/gsi/client";

type GoogleReauthButtonProps = {
  clientId: string;
  loginHint?: string;
  onCredential: (idToken: string) => void;
  onError?: (message: string) => void;
  disabled?: boolean;
  /** Full-page OAuth when GIS button does not render (e.g. Google-only closure). */
  oauthRedirectHref?: string;
};

function loadGsiScript(): Promise<void> {
  return new Promise((resolve, reject) => {
    if (window.google?.accounts?.id) {
      resolve();
      return;
    }
    const existing = document.querySelector(`script[src="${GSI_SCRIPT}"]`);
    if (existing) {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error("load failed")), { once: true });
      return;
    }
    const script = document.createElement("script");
    script.src = GSI_SCRIPT;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("load failed"));
    document.head.appendChild(script);
  });
}

export function GoogleReauthButton({
  clientId,
  loginHint,
  onCredential,
  onError,
  disabled,
  oauthRedirectHref,
}: GoogleReauthButtonProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [gsiReady, setGsiReady] = useState(false);
  const [gsiFailed, setGsiFailed] = useState(false);

  const runPrompt = useCallback(() => {
    if (!window.google?.accounts?.id) {
      onError?.("Google sign-in is still loading. Wait a moment and try again.");
      return;
    }
    window.google.accounts.id.prompt((notification) => {
      const n = notification as { isNotDisplayed?: () => boolean; isSkippedMoment?: () => boolean };
      if (n.isNotDisplayed?.() || n.isSkippedMoment?.()) {
        if (oauthRedirectHref) {
          window.location.href = oauthRedirectHref;
          return;
        }
        onError?.("Google sign-in could not open. Refresh the page or try again.");
      }
    });
  }, [oauthRedirectHref, onError]);

  useEffect(() => {
    if (!clientId || !hostRef.current || disabled) return;

    let cancelled = false;

    void (async () => {
      try {
        await loadGsiScript();
        if (cancelled || !hostRef.current || !window.google?.accounts?.id) return;

        window.google.accounts.id.initialize({
          client_id: clientId,
          callback: (response: { credential?: string }) => {
            const token = response.credential?.trim();
            if (token) onCredential(token);
            else onError?.("Google did not return a credential. Try again.");
          },
          auto_select: false,
          cancel_on_tap_outside: true,
          context: "use",
          ...(loginHint ? { login_hint: loginHint } : {}),
        });

        if (hostRef.current) {
          hostRef.current.innerHTML = "";
          window.google.accounts.id.renderButton(hostRef.current, {
            type: "standard",
            theme: "outline",
            size: "large",
            text: "continue_with",
            shape: "rectangular",
            width: Math.min(400, hostRef.current.offsetWidth || 400),
          });
        }
        if (!cancelled) setGsiReady(true);
      } catch {
        if (!cancelled) {
          setGsiFailed(true);
          onError?.("Could not load Google sign-in. Use the button below or refresh.");
        }
      }
    })();

    return () => {
      cancelled = true;
      setGsiReady(false);
      setGsiFailed(false);
    };
  }, [clientId, loginHint, onCredential, onError, disabled]);

  if (!clientId) return null;

  const showOAuthFallback = Boolean(oauthRedirectHref) && (gsiFailed || !gsiReady);

  return (
    <div className={disabled ? "pointer-events-none opacity-50" : ""}>
      <div
        ref={hostRef}
        className="flex min-h-[44px] w-full max-w-[400px] items-center"
        aria-label="Confirm with Google"
      />
      {showOAuthFallback ? (
        <a
          href={oauthRedirectHref}
          className="mt-3 inline-flex h-10 w-full max-w-[400px] items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50"
        >
          Confirm with Google
        </a>
      ) : (
        <button
          type="button"
          className="mt-3 inline-flex h-10 w-full max-w-[400px] items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50"
          onClick={runPrompt}
        >
          Confirm with Google
        </button>
      )}
    </div>
  );
}
