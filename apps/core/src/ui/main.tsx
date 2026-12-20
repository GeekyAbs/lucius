import { events, view } from "@forge/bridge";
import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import type { IssueKey } from "@lucius/domain";
import { Board } from "./board.tsx";
import { BuildPanel } from "./build-panel.tsx";
import { PoPanel } from "./po-panel.tsx";
import "./styles.css";

interface Context {
  moduleKey: string;
  extension: { issue?: { key: string }; project?: { key: string } };
}

/** One bundle for every Lucius screen; the module it was opened in picks the screen. */
function App() {
  const [context, setContext] = useState<Context | null>(null);
  // Bumped when Jira says the issue changed, so a reply that lands shows without a reload.
  const [version, setVersion] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    view.getContext().then(
      (found) => setContext(found as unknown as Context),
      () => setFailed(true),
    );
    const subscription = events.on("JIRA_ISSUE_CHANGED", () => setVersion((v) => v + 1));
    return () => void subscription.then((s) => s.unsubscribe());
  }, []);
  if (failed)
    return <p className="subtle">Lucius could not read where it was opened. Reload the page.</p>;
  if (!context) return null;
  const issue = context.extension.issue?.key as IssueKey | undefined;
  switch (context.moduleKey) {
    case "po-panel":
      return issue ? <PoPanel poKey={issue} version={version} /> : null;
    case "build-panel":
      return issue ? <BuildPanel issueKey={issue} version={version} /> : null;
    default:
      return <Board projectKey={context.extension.project?.key ?? null} />;
  }
}

void view.theme.enable();
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
