/**
 * npm run portfolio "<path to applicants.csv>" — run an applicant file
 * through the decision engine under the current policy.
 *
 * Writes docs/portfolio-run.md and lib/portfolio-run.json (the same totals,
 * safe to commit; the app's Portfolio results page reads the JSON) and
 * portfolio-output/decisions.csv (one line per applicant, git-ignored). The
 * input file is never copied into the repo. No database, no network.
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { BASELINE } from "@/lib/baseline";
import type { PortfolioReport, PortfolioSection } from "@/lib/portfolio-report";
import { ASSUMPTIONS, COLUMNS, runApplicant, type ApplicantRow, type PortfolioOutcome, type PortfolioResult } from "@/sim/portfolio";

const AS_OF = "2027-01-01T00:00:00Z"; // fixed, so the same file always gives the same report

function parseCsv(text: string): ApplicantRow[] {
  if (text.includes('"')) throw new Error("INPUT: quoted CSV fields are not supported");
  const [head, ...lines] = text.replace(/^\uFEFF/, "").trim().split(/\r?\n/);
  const cols = head!.split(",");
  const missing = COLUMNS.filter((c) => !cols.includes(c));
  if (missing.length) throw new Error(`INPUT: the file has no column ${missing.join(", ")}`);
  return lines.map((line, i) => {
    const v = line.split(",");
    if (v.length !== cols.length) throw new Error(`INPUT: line ${i + 2} has ${v.length} fields, expected ${cols.length}`);
    return Object.fromEntries(cols.map((c, j) => [c, v[j]])) as ApplicantRow;
  });
}

type Item = { row: ApplicantRow; r: PortfolioResult };
const int = (n: number) => Math.round(n).toLocaleString("en-IN");
const pct = (a: number, b: number) => (b === 0 ? "n/a" : `${((100 * a) / b).toFixed(1)}%`);
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length === 0 ? 0 : s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};
const table = (head: string[], rows: string[][]) =>
  [`| ${head.join(" | ")} |`, `|${head.map((_, i) => (/^[₹\d–]/.test(String(rows[0]?.[i])) && i > 0 ? "---:" : "---")).join("|")}|`, ...rows.map((r) => `| ${r.join(" | ")} |`)].join("\n");
const defaults = (xs: Item[]) => xs.filter((x) => x.row.default_flag === "1").length;
const groupBy = (xs: Item[], key: (x: Item) => string) => {
  const m = new Map<string, Item[]>();
  for (const x of xs) {
    const k = key(x);
    const g = m.get(k);
    if (g) g.push(x);
    else m.set(k, [x]);
  }
  return [...m.entries()].sort(([a], [b]) => a.localeCompare(b));
};

const LABEL: Record<PortfolioOutcome, string> = {
  offer: "Offer",
  refer: "Refer to a credit officer",
  need_more_data: "Need more data",
  decline: "Decline",
  no_product: "No matching product",
};
const ORDER = Object.keys(LABEL) as PortfolioOutcome[];
const REASON: Record<string, string> = {
  SCORE_LOW_UNSECURED: "Score below 650 (unsecured)",
  SCORE_LOW: "Score below 650 (secured, so referred)",
  SCORE_REFER_BAND: "Score 650–699",
  BELOW_MINIMUM: "Amount asked for, or affordable, is below the product minimum",
  SOURCE_MISSING: "Bureau data missing",
};

function main() {
  const file = process.argv[2];
  if (!file) throw new Error('Usage: npm run portfolio "<path to applicants.csv>"');
  const bytes = readFileSync(file);
  const rows = parseCsv(bytes.toString("utf8"));
  const started = Date.now();
  const all: Item[] = rows.map((row) => ({ row, r: runApplicant(row, BASELINE, AS_OF) }));
  const seconds = ((Date.now() - started) / 1000).toFixed(0);

  const of = (o: PortfolioOutcome, xs = all) => xs.filter((x) => x.r.outcome === o);
  const offers = of("offer");
  const offered = (x: Item) => x.r.decision!.offered!;
  const asked = (x: Item) => Number(x.row.loan_amount_requested_inr);
  const isAssessed = (x: Item) => x.r.outcome !== "no_product" && x.r.outcome !== "need_more_data";
  const assessed = all.filter(isAssessed);
  const full = offers.filter((x) => offered(x).amount >= Math.floor(asked(x) / 1000) * 1000);
  const mix = (xs: Item[]) => ORDER.map((o) => pct(of(o, xs).length, xs.length));
  const reasonRows = (["refer", "decline"] as const).flatMap((o) => {
    const counts = new Map<string, number>();
    for (const x of of(o))
      for (const { code } of x.r.decision!.reasons) {
        // A decline also carries the referral points it picked up on the way; only what stopped it belongs here.
        if (o === "decline" && code !== "SCORE_LOW_UNSECURED" && code !== "BELOW_MINIMUM") continue;
        counts.set(code, (counts.get(code) ?? 0) + 1);
      }
    return [...counts].sort((a, b) => b[1] - a[1]).map(([code, n]) => [LABEL[o], REASON[code] ?? code, int(n)]);
  });
  const products = BASELINE.products.map((p) => {
    const tested = all.filter((x) => x.r.decision?.products.some((e) => e.product_id === p.id));
    const won = offers.filter((x) => offered(x).product_id === p.id);
    const won$ = won.map((x) => offered(x).amount);
    return [
      p.name, `${(p.rate_annual * 100).toFixed(2)}%`, int(tested.length), int(won.length),
      won.length ? `₹${int(median(won$))}` : "–", won.length ? `₹${(won$.reduce((a, b) => a + b, 0) / 1e7).toFixed(1)} crore` : "–",
    ];
  });
  const scoreBand = ({ row }: Item) => {
    const s = Number(row.cibil_score);
    return s >= 750 ? "750 and above" : s >= 700 ? "700–749" : s >= 650 ? "650–699" : "300–649";
  };
  const late = ({ row }: Item) => (Number(row.late_payments_last_12m) >= 3 ? "3 or more" : row.late_payments_last_12m);

  const sections: PortfolioSection[] = [
    {
      title: "Outcomes",
      head: ["Outcome", "Applicants", "Share", "Defaulted in the file"],
      rows: ORDER.map((o) => [LABEL[o], int(of(o).length), pct(of(o).length, all.length), pct(defaults(of(o)), of(o).length)]),
      after: [
        `Across all applicants, ${pct(defaults(all), all.length)} defaulted. The engine never sees that column; it is used here only to check the decisions afterwards. Treat that check with care: if the file is computer-generated, its defaults were probably generated from the same credit scores the policy uses, so a good result here says little about real borrowers.`,
        `Of the ${int(offers.length)} offers, ${int(full.length)} (${pct(full.length, offers.length)}) cover the full amount asked for, to the nearest ₹1,000 below. The rest are reduced to what the applicant can afford.`,
      ],
    },
    {
      title: "Why applicants were referred or declined",
      head: ["Outcome", "Reason", "Applicants"],
      rows: reasonRows,
      after: ["An applicant can have more than one reason."],
    },
    {
      title: "Products",
      head: ["Product", "Demo rate", "Applicants tested", "Offers", "Median offer", "Total offered"],
      rows: products,
      after: [`The file is about personal loans, so it can only test the products with a number above zero in "Applicants tested".`],
    },
    {
      title: "By customer type",
      head: ["Customer type", "Applicants", ...ORDER.map((o) => LABEL[o])],
      rows: groupBy(all, (x) => x.r.customerType.replace("_", "-")).map(([k, xs]) => [k, int(xs.length), ...mix(xs)]),
    },
    {
      title: "By credit score",
      head: ["Score", "Applicants", "Defaulted in the file", "Offer rate (of those assessed)"],
      rows: groupBy(all, scoreBand).map(([k, xs]) => {
        const a = xs.filter(isAssessed);
        return [k, int(xs.length), pct(defaults(xs), xs.length), pct(of("offer", a).length, a.length)];
      }),
    },
    {
      title: "Late payments among offers",
      before: "The policy shows late payments on the insight sheet but has no rule that acts on them. This is how the offers split:",
      head: ["Late payments in 12 months", "Offers", "Defaulted in the file"],
      rows: groupBy(offers, late).map(([k, xs]) => [k, int(xs.length), pct(defaults(xs), xs.length)]),
    },
    {
      title: "Offer rate by gender",
      before: "Gender is not an input to the engine. Shown as a fairness check, for applicants who could be assessed:",
      head: ["Gender", "Assessed", "Offer rate"],
      rows: groupBy(assessed, (x) => x.row.gender).map(([k, xs]) => [k, int(xs.length), pct(of("offer", xs).length, xs.length)]),
    },
  ];
  const report: PortfolioReport = {
    applicants: all.length,
    policy_version: BASELINE.version,
    as_of: AS_OF.slice(0, 10),
    outcomes: ORDER.map((o) => ({ label: LABEL[o], count: of(o).length })),
    sections,
    assumptions: [...ASSUMPTIONS],
  };
  // The Portfolio results page reads this file; the Markdown below says the same.
  writeFileSync("lib/portfolio-run.json", JSON.stringify(report, null, 2) + "\n");

  const md = [
    `# Portfolio run: ${int(all.length)} applicants through the decision engine`,
    `Generated by \`npm run portfolio\`; do not edit by hand. Policy **${BASELINE.version}** (${BASELINE.label}), decided as of ${report.as_of}.`,
    `Input: \`${path.basename(file)}\`, ${int(all.length)} rows, SHA-256 \`${createHash("sha256").update(bytes).digest("hex").slice(0, 16)}…\`. The file itself is not in this repo: its source and licence are not confirmed. Only totals are published here.`,
    ...sections.flatMap((x) => [`## ${x.title}`, ...(x.before ? [x.before] : []), table(x.head, x.rows), ...(x.after ?? [])]),
    "## Assumptions",
    ASSUMPTIONS.map((a) => `- ${a}`).join("\n"),
  ].join("\n\n");
  writeFileSync("docs/portfolio-run.md", md + "\n");

  mkdirSync("portfolio-output", { recursive: true });
  writeFileSync(
    "portfolio-output/decisions.csv",
    ["applicant_id,outcome,product,amount,tenure_months,emi,reasons", ...all.map(({ row, r }) => {
      const o = r.decision?.offered;
      return [row.applicant_id, r.outcome, o?.product_id ?? "", o?.amount ?? "", o?.tenure_months ?? "", o?.emi ?? "", r.decision?.reasons.map((x) => x.code).join(";") ?? ""].join(",");
    })].join("\n") + "\n",
  );
  console.log(`${int(all.length)} applicants in ${seconds} s: ${ORDER.map((o) => `${LABEL[o]} ${int(of(o).length)}`).join(", ")}.`);
  console.log("Wrote docs/portfolio-run.md, lib/portfolio-run.json and portfolio-output/decisions.csv");
}

try {
  main();
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
}
