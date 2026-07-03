/**
 * secretService (CA2) — the WRITE-ONLY secret API. Integration credentials can be SET and their
 * presence META can be read (`hasSecret` + a last-4 hint), but the plaintext is NEVER returned by
 * any read endpoint. Storage is envelope-encrypted (`LocalSecretCipher`): ciphertext + iv + tag +
 * keyId land on the `Secret` row; a DB dump shows only ciphertext.
 *
 * Decryption exists solely for internal connector use (`readSecretForConnector`), gated on admin,
 * and is deliberately NOT surfaced through REST/MCP (see blueprint §B.6 exclusions).
 */

import { z } from "zod";
import { runMutation } from "./kernel";
import { can, type AuthContext } from "../auth/types";
import { ForbiddenError, NotFoundError } from "./errors";
import { getRuntime } from "./runtime";
import { localSecretCipher } from "../auth/secretCipher";

interface IntegrationRow {
  id: string;
  workspaceId: string;
  hasSecret: boolean;
}
interface SecretRow {
  id: string;
  workspaceId: string;
  integrationId: string;
  ciphertext: string;
  keyId: string;
  iv: string;
  tag: string;
}

const setSchema = z.object({
  integrationId: z.string().min(1),
  plaintext: z.string().min(1),
});
export type SetSecretArgs = z.infer<typeof setSchema>;

export interface SecretMeta {
  hasSecret: boolean;
  keyId: string | null;
  /** Last 4 chars of the plaintext, surfaced ONCE at set time. Never re-derivable from storage. */
  hintLast4?: string;
}

/**
 * Store (or replace) the secret for an integration. Admin-only. Encrypts with the per-workspace
 * DEK, replaces any prior secret rows, flips `Integration.hasSecret`, and audits the action
 * WITHOUT the value (only a reference). Returns presence meta + a transient last-4 hint.
 */
export async function setSecret(ctx: AuthContext, args: SetSecretArgs): Promise<SecretMeta> {
  return runMutation<SetSecretArgs, SecretMeta>({
    ctx,
    permission: "admin",
    action: "integration.secret_set",
    auditObjectType: "Secret",
    schema: setSchema,
    rawArgs: args,
    object: { type: "Integration", id: args.integrationId },
    mutate: async (tx, a, rt) => {
      const integration = await tx.findById<IntegrationRow>("Integration", ctx.workspaceId, a.integrationId);
      if (!integration) throw new NotFoundError("Integration", a.integrationId);

      // Replace any existing secret rows for this integration.
      const prior = await tx.findMany<SecretRow>("Secret", ctx.workspaceId, { integrationId: a.integrationId });
      for (const s of prior) await tx.deleteById("Secret", ctx.workspaceId, s.id);

      const sealed = localSecretCipher.seal(ctx.workspaceId, a.plaintext);
      const secretId = rt.idGen.next();
      await tx.create<SecretRow>("Secret", ctx.workspaceId, {
        id: secretId,
        integrationId: a.integrationId,
        ciphertext: sealed.ciphertext,
        keyId: sealed.keyId,
        iv: sealed.iv,
        tag: sealed.tag,
      });
      await tx.updateById("Integration", ctx.workspaceId, a.integrationId, { hasSecret: true });

      const hintLast4 = a.plaintext.slice(-4);
      return {
        // The audit + event carry only references — never the value.
        result: { hasSecret: true, keyId: sealed.keyId, hintLast4 },
        objectId: secretId,
        afterRef: `Secret:${secretId}`,
        events: [
          { type: "integration.secret_set", entityType: "Integration", entityId: a.integrationId, payload: { keyId: sealed.keyId } },
        ],
      };
    },
  }) as Promise<SecretMeta>;
}

/** Read presence META only (no plaintext, ever). Requires view. */
export async function getSecretMeta(ctx: AuthContext, integrationId: string): Promise<SecretMeta> {
  if (!can(ctx, "view", { type: "Integration", id: integrationId })) {
    throw new ForbiddenError("view", "Integration");
  }
  const repo = getRuntime().repo;
  const integration = await repo.findById<IntegrationRow>("Integration", ctx.workspaceId, integrationId);
  if (!integration) throw new NotFoundError("Integration", integrationId);
  const secret = await repo.findFirst<SecretRow>("Secret", ctx.workspaceId, { integrationId });
  return { hasSecret: integration.hasSecret, keyId: secret?.keyId ?? null };
}

/**
 * INTERNAL: decrypt the secret for a connector at sync time. Admin-gated and intentionally not
 * exposed via any transport adapter. Returns null if no secret is set.
 */
export async function readSecretForConnector(ctx: AuthContext, integrationId: string): Promise<string | null> {
  if (!can(ctx, "admin", { type: "Integration", id: integrationId })) {
    throw new ForbiddenError("admin", "Integration");
  }
  const repo = getRuntime().repo;
  const secret = await repo.findFirst<SecretRow>("Secret", ctx.workspaceId, { integrationId });
  if (!secret) return null;
  return localSecretCipher.open(ctx.workspaceId, {
    ciphertext: secret.ciphertext,
    iv: secret.iv,
    tag: secret.tag,
    keyId: secret.keyId,
  });
}
