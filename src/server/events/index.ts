/**
 * Events barrel (CA2 owns the outbox core; CA8/CA9 register handlers). CA9 additionally adds
 * `handlers/webhook.ts` and CA8 adds `handlers/summary.ts` under this directory.
 */

export * from "./types";
export * from "./outbox";
