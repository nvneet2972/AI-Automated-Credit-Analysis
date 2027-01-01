import data from "./portfolio-run.json";

/** One table of the run, with its numbers already formatted. */
export type PortfolioSection = { title: string; before?: string; head: string[]; rows: string[][]; after?: string[] };

/** Totals only: no applicant-level data is ever written here. */
export type PortfolioReport = {
  applicants: number;
  policy_version: string;
  as_of: string;
  outcomes: { label: string; count: number }[];
  sections: PortfolioSection[];
  assumptions: string[];
};

/** The last `npm run portfolio`, as committed. */
export const PORTFOLIO_RUN: PortfolioReport = data;
