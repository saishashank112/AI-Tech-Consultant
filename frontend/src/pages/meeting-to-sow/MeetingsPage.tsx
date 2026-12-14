import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import ReactMarkdown from "react-markdown";
import {
  AudioLines,
  ClipboardCheck,
  Clock3,
  Download,
  FileText,
  GitCompareArrows,
  Plus,
  Sparkles,
  Upload,
} from "lucide-react";
import {
  Badge,
  Citations,
  Empty,
  Loading,
  Notice,
  PageHeading,
  Panel,
  Status,
} from "../../components/common/ui";
import { useLoad } from "../../hooks/useLoad";
import { explain } from "../../services/http";
import { meetings } from "../../services/meetings";
import type {
  Analysis,
  Meeting,
  MeetingInput,
  Proposal,
  ProposalVersion,
  Range,
} from "../../types/contracts";
import {
  download,
  label,
  references,
  remember,
  when,
} from "../../utils/display";

const blank: MeetingInput = {
  title: "",
  transcript: "",
  source: "provided_transcript",
};
const range = (value: Range) => value.low + "–" + value.high + " h";
const requirements = (value: Analysis) => [
  ...value.business.goals,
  ...value.requirements.functional,
  ...value.requirements.nonfunctional,
];
function TranscriptForm({
  onSubmit,
  followup = false,
  disabled = false,
}: {
  onSubmit: (draft: MeetingInput) => Promise<void>;
  followup?: boolean;
  disabled?: boolean;
}) {
  const [draft, setDraft] = useState<MeetingInput>(blank),
    [pending, setPending] = useState(false),
    [error, setError] = useState("");
  async function submit(e: FormEvent) {
    e.preventDefault();
    setPending(true);
    setError("");
    try {
      await onSubmit(draft);
      setDraft(blank);
    } catch (err) {
      setError(explain(err));
    } finally {
      setPending(false);
    }
  }
  return (
    <form className="form-stack" onSubmit={submit}>
      {error && <Notice>{error}</Notice>}
      <div className="form-grid">
        <label>
          {followup ? "Follow-up title" : "Meeting title"}
          <input
            required
            maxLength={1200}
            value={draft.title}
            onChange={(e) => setDraft({ ...draft, title: e.target.value })}
            placeholder={
              followup
                ? "Revised scope discussion"
                : "e.g. Vendor directory discovery"
            }
          />
        </label>
        <label>
          Transcript type
          <select
            value={draft.source}
            onChange={(e) =>
              setDraft({
                ...draft,
                source:
                  e.target.value === "simulated"
                    ? "simulated"
                    : "provided_transcript",
              })
            }
          >
            <option value="provided_transcript">Provided transcript</option>
            <option value="simulated">Simulated transcript</option>
          </select>
        </label>
      </div>
      <label>
        {followup ? "Follow-up transcript" : "Transcript"}
        <textarea
          required
          minLength={10}
          maxLength={100000}
          rows={7}
          placeholder={
            "Client: We need to import vendor categories…\nConsultant: What should be included in the first release?"
          }
          value={draft.transcript}
          onChange={(e) => setDraft({ ...draft, transcript: e.target.value })}
        />
      </label>
      <div className="button-row">
        <label className="button secondary file-control">
          <Upload size={15} /> Upload text{" "}
          <input
            type="file"
            accept=".txt,.md,text/plain,text/markdown"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              setError("");
              if (file.size > 400000) {
                setError("The transcript file is too large.");
                return;
              }
              void file
                .text()
                .then((value) => {
                  if (value.length > 100000 || value.includes("\0"))
                    throw new Error(
                      "Choose a text file under 100,000 characters.",
                    );
                  setDraft((prev) => ({ ...prev, transcript: value }));
                })
                .catch((err) => setError(explain(err)));
            }}
          />
        </label>
        <button className="button primary" disabled={disabled || pending}>
          {pending
            ? "Submitting…"
            : followup
              ? "Analyze scope changes"
              : "Save meeting"}
        </button>
      </div>
    </form>
  );
}
function RequirementTable({ analysis }: { analysis: Analysis }) {
  return (
    <>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>ID</th>
              <th>Requirement</th>
              <th>Type</th>
              <th>Evidence</th>
            </tr>
          </thead>
          <tbody>
            {requirements(analysis).map((r) => (
              <tr key={r.id}>
                <td>
                  <strong>{r.id}</strong>
                </td>
                <td>
                  {r.description}
                  {r.explicitly_excluded && <small>Excluded</small>}
                </td>
                <td>{label(r.kind)}</td>
                <td>
                  <details className="compact-details">
                    <summary>
                      {r.evidence.length} turn
                      {r.evidence.length !== 1 ? "s" : ""}
                    </summary>
                    {r.evidence.map((e, i) => (
                      <p key={i}>
                        Turn {e.turn} · {e.quote}
                      </p>
                    ))}
                  </details>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!!analysis.clarifications.questions.length && (
        <div className="subsection">
          <h3>Clarifications</h3>
          <ul>
            {analysis.clarifications.questions.map((q, i) => (
              <li key={i}>{q.question}</li>
            ))}
          </ul>
        </div>
      )}
      {!!analysis.constraints.length && (
        <div className="subsection">
          <h3>Meeting constraints</h3>
          <ul>
            {analysis.constraints.map((c, i) => (
              <li key={i}>
                {c.quote} <small>· Turn {c.turn}</small>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
function MeetingWork({
  record,
  reload,
}: {
  record: Meeting;
  reload: () => void;
}) {
  const latest = record.versions.at(-1);
  const [chosen, setChosen] = useState<number>(),
    [fresh, setFresh] = useState<Proposal>();
  const [tab, setTab] = useState("Requirements"),
    [working, setWorking] = useState(""),
    [error, setError] = useState("");
  const [feedback, setFeedback] = useState(""),
    [editing, setEditing] = useState(false),
    [followup, setFollowup] = useState(false);
  const [edit, setEdit] = useState({
    summary: "",
    assumptions: "",
    exclusions: "",
  });
  const viewing = chosen ?? latest?.version;
  const loadVersion = useCallback(
    () =>
      viewing ? meetings.version(record.id, viewing) : Promise.resolve(null),
    [record.id, viewing],
  );
  const version = useLoad(loadVersion);
  const artifact = version.data ?? undefined;
  const content = artifact?.content ?? fresh;
  const analysis = content?.analysis ?? record.analysis;
  const isLatest = latest?.version === artifact?.version;
  const canReview = isLatest && latest?.status === "draft" && !artifact?.integrity_issue;
  async function process(task: string, run: () => Promise<void>) {
    setWorking(task);
    setError("");
    try {
      await run();
    } catch (err) {
      setError(explain(err));
    } finally {
      setWorking("");
    }
  }
  function update(next?: ProposalVersion) {
    setChosen(next?.version);
    setEditing(false);
    setFeedback("");
    reload();
    version.reload();
  }
  function review(action: "approve" | "reject") {
    if (!artifact) return;
    void process(action === "approve" ? "Approving" : "Rejecting", async () => {
      await meetings.review(record.id, action, artifact.version, feedback);
      update();
    });
  }
  return (
    <>
      <Panel
        title={record.meeting.title}
        subtitle={
          record.meeting.source === "simulated"
            ? "Simulated transcript"
            : "Provided transcript"
        }
        action={
          latest ? (
            <Status value={latest.status} />
          ) : (
            <Badge>{analysis ? "Analyzed" : "Awaiting analysis"}</Badge>
          )
        }
      >
        <details className="compact-details">
          <summary>Original transcript</summary>
          <p className="preserve transcript-preview">
            {record.meeting.transcript}
          </p>
        </details>
        {error && (
          <Notice
            onRetry={() => {
              reload();
              version.reload();
            }}
          >
            {error}
          </Notice>
        )}
        <div className="button-row">
          {!latest && (
            <button
              className="button primary"
              disabled={!!working}
              onClick={() =>
                void process("Analyzing transcript", async () => {
                  setFresh(await meetings.analyze(record.id));
                  reload();
                })
              }
            >
              <Sparkles size={16} />
              {analysis ? "Reanalyze transcript" : "Analyze transcript"}
            </button>
          )}
          {analysis && !latest && (
            <button
              className="button secondary"
              disabled={!!working}
              onClick={() =>
                void process("Creating proposal", async () => {
                  update(await meetings.proposal(record.id));
                  setTab("Proposal");
                })
              }
            >
              <FileText size={16} /> Generate proposal
            </button>
          )}
          {latest && (latest.status !== "approved" || (isLatest && artifact?.integrity_issue)) && (
            <button
              className="button secondary"
              disabled={!!working}
              onClick={() =>
                void process("Regenerating", async () => {
                  update(await meetings.proposal(record.id, true));
                  setTab("Proposal");
                })
              }
            >
              Regenerate preview
            </button>
          )}
          {latest?.status === "approved" && !(isLatest && artifact?.integrity_issue) && (
            <>
              <button
                className="button primary"
                disabled={!!working}
                onClick={() =>
                  void process("Downloading", async () => {
                    const value = await meetings.release(record.id);
                    download(
                      "approved-proposal-v" + value.version + ".md",
                      value.markdown,
                    );
                  })
                }
              >
                <Download size={16} /> Download approved proposal
              </button>
              <button
                className="button secondary"
                disabled={!!working}
                onClick={() => setFollowup(!followup)}
              >
                <Plus size={16} />
                {followup ? "Close follow-up" : "Add follow-up"}
              </button>
            </>
          )}
          {latest && (
            <label className="inline-field">
              Version{" "}
              <select
                value={viewing ?? ""}
                onChange={(e) => {
                  setChosen(Number(e.target.value));
                  setEditing(false);
                  setFeedback("");
                }}
              >
                {[...record.versions].reverse().map((v) => (
                  <option value={v.version} key={v.version}>
                    v{v.version} · {label(v.status)}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        {working && <Loading>{working}…</Loading>}
      </Panel>
      {followup && latest?.status === "approved" && (
        <Panel
          title="Follow-up transcript"
          subtitle={
            "Compare against approved version " +
            latest.version +
            ". Changes create a new draft."
          }
        >
          <TranscriptForm
            followup
            disabled={!!working}
            onSubmit={async (input) => {
              const result = await meetings.follow(record.id, {
                ...input,
                baseline_version: latest.version,
              });
              setFollowup(false);
              update(result);
              setTab("Scope changes");
            }}
          />
        </Panel>
      )}
      {artifact?.integrity_issue && <Notice>{artifact.integrity_issue}. Regenerate the latest proposal before approval or release.</Notice>}
      {version.error && (
        <Notice onRetry={version.reload}>{version.error}</Notice>
      )}
      {version.pending && viewing ? (
        <Loading>Loading proposal version…</Loading>
      ) : analysis ? (
        <Panel
          title="Consulting workbench"
          subtitle={
            artifact
              ? "Proposal version " + artifact.version
              : analysis.chunk_count + " transcript window(s) analyzed"
          }
        >
          <div className="tabs nested-tabs">
            {[
              "Requirements",
              "Knowledge",
              "Estimates",
              "Scope of work",
              "Proposal",
              "Scope changes",
            ].map((text) => (
              <button
                key={text}
                className={tab === text ? "active" : ""}
                aria-pressed={tab === text}
                onClick={() => {
                  setTab(text);
                  setEditing(false);
                }}
              >
                {text}
              </button>
            ))}
          </div>
          {tab === "Requirements" ? (
            <RequirementTable analysis={analysis} />
          ) : tab === "Knowledge" && content ? (
            <div className="requirement-matches">
              {content.knowledge.matches.map((m) => (
                <div key={m.requirement_id}>
                  <div>
                    <Badge>{m.requirement_id}</Badge> <Status value={m.mode} />
                  </div>
                  <p>{m.explanation}</p>
                  {m.excerpts.map((e, i) => (
                    <blockquote key={i}>{e}</blockquote>
                  ))}
                  <Citations items={m.citations} />
                </div>
              ))}
            </div>
          ) : tab === "Estimates" && content ? (
            <>
              <div className="estimate-total">
                <Clock3 size={19} />
                <strong>{range(content.estimates.total)}</strong>
                <span>Planning range in person-hours</span>
              </div>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Task</th>
                      <th>Work</th>
                      <th>Type</th>
                      <th>Estimate</th>
                      <th>Dependencies & risks</th>
                    </tr>
                  </thead>
                  <tbody>
                    {content.estimates.tasks.map((task) => (
                      <tr key={task.id}>
                        <td>{task.id}</td>
                        <td>{task.label}</td>
                        <td>{label(task.kind)}</td>
                        <td>{range(task.hours)}</td>
                        <td>
                          <details className="compact-details">
                            <summary>Details</summary>
                            <p>
                              {task.dependencies.join(", ") ||
                                "No dependencies"}
                            </p>
                            {[...task.assumptions, ...task.risks].map(
                              (s, i) => (
                                <small key={i}>{s}</small>
                              ),
                            )}
                          </details>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : tab === "Scope changes" && artifact?.scope_changes ? (
            <>
              <div className="estimate-total">
                <GitCompareArrows size={18} />
                <strong>{range(artifact.scope_changes.additional)}</strong>
                <span>
                  Additional effort vs. v
                  {artifact.scope_changes.baseline_version}
                </span>
              </div>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Change</th>
                      <th>Requirement</th>
                      <th>Reason</th>
                      <th>Additional hours</th>
                    </tr>
                  </thead>
                  <tbody>
                    {artifact.scope_changes.changes.map((c, i) => (
                      <tr key={i}>
                        <td>
                          <Status value={c.action} />
                        </td>
                        <td>
                          <strong>{c.current_id ?? c.previous_id}</strong>
                          <small>{c.description}</small>
                        </td>
                        <td>{c.rationale}</td>
                        <td>{range(c.additional)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {artifact.markdown.scope_changes && (
                <button
                  className="button secondary"
                  onClick={() =>
                    download(
                      "internal-scope-changes.md",
                      artifact.markdown.scope_changes!,
                    )
                  }
                >
                  <Download size={16} /> Download scope changes
                </button>
              )}
            </>
          ) : (tab === "Scope of work" || tab === "Proposal") && artifact ? (
            <div className="document">
              <ReactMarkdown skipHtml>
                {tab === "Proposal"
                  ? artifact.markdown.proposal
                  : artifact.markdown.scope}
              </ReactMarkdown>
              {tab === "Scope of work" && (
                <button
                  className="button secondary"
                  onClick={() =>
                    download("scope-of-work.md", artifact.markdown.scope)
                  }
                >
                  <Download size={16} /> Download scope of work
                </button>
              )}
            </div>
          ) : (
            <Empty
              icon={FileText}
              title={
                tab === "Scope changes"
                  ? "No changes for this version"
                  : "Generate a proposal to continue"
              }
              description={
                tab === "Scope changes"
                  ? "Submit a follow-up after approving the baseline."
                  : "The structured proposal provides the working document and knowledge matches."
              }
            />
          )}
          {tab === "Estimates" && artifact && (
            <button
              className="button secondary"
              onClick={() =>
                download("developer-estimates.md", artifact.markdown.estimates)
              }
            >
              <Download size={16} /> Download developer estimates
            </button>
          )}
          {tab === "Proposal" && artifact && canReview && (
            <div className="proposal-review">
              <div className="draft-title">
                <ClipboardCheck size={18} />
                <strong>Human review</strong>
                <Badge tone="amber">Draft v{artifact.version}</Badge>
              </div>
              <label>
                Review note (optional)
                <input
                  value={feedback}
                  maxLength={1200}
                  onChange={(e) => setFeedback(e.target.value)}
                />
              </label>
              {editing ? (
                <form
                  className="form-stack"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void process("Saving edits", async () => {
                      const lines = (text: string) =>
                        text
                          .split("\n")
                          .map((s) => s.trim())
                          .filter(Boolean);
                      update(
                        await meetings.edit(record.id, {
                          version: artifact.version,
                          summary: edit.summary,
                          assumptions: lines(edit.assumptions),
                          exclusions: lines(edit.exclusions),
                          note: feedback,
                        }),
                      );
                    });
                  }}
                >
                  <label>
                    Proposal summary
                    <textarea
                      required
                      maxLength={1200}
                      value={edit.summary}
                      onChange={(e) =>
                        setEdit({ ...edit, summary: e.target.value })
                      }
                    />
                  </label>
                  <label>
                    Assumptions, one per line
                    <textarea
                      required
                      value={edit.assumptions}
                      onChange={(e) =>
                        setEdit({ ...edit, assumptions: e.target.value })
                      }
                    />
                  </label>
                  <label>
                    Additional exclusions, one per line
                    <textarea
                      value={edit.exclusions}
                      onChange={(e) =>
                        setEdit({ ...edit, exclusions: e.target.value })
                      }
                    />
                  </label>
                  <div className="button-row">
                    <button className="button primary" disabled={!!working}>
                      Save new draft
                    </button>
                    <button
                      type="button"
                      className="button secondary"
                      onClick={() => setEditing(false)}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              ) : (
                <div className="button-row">
                  <button
                    className="button primary"
                    disabled={!!working}
                    onClick={() => review("approve")}
                  >
                    Approve proposal
                  </button>
                  <button
                    className="button secondary"
                    disabled={!!working}
                    onClick={() => {
                      setEdit({
                        summary: artifact.content.proposal.summary,
                        assumptions:
                          artifact.content.proposal.scope.assumptions.join(
                            "\n",
                          ),
                        exclusions: "",
                      });
                      setEditing(true);
                    }}
                  >
                    Edit proposal
                  </button>
                  <button
                    className="button danger"
                    disabled={!!working}
                    onClick={() => review("reject")}
                  >
                    Reject proposal
                  </button>
                </div>
              )}
              {error && <Notice>{error}</Notice>}
            </div>
          )}
        </Panel>
      ) : (
        <Panel title="Consulting workbench">
          <Empty
            icon={FileText}
            title="No analysis yet"
            description="Analyze the saved transcript to extract requirements and estimates."
          />
        </Panel>
      )}
      {!!record.audit.length && (
        <Panel title="Review audit">
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Event</th>
                  <th>Version</th>
                  <th>Note</th>
                  <th>Recorded</th>
                </tr>
              </thead>
              <tbody>
                {[...record.audit].reverse().map((entry, i) => (
                  <tr key={i}>
                    <td>{label(entry.event)}</td>
                    <td>{entry.version ?? "—"}</td>
                    <td>{entry.note || "—"}</td>
                    <td>{when(entry.created)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
    </>
  );
}
export function MeetingsPage() {
  const [query, setQuery] = useSearchParams(),
    id = query.get("id") || "";
  const [openId, setOpenId] = useState(""),
    [newForm, setNewForm] = useState(!id),
    [saved, setSaved] = useState(references);
  const load = useCallback(
    () => (id ? meetings.get(id) : Promise.resolve(null)),
    [id],
  );
  const result = useLoad(load);
  useEffect(() => {
    if (result.data) {
      remember({
        id: result.data.id,
        title: result.data.meeting.title,
        analyzed: result.data.analyzed,
        status: result.data.versions.at(-1)?.status,
      });
      setSaved(references());
    }
  }, [result.data]);
  function select(value: string) {
    setQuery({ id: value });
    setNewForm(false);
  }
  return (
    <>
      <PageHeading
        tag="ENGAGEMENT WORKSPACE"
        title="Meeting Consultant"
        description="Turn discovery transcripts into requirements, estimates and an approved scope of work."
        action={
          <button
            className="button primary"
            onClick={() => setNewForm(!newForm)}
          >
            <Plus size={17} />
            {newForm ? "Close form" : "New meeting"}
          </button>
        }
      />
      {newForm && (
        <Panel
          title="Submit a transcript"
          subtitle="Paste or upload a text transcript to start a new engagement."
        >
          <TranscriptForm
            onSubmit={async (input) => {
              const { id: next } = await meetings.create(input);
              remember({ id: next, title: input.title });
              setSaved(references());
              select(next);
            }}
          />
        </Panel>
      )}
      <div className="meetings-grid">
        <Panel
          title="Recent meetings"
          subtitle="References saved on this device"
        >
          <form
            className="meeting-open"
            onSubmit={(e) => {
              e.preventDefault();
              if (openId.trim()) select(openId.trim());
            }}
          >
            <label>
              Open by meeting ID
              <input
                value={openId}
                onChange={(e) => setOpenId(e.target.value)}
                placeholder="Paste a meeting ID"
              />
            </label>
            <button className="button secondary" disabled={!openId.trim()}>
              Open meeting
            </button>
          </form>
          {!saved.length ? (
            <Empty
              title="No meetings saved"
              description="Submit a transcript or open an existing meeting."
              icon={AudioLines}
            />
          ) : (
            <div className="meeting-links">
              {saved.map((x) => (
                <button
                  className={id === x.id ? "selected" : ""}
                  key={x.id}
                  onClick={() => select(x.id)}
                >
                  <FileText size={17} />
                  <span>
                    <strong>{x.title}</strong>
                    <small>
                      {x.status
                        ? label(x.status)
                        : x.analyzed
                          ? "Analyzed"
                          : "Transcript saved"}
                    </small>
                  </span>
                </button>
              ))}
            </div>
          )}
        </Panel>
        <div className="meeting-route-content">
          {id && result.pending && !result.data ? (
            <Panel title="Meeting">
              <Loading />
            </Panel>
          ) : result.error ? (
            <Panel title="Meeting">
              <Notice onRetry={result.reload}>{result.error}</Notice>
            </Panel>
          ) : result.data?.id === id ? (
            <MeetingWork key={id} record={result.data} reload={result.reload} />
          ) : (
            <Panel title="Meeting workspace">
              <Empty
                title="Select a meeting"
                description="Open an engagement to review its scope, estimates and proposal."
                icon={AudioLines}
              />
            </Panel>
          )}
        </div>
      </div>
    </>
  );
}
