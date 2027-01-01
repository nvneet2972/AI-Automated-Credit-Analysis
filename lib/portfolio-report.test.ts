import { describe, expect, test } from "vitest";
import { BASELINE } from "./baseline";
import { PORTFOLIO_RUN as run } from "./portfolio-report";

describe("published portfolio run", () => {
  test("was made under the current policy (rerun npm run portfolio after a new version)", () => {
    expect(run.policy_version).toBe(BASELINE.version);
    const rates = run.sections.find((s) => s.title === "Products")?.rows.map((r) => r[1]);
    expect(rates).toEqual(BASELINE.products.map((p) => `${(p.rate_annual * 100).toFixed(2)}%`));
  });

  test("accounts for every applicant once", () => {
    expect(run.outcomes.reduce((n, o) => n + o.count, 0)).toBe(run.applicants);
  });

  test("holds totals only, no applicant ids", () => {
    expect(JSON.stringify(run)).not.toMatch(/APP\d/);
  });

  test("every row fills its table", () => {
    for (const s of run.sections) for (const r of s.rows) expect(r, s.title).toHaveLength(s.head.length);
  });
});
