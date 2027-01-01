import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, test } from "vitest";
import type { Policy } from "@/engine";
import { loadPolicy } from "@/lib/server/policy";
import { openTestDb, rpc, RM, type TestDb } from "./db";
import { runPersona, startSession } from "./flow";

const V1 = readFileSync("policy/policy.v1.json");
const V1_DOC = JSON.parse(V1.toString("utf8"));

let db: TestDb;
beforeAll(async () => {
  db = await openTestDb();
  // A database last seeded before v2 existed: only v1 is registered.
  await rpc(db, "register_baseline_policy", {
    p_actor: "system:seeder",
    p_role: "seeder",
    p_version: "v1",
    p_label: V1_DOC.label,
    p_document: V1_DOC,
    p_content_hash: createHash("sha256").update(V1).digest("hex"),
  });
});
afterAll(async () => db.close());

const rates = (p: Policy) => Object.fromEntries(p.products.map((x) => [x.id, x.rate_annual]));

test("a case opened when only v1 was registered goes on under v2, and v1 keeps its rates", async () => {
  const session = await startSession(db, RM);
  const run = await runPersona(db, RM, session, "p4_trader_wc");
  const [row] = await db.query<{ policy_version: string }>("select policy_version from public.decisions where id = $1", [run.decision_id]);
  expect(row!.policy_version).toBe("v2");

  const v1 = rates(await loadPolicy(db, "v1"));
  expect(v1).toMatchObject({ business_od: 0.115, lafd: 0.075 });
  // v2 changes these two rates and nothing else in the catalogue.
  expect(rates(await loadPolicy(db, "v2"))).toEqual({ ...v1, business_od: 0.135, lafd: 0.085 });
});
