# AI Automated Credit Analysis

A working demo of a credit process that starts with what the customer needs, not with the product they name. Each offer traces back through one chain: **need → consent → data → insight → rule → decision**.

Everything on screen is synthetic: fictional customers and simulated KYC, consents and data sources. Rates, limits and thresholds are **demo values, not any bank's policy, products or pricing**.

## What it does

The app follows the seven steps of the [SOP](docs/sop-need-first.pdf):

1. **Need intake.** The customer's own words become need lines, proposed by Claude or entered in a guided form, then locked.
2. **KYC.** Simulated.
3. **Consent.** One consent per data source, before any data is fetched.
4. **Data fetch.** Credit bureau, bank statements, salary, tax, GST, land records and more, all simulated.
5. **Insights.** Income, existing EMIs, stability, score and conflicts, each with its source.
6. **Match and decide.** Every suitable product goes through five gates, then the result is offer, refer, need more data or decline. Policy thresholds can be tried as a what-if.
7. **Explain, offer and record.** A Key Fact Statement and the customer's yes or no.

Around the steps there is an invite-only login, a referral queue for credit officers, a compliance dashboard and a tamper-evident audit trail for each demo run.

## Products and demo rates (policy v2)

| Product | Rate a year | Amount | Tenure | Processing fee |
|---|---:|---|---|---:|
| Home loan | 8.75% | ₹5 lakh – ₹5 crore | 5–30 years | 0.5% |
| Loan against property | 10.50% | ₹5 lakh – ₹5 crore | 5–15 years | 1% |
| Personal loan | 13.50% | ₹50,000 – ₹25 lakh | 1–5 years | 2% |
| Car loan | 9.00% | ₹1 lakh – ₹50 lakh | 1–7 years | 0.5% |
| Loan against FD | 8.50% | ₹25,000 – ₹5 crore | 1 month – 10 years | None |
| Business overdraft | 13.50% | ₹2 lakh – ₹2 crore | 1 year | 1% |
| Cash credit | 10.50% | ₹5 lakh – ₹5 crore | 1 year | 1% |
| Term loan (machinery) | 10.75% | ₹5 lakh – ₹2 crore | 3–7 years | 1% |

Version 2 raised two rates after a check against public market rates in January 2027: business overdraft from 11.50% and loan against FD from 7.50%.

**Changing a value:** never edit a published policy file. Add the next `policy/policy.vN.json`, then point `lib/baseline.ts` and `lib/server/policy.ts` at it. The database checks each version by a hash of the file, and past decisions keep the version they were made under.

## Portfolio run: 25,000 applicants

An applicant file of 25,000 personal loan requests was run through the decision engine under policy v2:

| Outcome | Applicants | Share |
|---|---:|---:|
| Offer | 1,694 | 6.8% |
| Refer to a credit officer | 4,768 | 19.1% |
| Need more data | 638 | 2.6% |
| Decline | 14,200 | 56.8% |
| No matching product | 3,700 | 14.8% |

- **Most declines come from the credit score.** 70% of the file scores below 650, the demo's cut-off for unsecured loans.
- **All 3,700 business owners got no match.** The personal loan is not open to them, and the file does not say what collateral they hold.
- **Only personal and car loans were tested.** The file has no data for the other six products.

Full results and assumptions: [docs/portfolio-run.md](docs/portfolio-run.md), and the **Portfolio results** page in the app. The applicant file is not in this repo, because its source and licence are not confirmed. To run it again:

```powershell
npm run portfolio "C:\path\to\applicants.csv"
```

This uses the engine only, with no database or network. Per-applicant results go to `portfolio-output/`, which Git ignores.

## Run it locally

You need Node 22, Docker Desktop and the Supabase CLI.

```powershell
npm install
supabase start
supabase migration up
```

Create `.env.development.local` with the values `supabase status` prints. Env files are ignored by Git; never commit them.

```
SUPABASE_URL=...
SUPABASE_ANON_KEY=...
SUPABASE_SERVICE_ROLE_KEY=...
```

The AI intake also needs `ANTHROPIC_API_KEY` in `.env.local`. Without it, Step 1 uses the guided form.

Invite yourself, then start the app at http://localhost:3000. In PowerShell the `'--'` must be quoted:

```powershell
npm run invite '--' add you@example.com --label "Your name"
npm run dev
```

## Tests

| Command | What it checks |
|---|---|
| `npm test` | Engine, database rules and portfolio mapping, on an in-memory Postgres |
| `npm run e2e` | Login, and the whole demo script in a browser (local app and database) |
| `npm run smoke` | Read-only check of a running site; set `E2E_BASE_URL` and `E2E_EMAIL` for the live one |
| `npm run typecheck`, `npm run lint` | Types and code style |

`npm run eval:intake` scores the AI intake. It makes billed API calls.

## Where things are

| Folder | Contents |
|---|---|
| `engine/` | The decision engine: pure functions, no database or clock |
| `policy/` | Versioned products, rates, thresholds and rules |
| `app/`, `components/` | Next.js screens |
| `lib/server/` | Login, case flow and database access |
| `supabase/` | Migrations and database tests |
| `sim/` | Simulated customers and data sources, and the applicant-file runner |
| `docs/` | SOP, [demo script](docs/demo-script.md) and portfolio results |

## Deployment

The app runs on Vercel (Dublin) with Supabase (eu-west-1). Pushing to GitHub does not deploy; run `vercel deploy --prod` from this folder. A paused Supabase project has to be restored before anyone can sign in.

Ideas for later are in [TODOS.md](TODOS.md).
