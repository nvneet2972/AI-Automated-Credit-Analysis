import { describe, expect, test } from "vitest";
import policyDoc from "@/policy/policy.v2.json";
import { parsePolicy } from "@/engine";
import { runApplicant, type ApplicantRow } from "./portfolio";

const policy = parsePolicy(policyDoc);
const AS_OF = "2027-01-01T00:00:00Z";
const row = (over: Partial<ApplicantRow> = {}): ApplicantRow => ({
  applicant_id: "APP1", age: "35", gender: "Female", employment_type: "Salaried - Private", monthly_income_inr: "60000",
  existing_emi_monthly_inr: "5000.0", credit_utilization_ratio_pct: "30", num_credit_inquiries_last_6m: "1.0", late_payments_last_12m: "0",
  loan_amount_requested_inr: "200000", loan_tenure_months: "36", loan_purpose: "Wedding", collateral_provided: "No", cibil_score: "760",
  interest_rate_offered_pct: "12", default_flag: "0", ...over,
});
const run = (over: Partial<ApplicantRow> = {}) => runApplicant(row(over), policy, AS_OF);

describe("applicant file through the engine", () => {
  test("a prime salaried applicant gets the full personal loan", () => {
    expect(run().decision?.offered).toMatchObject({ product_id: "personal_loan", amount: 200000, tenure_months: 36 });
  });

  test("the stated income and EMI drive the FOIR limit", () => {
    // 50% × 60,000 − 28,000 leaves ₹2,000 a month: 2,000 × 29.4681 (36 months at 13.5%) = ₹58,936, floored to ₹58,000.
    expect(run({ existing_emi_monthly_inr: "28000.0" }).decision?.offered).toMatchObject({ amount: 58000 });
  });

  test("score bands: 700+ offer, 650–699 refer, below 650 decline for unsecured", () => {
    expect([700, 699, 650, 649].map((s) => run({ cibil_score: String(s) }).outcome)).toEqual(["offer", "refer", "refer", "decline"]);
  });

  test("a vehicle purchase is offered the cheaper car loan for the amount asked", () => {
    expect(run({ loan_purpose: "Vehicle Purchase" }).decision?.offered).toMatchObject({ product_id: "car_loan", amount: 200000 });
  });

  test.each(["existing_emi_monthly_inr", "num_credit_inquiries_last_6m"] as const)("a blank %s asks for more data, never assumes zero", (c) => {
    expect(run({ [c]: "" }).outcome).toBe("need_more_data");
  });

  test("a business owner has no matching product without known collateral", () => {
    expect(run({ employment_type: "Business Owner" }).outcome).toBe("no_product");
  });

  test("gender and the file's own outcome columns change nothing", () => {
    expect(run({ gender: "Male", default_flag: "1", interest_rate_offered_pct: "26" })).toEqual(run());
  });

  test("an unknown category or a missing income stops the run", () => {
    expect(() => run({ loan_purpose: "Yacht" })).toThrow(/unknown loan_purpose/);
    expect(() => run({ monthly_income_inr: "" })).toThrow(/no usable monthly_income_inr/);
  });
});
