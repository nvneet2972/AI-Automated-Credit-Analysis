/**
 * Runs rows of a personal-loan applicant file through the decision engine.
 * Nothing touches the database: this is the engine alone, on fetches built
 * from the row.
 *
 * What the file does not say is never guessed where it would change the
 * answer: a blank EMI or enquiry count means no usable bureau report, so the
 * engine answers "need more data". The remaining assumptions are listed in
 * ASSUMPTIONS and printed in the report.
 *
 * The engine never sees gender, marital status, state, city tier, or the
 * file's own risk score, offered rate and default flag.
 */
import {
  deriveCandidates,
  evaluateCase,
  type CustomerProfile,
  type CustomerType,
  type Decision,
  type FetchInput,
  type NeedLineDraft,
  type Policy,
  type Purpose,
} from "@/engine";

export const COLUMNS = [
  "applicant_id", "age", "gender", "employment_type", "monthly_income_inr", "existing_emi_monthly_inr",
  "credit_utilization_ratio_pct", "num_credit_inquiries_last_6m", "late_payments_last_12m", "loan_amount_requested_inr",
  "loan_tenure_months", "loan_purpose", "collateral_provided", "cibil_score", "interest_rate_offered_pct", "default_flag",
] as const;

export type ApplicantRow = Record<(typeof COLUMNS)[number], string>;

export const ASSUMPTIONS = [
  "The stated income is treated as verified and steady for 12 months (salary credits for salaried applicants, the tax return for self-employed ones).",
  "A blank existing EMI or enquiry count is treated as a missing bureau report, so the engine asks for more data.",
  "For a vehicle purchase, the loan asked for is taken as 80% of the vehicle price. The file has no price.",
  "\"Collateral provided: Yes\" does not say what the collateral is, so no property or FD loan is tested.",
  "KYC is taken as passed, with no fraud, wilful-defaulter or 90-day-overdue flag. The file has no such columns.",
] as const;

const CUSTOMER_TYPE: Record<string, CustomerType> = {
  "Salaried - Private": "salaried",
  "Salaried - Government": "salaried",
  "Salaried - PSU": "salaried",
  "Self-Employed Professional": "self_employed",
  "Business Owner": "proprietor",
};

const PURPOSE: Record<string, Purpose> = {
  "Personal Expense": "personal_expense",
  Wedding: "personal_expense",
  "Home Renovation": "personal_expense",
  "Medical Emergency": "personal_expense",
  Education: "personal_expense",
  "Debt Consolidation": "personal_expense",
  "Vehicle Purchase": "car_purchase",
  "Business Expansion": "business_expansion",
};

function lookup<T>(map: Record<string, T>, key: string, column: string): T {
  const v = map[key];
  if (v === undefined) throw new Error(`INPUT: unknown ${column} "${key}"`);
  return v;
}

function num(row: ApplicantRow, column: keyof ApplicantRow): number {
  const v = Number(row[column]);
  if (row[column].trim() === "" || !Number.isFinite(v)) throw new Error(`INPUT: ${row.applicant_id} has no usable ${column}`);
  return v;
}

export type PortfolioOutcome = Decision["outcome"] | "no_product";
export type PortfolioResult = { customerType: CustomerType; outcome: PortfolioOutcome; decision: Decision | null };

export function runApplicant(row: ApplicantRow, policy: Policy, asOf: string): PortfolioResult {
  const customerType = lookup(CUSTOMER_TYPE, row.employment_type, "employment_type");
  const purpose = lookup(PURPOSE, row.loan_purpose, "loan_purpose");
  const income = Math.round(num(row, "monthly_income_inr"));
  const amount = Math.round(num(row, "loan_amount_requested_inr"));
  const price = purpose === "car_purchase" ? Math.ceil(amount / 0.8) : null;
  const draft: NeedLineDraft = {
    id: row.applicant_id,
    need_type: "borrow",
    purpose,
    named_product: null,
    named_product_id: null,
    amount,
    tenure_months: num(row, "loan_tenure_months"),
    asset_price: price,
    own_contribution: price === null ? null : price - amount,
    collateral: null,
  };
  const { candidates, requiredSources } = deriveCandidates(draft, customerType, policy);
  if (candidates.length === 0) return { customerType, outcome: "no_product", decision: null };

  const year = Number(asOf.slice(0, 4));
  const profile: CustomerProfile = {
    customer_type: customerType,
    date_of_birth: `${year - num(row, "age")}-01-01`,
    kyc_passed: true,
    declared: { monthly_income: income, annual_turnover: null },
  };
  const bureauKnown = row.existing_emi_monthly_inr.trim() !== "" && row.num_credit_inquiries_last_6m.trim() !== "";
  const emi = bureauKnown ? Math.round(num(row, "existing_emi_monthly_inr")) : 0;
  const fetches: FetchInput[] = [];
  const add = (source: FetchInput["source"], payload: unknown) =>
    fetches.push({ id: `${row.applicant_id}-${source}`, source, fetched_at: asOf, payload });

  if (bureauKnown) {
    add("bureau", {
      score: num(row, "cibil_score"),
      wilful_defaulter: false,
      fraud_flag: false,
      sanctions_match: false,
      dpd30_last_12m: num(row, "late_payments_last_12m"),
      dpd90_last_36m: false,
      writeoff_or_settlement: false,
      enquiries_last_6m: num(row, "num_credit_inquiries_last_6m"),
      // Only the ratio is known; the scale does not matter to any rule.
      card_balance: Math.round(num(row, "credit_utilization_ratio_pct") * 1000),
      card_limit: 100_000,
      active_emis: emi > 0 ? [{ lender_type: "not stated", emi }] : [],
    });
  }
  add("aa_statements", {
    // The 12 months before asOf. Spending and balances are unknown, so the
    // emergency buffer is left out rather than computed from a made-up figure.
    months: Array.from({ length: 12 }, (_, i) => ({
      month: new Date(Date.UTC(year, Number(asOf.slice(5, 7)) - 2 - i, 1)).toISOString().slice(0, 7),
      credits: income,
      debits: 0,
      salary_credit: customerType === "salaried" ? income : null,
      emi_debits: emi,
      closing_balance: 0,
      bounces: 0,
    })),
  });
  if (customerType === "salaried") add("epfo_salary", { employer: "not stated", monthly_net_salary: income });
  else
    add("itr", {
      assessment_year: `${year - 1}-${String(year).slice(2)}`,
      total_income: income * 12,
      business_turnover: null,
      profit_after_tax: null,
      depreciation: null,
      interest_paid: null,
    });

  const { decision } = evaluateCase({
    needLine: { ...draft, candidate_products: candidates, required_sources: requiredSources },
    customerProfile: profile,
    fetches,
    policy,
    asOf,
  });
  return { customerType, outcome: decision.outcome, decision };
}
