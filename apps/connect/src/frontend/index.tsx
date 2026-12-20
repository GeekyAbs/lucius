import { useEffect, useState } from "react";
import ForgeReconciler, {
  Box,
  Button,
  Heading,
  Inline,
  Label,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Text,
  Toggle,
} from "@forge/react";
import { invoke as bridgeInvoke } from "@forge/bridge";
import { ConnectSettings, normalizePhone, type ConnectMarker } from "@lucius/domain";
import type { AdminState } from "../admin/resolver.ts";
import { CallSettings } from "./call-settings.tsx";
import { Providers } from "./providers.tsx";

interface Notice {
  appearance: "success" | "error";
  title: string;
  body: string;
}

const FEATURES: { key: keyof ConnectSettings["features"]; label: string }[] = [
  { key: "call", label: "Phone calls to suppliers" },
  { key: "track", label: "Tracking checks" },
  { key: "quote", label: "Quote calls to alternate suppliers" },
  { key: "radar", label: "Risk radar" },
];

const invoke = <T,>(name: string, payload?: Record<string, unknown>) =>
  bridgeInvoke(name, payload) as Promise<T>;

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

const labelOf = (id: string) => FEATURES.find(({ key }) => key === id)?.label.toLowerCase() ?? id;

const AdminPage = () => {
  const [state, setState] = useState<AdminState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"save" | "test" | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);

  useEffect(() => {
    invoke<AdminState>("getState").then(setState, (err: unknown) => setLoadError(message(err)));
  }, []);

  if (loadError) {
    // Never show a default-valued form here: saving it would overwrite the real config.
    return (
      <SectionMessage appearance="error" title="Could not load settings">
        <Text>{loadError}</Text>
      </SectionMessage>
    );
  }
  if (!state) return <Spinner label="Loading Lucius Connect settings" />;

  const { settings, marker, projects, missing } = state;
  const change = (patch: Partial<ConnectSettings>) =>
    setState((now) => now && { ...now, settings: { ...now.settings, ...patch } });
  const fail = (title: string, body: string) => setNotice({ appearance: "error", title, body });

  const run = async (kind: "save" | "test", title: string, action: () => Promise<Notice>) => {
    setBusy(kind);
    setNotice(null);
    try {
      setNotice(await action());
    } catch (err) {
      fail(title, message(err));
    } finally {
      setBusy(null);
    }
  };

  const save = async () => {
    if (settings.testPhone && !normalizePhone(settings.testPhone)) {
      return fail("Check the test phone", "Include the country code, for example +13125550142.");
    }
    const parsed = ConnectSettings.safeParse(settings);
    if (!parsed.success) {
      return fail("Check the form", parsed.error.issues.map((issue) => issue.message).join("; "));
    }
    return run("save", "Could not save", async () => {
      const saved = await invoke<{ settings: ConnectSettings; marker: ConnectMarker | null }>(
        "saveSettings",
        { settings: parsed.data },
      );
      // Only the marker: the form may have been edited while this was saving.
      setState((now) => now && { ...now, marker: saved.marker });
      return {
        appearance: "success",
        title: "Saved",
        body: saved.marker
          ? "Lucius can now use Connect on this project."
          : "Choose a Procurement project to switch Connect on.",
      };
    });
  };

  const testCall = () =>
    run("test", "Test call failed", async () => {
      const { callId } = await invoke<{ callId: string }>("testCall", {
        phone: settings.testPhone,
      });
      return { appearance: "success", title: "Test call placed", body: `Call id ${callId}.` };
    });

  const options = projects.map(({ key, name }) => ({ label: `${name} (${key})`, value: key }));
  const chosen = settings.procurementProjectKey;

  return (
    <Stack space="space.300">
      <Text>
        Connect does the work that leaves Atlassian: supplier calls, tracking checks and the risk
        radar. It answers with an internal comment on the purchase order.
      </Text>

      {marker ? (
        <SectionMessage appearance="success" title="Connected to Lucius">
          <Text>Switched on: {marker.capabilities.map(labelOf).join(", ") || "nothing yet"}.</Text>
        </SectionMessage>
      ) : (
        <SectionMessage appearance="warning" title="Not connected yet">
          <Text>Choose the Procurement project and save.</Text>
        </SectionMessage>
      )}

      <Box>
        <Label labelFor="procurement-project">Procurement project</Label>
        <Select
          inputId="procurement-project"
          placeholder="Choose a project"
          isClearable
          options={options}
          value={
            chosen
              ? (options.find(({ value }) => value === chosen) ?? { label: chosen, value: chosen })
              : null
          }
          onChange={(option) =>
            change({ procurementProjectKey: (option as { value: string } | null)?.value ?? null })
          }
        />
        {chosen ? null : <Text>Saving without a project disconnects Connect from Lucius.</Text>}
      </Box>

      <Stack space="space.100">
        <Heading as="h2">Features</Heading>
        {FEATURES.map(({ key, label }) => (
          <Inline key={key} space="space.100" alignBlock="center">
            <Toggle
              id={`feature-${key}`}
              isChecked={settings.features[key]}
              onChange={(event) =>
                change({
                  features: { ...settings.features, [key]: Boolean(event.target.checked) },
                })
              }
            />
            <Label labelFor={`feature-${key}`}>{label}</Label>
          </Inline>
        ))}
      </Stack>

      <CallSettings settings={settings} change={change} busy={busy} onTestCall={testCall} />
      <Providers missing={missing} />

      {notice ? (
        <SectionMessage appearance={notice.appearance} title={notice.title}>
          <Text>{notice.body}</Text>
        </SectionMessage>
      ) : null}
      <Button appearance="primary" isDisabled={busy !== null} onClick={save}>
        {busy === "save" ? "Saving..." : "Save settings"}
      </Button>
    </Stack>
  );
};

ForgeReconciler.render(<AdminPage />);
