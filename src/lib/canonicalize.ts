/**
 * Stable, deterministic JSON stringify. Object keys are sorted recursively so that
 * two structurally-equal values always produce byte-identical strings — required for
 * the audit hash chain, mock-AI request signatures, and seed row hashing.
 *
 * Rules:
 *  - Object keys sorted lexicographically (by UTF-16 code unit, JS default).
 *  - Arrays preserve order (order is significant).
 *  - `undefined`, functions, and symbols are omitted from objects (like JSON.stringify)
 *    and rendered as `null` inside arrays (like JSON.stringify).
 *  - Non-finite numbers (NaN, Infinity) are rejected — they have no canonical form.
 *  - No support for cyclic structures (throws via recursion guard).
 */

export function canonicalize(value: unknown): string {
  return encode(value, new Set());
}

function encode(value: unknown, seen: Set<object>): string {
  if (value === null) return "null";

  const t = typeof value;

  if (t === "number") {
    if (!Number.isFinite(value as number)) {
      throw new TypeError(`canonicalize: non-finite number is not serializable: ${value}`);
    }
    return JSON.stringify(value);
  }

  if (t === "string" || t === "boolean") {
    return JSON.stringify(value);
  }

  if (t === "bigint") {
    // BigInt has no JSON form; encode as a decimal string to stay deterministic.
    return JSON.stringify((value as bigint).toString());
  }

  if (t === "undefined" || t === "function" || t === "symbol") {
    // Callers should not pass these at the top level; arrays map them to null,
    // objects drop them. At top level we mirror JSON.stringify(undefined) → undefined,
    // but a string is required, so emit "null" for safety.
    return "null";
  }

  if (value instanceof Date) {
    return JSON.stringify(value.toISOString());
  }

  if (Array.isArray(value)) {
    if (seen.has(value)) throw new TypeError("canonicalize: circular reference");
    seen.add(value);
    const parts = value.map((item) => {
      const it = typeof item;
      if (item === undefined || it === "function" || it === "symbol") return "null";
      return encode(item, seen);
    });
    seen.delete(value);
    return `[${parts.join(",")}]`;
  }

  if (t === "object") {
    const obj = value as Record<string, unknown>;
    if (seen.has(obj)) throw new TypeError("canonicalize: circular reference");
    seen.add(obj);
    const keys = Object.keys(obj).sort();
    const parts: string[] = [];
    for (const key of keys) {
      const v = obj[key];
      const vt = typeof v;
      if (v === undefined || vt === "function" || vt === "symbol") continue;
      parts.push(`${JSON.stringify(key)}:${encode(v, seen)}`);
    }
    seen.delete(obj);
    return `{${parts.join(",")}}`;
  }

  throw new TypeError(`canonicalize: unsupported type: ${t}`);
}
