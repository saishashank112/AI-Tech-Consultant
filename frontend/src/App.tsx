import { lazy, Suspense } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { Loading } from "./components/common/ui";
import { Shell } from "./components/layout/Shell";

const Dashboard = lazy(() =>
  import("./pages/dashboard/Dashboard").then((m) => ({ default: m.Dashboard })),
);
const Knowledge = lazy(() =>
  import("./pages/knowledge-brain/Knowledge").then((m) => ({
    default: m.Knowledge,
  })),
);
const Inbox = lazy(() =>
  import("./pages/inbox-agent/InboxPage").then((m) => ({
    default: m.InboxPage,
  })),
);
const Meetings = lazy(() =>
  import("./pages/meeting-to-sow/MeetingsPage").then((m) => ({
    default: m.MeetingsPage,
  })),
);
const Evaluations = lazy(() =>
  import("./pages/evaluations/Evaluations").then((m) => ({
    default: m.Evaluations,
  })),
);
const Settings = lazy(() =>
  import("./pages/settings/Settings").then((m) => ({ default: m.Settings })),
);

export default function App() {
  return (
    <Routes>
      <Route element={<Shell />}>
        <Route
          index
          element={
            <Suspense fallback={<Loading />}>
              <Dashboard />
            </Suspense>
          }
        />
        <Route
          path="knowledge"
          element={
            <Suspense fallback={<Loading />}>
              <Knowledge />
            </Suspense>
          }
        />
        <Route
          path="inbox"
          element={
            <Suspense fallback={<Loading />}>
              <Inbox />
            </Suspense>
          }
        />
        <Route
          path="meetings"
          element={
            <Suspense fallback={<Loading />}>
              <Meetings />
            </Suspense>
          }
        />
        <Route
          path="evaluations"
          element={
            <Suspense fallback={<Loading />}>
              <Evaluations />
            </Suspense>
          }
        />
        <Route
          path="settings"
          element={
            <Suspense fallback={<Loading />}>
              <Settings />
            </Suspense>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
