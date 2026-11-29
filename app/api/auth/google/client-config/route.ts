import { NextResponse } from "next/server";
import {
  googleOAuthNativeRedirectUri,
  isDistinctGooglePlatformClientId,
} from "@/lib/google-native-oauth-redirect";

/**
 * Public OAuth client ids for native apps (Expo). The web client id is not secret;
 * it is already exposed in browser-based Google sign-in.
 *
 * **Important:** Android/iOS native sign-in must use **Android** / **iOS** OAuth client
 * types in Google Cloud. Do not send the web client id as `androidClientId` — Google
 * rejects custom-scheme redirects for WEB clients (`invalid_request`).
 */
export async function GET() {
  const webClientId = process.env.GOOGLE_CLIENT_ID?.trim() ?? "";
  if (!webClientId) {
    return NextResponse.json({ configured: false }, { status: 200 });
  }

  const rawIos = process.env.GOOGLE_IOS_CLIENT_ID?.trim() ?? "";
  const rawAndroid = process.env.GOOGLE_ANDROID_CLIENT_ID?.trim() ?? "";
  const iosClientId = isDistinctGooglePlatformClientId(webClientId, rawIos) ? rawIos : undefined;
  const androidClientId = isDistinctGooglePlatformClientId(webClientId, rawAndroid) ? rawAndroid : undefined;
  const androidRedirectUri = androidClientId ? googleOAuthNativeRedirectUri(androidClientId) : undefined;
  const iosRedirectUri = iosClientId ? googleOAuthNativeRedirectUri(iosClientId) : undefined;

  const setupHints: string[] = [];
  if (rawAndroid && !androidClientId) {
    setupHints.push("GOOGLE_ANDROID_CLIENT_ID must be the Android OAuth client, not the web client id.");
  }
  if (rawIos && !iosClientId) {
    setupHints.push("GOOGLE_IOS_CLIENT_ID must be the iOS OAuth client, not the web client id.");
  }
  if (!androidClientId) {
    setupHints.push(
      "Set GOOGLE_ANDROID_CLIENT_ID to an Android OAuth client for package com.nxrentos.mobile (Play App Signing SHA-1).",
    );
  }

  return NextResponse.json({
    configured: true,
    webClientId,
    nativeReady: Boolean(androidClientId || iosClientId),
    iosClientId,
    androidClientId,
    androidRedirectUri,
    iosRedirectUri,
    setupHints: setupHints.length ? setupHints : undefined,
  });
}
