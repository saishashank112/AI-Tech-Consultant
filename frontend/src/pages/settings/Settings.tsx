import {
  Activity,
  AudioLines,
  BookOpen,
  KeyRound,
  Mail,
  RefreshCw,
} from "lucide-react";
import {
  Badge,
  IconTile,
  Notice,
  PageHeading,
  Panel,
} from "../../components/common/ui";
import { useLoad } from "../../hooks/useLoad";
import { getMeta } from "../../services/http";
import { inbox } from "../../services/inbox";
import { knowledge } from "../../services/knowledge";
import { meetings } from "../../services/meetings";

export function Settings() {
  const meta = useLoad(getMeta),
    kb = useLoad(knowledge.health),
    mail = useLoad(inbox.analytics),
    sow = useLoad(meetings.reachability);
  const config = [
    {
      key: "knowledge" as const,
      name: "Knowledge Brain",
      icon: BookOpen,
      data: kb,
      model: kb.data?.model,
      defaultPort: 8001,
      note: "Live health and active model from Knowledge Brain.",
    },
    {
      key: "inbox" as const,
      name: "Inbox Agent",
      icon: Mail,
      data: mail,
      model: meta.data?.models.inbox,
      defaultPort: 8002,
      note: "Reachability verified through authenticated analytics. Local replies are simulated.",
    },
    {
      key: "meetings" as const,
      name: "Meeting Consultant",
      icon: AudioLines,
      data: sow,
      model: meta.data?.models.meetings,
      defaultPort: 8003,
      note: "Reachability checked through OpenAPI. This service has no health route.",
    },
  ];
  return (
    <>
      <PageHeading
        tag="ADMINISTRATION"
        title="Settings"
        description="Check backend connections and the models configured for this workspace."
        action={
          <button
            className="button secondary"
            onClick={() => {
              meta.reload();
              kb.reload();
              mail.reload();
              sow.reload();
            }}
          >
            <RefreshCw size={16} /> Check connections
          </button>
        }
      />
      {meta.error && <Notice onRetry={meta.reload}>{meta.error}</Notice>}
      <div className="settings-grid">
        {config.map((s, i) => (
          <Panel
            key={s.key}
            title={s.name}
            action={
              <Badge
                tone={
                  s.data.pending ? "neutral" : s.data.data ? "green" : "rose"
                }
              >
                {s.data.pending
                  ? "Checking"
                  : s.data.data
                    ? "Online"
                    : "Unavailable"}
              </Badge>
            }
          >
            <IconTile icon={s.icon} tone={["blue", "violet", "teal"][i]} />
            <dl className="settings-values">
              <div>
                <dt>Service URL</dt>
                <dd>
                  {meta.data?.targets[s.key] ??
                    "http://127.0.0.1:" + s.defaultPort}
                  {!meta.data && <small>Default URL</small>}
                </dd>
              </div>
              <div>
                <dt>
                  {s.key === "knowledge" ? "Active model" : "Configured model"}
                </dt>
                <dd>{s.model ?? "Unavailable"}</dd>
              </div>
            </dl>
            <p className="muted">{s.note}</p>
            {s.data.error && (
              <Notice onRetry={s.data.reload}>{s.data.error}</Notice>
            )}
          </Panel>
        ))}
      </div>
      <div className="dashboard-split">
        <Panel title="Application configuration">
          <div className="info-row">
            <IconTile icon={Activity} />
            <span>
              <strong>{meta.data?.bridge ?? "Local service bridge"}</strong>
              <small>
                Backend URLs and service configuration are read at server
                startup.
              </small>
            </span>
          </div>
          {kb.data && (
            <dl className="settings-values">
              <div>
                <dt>Knowledge synchronization</dt>
                <dd>{kb.data.daily ? "Daily" : "Manual"}</dd>
              </div>
              <div>
                <dt>Current ingestion phase</dt>
                <dd>{kb.data.ingest.phase}</dd>
              </div>
            </dl>
          )}
        </Panel>
        <Panel title="Credentials">
          <div className="info-row">
            <IconTile icon={KeyRound} tone="teal" />
            <span>
              <strong>Server-side credentials</strong>
              <small>
                API keys and operator tokens stay in the root environment. The
                browser receives only public connection metadata.
              </small>
            </span>
          </div>
        </Panel>
      </div>
    </>
  );
}
