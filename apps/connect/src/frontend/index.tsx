import { useEffect, useState } from "react";
import {
  Box,
  Button,
  Heading,
  Label,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Text,
  Textfield,
  Toggle,
} from "@forge/react";
import ForgeReconciler from "@forge/react";
import { invoke } from "@forge/bridge";
import { ConnectSettings, DEFAULT_CONNECT_SETTINGS, type ConnectMarker } from "@lucius/domain";

interface AdminState {
  settings: ConnectSettings;
  marker: ConnectMarker | null;
  projects: { key: string; name: string }[];
}

type Features = ConnectSettings["features"];

interface Notice {
  appearance: "success" | "error" | "information" | "warning";
  title: string;
  body?: string;
}

const HOURS = Array.from({ length: 25 }, (_, hour) => ({
  label: `${String(hour).padStart(2, "0")}:00`,
  value: String(hour),
}));
const START_HOURS = HOURS.slice(0, 24);
const END_HOURS = HOURS.slice(1);

const FEATURE_LABELS: { key: keyof Features; label: string }[] = [
  { key: "call", label: "Phone calls to suppliers" },
  { key: "track", label: "Tracking checks" },
  { key: "quote", label: "Quote calls to alternate suppliers" },
  { key: "radar", label: "Risk radar" },
];

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

const AdminPage = () => {
  const [projectKey, setProjectKey] = useState<string | null>(null);
  const [features, setFeatures] = useState<Features>(DEFAULT_CONNECT_SETTINGS.features);
  const [startHour, setStartHour] = useState(DEFAULT_CONNECT_SETTINGS.callWindow.startHour);
  const [endHour, setEndHour] = useState(DEFAULT_CONNECT_SETTINGS.callWindow.endHour);
  const [cap, setCap] = useState(String(DEFAULT_CONNECT_SETTINGS.perContactDailyCap));
  const [projects, setProjects] = useState<{ key: string; name: string }[]>([]);
  const [marker, setMarker] = useState<ConnectMarker | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);

  const apply = (state: AdminState) => {
    setProjectKey(state.settings.procurementProjectKey);
    setFeatures(state.settings.features);
    setStartHour(state.settings.callWindow.startHour);
    setEndHour(state.settings.callWindow.endHour);
    setCap(String(state.settings.perContactDailyCap));
    setProjects(state.projects);
    setMarker(state.marker);
  };

  useEffect(() => {
    invoke<AdminState>("getState")
      .then((result) => apply("projects" in result ? result : result.body))
      .catch((err: unknown) =>
        setNotice({ appearance: "error", title: "Could not load settings", body: message(err) }),
      )
      .finally(() => setLoaded(true));
  }, []);

  const save = async () => {
    const candidate = {
      procurementProjectKey: projectKey,
      features,
      callWindow: { startHour, endHour },
      perContactDailyCap: Number(cap),
    };
    const parsed = ConnectSettings.safeParse(candidate);
    if (!parsed.success) {
      setNotice({
        appearance: "error",
        title: "Check the form",
        body: parsed.error.issues.map((issue) => issue.message).join("; "),
      });
      return;
    }

    setSaving(true);
    setNotice(null);
    try {
      const result = await invoke<{ settings: ConnectSettings; marker: ConnectMarker | null }>(
        "saveSettings",
        { settings: parsed.data },
      );
      const saved = "marker" in result ? result : result.body;
      setMarker(saved.marker);
      setNotice({
        appearance: "success",
        title: "Saved",
        body: saved.marker
          ? `The installed marker on ${parsed.data.procurementProjectKey} now lists: ${saved.marker.capabilities.join(", ") || "no capabilities"}.`
          : "Settings saved. Choose a Procurement project to install Connect.",
      });
    } catch (err) {
      setNotice({
        appearance: "error",
        title: "Could not save",
        body: `${message(err)}. Check that you administer the Procurement project.`,
      });
    } finally {
      setSaving(false);
    }
  };

  if (!loaded) {
    return (
      <Box>
        <Spinner label="Loading Lucius Connect settings" />
      </Box>
    );
  }

  return (
    <Stack space="space.300">
      <Heading as="h1">Lucius Connect</Heading>
      <Text>
        Connect does the work that leaves Atlassian: supplier calls, tracking checks and risk radar.
        It answers on the PO as a comment with a machine block core can read.
      </Text>

      {marker ? (
        <SectionMessage appearance="information" title="Installed">
          <Text>
            Marker written at {marker.installedAt} for account {marker.accountId}. Capabilities:{" "}
            {marker.capabilities.join(", ") || "none"}.
          </Text>
        </SectionMessage>
      ) : (
        <SectionMessage appearance="warning" title="Not installed yet">
          <Text>
            Choose the Procurement project and save to write the installed marker core looks for.
          </Text>
        </SectionMessage>
      )}

      {notice ? (
        <SectionMessage appearance={notice.appearance} title={notice.title}>
          {notice.body ? <Text>{notice.body}</Text> : null}
        </SectionMessage>
      ) : null}

      <Box>
        <Label labelFor="procurement-project">Procurement project</Label>
        <Select
          inputId="procurement-project"
          placeholder="Choose a project"
          options={projects.map((project) => ({
            label: `${project.name} (${project.key})`,
            value: project.key,
          }))}
          value={
            projectKey
              ? {
                  label: projects.find((project) => project.key === projectKey)?.name ?? projectKey,
                  value: projectKey,
                }
              : null
          }
          onChange={(option) => setProjectKey((option as { value: string } | null)?.value ?? null)}
        />
        <Text>
          Core shows Connect controls only when this project carries the installed marker.
        </Text>
        {projectKey ? null : <Text>Saving without a project removes the installed marker.</Text>}
      </Box>

      <Heading as="h2">Features</Heading>
      {FEATURE_LABELS.map(({ key, label }) => (
        <Toggle
          key={key}
          label={label}
          isChecked={features[key]}
          onChange={(event) =>
            setFeatures((current) => ({ ...current, [key]: Boolean(event.target.checked) }))
          }
        />
      ))}

      <Heading as="h2">Calling</Heading>
      <Stack space="space.100">
        <Label labelFor="call-window-start">Supplier call hours</Label>
        <Stack space="space.050" alignInline="start">
          <Select
            inputId="call-window-start"
            options={START_HOURS}
            value={{ label: HOURS[startHour]?.label ?? "", value: String(startHour) }}
            onChange={(option) =>
              setStartHour(Number((option as { value: string } | null)?.value ?? startHour))
            }
          />
          <Text>to</Text>
          <Select
            inputId="call-window-end"
            options={END_HOURS}
            value={{ label: HOURS[endHour]?.label ?? "", value: String(endHour) }}
            onChange={(option) =>
              setEndHour(Number((option as { value: string } | null)?.value ?? endHour))
            }
          />
        </Stack>
        <Text>Hours are in the supplier's own time zone.</Text>
      </Stack>

      <Box>
        <Label labelFor="contact-cap">Calls per contact</Label>
        <Textfield
          id="contact-cap"
          type="number"
          min={1}
          value={cap}
          onChange={(event) => setCap(String(event.target.value ?? ""))}
        />
        <Text>Maximum calls to one supplier contact in 24 hours.</Text>
      </Box>

      <Button appearance="primary" isDisabled={saving} onClick={save}>
        {saving ? "Saving..." : "Save settings"}
      </Button>
    </Stack>
  );
};

ForgeReconciler.render(<AdminPage />);
