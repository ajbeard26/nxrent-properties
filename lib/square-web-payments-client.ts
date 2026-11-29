import { squareWebPaymentsScriptUrl } from "@/lib/square-api";

export type SquareCardPaymentMethod = {
  attach: (selector: string) => Promise<void>;
  tokenize: () => Promise<{
    status: string;
    token?: string;
    errors?: { message?: string }[];
  }>;
  destroy: () => Promise<void>;
};

type SquarePaymentsInstance = {
  card: () => Promise<SquareCardPaymentMethod>;
};

declare global {
  interface Window {
    Square?: {
      payments: (applicationId: string, locationId: string) => SquarePaymentsInstance;
    };
  }
}

export async function loadSquareWebPaymentsScript(applicationId: string): Promise<void> {
  const src = squareWebPaymentsScriptUrl(applicationId);
  const tagged = `script[data-nxrent-square="${CSS.escape(src)}"]`;
  const existing = document.querySelector(tagged);

  if (existing && window.Square) return;

  document.querySelectorAll("script[data-nxrent-square]").forEach((el) => {
    if (el.getAttribute("data-nxrent-square") !== src) {
      el.remove();
      delete window.Square;
    }
  });

  if (existing && !window.Square) {
    existing.remove();
  }

  if (document.querySelector(tagged) && window.Square) return;

  await new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.dataset.nxrentSquare = src;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Failed to load Square payments script"));
    document.head.appendChild(script);
  });
}
