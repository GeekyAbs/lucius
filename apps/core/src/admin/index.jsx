import { useEffect, useState } from "react";
import ForgeReconciler, { Box, Button, Heading, Stack, Text, Textfield } from "@forge/react";
import { invoke } from "@forge/bridge";

const message = (error) => (error instanceof Error ? error.message : String(error));

export default function AdminPage() {
  const [status, setStatus] = useState("ready");
  const [checklist, setChecklist] = useState(null);
  const [replies, setReplies] = useState([]);
  const [scorecard, setScorecard] = useState(null);
  const [teams, setTeams] = useState([]);
  const [poKey, setPoKey] = useState("");
  const [spaceKey, setSpaceKey] = useState("");

  // Each invoke name is one resolver key defined in src/admin/resolver.ts.
  const refreshChecklist = async () => {
    try {
      // The resolver returns the checklist itself, not a wrapper.
      setChecklist(await invoke("getSetupChecklist"));
    } catch (error) {
      setChecklist(null);
      setStatus(`Could not load the checklist: ${message(error)}`);
    }
  };

  useEffect(() => {
    void refreshChecklist();
    invoke("listSimulatorReplies")
      .then((result) => setReplies(Array.isArray(result) ? result : []))
      .catch(() => setReplies([]));
  }, []);

  const handleLoadDemo = async () => {
    setStatus("Loading the demo world...");
    try {
      const resp = await invoke("loadDemoData");
      if (resp.success) {
        setStatus(
          `Seeded on ${resp.seededOn}: ${resp.suppliers} suppliers, ${resp.pos} POs, ${resp.lines} lines.`,
        );
        await refreshChecklist();
      } else {
        setStatus(`Error: ${resp.error}`);
      }
    } catch (error) {
      setStatus(`Error: ${message(error)}`);
    }
  };

  const handleRefreshScorecard = async () => {
    if (!spaceKey) {
      setStatus("Enter the Confluence space key for the scorecard first.");
      return;
    }
    setStatus("Refreshing the scorecard...");
    try {
      const result = await invoke("refreshScorecard", { spaceKey });
      setScorecard(result);
      setStatus("Scorecard refreshed.");
    } catch (error) {
      setStatus(`Error: ${message(error)}`);
    }
  };

  const handleGetTeamsForPo = async () => {
    if (!poKey) return;
    try {
      const result = await invoke("getTeamsForPo", { poKey });
      const list = Array.isArray(result) ? result : [];
      setTeams(list);
      setStatus(`Teams for ${poKey}: ${list.length}.`);
    } catch (error) {
      // Do not leave the previous PO's teams on screen under an error.
      setTeams([]);
      setStatus(`Error: ${message(error)}`);
    }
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
          <Textfield
            label="Confluence space key"
            placeholder="SUP"
            value={spaceKey}
            onChange={(event) => setSpaceKey(event.target.value)}
          />
          <Button onClick={handleRefreshScorecard}>Refresh scorecard</Button>
          {scorecard && (
            <Text>
              Scorecard for the week of {scorecard.weekOf} is ready
              {scorecard.pageUrl ? ` at ${scorecard.pageUrl}` : ""}.
            </Text>
          )}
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
