/**
 * CA10 SSRF suite (spec 6 §8 H, T38–T41). Exercises the full guard with a mocked resolver +
 * transport so no network is touched and DNS-rebinding is deterministic:
 *   - non-https scheme blocked (T38)
 *   - metadata IP (169.254.169.254), loopback, RFC1918 blocked (T39)
 *   - DNS-rebind: resolver returns a public IP on the check but the guard pins THAT ip and never
 *     re-resolves, so a second (private) answer can't be reached (T39)
 *   - redirect to a private host blocked; redirect budget enforced (T40)
 *   - happy path returns the body; byte cap surfaced by the transport (T40)
 */

import { describe, it, expect, vi } from "vitest";
import { safeFetch, validateOutboundUrl, SsrfBlockedError, type RawResponse, type SafeFetchDeps } from "./safeFetch";
import { isBlockedIp, classifyIp } from "./ipRanges";

function okResponse(body = "ok", extra: Partial<RawResponse> = {}): RawResponse {
  return { status: 200, headers: {}, body: new TextEncoder().encode(body), ...extra };
}

/** A transport that records the pinned IP it was asked to connect to. */
function recordingTransport() {
  const calls: { ip: string; url: string }[] = [];
  const transport = vi.fn(async (target): Promise<RawResponse> => {
    calls.push({ ip: target.ip, url: target.url.toString() });
    return okResponse();
  });
  return { calls, transport };
}

describe("ipRanges classification", () => {
  it("blocks metadata, loopback, RFC1918, CGNAT, link-local", () => {
    expect(isBlockedIp("169.254.169.254")).toBe(true);
    expect(classifyIp("169.254.169.254").reason).toBe("metadata");
    expect(isBlockedIp("127.0.0.1")).toBe(true);
    expect(isBlockedIp("10.1.2.3")).toBe(true);
    expect(isBlockedIp("172.16.5.5")).toBe(true);
    expect(isBlockedIp("192.168.0.1")).toBe(true);
    expect(isBlockedIp("100.64.0.1")).toBe(true);
    expect(isBlockedIp("169.254.1.1")).toBe(true);
  });
  it("blocks IPv6 loopback, ULA, link-local, and IPv4-mapped metadata", () => {
    expect(isBlockedIp("::1")).toBe(true);
    expect(isBlockedIp("fc00::1")).toBe(true);
    expect(isBlockedIp("fe80::1")).toBe(true);
    expect(isBlockedIp("::ffff:169.254.169.254")).toBe(true);
    expect(isBlockedIp("::ffff:10.0.0.1")).toBe(true);
  });
  it("allows public unicast", () => {
    expect(isBlockedIp("93.184.216.34")).toBe(false); // example.com
    expect(isBlockedIp("2606:2800:220:1:248:1893:25c8:1946")).toBe(false);
  });
  it("fails closed on garbage", () => {
    expect(isBlockedIp("not-an-ip")).toBe(true);
    expect(classifyIp("999.1.1.1").reason).toBe("unparseable");
  });
});

describe("safeFetch scheme allowlist (T38)", () => {
  const deps: SafeFetchDeps = { resolve: async () => ["93.184.216.34"], transport: async () => okResponse() };
  for (const bad of ["http://example.com", "file:///etc/passwd", "ftp://example.com", "gopher://x", "data:text/plain,hi"]) {
    it(`rejects ${bad}`, async () => {
      await expect(safeFetch(bad, {}, deps)).rejects.toMatchObject({ reason: "scheme_not_https" });
    });
  }
});

describe("safeFetch DNS-time IP filtering (T39)", () => {
  const transport = async () => okResponse();
  it("blocks a host that resolves to the metadata IP", async () => {
    const deps: SafeFetchDeps = { resolve: async () => ["169.254.169.254"], transport };
    await expect(safeFetch("https://metadata.evil.example", {}, deps)).rejects.toMatchObject({ reason: "metadata" });
  });
  it("blocks a host that resolves to an RFC1918 address", async () => {
    const deps: SafeFetchDeps = { resolve: async () => ["10.0.0.5"], transport };
    await expect(safeFetch("https://internal.evil.example", {}, deps)).rejects.toMatchObject({ reason: "private" });
  });
  it("blocks when ANY resolved address is private (mixed A-record set)", async () => {
    const deps: SafeFetchDeps = { resolve: async () => ["93.184.216.34", "127.0.0.1"], transport };
    await expect(safeFetch("https://mixed.evil.example", {}, deps)).rejects.toMatchObject({ reason: "loopback" });
  });
  it("blocks a bare private IP literal URL", async () => {
    // resolve should short-circuit for a literal, but even via injected resolver the classify blocks.
    const deps: SafeFetchDeps = { resolve: async (h) => [h], transport };
    await expect(safeFetch("https://192.168.1.1/x", {}, deps)).rejects.toMatchObject({ reason: "private" });
  });
});

describe("safeFetch DNS-rebind pinning (T39)", () => {
  it("pins the validated IP and never re-resolves between check and connect", async () => {
    let call = 0;
    // First resolution (the guard's check) returns a public IP; a later resolution would return a
    // private one. Because the guard connects to the PINNED ip, the rebind never takes effect.
    const resolve = vi.fn(async () => {
      call += 1;
      return call === 1 ? ["93.184.216.34"] : ["169.254.169.254"];
    });
    const { calls, transport } = recordingTransport();
    const res = await safeFetch("https://rebind.evil.example", {}, { resolve, transport });
    expect(res.status).toBe(200);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.ip).toBe("93.184.216.34"); // pinned to the checked address, not the rebind
    // The guard resolved exactly once for this hop — no second resolution to be rebound.
    expect(resolve).toHaveBeenCalledTimes(1);
  });
});

describe("safeFetch redirect control (T40)", () => {
  it("re-validates each redirect hop and blocks a redirect to a private IP", async () => {
    const resolve = async (host: string): Promise<string[]> =>
      host === "public.example" ? ["93.184.216.34"] : ["169.254.169.254"];
    const transport = async (target: { url: URL }): Promise<RawResponse> => {
      if (target.url.hostname === "public.example") {
        return { status: 302, headers: { location: "https://metadata.internal/" }, body: new Uint8Array() };
      }
      return okResponse();
    };
    await expect(safeFetch("https://public.example", {}, { resolve, transport })).rejects.toMatchObject({ reason: "metadata" });
  });

  it("enforces the redirect budget", async () => {
    const resolve = async () => ["93.184.216.34"];
    const transport = async (): Promise<RawResponse> => ({
      status: 301,
      headers: { location: "https://public.example/next" },
      body: new Uint8Array(),
    });
    await expect(
      safeFetch("https://public.example", { maxRedirects: 2 }, { resolve, transport }),
    ).rejects.toMatchObject({ reason: "redirect_limit" });
  });

  it("follows a safe redirect to another public host", async () => {
    const resolve = async () => ["93.184.216.34"];
    let hop = 0;
    const transport = async (): Promise<RawResponse> => {
      hop += 1;
      return hop === 1
        ? { status: 302, headers: { location: "https://other.example/final" }, body: new Uint8Array() }
        : okResponse("landed");
    };
    const res = await safeFetch("https://public.example", {}, { resolve, transport });
    expect(res.body).toBe("landed");
    expect(res.finalUrl).toContain("other.example");
  });
});

describe("validateOutboundUrl (BYOM pre-flight, no fetch)", () => {
  it("returns the pinned target for a public https URL", async () => {
    const t = await validateOutboundUrl("https://byom.example/mcp", { resolve: async () => ["93.184.216.34"] });
    expect(t.ip).toBe("93.184.216.34");
    expect(t.servername).toBe("byom.example");
  });
  it("throws for non-https and for private targets", async () => {
    await expect(validateOutboundUrl("http://byom.example", { resolve: async () => ["93.184.216.34"] })).rejects.toBeInstanceOf(SsrfBlockedError);
    await expect(validateOutboundUrl("https://byom.example", { resolve: async () => ["10.0.0.1"] })).rejects.toMatchObject({ reason: "private" });
  });
});
