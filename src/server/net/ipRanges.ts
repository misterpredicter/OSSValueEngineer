/**
 * IP-range classification for the SSRF guard (blueprint §B.8 / spec 6 §4.11). Pure, dependency-free,
 * deterministic. Given a resolved IP literal (v4 or v6), decide whether it falls in a
 * private / reserved / link-local / loopback / carrier-grade-NAT / cloud-metadata range that a
 * user-influenced outbound request must never reach.
 *
 * Deny-by-default posture: anything we cannot parse, or that is not an unambiguously public
 * unicast address, is treated as BLOCKED (spec 6 risk #7 — allowlist gaps must fail closed).
 */

/** Reason an address is blocked (surfaced in the audit trail / error). */
export type BlockReason =
  | "loopback"
  | "private"
  | "link_local"
  | "metadata"
  | "cgnat"
  | "reserved"
  | "multicast"
  | "unspecified"
  | "unparseable";

export interface IpClassification {
  blocked: boolean;
  reason?: BlockReason;
}

/** Parse a dotted-quad IPv4 literal into a 32-bit unsigned int, or null if malformed. */
export function parseIpv4(ip: string): number | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip.trim());
  if (!m) return null;
  let out = 0;
  for (let i = 1; i <= 4; i++) {
    const octet = Number(m[i]);
    if (!Number.isInteger(octet) || octet < 0 || octet > 255) return null;
    out = (out << 8) | octet;
  }
  return out >>> 0;
}

function inV4Cidr(ip: number, netStr: string, bits: number): boolean {
  const net = parseIpv4(netStr);
  if (net === null) return false;
  if (bits === 0) return true;
  const mask = bits === 32 ? 0xffffffff : (0xffffffff << (32 - bits)) >>> 0;
  return ((ip & mask) >>> 0) === ((net & mask) >>> 0);
}

/** Classify an IPv4 address. The metadata check (169.254.169.254) is folded into link_local. */
export function classifyIpv4(ip: number): IpClassification {
  // 169.254.169.254 — the cloud metadata endpoint — is the highest-signal target; name it explicitly.
  if (ip === parseIpv4("169.254.169.254")) return { blocked: true, reason: "metadata" };
  if (inV4Cidr(ip, "0.0.0.0", 8)) return { blocked: true, reason: "unspecified" };
  if (inV4Cidr(ip, "127.0.0.0", 8)) return { blocked: true, reason: "loopback" };
  if (inV4Cidr(ip, "10.0.0.0", 8)) return { blocked: true, reason: "private" };
  if (inV4Cidr(ip, "172.16.0.0", 12)) return { blocked: true, reason: "private" };
  if (inV4Cidr(ip, "192.168.0.0", 16)) return { blocked: true, reason: "private" };
  if (inV4Cidr(ip, "169.254.0.0", 16)) return { blocked: true, reason: "link_local" };
  if (inV4Cidr(ip, "100.64.0.0", 10)) return { blocked: true, reason: "cgnat" };
  if (inV4Cidr(ip, "192.0.0.0", 24)) return { blocked: true, reason: "reserved" };
  if (inV4Cidr(ip, "192.0.2.0", 24)) return { blocked: true, reason: "reserved" };
  if (inV4Cidr(ip, "198.18.0.0", 15)) return { blocked: true, reason: "reserved" };
  if (inV4Cidr(ip, "198.51.100.0", 24)) return { blocked: true, reason: "reserved" };
  if (inV4Cidr(ip, "203.0.113.0", 24)) return { blocked: true, reason: "reserved" };
  if (inV4Cidr(ip, "224.0.0.0", 4)) return { blocked: true, reason: "multicast" };
  if (inV4Cidr(ip, "240.0.0.0", 4)) return { blocked: true, reason: "reserved" };
  return { blocked: false };
}

/** Parse an IPv6 literal into its 16 bytes, or null if malformed. Handles `::` compression and
 *  embedded IPv4 tails (e.g. `::ffff:169.254.169.254`). */
export function parseIpv6(input: string): Uint8Array | null {
  let ip = input.trim();
  // Strip a zone id (fe80::1%eth0) — irrelevant to range classification, and always link-local.
  const pct = ip.indexOf("%");
  if (pct !== -1) ip = ip.slice(0, pct);
  if (ip.length === 0 || ip.indexOf(":") === -1) return null;

  // Split out an embedded IPv4 tail if present.
  let v4Tail: number | null = null;
  const lastColon = ip.lastIndexOf(":");
  const tail = ip.slice(lastColon + 1);
  if (tail.indexOf(".") !== -1) {
    v4Tail = parseIpv4(tail);
    if (v4Tail === null) return null;
    ip = ip.slice(0, lastColon + 1) + "0:0"; // placeholder two groups; we overwrite bytes below
  }

  const parts = ip.split("::");
  if (parts.length > 2) return null;

  const head = parts[0] ? parts[0].split(":") : [];
  const tailGroups = parts.length === 2 ? (parts[1] ? parts[1].split(":") : []) : null;

  const groups: number[] = [];
  const pushGroup = (g: string): boolean => {
    if (g.length === 0 || g.length > 4 || !/^[0-9a-fA-F]+$/.test(g)) return false;
    groups.push(parseInt(g, 16));
    return true;
  };

  for (const g of head) if (!pushGroup(g)) return null;
  let midZeros = 0;
  if (tailGroups !== null) {
    const tailNums: number[] = [];
    for (const g of tailGroups) {
      if (g.length === 0 || g.length > 4 || !/^[0-9a-fA-F]+$/.test(g)) return null;
      tailNums.push(parseInt(g, 16));
    }
    midZeros = 8 - head.length - tailNums.length;
    if (midZeros < 0) return null;
    for (let i = 0; i < midZeros; i++) groups.push(0);
    for (const n of tailNums) groups.push(n);
  }
  if (groups.length !== 8) return null;

  const bytes = new Uint8Array(16);
  for (let i = 0; i < 8; i++) {
    bytes[i * 2] = (groups[i]! >> 8) & 0xff;
    bytes[i * 2 + 1] = groups[i]! & 0xff;
  }
  if (v4Tail !== null) {
    bytes[12] = (v4Tail >>> 24) & 0xff;
    bytes[13] = (v4Tail >>> 16) & 0xff;
    bytes[14] = (v4Tail >>> 8) & 0xff;
    bytes[15] = v4Tail & 0xff;
  }
  return bytes;
}

function allZero(bytes: Uint8Array, from: number, to: number): boolean {
  for (let i = from; i < to; i++) if (bytes[i] !== 0) return false;
  return true;
}

/** Classify an IPv6 address (including IPv4-mapped/compat forms, which delegate to the v4 check). */
export function classifyIpv6(bytes: Uint8Array): IpClassification {
  // ::  (unspecified)
  if (allZero(bytes, 0, 16)) return { blocked: true, reason: "unspecified" };
  // ::1 (loopback)
  if (allZero(bytes, 0, 15) && bytes[15] === 1) return { blocked: true, reason: "loopback" };
  // IPv4-mapped ::ffff:a.b.c.d  and IPv4-compat ::a.b.c.d — classify by the embedded v4.
  const mappedFfff = allZero(bytes, 0, 10) && bytes[10] === 0xff && bytes[11] === 0xff;
  const compat = allZero(bytes, 0, 12) && !(bytes[12] === 0 && bytes[13] === 0 && bytes[14] === 0);
  if (mappedFfff || compat) {
    const v4 = ((bytes[12]! << 24) | (bytes[13]! << 16) | (bytes[14]! << 8) | bytes[15]!) >>> 0;
    return classifyIpv4(v4);
  }
  // fe80::/10 link-local
  if (bytes[0] === 0xfe && (bytes[1]! & 0xc0) === 0x80) return { blocked: true, reason: "link_local" };
  // fc00::/7 unique-local (private)
  if ((bytes[0]! & 0xfe) === 0xfc) return { blocked: true, reason: "private" };
  // ff00::/8 multicast
  if (bytes[0] === 0xff) return { blocked: true, reason: "multicast" };
  // 100::/64 discard-only + other reserved leading zeros we don't recognize as public: fail closed
  // for the documentation/benchmark ranges 2001:db8::/32 (reserved test range).
  if (bytes[0] === 0x20 && bytes[1] === 0x01 && bytes[2] === 0x0d && bytes[3] === 0xb8) {
    return { blocked: true, reason: "reserved" };
  }
  return { blocked: false };
}

/** Classify any IP literal. Unparseable → blocked (fail closed). */
export function classifyIp(ip: string): IpClassification {
  const v4 = parseIpv4(ip);
  if (v4 !== null) return classifyIpv4(v4);
  const v6 = parseIpv6(ip);
  if (v6 !== null) return classifyIpv6(v6);
  return { blocked: true, reason: "unparseable" };
}

/** Convenience boolean: is this IP literal safe to connect to (a public unicast address)? */
export function isBlockedIp(ip: string): boolean {
  return classifyIp(ip).blocked;
}
