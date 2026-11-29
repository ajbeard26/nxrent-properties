import dns from "node:dns/promises";
import type { IncomingHttpHeaders } from "node:http";
import https from "node:https";
import { isIP } from "node:net";
import { Address4, Address6 } from "ip-address";

const BLOCKED_IPV4 = [
  "0.0.0.0/8",
  "10.0.0.0/8",
  "100.64.0.0/10",
  "127.0.0.0/8",
  "169.254.0.0/16",
  "172.16.0.0/12",
  "192.0.0.0/24",
  "192.0.2.0/24",
  "192.168.0.0/16",
  "198.18.0.0/15",
  "198.51.100.0/24",
  "203.0.113.0/24",
  "224.0.0.0/4",
  "240.0.0.0/4",
].map((cidr) => new Address4(cidr));

const BLOCKED_IPV6 = [
  "::/128",
  "::1/128",
  "100::/64",
  "2001:2::/48",
  "2001:db8::/32",
  "fc00::/7",
  "fe80::/10",
  "fec0::/10",
  "ff00::/8",
].map((cidr) => new Address6(cidr));

export function isPublicNetworkAddress(address: string): boolean {
  try {
    if (Address4.isValid(address)) {
      const parsed = new Address4(address);
      return !BLOCKED_IPV4.some((subnet) => parsed.isInSubnet(subnet));
    }
    if (Address6.isValid(address)) {
      const parsed = new Address6(address);
      const embedded = parsed.embeddedIPv4();
      if (embedded) return isPublicNetworkAddress(embedded.correctForm());
      return !BLOCKED_IPV6.some((subnet) => parsed.isInSubnet(subnet));
    }
  } catch {
    return false;
  }
  return false;
}

type PublicHttpsResponse = {
  status: number;
  headers: IncomingHttpHeaders;
  body: Buffer;
};

type PublicHttpsRequestOptions = {
  method?: "GET" | "POST";
  headers?: Record<string, string>;
  body?: string | Buffer;
  timeoutMs?: number;
  maxResponseBytes?: number;
};

/** Resolve, validate, and pin an HTTPS request to a public address to prevent DNS-rebinding SSRF. */
export async function requestPublicHttps(
  rawUrl: string,
  options: PublicHttpsRequestOptions = {},
): Promise<PublicHttpsResponse> {
  const url = new URL(rawUrl);
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new Error("Only credential-free HTTPS URLs are allowed");
  }

  const hostname = url.hostname;
  const literalFamily = isIP(hostname);
  const addresses = literalFamily
    ? [{ address: hostname, family: literalFamily as 4 | 6 }]
    : await dns.lookup(hostname, { all: true, verbatim: true });

  if (!addresses.length || addresses.some(({ address }) => !isPublicNetworkAddress(address))) {
    throw new Error("URL resolves to a non-public address");
  }

  const selected = addresses[0];
  const maxResponseBytes = Math.max(0, options.maxResponseBytes ?? 64 * 1024);

  return new Promise((resolve, reject) => {
    const request = https.request(
      {
        protocol: "https:",
        hostname: selected.address,
        family: selected.family,
        port: url.port ? Number(url.port) : 443,
        path: `${url.pathname}${url.search}`,
        method: options.method ?? "GET",
        servername: literalFamily ? undefined : hostname,
        headers: {
          ...options.headers,
          Host: url.host,
        },
      },
      (response) => {
        const chunks: Buffer[] = [];
        let size = 0;

        response.on("data", (chunk: Buffer | string) => {
          const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          size += buffer.length;
          if (size > maxResponseBytes) {
            response.destroy(new Error("Response exceeds size limit"));
            return;
          }
          chunks.push(buffer);
        });
        response.on("end", () => {
          resolve({
            status: response.statusCode ?? 0,
            headers: response.headers,
            body: Buffer.concat(chunks, size),
          });
        });
        response.on("error", reject);
      },
    );

    request.setTimeout(options.timeoutMs ?? 10_000, () => {
      request.destroy(new Error("Request timed out"));
    });
    request.on("error", reject);
    if (options.body !== undefined) request.write(options.body);
    request.end();
  });
}
