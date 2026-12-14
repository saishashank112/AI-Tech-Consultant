import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import type { Draft, EmailInput, Reply } from "../schemas/contracts.js";
import { featureBody } from "../drafting/draft.js";

export class Conflict extends Error {}
export class Missing extends Error {}
type Status =
  "received" | "drafted" | "approved" | "edited" | "rejected" | "auto_sent";
type Record = {
  id: string;
  email: EmailInput;
  status: Status;
  revision: number;
  draft: Draft | null;
  created: string;
};
type Feedback = {
  id: number;
  emailId: string;
  category: string;
  version: number;
  action: string;
  timestamp: string;
  unchanged: boolean;
  original: EmailInput;
  draft: Draft;
  final: Reply;
  changes: Partial<RecordFields>;
};
type RecordFields = {
  subject: { before: string; after: string };
  body: { before: string; after: string };
};
type Policy = {
  enabled: boolean;
  version: number;
  approvedAt: string | null;
  approver: string | null;
  resetAfter?: number;
};
type Prompt = {
  version: number;
  guidance: string;
  state: "baseline" | "candidate" | "active";
  approvedAt?: string;
  approvedBy?: string;
  evaluation?: {
    dataset: string;
    baseline: number;
    candidate: number;
    cases: number;
  };
};
const parse = <T>(value: unknown) => JSON.parse(String(value)) as T;
const same = (a: Reply, b: Reply) =>
  a.subject === b.subject &&
  a.body.replace(/\r\n/g, "\n") === b.body.replace(/\r\n/g, "\n");
export const threshold = 20;

export class Store {
  private readonly db: DatabaseSync;
  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS emails(id TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS feedback(id INTEGER PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS outbox(email_id TEXT PRIMARY KEY, reply TEXT NOT NULL, created TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS prompts(version INTEGER PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS policies(category TEXT PRIMARY KEY, value TEXT NOT NULL);
      INSERT OR IGNORE INTO prompts VALUES(1,'{"version":1,"guidance":"","state":"baseline"}');`);
  }
  close() {
    this.db.close();
  }
  private tx<T>(run: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = run();
      this.db.exec("COMMIT");
      return result;
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
  }
  create(email: EmailInput) {
    const row: Record = {
      id: randomUUID(),
      email,
      status: "received",
      revision: 0,
      draft: null,
      created: new Date().toISOString(),
    };
    this.db
      .prepare("INSERT INTO emails VALUES(?,?)")
      .run(row.id, JSON.stringify(row));
    return row;
  }
  get(id: string) {
    const row = this.db.prepare("SELECT value FROM emails WHERE id=?").get(id);
    if (!row) throw new Missing("Email or resource not found");
    return parse<Record>(row.value);
  }
  detail(id: string) {
    const row = this.get(id);
    const delivery = this.db
      .prepare("SELECT reply,created FROM outbox WHERE email_id=?")
      .get(id);
    return {
      ...row,
      delivery: delivery
        ? {
            mode: "simulated",
            reply: parse<Reply>(delivery.reply),
            timestamp: delivery.created,
          }
        : null,
    };
  }
  reviewAutomation(id: string, passed: boolean, reviewer: string) {
    return this.tx(() => {
      const row = this.get(id);
      if (row.status !== "auto_sent" || !row.draft)
        throw new Conflict("Email was not auto-sent");
      const { intent: category } = row.draft.classification;
      const snapshot = this.automation(category);
      this.event("automation_review", { id, category, passed, reviewer });
      if (!passed && snapshot.policy?.enabled) {
        this.policy(category, {
          ...snapshot.policy,
          enabled: false,
          resetAfter: this.lastReview(),
        });
        this.event("revoked", {
          category,
          id,
          reason: "automation_review_failed",
        });
      }
      return this.automation(category);
    });
  }
  list(limit: number, offset: number) {
    return this.db
      .prepare("SELECT value FROM emails ORDER BY rowid DESC LIMIT ? OFFSET ?")
      .all(limit, offset)
      .map((row) => parse<Record>(row.value));
  }
  private save(row: Record) {
    this.db
      .prepare("UPDATE emails SET value=? WHERE id=?")
      .run(JSON.stringify(row), row.id);
  }
  private event(event: string, fields: object) {
    this.db
      .prepare("INSERT INTO audit(value) VALUES(?)")
      .run(JSON.stringify({ event, ...fields, at: new Date().toISOString() }));
  }
  audit(limit: number, offset: number) {
    return this.db
      .prepare("SELECT value FROM audit ORDER BY id DESC LIMIT ? OFFSET ?")
      .all(limit, offset)
      .map((row) => parse<object>(row.value));
  }
  feedback(limit = -1, offset = 0) {
    return this.db
      .prepare("SELECT value FROM feedback ORDER BY id DESC LIMIT ? OFFSET ?")
      .all(limit, offset)
      .map((row) => ({
        id: Number(row.id),
        ...parse<Omit<Feedback, "id">>(row.value),
      }));
  }
  prompts() {
    return this.db
      .prepare("SELECT value FROM prompts ORDER BY version")
      .all()
      .map((row) => parse<Prompt>(row.value));
  }
  active() {
    return (
      this.prompts()
        .filter((p) => p.state === "active")
        .at(-1) ?? this.prompts()[0]
    );
  }
  private streak(category: string, version: number, resetAfter: number) {
    const rows = this.db
      .prepare(
        `SELECT value FROM feedback WHERE json_extract(value,'$.category')=?
      AND json_extract(value,'$.version')=? AND id>? ORDER BY id DESC LIMIT ?`,
      )
      .all(category, version, resetAfter, threshold);
    const first = rows.findIndex((r) => !parse<Feedback>(r.value).unchanged);
    return first < 0 ? rows.length : first;
  }
  automation(category: string) {
    const version = this.active().version;
    const row = this.db
      .prepare("SELECT value FROM policies WHERE category=?")
      .get(category);
    const policy = row ? parse<Policy>(row.value) : null;
    const consecutive = this.streak(category, version, policy?.resetAfter ?? 0);
    return {
      category,
      version,
      consecutive,
      threshold,
      eligible: consecutive >= threshold,
      active: Boolean(
        category === "feature_request" &&
        consecutive >= threshold &&
        policy?.enabled &&
        version === policy.version,
      ),
      policy,
    };
  }
  private lastReview() {
    return Number(
      this.db.prepare("SELECT coalesce(max(id),0) AS id FROM feedback").get()
        ?.id,
    );
  }
  private policy(category: string, value: Policy) {
    this.db
      .prepare("INSERT OR REPLACE INTO policies VALUES(?,?)")
      .run(category, JSON.stringify(value));
  }
  setPolicy(category: string, enabled: boolean, approver: string) {
    return this.tx(() => {
      const snapshot = this.automation(category);
      if (enabled && (category !== "feature_request" || !snapshot.eligible))
        throw new Conflict("Requires 20 approvals and supported category");
      this.policy(category, {
        enabled,
        version: snapshot.version,
        approver,
        resetAfter: snapshot.policy?.resetAfter,
        approvedAt: new Date().toISOString(),
      });
      this.event("policy", {
        category,
        enabled,
        approver,
        version: snapshot.version,
      });
      return this.automation(category);
    });
  }
  private send(row: Record, reply: Reply) {
    this.db
      .prepare("INSERT INTO outbox VALUES(?,?,?)")
      .run(row.id, JSON.stringify(reply), new Date().toISOString());
  }
  putDraft(id: string, revision: number, draft: Draft) {
    return this.tx(() => {
      const row = this.get(id);
      if (
        row.revision !== revision ||
        !["received", "drafted"].includes(row.status) ||
        draft.promptVersion !== this.active().version
      )
        throw new Conflict("Stale email or prompt");
      row.draft = draft;
      row.revision++;
      row.status = "drafted";
      const category = draft.classification.intent;
      const snapshot = this.automation(category);
      const send =
        snapshot.active &&
        draft.automatedCandidate &&
        draft.body === featureBody;
      if (send) {
        this.send(row, { subject: draft.subject, body: draft.body });
        row.status = "auto_sent";
      }
      const reason = send
        ? "eligible"
        : !snapshot.active
          ? "policy_inactive"
          : "safety_check_failed";
      this.event("automation_decision", {
        id,
        category,
        send,
        reason,
        version: draft.promptVersion,
        consecutive: snapshot.consecutive,
      });
      if (snapshot.active && !send && snapshot.policy) {
        this.policy(category, {
          ...snapshot.policy,
          enabled: false,
          resetAfter: this.lastReview(),
        });
        this.event("revoked", { category, id, reason });
      }
      this.save(row);
      return row;
    });
  }
  finalize(
    id: string,
    revision: number,
    action: "approved" | "edited" | "rejected",
    reply?: Reply,
  ) {
    return this.tx(() => {
      const row = this.get(id);
      if (row.revision !== revision || row.status !== "drafted" || !row.draft)
        throw new Conflict("A current draft is required");
      const draft = row.draft;
      const final = reply ?? { subject: draft.subject, body: draft.body };
      if (action !== "approved" && same(final, draft))
        throw new Conflict("Use approve for identical replies");
      const category = draft.classification.intent;
      const unchanged = action === "approved" && same(draft, final);
      const before = this.automation(category);
      row.status = action;
      const changes: Partial<RecordFields> = {};
      for (const key of ["subject", "body"] as const)
        if (final[key] !== draft[key])
          changes[key] = { before: draft[key], after: final[key] };
      const record: Omit<Feedback, "id"> = {
        emailId: id,
        original: row.email,
        draft,
        final,
        changes,
        category,
        timestamp: new Date().toISOString(),
        action,
        version: draft.promptVersion,
        unchanged,
      };
      this.db
        .prepare("INSERT INTO feedback(value) VALUES(?)")
        .run(JSON.stringify(record));
      if (!unchanged && before.active && before.policy) {
        this.policy(category, {
          ...before.policy,
          enabled: false,
          resetAfter: this.lastReview(),
        });
        this.event("revoked", { category, id, reason: "human_changed_draft" });
      }
      this.send(row, final);
      this.save(row);
      return { ...row, final, delivery: "simulated" };
    });
  }
  analytics() {
    const rows = this.feedback();
    const aggregate = (items: Feedback[]) => {
      const accepted = items.filter((r) => r.unchanged).length;
      const edited = items.filter((r) => r.action === "edited").length;
      return {
        reviews: items.length,
        accepted,
        edited,
        rejected: items.length - accepted - edited,
        acceptanceRate: items.length ? accepted / items.length : null,
        editRate: items.length ? edited / items.length : null,
      };
    };
    const group = (field: "version" | "category") =>
      Object.fromEntries(
        [...new Set(rows.map((r) => r[field]))].map((key) => [
          key,
          aggregate(rows.filter((r) => r[field] === key)),
        ]),
      );
    const correctionPatterns = Object.fromEntries(
      [...new Set(rows.map((r) => r.category))].map((category) => {
        const related = rows.filter((r) => r.category === category);
        return [
          category,
          {
            subjects: related.filter((r) => r.changes.subject).length,
            bodies: related.filter((r) => r.changes.body).length,
            rejected: related.filter((r) => r.action === "rejected").length,
          },
        ];
      }),
    );
    return {
      ...aggregate(rows),
      byCategory: group("category"),
      byPrompt: group("version"),
      correctionPatterns,
    };
  }
  propose(guidance: string) {
    return this.tx(() => {
      const version = (this.prompts().at(-1)?.version ?? 0) + 1;
      const candidate: Prompt = { version, guidance, state: "candidate" };
      this.db
        .prepare("INSERT INTO prompts VALUES(?,?)")
        .run(version, JSON.stringify(candidate));
      this.event("prompt_proposed", { version });
      return candidate;
    });
  }
  activate(
    version: number,
    approver: string,
    evaluation: NonNullable<Prompt["evaluation"]>,
  ) {
    return this.tx(() => {
      const prompt = this.prompts().find((p) => p.version === version);
      if (
        !prompt ||
        prompt.state !== "candidate" ||
        version <= this.active().version ||
        evaluation.candidate < evaluation.baseline
      )
        throw new Conflict(
          "Requires a newer candidate with passing evaluation",
        );
      const active: Prompt = {
        ...prompt,
        evaluation,
        state: "active",
        approvedBy: approver,
        approvedAt: new Date().toISOString(),
      };
      this.db
        .prepare("UPDATE prompts SET value=? WHERE version=?")
        .run(JSON.stringify(active), version);
      this.event("prompt_activated", { version, approver, evaluation });
      return active;
    });
  }
}
