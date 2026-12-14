import {
  AlertCircle,
  ArrowUpRight,
  ExternalLink,
  Inbox,
  LoaderCircle,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import type { Citation } from "../../types/contracts";
import { href, label } from "../../utils/display";

export function PageHeading({
  tag,
  title,
  description,
  action,
}: {
  tag?: string;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <header className="page-heading">
      <div>
        {tag && <p className="eyebrow">{tag}</p>}
        <h1>{title}</h1>
        <p className="muted">{description}</p>
      </div>
      {action}
    </header>
  );
}
export function Panel({
  title,
  subtitle,
  action,
  children,
  className = "",
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={"panel " + className}>
      <header className="panel-head">
        <div>
          <h2>{title}</h2>
          {subtitle && <p className="muted">{subtitle}</p>}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}
export function IconTile({
  icon: Icon,
  tone = "violet",
}: {
  icon: LucideIcon;
  tone?: string;
}) {
  return (
    <span className={"icon-tile " + tone}>
      <Icon size={19} strokeWidth={1.9} />
    </span>
  );
}
export function Metric({
  icon,
  tone,
  title,
  value,
  description,
}: {
  icon: LucideIcon;
  tone: string;
  title: string;
  value: string;
  description: string;
}) {
  return (
    <section className="metric">
      <IconTile icon={icon} tone={tone} />
      <div className="metric-title">{title}</div>
      <strong>{value}</strong>
      <p>{description}</p>
    </section>
  );
}
export function Badge({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: string;
}) {
  return <span className={"badge " + tone}>{children}</span>;
}
export function Status({ value }: { value: string }) {
  const tone = [
    "approved",
    "existing",
    "configuration",
    "auto_sent",
    "active",
  ].includes(value)
    ? "green"
    : ["rejected", "urgent", "unsupported"].includes(value)
      ? "rose"
      : ["draft", "drafted", "high", "modified", "eligible"].includes(value)
        ? "amber"
        : "neutral";
  return <Badge tone={tone}>{label(value)}</Badge>;
}
export function Notice({
  children,
  onRetry,
}: {
  children: ReactNode;
  onRetry?: () => void;
}) {
  return (
    <div className="notice" role="alert">
      <AlertCircle size={17} />
      <span>{children}</span>
      {onRetry && (
        <button type="button" className="text-button" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}
export function Loading({ children = "Loading…" }: { children?: ReactNode }) {
  return (
    <div className="empty" role="status">
      <LoaderCircle className="spin" size={22} />
      <span>{children}</span>
    </div>
  );
}
export function Empty({
  title,
  description,
  icon: Icon = Inbox,
  action,
}: {
  title: string;
  description?: string;
  icon?: LucideIcon;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <span className="empty-icon">
        <Icon size={23} />
      </span>
      <strong>{title}</strong>
      {description && <p>{description}</p>}
      {action}
    </div>
  );
}
export function ActionLink({
  to,
  children,
  primary = false,
}: {
  to: string;
  children: ReactNode;
  primary?: boolean;
}) {
  return (
    <Link to={to} className={"button " + (primary ? "primary" : "secondary")}>
      {children}
      <ArrowUpRight size={15} />
    </Link>
  );
}
export function Citations({
  items,
  onSelect,
}: {
  items: Citation[];
  onSelect?: (citation: Citation) => void;
}) {
  if (!items.length) return null;
  return (
    <ol className="citations">
      {items.map((item, i) => (
        <li key={item.article + "-" + i}>
          <span className="citation-index">{i + 1}</span>
          {onSelect ? (
            <button className="text-button" onClick={() => onSelect(item)}>
              {item.title}
            </button>
          ) : (
            <a href={href(item.url)} target="_blank" rel="noreferrer">
              {item.title}
            </a>
          )}
          {href(item.url) && (
            <a
              href={href(item.url)}
              target="_blank"
              rel="noreferrer"
              aria-label={"Open source: " + item.title}
            >
              <ExternalLink size={14} />
            </a>
          )}
        </li>
      ))}
    </ol>
  );
}
