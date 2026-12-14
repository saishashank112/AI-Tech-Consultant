import { useEffect, useRef, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  Activity,
  ArrowUpRight,
  AudioLines,
  BookOpen,
  ChartNoAxesCombined,
  ChevronRight,
  CircleHelp,
  Command,
  LayoutDashboard,
  Mail,
  Menu,
  Search,
  Settings2,
  X,
} from "lucide-react";

const navigation = [
  { href: "/", title: "Overview", icon: LayoutDashboard, group: "Workspace" },
  {
    href: "/knowledge",
    title: "Knowledge Brain",
    icon: BookOpen,
    group: "Workspace",
  },
  { href: "/inbox", title: "Inbox Agent", icon: Mail, group: "Workspace" },
  {
    href: "/meetings",
    title: "Meeting Consultant",
    icon: AudioLines,
    group: "Workspace",
  },
  {
    href: "/evaluations",
    title: "AI Evaluations",
    icon: ChartNoAxesCombined,
    group: "Administration",
  },
  {
    href: "/settings",
    title: "Settings",
    icon: Settings2,
    group: "Administration",
  },
];
export function Shell() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [mobile, setMobile] = useState(false);
  const [search, setSearch] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const current = navigation.find((n) => n.href === pathname) || navigation[0];
  function openSearch() {
    setSearch("");
    dialog.current?.showModal();
  }
  useEffect(() => {
    function handle(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        openSearch();
      }
      if (e.key === "Escape") setMobile(false);
    }
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, []);
  return (
    <div className="shell">
      {mobile && (
        <button
          className="sidebar-scrim"
          aria-label="Close navigation"
          onClick={() => setMobile(false)}
        />
      )}
      <aside
        id="workspace-navigation"
        className={"sidebar " + (mobile ? "sidebar-open" : "")}
      >
        <NavLink className="brand" to="/" onClick={() => setMobile(false)}>
          <img src="/hq.svg" alt="" width="39" height="39" />
          <span>
            <strong>Consultant HQ</strong>
            <small>AI TECH CONSULTANT</small>
          </span>
        </NavLink>
        <nav aria-label="Main navigation" className="main-nav">
          {["Workspace", "Administration"].map((group) => (
            <div key={group}>
              <div className="nav-group">{group}</div>
              {navigation
                .filter((n) => n.group === group)
                .map(({ href, title, icon: Icon }) => (
                  <NavLink
                    className="nav-item"
                    end={href === "/"}
                    key={href}
                    to={href}
                    onClick={() => setMobile(false)}
                  >
                    <Icon size={19} />
                    <span>{title}</span>
                  </NavLink>
                ))}
            </div>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <NavLink className="nav-item help" to="/settings">
            <CircleHelp size={18} />
            Connection settings
            <ArrowUpRight size={14} />
          </NavLink>
          <div className="operator">
            <span className="avatar">HQ</span>
            <span>
              <strong>Local workspace</strong>
              <small>Operator console</small>
            </span>
          </div>
        </div>
      </aside>
      <div className="workspace">
        <header className="topbar">
          <div className="breadcrumb">
            <button
              aria-label="Open navigation"
              aria-controls="workspace-navigation"
              aria-expanded={mobile}
              className="icon-button menu-button"
              onClick={() => setMobile(!mobile)}
            >
              <Menu size={21} />
            </button>
            <span>Workspace</span>
            <ChevronRight size={14} />
            <strong>{current.title}</strong>
          </div>
          <div className="top-actions">
            <button
              className="workspace-search"
              aria-label="Find a page"
              onClick={openSearch}
            >
              <Search size={17} />
              <span>Find a page</span>
              <kbd>
                <Command size={11} /> K
              </kbd>
            </button>
            <NavLink
              className="top-status"
              to="/settings"
              aria-label="Service connections"
            >
              <Activity size={17} />
            </NavLink>
          </div>
        </header>
        <main className="main-content" key={pathname}>
          <Outlet />
        </main>
      </div>
      <dialog
        ref={dialog}
        className="search-dialog"
        onClick={(e) => {
          if (e.target === dialog.current) dialog.current?.close();
        }}
      >
        <div className="search-dialog-head">
          <Search size={19} />
          <input
            autoFocus
            aria-label="Find a page"
            placeholder="Find a page…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <button
            className="icon-button"
            aria-label="Close search"
            onClick={() => dialog.current?.close()}
          >
            <X size={18} />
          </button>
        </div>
        <div className="search-options">
          {navigation
            .filter((n) => n.title.toLowerCase().includes(search.toLowerCase()))
            .map((n) => (
              <button
                key={n.href}
                onClick={() => {
                  dialog.current?.close();
                  navigate(n.href);
                }}
              >
                <n.icon size={19} />
                {n.title}
                <ArrowUpRight size={15} />
              </button>
            ))}
          {!navigation.some((n) =>
            n.title.toLowerCase().includes(search.toLowerCase()),
          ) && <p className="muted">No pages match that search.</p>}
        </div>
      </dialog>
    </div>
  );
}
