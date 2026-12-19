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
import {
  ConnectSettings,
  DEFAULT_CONNECT_SETTINGS,
  normalizePhone,
  type ConnectMarker,
} from "@lucius/domain";

interface AdminState {
  settings: ConnectSettings;
  marker: ConnectMarker | null;
  projects: { key: string; name: string }[];
  retell: { apiKey: boolean; agentId: boolean; fromNumber: boolean };
  trackingKey: boolean;
  exaKey: boolean;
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
  const [testPhone, setTestPhone] = useState(DEFAULT_CONNECT_SETTINGS.testPhone ?? "");
  const [retell, setRetell] = useState<AdminState["retell"]>({
    apiKey: false,
    agentId: false,
    fromNumber: false,
  });
  const [trackingKey, setTrackingKey] = useState(false);
  const [exaKey, setExaKey] = useState(false);
  const [projects, setProjects] = useState<{ key: string; name: string }[]>([]);
  const [marker, setMarker] = useState<ConnectMarker | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);

  const apply = (state: AdminState) => {
    setProjectKey(state.settings.procurementProjectKey);
    setFeatures(state.settings.features);
    setStartHour(state.settings.callWindow.startHour);
    setEndHour(state.settings.callWindow.endHour);
    setCap(String(state.settings.perContactDailyCap));
    setTestPhone(state.settings.testPhone ?? "");
    setProjects(state.projects);
    setMarker(state.marker);
    setRetell(state.retell);
    setTrackingKey(state.trackingKey);
    setExaKey(state.exaKey);
  };

  useEffect(() => {
    invoke<AdminState>("getState")
      .then((result) => apply("projects" in result ? result : result.body))
      .catch((err: unknown) => {
        setLoadError(message(err));
        setNotice({ appearance: "error", title: "Could not load settings", body: message(err) });
      })
      .finally(() => setLoaded(true));
  }, []);

  const save = async () => {
    if (testPhone.trim() && !normalizePhone(testPhone)) {
      setNotice({
        appearance: "error",
        title: "Check the test phone",
        body: "Use E.164, for example +13125550142.",
      });
      return;
    }
    const candidate = {
      procurementProjectKey: projectKey,
      features,
      callWindow: { startHour, endHour },
      perContactDailyCap: Number(cap),
      testPhone: testPhone.trim() || null,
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

  const testCall = async () => {
    setTesting(true);
    setNotice(null);
    try {
      const result = await invoke<{ callId: string }>("testCall", { phone: testPhone });
      const body = "callId" in result ? result : result.body;
      setNotice({
        appearance: "success",
        title: "Test call placed",
        body: `Call id ${body.callId}.`,
      });
    } catch (err) {
      setNotice({ appearance: "error", title: "Test call failed", body: message(err) });
    } finally {
      setTesting(false);
    }
  };

  if (!loaded) {
    return (
      <Box>
        <Spinner label="Loading Lucius Connect settings" />
      </Box>
    );
  }

  if (loadError) {
    // Never show a default-valued form here: saving it would overwrite the real config.
    return (
      <Stack space="space.300">
        <Heading as="h1">Lucius Connect</Heading>
        <SectionMessage appearance="error" title="Could not load settings">
          <Text>{loadError}</Text>
        </SectionMessage>
      </Stack>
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

      <Box>
        <Label labelFor="test-phone">Test phone number</Label>
        <Textfield
          id="test-phone"
          placeholder="+13125550142"
          value={testPhone}
          onChange={(event) => setTestPhone(String(event.target.value ?? ""))}
        />
        <Text>Used when a request names no supplier number. E.164, for example +13125550142.</Text>
        <Button isDisabled={testing || !testPhone} onClick={testCall}>
          {testing ? "Calling..." : "Place test call"}
        </Button>
      </Box>

      <Heading as="h2">Providers</Heading>
      {retell.apiKey && retell.agentId && retell.fromNumber ? (
        <SectionMessage appearance="information" title="Retell configured">
          <Text>API key, agent and caller number are set.</Text>
        </SectionMessage>
      ) : (
        <SectionMessage appearance="warning" title="Retell is not configured">
          <Text>
            Missing:{" "}
            {[
              retell.apiKey ? null : "RETELL_API_KEY",
              retell.agentId ? null : "RETELL_AGENT_ID",
              retell.fromNumber ? null : "RETELL_FROM_NUMBER",
            ]
              .filter(Boolean)
              .join(", ")}
            . Set them with forge variables set --encrypt NAME value.
          </Text>
        </SectionMessage>
      )}

      {trackingKey ? (
        <SectionMessage appearance="information" title="Tracking configured">
          <Text>SHIPMENT_TRACKING_API_KEY is set.</Text>
        </SectionMessage>
      ) : (
        <SectionMessage appearance="warning" title="Tracking is not configured">
          <Text>Set SHIPMENT_TRACKING_API_KEY with forge variables set --encrypt.</Text>
        </SectionMessage>
      )}

      {exaKey ? (
        <SectionMessage appearance="information" title="Risk radar configured">
          <Text>EXA_API_KEY is set.</Text>
        </SectionMessage>
      ) : (
        <SectionMessage appearance="warning" title="Risk radar is not configured">
          <Text>Set EXA_API_KEY with forge variables set --encrypt.</Text>
        </SectionMessage>
      )}

      <Button appearance="primary" isDisabled={saving} onClick={save}>
        {saving ? "Saving..." : "Save settings"}
      </Button>
    </Stack>
  );
};

ForgeReconciler.render(<AdminPage />);
