/**
 * Session cookie `Secure` flag must match how the browser reached the app.
 * Production with `secure: true` on plain HTTP causes browsers to ignore Set-Cookie,
 * so sign-in returns success but the next navigation has no session (looks like a refresh).
 */
function authSessionCookieSecure(req: Request): boolean {
  if (process.env.NODE_ENV !== "production") return false;
  const forwarded = req.headers.get("x-forwarded-proto");
  if (forwarded) {
    const p = forwarded.split(",")[0].trim().toLowerCase();
    if (p === "http") return false;
    if (p === "https") return true;
  }
  try {
    const u = new URL(req.url);
    if (u.protocol === "https:") return true;
    if (u.protocol === "http:") return false;
  } catch {
    /* ignore */
  }
  return true;
}

export function authSessionCookieOptions(
  req: Request,
  extra: { maxAge?: number } = {},
): {
  httpOnly: true;
  path: string;
  sameSite: "lax";
  secure: boolean;
  maxAge?: number;
} {
  return {
    httpOnly: true,
    path: "/",
    sameSite: "lax",
    secure: authSessionCookieSecure(req),
    ...extra,
  };
}

export function clearCookieVariants(
  res: {
    cookies: {
      set: (
        name: string,
        value: string,
        options: {
          httpOnly: true;
          path: string;
          sameSite: "lax";
          secure: boolean;
          maxAge?: number;
        },
      ) => unknown;
    };
  },
  req: Request,
  name: string,
) {
  res.cookies.set(name, "", { ...authSessionCookieOptions(req, { maxAge: 0 }), secure: true });
  res.cookies.set(name, "", { ...authSessionCookieOptions(req, { maxAge: 0 }), secure: false });
}
