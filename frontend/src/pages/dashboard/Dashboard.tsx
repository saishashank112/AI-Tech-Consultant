import {
  Activity,
  ArrowRight,
  AudioLines,
  BookOpen,
  ChartNoAxesCombined,
  Database,
  FileCheck2,
  Layers3,
  Mail,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { Link } from "react-router-dom";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  ActionLink,
  Badge,
  Empty,
  IconTile,
  Loading,
  Metric,
  Notice,
  Panel,
} from "../../components/common/ui";
import { useLoad } from "../../hooks/useLoad";
import { knowledge } from "../../services/knowledge";
import { inbox } from "../../services/inbox";
import { meetings } from "../../services/meetings";
import snapshot from "../../assets/evaluations.json";
import { label, number, percent, references, when } from "../../utils/display";

const recent = () => inbox.list(5);
export const serviceNames = [
  "Knowledge Brain",
  "Inbox Agent",
  "Meeting Consultant",
] as const;
const tasks = [
  {
    to: "/knowledge",
    icon: BookOpen,
    tone: "blue",
    title: "Ask Knowledge Brain",
    desc: "Get cited answers from the support library.",
  },
  {
    to: "/inbox",
    icon: Mail,
    tone: "violet",
    title: "Review inbox drafts",
    desc: "Triage messages and review AI replies.",
  },
  {
    to: "/meetings",
    icon: AudioLines,
    tone: "teal",
    title: "Analyze a meeting",
    desc: "Turn a transcript into requirements and scope.",
  },
];

export function Dashboard() {
  const kb = useLoad(knowledge.health),
    activity = useLoad(recent),
    review = useLoad(inbox.analytics),
    meeting = useLoad(meetings.reachability);
  const local = references();
  const services = [kb, review, meeting];
  const online = services.filter((s) => !!s.data).length;
  const pending = services.some((s) => s.pending);
  const answerAccuracy = snapshot.rows.find(
    (row) =>
      row.service === "Knowledge Brain" && row.model === "gemini-2.5-flash",
  );
  const inboxAccuracy = snapshot.rows.find(
    (row) =>
      row.service === "Inbox Agent" && row.model === "gemini-3.1-flash-lite",
  );
  const chart = [
    {
      name: "Retrieval",
      score: Math.round(
        (100 * snapshot.retrieval.top5) / snapshot.retrieval.cases,
      ),
    },
    ...(answerAccuracy?.cases && answerAccuracy.passed != null
      ? [
          {
            name: "Answer quality",
            score: Math.round(
              (100 * answerAccuracy.passed) / answerAccuracy.cases,
            ),
          },
        ]
      : []),
    ...(inboxAccuracy?.cases && inboxAccuracy.passed != null
      ? [
          {
            name: "Email intent",
            score: Math.round(
              (100 * inboxAccuracy.passed) / inboxAccuracy.cases,
            ),
          },
        ]
      : []),
  ];
  const refresh = () => {
    kb.reload();
    activity.reload();
    review.reload();
    meeting.reload();
  };
  return (
    <>
      <header className="overview-heading">
        <div className="eyebrow">
          <span className="eyebrow-dot" /> WORKSPACE OVERVIEW
        </div>
        <button className="button secondary" onClick={refresh}>
          <RefreshCw size={15} /> Refresh data
        </button>
      </header>
      <section className="hero">
        <div className="hero-grid" aria-hidden="true" />
        <div className="hero-content">
          <h1>
            AI Tech Consultant HQ<span>.</span>
          </h1>
          <p>
            Search your knowledge base, review customer replies, and turn
            meeting notes into proposals.
          </p>
          <ActionLink to="/knowledge" primary>
            Open Knowledge Brain
          </ActionLink>
        </div>
        <div className="hero-art" aria-hidden="true">
          <div className="orbit orbit-one" />
          <div className="orbit orbit-two" />
          <div className="orbit orbit-three" />
          <div className="orb-center">
            <Sparkles size={39} strokeWidth={1.65} />
          </div>
          <span className="orb-node orb-book">
            <BookOpen size={22} />
          </span>
          <span className="orb-node orb-mail">
            <Mail size={21} />
          </span>
          <span className="orb-node orb-wave">
            <AudioLines size={24} />
          </span>
          <span className="orb-dot dot-one" />
          <span className="orb-dot dot-two" />
          <span className="orb-dot dot-three" />
          <span className="orb-dot dot-four" />
        </div>
      </section>
      <div className="section-title">
        <h2>Workspace at a glance</h2>
        <span className="subtle">
          <i className="live-dot" /> Live data where available
        </span>
      </div>
      <div className="metric-grid">
        <Metric
          icon={BookOpen}
          tone="blue"
          title="Knowledge articles"
          value={number(kb.data?.articles)}
          description={
            kb.data
              ? number(kb.data.indexed) + " currently indexed"
              : "Knowledge Brain health"
          }
        />
        <Metric
          icon={Layers3}
          tone="violet"
          title="Indexed chunks"
          value={number(snapshot.retrieval.chunks)}
          description="Last recorded index audit"
        />
        <Metric
          icon={FileCheck2}
          tone="teal"
          title="Draft approvals"
          value={number(review.data?.accepted)}
          description={
            review.data
              ? number(review.data.reviews) +
                " human reviews · " +
                percent(review.data.acceptanceRate) +
                " acceptance"
              : "Inbox review analytics"
          }
        />
        <Metric
          icon={AudioLines}
          tone="amber"
          title="Analyzed meetings"
          value={number(local.filter((x) => x.analyzed).length)}
          description={local.length + " meeting references on this device"}
        />
      </div>
      <div className="dashboard-split">
        <Panel
          title="AI quality benchmarks"
          subtitle="Latest recorded evaluations"
          action={
            <Link className="inline-link" to="/evaluations">
              Full report <ArrowRight size={14} />
            </Link>
          }
        >
          <div
            className="chart-area"
            role="img"
            aria-label={chart
              .map((x) => x.name + " " + x.score + " percent")
              .join(", ")}
          >
            <ResponsiveContainer
              width="100%"
              height="100%"
              initialDimension={{ width: 500, height: 200 }}
            >
              <BarChart
                data={chart}
                margin={{ top: 18, right: 10, left: -14, bottom: 8 }}
              >
                <CartesianGrid
                  vertical={false}
                  stroke="#e9edf5"
                  strokeDasharray="4 4"
                />
                <XAxis
                  dataKey="name"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: "#56637b", fontSize: 11 }}
                />
                <YAxis
                  domain={[0, 100]}
                  tickCount={5}
                  tickFormatter={(x) => x + "%"}
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: "#718099", fontSize: 10 }}
                />
                <Tooltip
                  cursor={{ fill: "#f1eeff" }}
                  formatter={(value) => [value + "%", "Recorded score"]}
                />
                <Bar
                  isAnimationActive={false}
                  dataKey="score"
                  fill="#6855ea"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={62}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className="panel-footnote">
            Each score comes from its own evaluation set.
          </p>
        </Panel>
        <Panel
          title="Service status"
          subtitle="Local backend connections"
          action={
            <Badge
              tone={pending ? "neutral" : online === 3 ? "green" : "amber"}
            >
              {pending ? "Checking" : online + " of 3 online"}
            </Badge>
          }
        >
          <div className="service-list">
            {serviceNames.map((name, i) => (
              <div className="service-row" key={name}>
                <IconTile
                  icon={[Database, Mail, Activity][i]}
                  tone={["blue", "violet", "teal"][i]}
                />
                <div>
                  <strong>{name}</strong>
                  <small>
                    {
                      [
                        "Knowledge and retrieval",
                        "Inbox and review",
                        "Transcript and proposal",
                      ][i]
                    }
                  </small>
                </div>
                <span
                  className={
                    "connection " +
                    (services[i].data
                      ? "up"
                      : services[i].error
                        ? "down"
                        : "checking")
                  }
                >
                  <i />
                  {services[i].data
                    ? "Online"
                    : services[i].error
                      ? "Unavailable"
                      : "Checking"}
                </span>
              </div>
            ))}
          </div>
          <Link className="inline-link service-footer" to="/settings">
            Connection details <ArrowRight size={14} />
          </Link>
        </Panel>
      </div>
      <div className="dashboard-split lower">
        <Panel
          title="Recent inbox activity"
          subtitle="Latest messages across the inbox"
          action={
            <Link to="/inbox" className="inline-link">
              Open inbox <ArrowRight size={14} />
            </Link>
          }
        >
          {activity.pending ? (
            <Loading />
          ) : activity.error ? (
            <Notice onRetry={activity.reload}>{activity.error}</Notice>
          ) : !activity.data?.length ? (
            <Empty
              title="No emails yet"
              description="Messages appear here after they are added to the inbox."
              icon={Mail}
            />
          ) : (
            <div className="activity-list">
              {activity.data.map((row) => (
                <Link to={"/inbox?id=" + row.id} key={row.id}>
                  <span>
                    <strong>{row.email.subject}</strong>
                    <small>{when(row.created)}</small>
                  </span>
                  <Badge>{label(row.status)}</Badge>
                </Link>
              ))}
            </div>
          )}
        </Panel>
        <Panel title="Quick actions">
          <div className="quick-list">
            {tasks.map(({ title, to, icon, tone, desc }) => (
              <Link to={to} key={to}>
                <IconTile icon={icon} tone={tone} />
                <span>
                  <strong>{title}</strong>
                  <small>{desc}</small>
                </span>
                <ArrowRight size={16} />
              </Link>
            ))}
          </div>
        </Panel>
      </div>
    </>
  );
}
