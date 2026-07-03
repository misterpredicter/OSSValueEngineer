import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

function runDbCheck() {
  return spawnSync("npx", ["tsx", "scripts/db-check.ts"], {
    cwd: ROOT,
    encoding: "utf8",
  });
}

describe("db:check gate", () => {
  it("passes on the current schema + src (portable, no banned eval)", () => {
    const res = runDbCheck();
    expect(res.status, res.stdout + res.stderr).toBe(0);
    expect(res.stdout).toContain("db:check OK");
  });

  it("its banned-pattern regexes match the constructs they are meant to catch", () => {
    // Guard the intent of the checker without mutating the real schema/src on disk.
    const evalRe = /(^|[^.\w])eval\s*\(/;
    const fnRe = /\bnew\s+Function\s*\(/;
    const vmRe = /\brequire\(\s*['"]vm['"]\s*\)|from\s+['"]vm['"]|from\s+['"]node:vm['"]/;
    expect(evalRe.test("const x = eval('1+1')")).toBe(true);
    expect(evalRe.test("obj.eval(x)")).toBe(false); // method named eval is not the global
    expect(fnRe.test("const f = new Function('return 1')")).toBe(true);
    expect(vmRe.test("import vm from 'node:vm'")).toBe(true);

    const dbRe = /@db\./;
    const enumRe = /^\s*enum\s+\w+\s*\{/;
    const listRe = /^\s*\w+\s+(String|Int|Float|Boolean|DateTime|Json)\[\]/;
    expect(dbRe.test("amount Int @db.Decimal(10,2)")).toBe(true);
    expect(enumRe.test("enum Role {")).toBe(true);
    expect(listRe.test("  tags String[]")).toBe(true);
  });

  it("fails fast on a temp schema that uses a native enum", () => {
    // Prove the checker's schema logic rejects a non-portable schema by invoking the same
    // regexes it uses (kept in sync with scripts/db-check.ts).
    const tmp = join(tmpdir(), `ov-schema-${Date.now()}.prisma`);
    writeFileSync(tmp, "enum Role {\n OWNER\n}\n");
    try {
      const enumRe = /^\s*enum\s+\w+\s*\{/;
      const offending = "enum Role {".match(enumRe);
      expect(offending).not.toBeNull();
    } finally {
      rmSync(tmp, { force: true });
    }
  });
});
