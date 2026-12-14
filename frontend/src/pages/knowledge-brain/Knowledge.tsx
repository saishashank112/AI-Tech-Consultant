import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowUpRight,
  BookOpen,
  FileImage,
  Paperclip,
  Plus,
  Send,
  ShieldAlert,
  Sparkles,
  X,
} from "lucide-react";
import {
  Badge,
  Citations,
  Empty,
  IconTile,
  Loading,
  Notice,
  PageHeading,
  Panel,
} from "../../components/common/ui";
import { useLoad } from "../../hooks/useLoad";
import { explain } from "../../services/http";
import { knowledge } from "../../services/knowledge";
import type { Answer, Article, Citation } from "../../types/contracts";
import { href, label } from "../../utils/display";

type Attachment = { name: string; data: string; preview: string };
type Exchange = {
  question: string;
  image?: Attachment;
  answer?: Answer;
  failure?: string;
};
const prompts = [
  "How do I import categories from a CSV?",
  "Where do I create a new email mailbox?",
  "Can I host WordPress on my directory?",
];
const mime = ["image/png", "image/jpeg", "image/gif", "image/webp"];
function prepare(file: File): Promise<Attachment> {
  if (!mime.includes(file.type) || file.size > 3_500_000)
    return Promise.reject(
      new Error("Choose a PNG, JPEG, GIF or WebP under 3.5 MB."),
    );
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("The image could not be read."));
    reader.onload = () => {
      const preview = String(reader.result);
      resolve({
        name: file.name,
        preview,
        data: preview.slice(preview.indexOf(",") + 1),
      });
    };
    reader.readAsDataURL(file);
  });
}
function Screenshot({ url, alt }: { url: string; alt: string }) {
  const [unavailable, setUnavailable] = useState(false);
  const link = href(url);
  if (!link) return null;
  if (unavailable)
    return (
      <a className="inline-link" href={link} target="_blank" rel="noreferrer">
        <FileImage size={15} /> Open screenshot at source
      </a>
    );
  return (
    <a href={link} target="_blank" rel="noreferrer" className="source-image">
      <img
        src={link}
        alt={alt || "Article screenshot"}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setUnavailable(true)}
      />
      {alt && <small>{alt}</small>}
    </a>
  );
}
export function Knowledge() {
  const health = useLoad(knowledge.health);
  const [input, setInput] = useState(""),
    [image, setImage] = useState<Attachment>(),
    [error, setError] = useState("");
  const [exchanges, setExchanges] = useState<Exchange[]>([]),
    [busy, setBusy] = useState(false);
  const [citation, setCitation] = useState<Citation>(),
    [article, setArticle] = useState<Article>(),
    [articleError, setArticleError] = useState(""),
    [articleBusy, setArticleBusy] = useState(false);
  const tail = useRef<HTMLDivElement>(null),
    file = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (exchanges.length) tail.current?.scrollIntoView({ block: "nearest" });
  }, [exchanges, busy]);
  useEffect(() => {
    if (!citation) return;
    let live = true;
    setArticle(undefined);
    setArticleBusy(true);
    setArticleError("");
    void knowledge
      .article(citation.article)
      .then((value) => {
        if (live) setArticle(value);
      })
      .catch((err) => {
        if (live) setArticleError(explain(err));
      })
      .finally(() => {
        if (live) setArticleBusy(false);
      });
    return () => {
      live = false;
    };
  }, [citation]);
  async function send(question: string) {
    const text = question.trim();
    if (!text || busy) return;
    setBusy(true);
    setError("");
    setInput("");
    const pending = { question: text, image };
    setImage(undefined);
    setExchanges((prev) => [...prev, pending]);
    try {
      const answer = await knowledge.chat(text, image?.data);
      setExchanges((prev) => [...prev.slice(0, -1), { ...pending, answer }]);
    } catch (err) {
      setExchanges((prev) => [
        ...prev.slice(0, -1),
        { ...pending, failure: explain(err) },
      ]);
      setInput(text);
      setImage(image);
    } finally {
      setBusy(false);
    }
  }
  function submit(e: FormEvent) {
    e.preventDefault();
    void send(input);
  }
  return (
    <>
      <PageHeading
        tag="KNOWLEDGE WORKSPACE"
        title="Knowledge Brain"
        description="Ask about Brilliant Directories and inspect the sources behind the answer."
        action={
          <button
            className="button secondary"
            disabled={busy || !exchanges.length}
            onClick={() => {
              setExchanges([]);
              setCitation(undefined);
              setArticle(undefined);
              setImage(undefined);
              setInput("");
              setError("");
            }}
          >
            <Plus size={17} /> New chat
          </button>
        }
      />
      <div className="work-split">
        <section className="panel chat-panel">
          <div className="chat-heading">
            <IconTile icon={BookOpen} />
            <div>
              <strong>Knowledge assistant</strong>
              <small>Brilliant Directories support library</small>
            </div>
            <Badge tone={health.data ? "green" : "neutral"}>
              {health.data
                ? "Connected"
                : health.pending
                  ? "Checking"
                  : "Unavailable"}
            </Badge>
          </div>
          <div className="chat-scroll" aria-live="polite">
            {!exchanges.length ? (
              <div className="chat-welcome">
                <div className="welcome-symbol">
                  <Sparkles size={29} />
                </div>
                <h2>What would you like to know?</h2>
                <p>
                  Ask about a feature, a setting, or a screenshot from your
                  admin workspace.
                </p>
                <div className="prompt-list">
                  {prompts.map((text) => (
                    <button
                      key={text}
                      onClick={() => void send(text)}
                      disabled={busy}
                    >
                      {text}
                      <ArrowUpRight size={15} />
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              exchanges.map((entry, i) => (
                <div className="exchange" key={i}>
                  <div className="user-message">
                    {entry.question}
                    {entry.image && (
                      <img src={entry.image.preview} alt={entry.image.name} />
                    )}
                  </div>
                  {entry.answer && (
                    <div className="assistant-answer">
                      <IconTile icon={Sparkles} />
                      <div>
                        <strong>Knowledge Brain</strong>
                        <p className="preserve">{entry.answer.answer}</p>
                        {entry.answer.reason && (
                          <div className="escalation">
                            <ShieldAlert size={17} />
                            <div>
                              <strong>
                                {entry.answer.escalation_id
                                  ? "Sent for human review"
                                  : "Answer needs review"}
                              </strong>
                              <small>
                                {label(entry.answer.reason)}
                                {entry.answer.escalation_id
                                  ? " · Reference " +
                                    entry.answer.escalation_id.slice(0, 10)
                                  : ""}
                              </small>
                            </div>
                          </div>
                        )}
                        <Citations
                          items={entry.answer.citations}
                          onSelect={setCitation}
                        />
                      </div>
                    </div>
                  )}
                  {entry.failure && <Notice>{entry.failure}</Notice>}
                </div>
              ))
            )}
            {busy && <Loading>Searching the knowledge base…</Loading>}
            <div ref={tail} />
          </div>
          <form className="composer" onSubmit={submit}>
            {error && <Notice>{error}</Notice>}
            {image && (
              <div className="attachment">
                <FileImage size={16} />
                {image.name}
                <button
                  className="icon-button"
                  aria-label="Remove attachment"
                  type="button"
                  onClick={() => setImage(undefined)}
                >
                  <X size={16} />
                </button>
              </div>
            )}
            <div className="message-box">
              <textarea
                rows={2}
                aria-label="Ask a question"
                maxLength={2000}
                placeholder="Ask a question about your directory…"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void send(input);
                  }
                }}
              />
              <div>
                <input
                  ref={file}
                  type="file"
                  accept={mime.join(",")}
                  hidden
                  onChange={(e) => {
                    const chosen = e.target.files?.[0];
                    e.target.value = "";
                    if (chosen) {
                      setError("");
                      void prepare(chosen)
                        .then(setImage)
                        .catch((err) => setError(explain(err)));
                    }
                  }}
                />
                <button
                  className="icon-button"
                  type="button"
                  aria-label="Attach screenshot"
                  onClick={() => file.current?.click()}
                  disabled={busy}
                >
                  <Paperclip size={19} />
                </button>
                <button
                  className="button primary icon-only"
                  aria-label="Send question"
                  disabled={busy || !input.trim()}
                >
                  <Send size={17} />
                </button>
              </div>
            </div>
            <small>
              Answers can include an article citation or a human review
              reference.
            </small>
          </form>
        </section>
        <Panel
          title="Source inspector"
          subtitle="Article text and screenshot evidence"
        >
          {!citation ? (
            <Empty
              icon={BookOpen}
              title="Select a citation"
              description="Sources are shown here when you open a citation in an answer."
            />
          ) : articleBusy ? (
            <Loading>Loading article…</Loading>
          ) : articleError ? (
            <Notice>{articleError}</Notice>
          ) : (
            article && (
              <div className="article-preview">
                {article.category && (
                  <Badge tone="violet">{article.category}</Badge>
                )}
                <h3>{article.title}</h3>
                {href(article.url) && (
                  <a
                    href={href(article.url)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-link"
                  >
                    Open original article <ArrowUpRight size={15} />
                  </a>
                )}
                <p className="article-text preserve">{article.text}</p>
                {!!article.images.length && (
                  <>
                    <h4>Screenshots</h4>
                    {article.images.map((item, i) => (
                      <Screenshot key={item.url + i} {...item} />
                    ))}
                  </>
                )}
              </div>
            )
          )}
        </Panel>
      </div>
    </>
  );
}
