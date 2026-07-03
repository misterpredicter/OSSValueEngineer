/**
 * safeFetch — the SINGLE SSRF-guarded outbound HTTP primitive (blueprint §B.8, spec 6 §4.11).
 * Every user-influenced outbound request (BYOM registration/probe, webhook delivery, future
 * AI web-research) MUST go through here; a raw `fetch`/`https.request` on a user-supplied URL is
 * the exact footgun this module exists to remove (risk R8).
 *
 * Guarantees, in order, on the initial request AND on every redirect hop:
 *   1. Scheme allowlist — `https:` only. `http/file/ftp/gopher/data/…` rejected.
 *   2. DNS-resolution-time IP filtering — resolve the host, block if ANY resolved address is in a
 *      private / reserved / link-local / loopback / CGNAT / cloud-metadata range (ipRanges.ts).
 *   3. Resolve-then-connect pinning — connect to the exact IP we validated (DNS-rebind defense):
 *      the host is never re-resolved between the check and the socket connect.
 *   4. Redirect control — cap hops; re-run 1–3 on each `Location`; never follow to a private IP.
 *   5. Response caps — max bytes + wall-clock timeout; body over the cap aborts the transfer.
 *
 * Testability: DNS resolution and the raw pinned transport are injected (`SafeFetchDeps`). Tests
 * exercise the full guard — including DNS-rebinding — with a mocked resolver and never touch the
 * network. The production defaults use node `dns`/`https` with a pinned `lookup`.
 */

import { classifyIp, parseIpv4, parseIpv6, type BlockReason } from "./ipRanges";

/** Thrown when the guard refuses a request. `reason` is a stable, audit-safe code. */
export class SsrfBlockedError extends Error {
  readonly code = "ssrf_blocked";
  constructor(
    readonly reason:
      | "scheme_not_https"
      | "invalid_url"
      | "dns_empty"
      | BlockReason
      | "redirect_limit"
      | "response_too_large"
      | "timeout",
    message: string,
    readonly url?: string,
  ) {
    super(message);
    this.name = "SsrfBlockedError";
  }
}

/** A single validated hop: the URL the guard approved plus the pinned IP to connect to. */
export interface PinnedTarget {
  url: URL;
  ip: string;
  family: 4 | 6;
  /** Host header / TLS SNI name (the original hostname, not the IP). */
  servername: string;
}

/** Low-level response shape returned by the injected transport. */
export interface RawResponse {
  status: number;
  headers: Record<string, string>;
  /** Body bytes (already capped by the transport at `maxBytes`). */
  body: Uint8Array;
}

export interface SafeFetchDeps {
  /** Resolve a hostname to one or more IP literals. Injected so rebind can be tested deterministically. */
  resolve: (host: string) => Promise<string[]>;
  /** Perform the actual request against a pinned IP. Injected so tests never hit the network. */
  transport: (target: PinnedTarget, opts: ResolvedOptions) => Promise<RawResponse>;
}

export interface SafeFetchOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  /** Max redirect hops to follow. Default 3. */
  maxRedirects?: number;
  /** Max response body bytes. Default 1 MiB. */
  maxBytes?: number;
  /** Per-request wall-clock timeout in ms. Default 5000. */
  timeoutMs?: number;
}

export interface ResolvedOptions {
  method: string;
  headers: Record<string, string>;
  body?: string;
  maxBytes: number;
  timeoutMs: number;
}

export interface SafeFetchResult {
  status: number;
  headers: Record<string, string>;
  body: string;
  finalUrl: string;
}

const DEFAULTS = { maxRedirects: 3, maxBytes: 1024 * 1024, timeoutMs: 5000 };

/**
 * Validate a single URL for outbound use: enforce https, resolve the host, and pin a public IP.
 * Reused verbatim on every redirect hop. Throws `SsrfBlockedError` on any violation.
 *
 * Exported so callers that only need to VALIDATE a URL (BYOM registration, which does not fetch by
 * default) can reuse the exact same guard without performing a request.
 */
export async function pinTarget(urlStr: string, deps: SafeFetchDeps): Promise<PinnedTarget> {
  let url: URL;
  try {
    url = new URL(urlStr);
  } catch {
    throw new SsrfBlockedError("invalid_url", `not a valid URL: ${urlStr}`, urlStr);
  }
  if (url.protocol !== "https:") {
    throw new SsrfBlockedError("scheme_not_https", `scheme "${url.protocol}" not allowed; https only`, urlStr);
  }

  const host = url.hostname;
  // A bare IP literal in the URL is validated directly (no DNS); still block private/reserved.
  const ips = await deps.resolve(host);
  if (!ips || ips.length === 0) {
    throw new SsrfBlockedError("dns_empty", `no addresses resolved for host ${host}`, urlStr);
  }
  // Block if ANY resolved address is non-public — a mixed A-record set must not be a bypass.
  for (const ip of ips) {
    const cls = classifyIp(ip);
    if (cls.blocked) {
      throw new SsrfBlockedError(cls.reason ?? "reserved", `blocked address ${ip} (${cls.reason}) for host ${host}`, urlStr);
    }
  }
  // Pin the first address (all are public here). Record family for the transport.
  const pinnedIp = ips[0]!;
  const family: 4 | 6 = pinnedIp.indexOf(":") !== -1 ? 6 : 4;
  return { url, ip: pinnedIp, family, servername: host };
}

/**
 * Validate a user-supplied outbound URL WITHOUT fetching. Returns the pinned target on success,
 * throws `SsrfBlockedError` otherwise. Used by BYOM registration where external calls are disabled
 * by default but the URL must still pass the full SSRF guard before it is stored.
 */
export async function validateOutboundUrl(urlStr: string, deps?: Partial<SafeFetchDeps>): Promise<PinnedTarget> {
  const d = withDefaultDeps(deps);
  return pinTarget(urlStr, d);
}

/**
 * Perform an SSRF-guarded request, following redirects safely. Returns the response body as text.
 */
export async function safeFetch(
  urlStr: string,
  opts: SafeFetchOptions = {},
  deps?: Partial<SafeFetchDeps>,
): Promise<SafeFetchResult> {
  const d = withDefaultDeps(deps);
  const maxRedirects = opts.maxRedirects ?? DEFAULTS.maxRedirects;
  const resolved: ResolvedOptions = {
    method: opts.method ?? "GET",
    headers: { ...(opts.headers ?? {}) },
    body: opts.body,
    maxBytes: opts.maxBytes ?? DEFAULTS.maxBytes,
    timeoutMs: opts.timeoutMs ?? DEFAULTS.timeoutMs,
  };

  let currentUrl = urlStr;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const target = await pinTarget(currentUrl, d); // re-validates scheme + IP on EVERY hop
    const res = await d.transport(target, resolved);

    // Redirect handling: re-validate the next hop through pinTarget on the next loop iteration.
    if (res.status >= 300 && res.status < 400 && res.headers["location"]) {
      if (hop === maxRedirects) {
        throw new SsrfBlockedError("redirect_limit", `exceeded ${maxRedirects} redirects`, currentUrl);
      }
      currentUrl = new URL(res.headers["location"], target.url).toString();
      continue;
    }

    return {
      status: res.status,
      headers: res.headers,
      body: new TextDecoder().decode(res.body),
      finalUrl: target.url.toString(),
    };
  }
  // Unreachable (loop returns or throws), but satisfies the type checker.
  throw new SsrfBlockedError("redirect_limit", "redirect loop exhausted", urlStr);
}

/** Build the concrete deps, filling in the node-backed production resolver + transport. */
function withDefaultDeps(deps?: Partial<SafeFetchDeps>): SafeFetchDeps {
  return {
    resolve: deps?.resolve ?? nodeResolve,
    transport: deps?.transport ?? nodeTransport,
  };
}

/** Production DNS resolver: all A/AAAA records for the host. A bare IP literal short-circuits. */
async function nodeResolve(host: string): Promise<string[]> {
  if (parseableIp(host)) return [stripBrackets(host)];
  const dns = await import("node:dns");
  const res = await dns.promises.lookup(host, { all: true, verbatim: true });
  return res.map((r) => r.address);
}

function stripBrackets(h: string): string {
  return h.startsWith("[") && h.endsWith("]") ? h.slice(1, -1) : h;
}
/** True when `host` is already an IP literal (v4 or v6) and needs no DNS resolution. */
function parseableIp(host: string): boolean {
  const bare = stripBrackets(host);
  return parseIpv4(bare) !== null || parseIpv6(bare) !== null;
}

/**
 * Production transport: connect to the PINNED ip (never re-resolving the host), with the original
 * hostname as TLS SNI + Host header. Enforces byte + time caps. Uses node:https so a custom
 * `lookup` can hard-pin the address — the DNS-rebind defense.
 */
async function nodeTransport(target: PinnedTarget, opts: ResolvedOptions): Promise<RawResponse> {
  const https = await import("node:https");
  return new Promise<RawResponse>((resolve, reject) => {
    const req = https.request(
      {
        protocol: "https:",
        hostname: target.servername,
        port: target.url.port ? Number(target.url.port) : 443,
        path: target.url.pathname + target.url.search,
        method: opts.method,
        headers: { host: target.servername, ...opts.headers },
        servername: target.servername,
        // Hard-pin the connection to the validated IP — do NOT re-resolve the host.
        lookup: (_hostname, _options, cb) => cb(null, target.ip, target.family),
        timeout: opts.timeoutMs,
      },
      (res) => {
        const chunks: Buffer[] = [];
        let total = 0;
        res.on("data", (c: Buffer) => {
          total += c.length;
          if (total > opts.maxBytes) {
            req.destroy();
            reject(new SsrfBlockedError("response_too_large", `response exceeded ${opts.maxBytes} bytes`, target.url.toString()));
            return;
          }
          chunks.push(c);
        });
        res.on("end", () => {
          const headers: Record<string, string> = {};
          for (const [k, v] of Object.entries(res.headers)) {
            if (typeof v === "string") headers[k] = v;
            else if (Array.isArray(v)) headers[k] = v.join(", ");
          }
          resolve({ status: res.statusCode ?? 0, headers, body: new Uint8Array(Buffer.concat(chunks)) });
        });
      },
    );
    req.on("timeout", () => {
      req.destroy();
      reject(new SsrfBlockedError("timeout", `request timed out after ${opts.timeoutMs}ms`, target.url.toString()));
    });
    req.on("error", (err) => reject(err));
    if (opts.body) req.write(opts.body);
    req.end();
  });
}
