import {
  ChartNoAxesCombined,
  CircleDollarSign,
  Clock3,
  Crosshair,
  FileCheck2,
} from "lucide-react";
import { useState } from "react";
import data from "../../assets/evaluations.json";
import { Badge, Metric, PageHeading, Panel } from "../../components/common/ui";
import { label, number, percent } from "../../utils/display";

export function Evaluations() {
  const [service, setService] = useState("All services");
  const rows = data.rows.filter(
    (row) => service === "All services" || row.service === service,
  );
  return (
    <>
      <PageHeading
        tag="ADMINISTRATION"
        title="AI Evaluations"
        description="Recorded scores, latency and limitations from the three service evaluations."
        action={
          <Badge tone="violet">
            <ChartNoAxesCombined size={14} /> Recorded benchmarks
          </Badge>
        }
      />
      <div className="metric-grid">
        <Metric
          icon={Crosshair}
          tone="blue"
          title="Top-five retrieval"
          value={percent(data.retrieval.top5 / data.retrieval.cases)}
          description={
            data.retrieval.top5 + " of " + data.retrieval.cases + " questions"
          }
        />
        <Metric
          icon={FileCheck2}
          tone="violet"
          title="Top-one retrieval"
          value={percent(data.retrieval.top1 / data.retrieval.cases)}
          description="Expected article ranked first"
        />
        <Metric
          icon={Clock3}
          tone="teal"
          title="Median retrieval"
          value={number(data.retrieval.median) + " ms"}
          description="Warm retrieval snapshot"
        />
        <Metric
          icon={CircleDollarSign}
          tone="amber"
          title="Actual API cost"
          value="—"
          description="Billing totals unavailable"
        />
      </div>
      <Panel
        title="Model comparison"
        subtitle="Scores use each service’s own rubric and denominator."
        action={
          <select
            aria-label="Filter evaluation by service"
            value={service}
            onChange={(e) => setService(e.target.value)}
          >
            {[
              "All services",
              "Knowledge Brain",
              "Inbox Agent",
              "Meeting Consultant",
            ].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        }
      >
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Service & model</th>
                <th>Metric</th>
                <th>Result</th>
                <th>Latency</th>
                <th>Reported tokens</th>
                <th>Notes</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.service + row.model}>
                  <td>
                    <strong>{row.service}</strong>
                    <small>{row.model}</small>
                  </td>
                  <td>{row.metric}</td>
                  <td>
                    {row.cases && row.passed != null ? (
                      <strong>
                        {row.passed}/{row.cases} ·{" "}
                        {percent(row.passed / row.cases)}
                      </strong>
                    ) : (
                      "Unavailable"
                    )}
                  </td>
                  <td>
                    {row.latency != null ? (
                      <>
                        {number(row.latency)} ms<small>{row.latencyKind}</small>
                      </>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td>{number(row.tokens)}</td>
                  <td>{row.limitation}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
      <div className="dashboard-split">
        <Panel
          title="Meeting scenario latency"
          subtitle="End-to-end time for recorded scenarios"
        >
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Scenario</th>
                  {Object.keys(data.meetingScenarios).map((m) => (
                    <th key={m}>{m.replace("gemini-", "")}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {Object.keys(Object.values(data.meetingScenarios)[0]).map(
                  (s) => (
                    <tr key={s}>
                      <td>{label(s)}</td>
                      {Object.entries(data.meetingScenarios).map(([m, v]) => {
                        const row = v[s as keyof typeof v];
                        return (
                          <td key={m}>
                            {row.status
                              ? "HTTP " + row.status
                              : Math.round(row.ms / 100) / 10 + " s"}
                          </td>
                        );
                      })}
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>
        </Panel>
        <Panel title="Test results and limitations">
          <ul className="check-list">
            <li>
              Knowledge Brain · 24 automated tests passed during hardening.
            </li>
            <li>
              Inbox Agent · 6 automated tests passed during implementation.
            </li>
            <li>
              Meeting Consultant · 9 automated tests passed during
              implementation.
            </li>
            <li>
              The Knowledge Brain answer scores use source-based AI review.
              Independent human grading and live Claude scores are unavailable.
            </li>
            <li>
              Inbox drafts and meeting proposals use simulated evaluation
              inputs. Automated test counts are historical.
            </li>
          </ul>
        </Panel>
      </div>
    </>
  );
}
