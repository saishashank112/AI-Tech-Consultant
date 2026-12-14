import { useCallback, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import {
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Mail,
  Plus,
  RefreshCw,
  Search,
  Send,
  Shield,
  Sparkles,
  X,
} from "lucide-react";
import {
  Badge,
  Citations,
  Empty,
  Loading,
  Metric,
  Notice,
  PageHeading,
  Panel,
  Status,
} from "../../components/common/ui";
import { useLoad } from "../../hooks/useLoad";
import { explain } from "../../services/http";
import { inbox } from "../../services/inbox";
import type { Email, EmailInput, Reply } from "../../types/contracts";
import { label, number, percent, when } from "../../utils/display";

const blank = { from: "", subject: "", body: "" };
function EmailDetail({ row, update }: { row: Email; update: () => void }) {
  const [mode, setMode] = useState<"edit" | "reject">();
  const [reply, setReply] = useState<Reply>({ subject: "", body: "" });
  const [error, setError] = useState(""),
    [busy, setBusy] = useState("");
  const draft = row.draft;
  async function perform(action: string, work: () => Promise<unknown>) {
    setBusy(action);
    setError("");
    try {
      await work();
      setMode(undefined);
      update();
    } catch (err) {
      setError(explain(err));
    } finally {
      setBusy("");
    }
  }
  function begin(next: "edit" | "reject") {
    setMode(next);
    setReply({
      subject: draft?.subject ?? "",
      body: next === "edit" ? (draft?.body ?? "") : "",
    });
  }
  const canDraft = ["received", "drafted"].includes(row.status);
  return (
    <>
      <div className="detail-head">
        <div>
          <span className="eyebrow">CUSTOMER EMAIL</span>
          <h2>{row.email.subject}</h2>
          <p className="muted">
            {row.email.from} · {when(row.created)}
          </p>
        </div>
        <Status value={row.status} />
      </div>
      <p className="message-content preserve">{row.email.body}</p>
      {error && <Notice onRetry={update}>{error}</Notice>}
      {draft && (
        <div className="classification">
          <Badge tone="violet">{label(draft.classification.intent)}</Badge>
          <Status value={draft.classification.priority} />
          <Badge>{label(draft.classification.sentiment)}</Badge>
          {draft.reviewReason && (
            <Badge tone="amber">{label(draft.reviewReason)}</Badge>
          )}
        </div>
      )}
      {draft && (
        <details className="compact-details">
          <summary>Classification details</summary>
          <p>{draft.classification.request}</p>
          {draft.classification.missing.length > 0 && (
            <ul>
              {draft.classification.missing.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          )}
        </details>
      )}
      {draft ? (
        <div className="draft-box">
          <div className="draft-title">
            <Sparkles size={17} />
            <strong>Generated draft</strong>
            <Badge>Prompt v{draft.promptVersion}</Badge>
          </div>
          <strong>{draft.subject}</strong>
          <p className="preserve">{draft.body}</p>
          {draft.evidence && <Citations items={draft.evidence.citations} />}
        </div>
      ) : (
        <Empty
          title="No draft yet"
          description="Generate a draft to classify this email and prepare a response."
          icon={Sparkles}
        />
      )}
      {row.delivery && (
        <div className="draft-box">
          <div className="draft-title">
            <ClipboardCheck size={17} />
            <strong>Final reply</strong>
            <Badge tone="green">Simulated delivery</Badge>
          </div>
          <strong>{row.delivery.reply.subject}</strong>
          <p className="preserve">{row.delivery.reply.body}</p>
          <small>{when(row.delivery.timestamp)}</small>
        </div>
      )}
      {mode && (
        <form
          className="form-stack nested-form"
          onSubmit={(e) => {
            e.preventDefault();
            void perform("Saving reply", () =>
              inbox.respond(row.id, mode, row.revision, reply),
            );
          }}
        >
          <h3>
            {mode === "edit" ? "Edit response" : "Write a replacement response"}
          </h3>
          <label>
            Reply subject
            <input
              required
              maxLength={310}
              value={reply.subject}
              onChange={(e) => setReply({ ...reply, subject: e.target.value })}
            />
          </label>
          <label>
            Reply body
            <textarea
              required
              rows={6}
              maxLength={16000}
              value={reply.body}
              onChange={(e) => setReply({ ...reply, body: e.target.value })}
            />
          </label>
          <div className="button-row">
            <button className="button primary" disabled={!!busy}>
              <Send size={15} />
              {mode === "edit"
                ? "Save and simulate send"
                : "Reject draft and simulate send"}
            </button>
            <button
              type="button"
              className="button secondary"
              onClick={() => setMode(undefined)}
              disabled={!!busy}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
      {canDraft && !mode && (
        <div className="button-row">
          <button
            className={"button " + (draft ? "secondary" : "primary")}
            disabled={!!busy}
            onClick={() =>
              void perform("Generating draft", () => inbox.draft(row.id))
            }
          >
            <Sparkles size={16} />
            {draft ? "Regenerate draft" : "Generate draft"}
          </button>
          {draft && (
            <>
              <button
                className="button primary"
                disabled={!!busy}
                onClick={() =>
                  void perform("Approving", () =>
                    inbox.approve(row.id, row.revision),
                  )
                }
              >
                <ClipboardCheck size={16} /> Approve and simulate send
              </button>
              <button
                className="button secondary"
                disabled={!!busy}
                onClick={() => begin("edit")}
              >
                Edit reply
              </button>
              <button
                className="button danger"
                disabled={!!busy}
                onClick={() => begin("reject")}
              >
                Reject draft
              </button>
            </>
          )}
        </div>
      )}
      {busy && <Loading>{busy}…</Loading>}
    </>
  );
}
function FeedbackView() {
  const counts = useLoad(inbox.analytics),
    feedback = useLoad(inbox.feedback);
  return (
    <>
      <div className="metric-grid">
        <Metric
          icon={ClipboardCheck}
          tone="violet"
          title="Human reviews"
          value={number(counts.data?.reviews)}
          description="Finalized human decisions"
        />
        <Metric
          icon={Mail}
          tone="blue"
          title="Draft acceptance"
          value={percent(counts.data?.acceptanceRate)}
          description="Approved unchanged"
        />
        <Metric
          icon={Send}
          tone="teal"
          title="Edit rate"
          value={percent(counts.data?.editRate)}
          description="Edited before simulated send"
        />
        <Metric
          icon={X}
          tone="rose"
          title="Rejected drafts"
          value={number(counts.data?.rejected)}
          description="Replaced by a human"
        />
      </div>
      <Panel title="Human feedback" subtitle="Most recent review decisions">
        {counts.error && (
          <Notice onRetry={counts.reload}>{counts.error}</Notice>
        )}
        {feedback.pending ? (
          <Loading />
        ) : feedback.error ? (
          <Notice onRetry={feedback.reload}>{feedback.error}</Notice>
        ) : !feedback.data?.length ? (
          <Empty
            title="No review decisions yet"
            description="Approved, edited and rejected drafts appear here."
          />
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Subject</th>
                  <th>Intent</th>
                  <th>Decision</th>
                  <th>Reviewed</th>
                </tr>
              </thead>
              <tbody>
                {feedback.data.map((row) => (
                  <tr key={row.id}>
                    <td>{row.original.subject}</td>
                    <td>{label(row.category)}</td>
                    <td>
                      <Status value={row.action} />
                    </td>
                    <td>{when(row.timestamp)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </>
  );
}
function AutomationView() {
  const result = useLoad(inbox.automation);
  const [name, setName] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [reviewId, setReviewId] = useState("");
  const feature = result.data?.categories.find(
    (c) => c.category === "feature_request",
  );
  async function run(operation: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await operation();
      result.reload();
    } catch (err) {
      setError(explain(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Panel
        title="Automatic reply eligibility"
        subtitle="20 consecutive unchanged approvals and explicit operator approval are required."
      >
        {result.pending ? (
          <Loading />
        ) : result.error ? (
          <Notice onRetry={result.reload}>{result.error}</Notice>
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Category</th>
                  <th>Streak</th>
                  <th>Eligible</th>
                  <th>Policy</th>
                </tr>
              </thead>
              <tbody>
                {result.data?.categories.map((c) => (
                  <tr key={c.category}>
                    <td>{label(c.category)}</td>
                    <td>
                      {c.consecutive} / {c.threshold}
                    </td>
                    <td>
                      {c.eligible ? (
                        <Badge tone="green">Eligible</Badge>
                      ) : (
                        "Pending"
                      )}
                    </td>
                    <td>
                      {c.active ? (
                        <Status value="active" />
                      ) : c.category !== "feature_request" ? (
                        "Manual review"
                      ) : (
                        "Inactive"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {feature && (
          <div className="policy-controls">
            <label>
              Operator name
              <input
                maxLength={100}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Enter your name"
              />
            </label>
            <button
              className="button secondary"
              disabled={
                !name.trim() || busy || (!feature.eligible && !feature.active)
              }
              onClick={() =>
                void run(() =>
                  inbox.policy(feature.category, !feature.active, name.trim()),
                )
              }
            >
              {feature.active
                ? "Disable automation"
                : "Activate feature acknowledgments"}
            </button>
          </div>
        )}
        {error && <Notice>{error}</Notice>}
      </Panel>
      <Panel
        title="Automation audit"
        subtitle="Decisions and revocations recorded by the Inbox Agent"
      >
        {!result.data?.audit.length ? (
          <Empty icon={Shield} title="No automation decisions yet" />
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Event</th>
                  <th>Category</th>
                  <th>Reason</th>
                  <th>Recorded</th>
                </tr>
              </thead>
              <tbody>
                {result.data.audit.map((a, i) => (
                  <tr key={a.at + i}>
                    <td>{label(a.event)}</td>
                    <td>{a.category ? label(a.category) : "—"}</td>
                    <td>{a.reason ? label(a.reason) : "—"}</td>
                    <td>{when(a.at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="policy-controls">
          <label>
            Review an automatic send
            <input
              value={reviewId}
              onChange={(e) => setReviewId(e.target.value)}
              placeholder="Email ID"
            />
          </label>
          <button
            className="button secondary"
            disabled={!name.trim() || !reviewId.trim() || busy}
            onClick={() =>
              void run(() => inbox.review(reviewId.trim(), true, name.trim()))
            }
          >
            Mark passed
          </button>
          <button
            className="button danger"
            disabled={!name.trim() || !reviewId.trim() || busy}
            onClick={() =>
              void run(() => inbox.review(reviewId.trim(), false, name.trim()))
            }
          >
            Fail and revoke
          </button>
        </div>
      </Panel>
    </>
  );
}
export function InboxPage() {
  const [query, setQuery] = useSearchParams(),
    id = query.get("id") || "";
  const [tab, setTab] = useState("Inbox"),
    [page, setPage] = useState(0),
    [filter, setFilter] = useState(""),
    [status, setStatus] = useState("");
  const [creating, setCreating] = useState(false),
    [form, setForm] = useState<EmailInput>(blank),
    [error, setError] = useState(""),
    [saving, setSaving] = useState(false);
  const fetchRows = useCallback(() => inbox.list(25, page * 25), [page]);
  const fetchDetail = useCallback(
    () => (id ? inbox.get(id) : Promise.resolve(null)),
    [id],
  );
  const list = useLoad(fetchRows),
    detail = useLoad(fetchDetail);
  const rows = (list.data ?? []).filter(
    (r) =>
      (!status || r.status === status) &&
      (r.email.subject + " " + r.email.from)
        .toLowerCase()
        .includes(filter.toLowerCase()),
  );
  function refresh() {
    list.reload();
    detail.reload();
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setSaving(true);
    try {
      const row = await inbox.create(form);
      setCreating(false);
      setForm(blank);
      setPage(0);
      setQuery({ id: row.id });
      list.reload();
    } catch (err) {
      setError(explain(err));
    } finally {
      setSaving(false);
    }
  }
  return (
    <>
      <PageHeading
        tag="CUSTOMER OPERATIONS"
        title="Inbox Agent"
        description="Triage customer emails, refine replies, and review automation decisions."
        action={
          <button
            className="button primary"
            onClick={() => {
              setTab("Inbox");
              setCreating(!creating);
            }}
          >
            <Plus size={17} />
            {creating ? "Close form" : "Add email"}
          </button>
        }
      />
      <div className="tabs" aria-label="Inbox sections">
        {["Inbox", "Human feedback", "Automation"].map((t) => (
          <button
            key={t}
            className={tab === t ? "active" : ""}
            aria-pressed={tab === t}
            onClick={() => setTab(t)}
          >
            {t}
          </button>
        ))}
      </div>
      {tab === "Human feedback" ? (
        <FeedbackView />
      ) : tab === "Automation" ? (
        <AutomationView />
      ) : (
        <>
          {creating && (
            <Panel
              title="Add a customer email"
              subtitle="Add a message for classification and draft review. Delivery is simulated."
            >
              <form className="form-stack" onSubmit={submit}>
                {error && <Notice>{error}</Notice>}
                <div className="form-grid">
                  <label>
                    Sender email
                    <input
                      required
                      type="email"
                      maxLength={254}
                      value={form.from}
                      onChange={(e) =>
                        setForm({ ...form, from: e.target.value })
                      }
                      placeholder="customer@example.com"
                    />
                  </label>
                  <label>
                    Subject
                    <input
                      required
                      maxLength={300}
                      value={form.subject}
                      onChange={(e) =>
                        setForm({ ...form, subject: e.target.value })
                      }
                    />
                  </label>
                </div>
                <label>
                  Message
                  <textarea
                    rows={4}
                    required
                    maxLength={12000}
                    value={form.body}
                    onChange={(e) => setForm({ ...form, body: e.target.value })}
                  />
                </label>
                <div className="button-row">
                  <button className="button primary" disabled={saving}>
                    {saving ? "Adding…" : "Add to inbox"}
                  </button>
                </div>
              </form>
            </Panel>
          )}
          <div className="inbox-layout">
            <Panel
              title="Inbox"
              subtitle="25 messages per page"
              action={
                <button
                  className="icon-button"
                  aria-label="Refresh inbox"
                  onClick={refresh}
                >
                  <RefreshCw size={16} />
                </button>
              }
            >
              <div className="list-controls">
                <label className="search-field">
                  <Search size={15} />
                  <input
                    aria-label="Search this page"
                    placeholder="Search this page…"
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                  />
                </label>
                <select
                  aria-label="Filter email status"
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                >
                  <option value="">All statuses</option>
                  {[
                    "received",
                    "drafted",
                    "approved",
                    "edited",
                    "rejected",
                    "auto_sent",
                  ].map((s) => (
                    <option value={s} key={s}>
                      {label(s)}
                    </option>
                  ))}
                </select>
              </div>
              {list.pending ? (
                <Loading />
              ) : list.error ? (
                <Notice onRetry={list.reload}>{list.error}</Notice>
              ) : rows.length ? (
                <div className="inbox-list">
                  {rows.map((row) => (
                    <button
                      className={id === row.id ? "selected" : ""}
                      key={row.id}
                      onClick={() => setQuery({ id: row.id })}
                    >
                      <span className="mail-avatar">
                        {row.email.from.slice(0, 2).toUpperCase()}
                      </span>
                      <span>
                        <strong>{row.email.subject}</strong>
                        <small>{row.email.from}</small>
                      </span>
                      <Status
                        value={row.draft?.classification.priority ?? row.status}
                      />
                    </button>
                  ))}
                </div>
              ) : (
                <Empty
                  title="No matching emails"
                  description="Add an email or adjust the filters."
                />
              )}
              <div className="pagination">
                <button
                  className="icon-button"
                  aria-label="Previous email page"
                  disabled={!page || list.pending}
                  onClick={() => setPage((p) => p - 1)}
                >
                  <ChevronLeft size={17} />
                </button>
                <span>Page {page + 1}</span>
                <button
                  className="icon-button"
                  aria-label="Next email page"
                  disabled={(list.data?.length ?? 0) < 25 || list.pending}
                  onClick={() => setPage((p) => p + 1)}
                >
                  <ChevronRight size={17} />
                </button>
              </div>
            </Panel>
            <section className="panel detail-panel">
              {detail.pending && id ? (
                <Loading />
              ) : detail.error ? (
                <Notice onRetry={detail.reload}>{detail.error}</Notice>
              ) : detail.data?.id === id ? (
                <EmailDetail
                  key={
                    id + "-" + detail.data.revision + "-" + detail.data.status
                  }
                  row={detail.data}
                  update={refresh}
                />
              ) : (
                <Empty
                  icon={Mail}
                  title="Select an email"
                  description="Open a message to see classification, drafts and review actions."
                />
              )}
            </section>
          </div>
        </>
      )}
    </>
  );
}
