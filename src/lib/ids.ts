/**
 * Injectable id generation. Domain logic must NEVER call `crypto.randomUUID()` or
 * `Math.random()` directly (ESLint enforces this); it receives an `IdGen` so tests and
 * the deterministic seed produce stable, reproducible ids.
 */

import { sha256 } from "@noble/hashes/sha2";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils";

export interface IdGen {
  /** Return the next unique id. */
  next(): string;
}

/**
 * Real id generator. Use only at the composition root / request boundary.
 * Backed by the platform CSPRNG.
 */
export const systemIdGen: IdGen = {
  next: () => crypto.randomUUID(),
};

/**
 * Deterministic, cuid-like id generator for tests and seeds. Derives each id from a
 * `sha256(seed + ":" + counter)` so two runs with the same seed emit byte-identical ids.
 * The `c` prefix + 24 lowercase base16 chars mimics the shape of a cuid without collisions
 * for the small, bounded id counts a seed produces.
 */
export function seededIdGen(seed: string): IdGen {
  let counter = 0;
  return {
    next: () => {
      const digest = sha256(utf8ToBytes(`${seed}:${counter}`));
      counter += 1;
      return `c${bytesToHex(digest).slice(0, 24)}`;
    },
  };
}
