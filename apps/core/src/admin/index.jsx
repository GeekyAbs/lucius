import { useEffect, useState } from "react";
import ForgeReconciler, { Box, Button, Heading, Stack, Text, Textfield } from "@forge/react";
import { invoke } from "@forge/bridge";

export default function AdminPage() {
  const [status, setStatus] = useState("ready");
  const [checklist, setChecklist] = useState(null);
  const [replies, setReplies] = useState([]);
  const [scorecard, setScorecard] = useState(null);
  const [teams, setTeams] = useState([]);
  const [poKey, setPoKey] = useState("");

  const refreshChecklist = () =>
    invoke("demo-admin", { action: "getSetupChecklist" }).then((resp) =>
      setChecklist(resp.checklist),
    );

  useEffect(() => {
    refreshChecklist().catch(() => setChecklist(null));
    invoke("demo-admin", { action: "listSimulatorReplies" })
      .then((resp) => setReplies(resp.replies))
      .catch(() => setReplies([]));
  }, []);

  const handleLoadDemo = async () => {
    setStatus("Loading the demo world...");
    const resp = await invoke("demo-admin", { action: "loadDemoData" });
    if (resp.success) {
      setStatus(
        `Seeded on ${resp.seededOn}: ${resp.suppliers} suppliers, ${resp.pos} POs, ${resp.lines} lines.`,
      );
      await refreshChecklist();
    } else {
      setStatus(`Error: ${resp.error}`);
    }
  };

  const handleRefreshScorecard = async () => {
    setStatus("Refreshing the scorecard...");
    const resp = await invoke("demo-admin", { action: "refreshScorecard" });
    if (resp.success) {
      setScorecard(resp.scorecard);
      setStatus("Scorecard refreshed.");
    } else {
      setStatus(`Error: ${resp.error}`);
    }
  };

  const handleGetTeamsForPo = async () => {
    if (!poKey) return;
    const resp = await invoke("demo-admin", { action: "getTeamsForPo", poKey });
    setTeams(resp.teams);
    setStatus(`Teams for ${poKey}: ${resp.teams.length}.`);
  };

  return (
    <Stack space="space.200">
      <Heading size="large">Lucius demo admin</Heading>

      <Box>
        <Stack space="space.100">
          <Heading size="medium">Load demo data</Heading>
          <Text>
            Loads Kestrel Robotics into Jira, JSM and Forge storage: the K2 build plan, six
            fictional suppliers, POs, lines, history and teams, all dated from today.
          </Text>
          <Button onClick={handleLoadDemo}>Load demo data</Button>
          {status !== "ready" && <Text>{status}</Text>}
        </Stack>
      </Box>

      <Box>
        <Stack space="space.100">
          <Heading size="medium">Setup checklist</Heading>
          {checklist ? (
            checklist.checks.map((check) => (
              <Text key={check.id}>
                {check.status === "done" ? "✓" : check.status === "manual" ? "✋" : "☐"}{" "}
                {check.title}: {check.detail}
              </Text>
            ))
          ) : (
            <Text>Loading...</Text>
          )}
        </Stack>
      </Box>

      <Box>
        <Stack space="space.100">
          <Heading size="medium">Simulator replies</Heading>
          {replies.length > 0 ? (
            replies.map((reply) => (
              <Text key={reply.poRef}>
                {reply.beat} ({reply.poRef}, from {reply.from})
              </Text>
            ))
          ) : (
            <Text>No replies yet. Load demo data first.</Text>
          )}
        </Stack>
      </Box>

      <Box>
        <Stack space="space.100">
          <Heading size="medium">Weekly supplier scorecard</Heading>
          <Text>Builds this week's scorecard and creates or updates its Confluence page.</Text>
          <Button onClick={handleRefreshScorecard}>Refresh scorecard</Button>
          {scorecard && <Text>Scorecard for the week of {scorecard.weekOf} is ready.</Text>}
        </Stack>
      </Box>

      <Box>
        <Stack space="space.100">
          <Heading size="medium">Teams behind a PO</Heading>
          <Textfield
            label="Purchase order key"
            placeholder="PRC-1"
            value={poKey}
            onChange={(event) => setPoKey(event.target.value)}
          />
          <Button onClick={handleGetTeamsForPo}>Show teams</Button>
          {teams.map((team) => (
            <Text key={team.name}>{team.name}</Text>
          ))}
        </Stack>
      </Box>
    </Stack>
  );
}

ForgeReconciler.render(<AdminPage />);
