import { UI } from "@forge/ui";
import { useState, useEffect } from "react";
import { useBridge } from "@forge/bridge";

export default function AdminPage() {
  const [status, setStatus] = useState("ready");
  const [checklist, setChecklist] = useState(null);
  const [replies, setReplies] = useState([]);
  const [scorecard, setScorecard] = useState(null);
  const [teams, setTeams] = useState([]);
  const [poKey, setPoKey] = useState("");
  const bridge = useBridge();

  useEffect(() => {
    // Refresh checklist on mount
    bridge.invoke("demo-admin", { action: "getSetupChecklist" }).then((resp) => {
      setChecklist(resp.checklist);
    });
    bridge.invoke("demo-admin", { action: "listSimulatorReplies" }).then((resp) => {
      setReplies(resp.replies);
    });
  }, []);

  const handleLoadDemo = async () => {
    setStatus("loading...");
    const resp = await bridge.invoke("demo-admin", { action: "loadDemoData" });
    if (resp.success) {
      setStatus(
        `seeded on ${resp.seededOn} — ${resp.suppliers} suppliers, ${resp.pos} POs, ${resp.lines} lines`,
      );
      // Refresh checklist after load
      const cl = await bridge.invoke("demo-admin", { action: "getSetupChecklist" });
      setChecklist(cl.checklist);
    } else {
      setStatus(`error: ${resp.error}`);
    }
  };

  const handleRefreshScorecard = async () => {
    setStatus("refreshing scorecard...");
    const resp = await bridge.invoke("demo-admin", { action: "refreshScorecard" });
    if (resp.success) {
      setScorecard(resp.scorecard);
      setStatus("scorecard refreshed");
    } else {
      setStatus(`error: ${resp.error}`);
    }
  };

  const handleGetTeamsForPo = async () => {
    if (!poKey) return;
    const resp = await bridge.invoke("demo-admin", { action: "getTeamsForPo", poKey });
    setTeams(resp.teams);
    setStatus(`teams for ${poKey}: ${resp.teams.length} teams`);
  };

  return (
    <UI>
      <h1>Demo Admin</h1>

      <section>
        <h2>Load Demo Data</h2>
        <p>One-click loader for Kestrel Robotics demo world into Jira, JSM and Forge storage.</p>
        <button onClick={handleLoadDemo}>Load demo data</button>
        {status !== "ready" && <p>{status}</p>}
      </section>

      <section>
        <h2>Setup Checklist</h2>
        <p>Verify which demo setup steps are complete on this site.</p>
        {checklist ? (
          <ul>
            {checklist.checks.map((check) => (
              <li
                key={check.id}
                style={{ textDecoration: check.status === "done" ? "line-through" : "none" }}
              >
                <strong>{check.title}</strong>: {check.status}
                {check.detail && <div style={{ fontSize: 12, marginTop: 4 }}>{check.detail}</div>}
              </li>
            ))}
          </ul>
        ) : (
          <p>Loading...</p>
        )}
      </section>

      <section>
        <h2>Simulator Reply Library</h2>
        <p>View and manage simulator replies associated with the seeded demo world.</p>
        {replies.length > 0 ? (
          <ul>
            {replies.map((reply) => (
              <li key={reply.poRef}>
                <strong>Beat:</strong> {reply.beat} | <strong>PO ref:</strong> {reply.poRef}
                <br />
                <strong>From:</strong> {reply.from}
              </li>
            ))}
          </ul>
        ) : (
          <p>No replies yet. Load demo data first.</p>
        )}
      </section>

      <section>
        <h2>Weekly Supplier Scorecard</h2>
        <p>Generate and refresh the weekly supplier scorecard in Confluence.</p>
        <button onClick={handleRefreshScorecard}>Refresh scorecard</button>
        {scorecard && (
          <div>
            <h3>Scorecard week of {scorecard.weekOf}</h3>
            <pre>{JSON.stringify(scorecard, null, 2)}</pre>
          </div>
        )}
      </section>

      <section>
        <h2>Teams Behind PO</h2>
        <p>Show teams behind affected work for a purchase order.</p>
        <input
          type="text"
          placeholder="PO key (e.g. PRC-1)"
          value={poKey}
          onChange={(e) => setPoKey(e.target.value)}
        />
        <button onClick={handleGetTeamsForPo}>Show teams</button>
        {teams.length > 0 && (
          <ul>
            {teams.map((team) => (
              <li key={team.name}>{team.name}</li>
            ))}
          </ul>
        )}
      </section>
    </UI>
  );
}
