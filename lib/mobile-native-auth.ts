/** Request header: native app should receive `accessToken` in JSON (still sets cookie for parity). */
const NXRENT_NATIVE_AUTH_HEADER = "x-nxrent-native";

export function requestWantsNativeSessionToken(req: Request): boolean {
  return req.headers.get(NXRENT_NATIVE_AUTH_HEADER) === "1";
}
