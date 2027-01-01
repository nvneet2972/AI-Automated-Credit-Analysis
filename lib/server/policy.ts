/**
 * The baseline policy (v2). Its row stores a SHA-256 of policy.v2.json's
 * bytes, checked at every seeding, lock and evaluation (D26): if the file
 * changed without a new version, registration fails instead of silently
 * drifting. To change a value, add the next policy.vN.json; earlier files
 * stay as the record of what past decisions were made under.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { parsePolicy, type Policy } from "@/engine";
import { callRpc, SEEDER, type SqlClient } from "./db";

const FILE = path.join(process.cwd(), "policy", "policy.v2.json");

export function baselinePolicyFile() {
  const bytes = readFileSync(FILE);
  const document = JSON.parse(bytes.toString("utf8")) as { version: string; label: string };
  return { document, contentHash: createHash("sha256").update(bytes).digest("hex") };
}

/** Register (or confirm) the baseline policy; returns its version. */
export async function ensureBaselinePolicy(db: SqlClient): Promise<string> {
  const { document, contentHash } = baselinePolicyFile();
  await callRpc(db, "register_baseline_policy", {
    ...SEEDER,
    p_version: document.version,
    p_label: document.label,
    p_document: document,
    p_content_hash: contentHash,
  });
  return document.version;
}

/** The current baseline, registered first so cases opened under an earlier version can go on. */
export async function loadBaselinePolicy(db: SqlClient): Promise<Policy> {
  return loadPolicy(db, await ensureBaselinePolicy(db));
}

export async function loadPolicy(db: SqlClient, version: string): Promise<Policy> {
  const [row] = await db.query<{ document: unknown }>("select document from public.policies where version = $1", [version]);
  if (!row) throw new Error(`policy ${version} is not registered`);
  return parsePolicy(row.document);
}
