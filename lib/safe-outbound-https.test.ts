import assert from "node:assert/strict";
import test from "node:test";
import { normalizeHttpsUrl } from "./https-url";
import { isPublicNetworkAddress } from "./safe-outbound-https";

test("blocks local, private, reserved, and mapped network addresses", () => {
  for (const address of [
    "127.0.0.1",
    "10.0.0.1",
    "169.254.169.254",
    "192.168.1.1",
    "100.64.0.1",
    "192.0.2.1",
    "::1",
    "fc00::1",
    "fe80::1",
    "::ffff:127.0.0.1",
  ]) {
    assert.equal(isPublicNetworkAddress(address), false, address);
  }
});

test("allows ordinary public IPv4 and IPv6 addresses", () => {
  assert.equal(isPublicNetworkAddress("8.8.8.8"), true);
  assert.equal(isPublicNetworkAddress("2606:4700:4700::1111"), true);
});

test("HTTPS normalization rejects credentials and overlong normalized URLs", () => {
  assert.equal(normalizeHttpsUrl("https://user:pass@example.com/hook", 2048), null);
  assert.equal(normalizeHttpsUrl(`https://example.com/${"a".repeat(100)}`, 30), null);
  assert.equal(normalizeHttpsUrl("example.com/hook", 2048), "https://example.com/hook");
});
