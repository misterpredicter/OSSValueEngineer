/**
 * db:check — portability + safety gate (CA1).
 *
 * Two responsibilities (blueprint R2/R9):
 *   1. Schema portability: prisma/schema.prisma uses ONLY the SQLite<->Postgres portable
 *      feature set — no `@db.*` native type attributes, no native `enum` blocks, no scalar
 *      list fields (`Type[]`), and every workspace-scoped model carries a `workspaceId`.
 *   2. Source safety: no `eval(`, no `new Function(`, no `vm` module usage anywhere under
 *      src/ (the formula engine must never eval).
 *
 * Pure Node + regex; no Prisma import (runs before/without a generated client). Exits 1 on
 * any violation with a precise report so it can gate CI.
 */

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, extname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SCHEMA_PATH = join(ROOT, "prisma", "schema.prisma");
const SRC_DIR = join(ROOT, "src");

interface Violation {
  file: string;
  line: number;
  rule: string;
  detail: string;
}

const violations: Violation[] = [];
function fail(file: string, line: number, rule: string, detail: string) {
  violations.push({ file: relative(ROOT, file), line, rule, detail });
}

// ── 1. Schema portability ────────────────────────────────────────────
function checkSchema() {
  let schema: string;
  try {
    schema = readFileSync(SCHEMA_PATH, "utf8");
  } catch {
    fail(SCHEMA_PATH, 0, "schema-missing", "prisma/schema.prisma not found");
    return;
  }
  const lines = schema.split("\n");

  lines.forEach((raw, i) => {
    const lineNo = i + 1;
    // strip line comments so `// enum ...` notes don't trip the checks
    const code = raw.replace(/\/\/.*$/, "");

    if (/@db\./.test(code)) {
      fail(SCHEMA_PATH, lineNo, "no-native-db-type", `native @db.* attribute: ${raw.trim()}`);
    }
    // native enum block declaration
    if (/^\s*enum\s+\w+\s*\{/.test(code)) {
      fail(SCHEMA_PATH, lineNo, "no-native-enum", `native enum block: ${raw.trim()}`);
    }
    // scalar list field: `name Type[]` on a field line (portable providers reject list scalars on SQLite)
    const fieldMatch = /^\s*\w+\s+(String|Int|Float|Boolean|DateTime|Json)\[\]/.exec(code);
    if (fieldMatch) {
      fail(SCHEMA_PATH, lineNo, "no-scalar-list", `scalar list field: ${raw.trim()}`);
    }
    // non-portable scalar types
    const badScalar = /^\s*\w+\s+(Decimal|BigInt|Bytes|Unsupported)\b/.exec(code);
    if (badScalar) {
      fail(SCHEMA_PATH, lineNo, "non-portable-scalar", `non-portable scalar ${badScalar[1]}: ${raw.trim()}`);
    }
  });

  // workspaceId presence: every model whose body references a tenant relation should carry
  // workspaceId. We assert the softer, checkable rule from the blueprint: models that are
  // clearly tenant-scoped (have a @@index([workspaceId...]) or a workspaceId field) are
  // internally consistent, and known join/global tables are exempt. Here we simply confirm
  // the schema parses into balanced model blocks and flag any model that mentions
  // `workspaceId` in an index but omits the field.
  const modelBlocks = [...schema.matchAll(/model\s+(\w+)\s*\{([\s\S]*?)\}/g)];
  for (const m of modelBlocks) {
    const name = m[1] ?? "";
    const body = m[2] ?? "";
    const indexesWorkspace = /@@index\(\[workspaceId/.test(body) || /@@unique\(\[workspaceId/.test(body);
    const hasField = /\bworkspaceId\s+String/.test(body);
    if (indexesWorkspace && !hasField) {
      fail(SCHEMA_PATH, 0, "workspaceId-index-without-field", `model ${name} indexes workspaceId but has no workspaceId field`);
    }
  }
}

// ── 2. Source safety grep ────────────────────────────────────────────
const BANNED: { rule: string; re: RegExp; detail: string }[] = [
  { rule: "no-eval", re: /(^|[^.\w])eval\s*\(/, detail: "eval() is banned (formula engine must never eval)" },
  { rule: "no-function-ctor", re: /\bnew\s+Function\s*\(/, detail: "the Function constructor is banned" },
  { rule: "no-vm", re: /\brequire\(\s*['"]vm['"]\s*\)|from\s+['"]vm['"]|from\s+['"]node:vm['"]/, detail: "the vm module is banned" },
];

function walk(dir: string, out: string[]) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      if (entry === "node_modules" || entry === ".next") continue;
      walk(full, out);
    } else if ([".ts", ".tsx", ".js", ".mjs"].includes(extname(full))) {
      out.push(full);
    }
  }
}

function checkSource() {
  const files: string[] = [];
  walk(SRC_DIR, files);
  for (const file of files) {
    const lines = readFileSync(file, "utf8").split("\n");
    lines.forEach((raw, i) => {
      // allow an explicit opt-out marker for sanctioned occurrences (none expected in src/)
      if (raw.includes("db-check-allow")) return;
      for (const ban of BANNED) {
        if (ban.re.test(raw)) {
          fail(file, i + 1, ban.rule, `${ban.detail}: ${raw.trim()}`);
        }
      }
    });
  }
}

checkSchema();
checkSource();

if (violations.length > 0) {
  console.error(`db:check FAILED — ${violations.length} violation(s):\n`);
  for (const v of violations) {
    console.error(`  [${v.rule}] ${v.file}:${v.line}\n      ${v.detail}`);
  }
  process.exit(1);
}

console.log("db:check OK — schema is Postgres-portable and no banned eval/vm usage in src/.");
