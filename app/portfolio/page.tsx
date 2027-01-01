import Link from "next/link";
import { pct } from "@/lib/format";
import { PORTFOLIO_RUN as run, type PortfolioSection } from "@/lib/portfolio-report";
import { requireSession } from "@/lib/server/auth";
import styles from "./portfolio.module.css";

const isNumber = (cell: string | undefined) => /^[₹\d–]/.test(cell ?? "");

function Section({ s, i }: { s: PortfolioSection; i: number }) {
  // A column is right-aligned when its cells are figures; the first is always the row's name.
  const cls = (c: number) => (c > 0 && isNumber(s.rows[0]?.[c]) ? styles.num : undefined);
  return (
    <section className="panel" aria-labelledby={`s${i}`}>
      <h2 id={`s${i}`}>{s.title}</h2>
      {s.before ? <p className={styles.note}>{s.before}</p> : null}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              {s.head.map((h, c) => (
                <th key={h} scope="col" className={cls(c)}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {s.rows.map((r) => (
              <tr key={`${r[0]}-${r[1]}`}>
                {r.map((cell, c) =>
                  c === 0 ? (
                    <th key={c} scope="row">
                      {cell}
                    </th>
                  ) : (
                    <td key={c} className={cls(c)}>
                      {cell}
                    </td>
                  ),
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {s.after?.map((p) => (
        <p key={p} className={styles.note}>
          {p}
        </p>
      ))}
    </section>
  );
}

export default async function PortfolioPage() {
  await requireSession();
  const total = run.applicants.toLocaleString("en-IN");
  return (
    <main className="cases">
      <p className="crumbs">
        <Link href="/">Cases</Link> / Portfolio results
      </p>
      <h1>Portfolio results: {total} applicants</h1>
      <p className="muted">
        A downloaded file of {total} personal-loan applicants, run once through the decision engine under policy {run.policy_version}, as of{" "}
        {run.as_of}. The file&apos;s source is not confirmed. This page shows totals only and is separate from the demo cases. Rates and limits are
        demo values, not any bank&apos;s policy.
      </p>

      <dl className={styles.headline}>
        {run.outcomes.map((o) => (
          <div key={o.label} className={styles.tile}>
            <dt>{o.label}</dt>
            <dd className={styles.value}>{o.count.toLocaleString("en-IN")}</dd>
            <dd className={styles.share}>{pct(o.count / run.applicants, 1)} of applicants</dd>
          </div>
        ))}
      </dl>

      {run.sections.map((s, i) => (
        <Section key={s.title} s={s} i={i} />
      ))}

      <section className="panel" aria-labelledby="assumptions-h">
        <h2 id="assumptions-h">Assumptions</h2>
        <ul className={styles.list}>
          {run.assumptions.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
      </section>
    </main>
  );
}
