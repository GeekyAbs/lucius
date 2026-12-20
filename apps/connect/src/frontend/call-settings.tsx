import { Box, Button, Heading, Inline, Label, Select, Stack, Text, Textfield } from "@forge/react";
import type { ConnectSettings } from "@lucius/domain";

const HOURS = Array.from({ length: 25 }, (_, hour) => ({
  label: `${String(hour).padStart(2, "0")}:00`,
  value: String(hour),
}));

const HourSelect = (props: {
  id: string;
  hour: number;
  options: typeof HOURS;
  onChange: (hour: number) => void;
}) => (
  <Select
    inputId={props.id}
    options={props.options}
    value={HOURS[props.hour] ?? null}
    onChange={(option) =>
      props.onChange(Number((option as { value: string } | null)?.value ?? props.hour))
    }
  />
);

/** When and how often Connect may call a supplier, and the test call. */
export const CallSettings = (props: {
  settings: ConnectSettings;
  change: (patch: Partial<ConnectSettings>) => void;
  busy: "save" | "test" | null;
  onTestCall: () => void;
}) => {
  const { settings, change, busy, onTestCall } = props;
  const { callWindow } = settings;
  return (
    <>
      <Heading as="h2">Calling</Heading>
      <Stack space="space.050">
        <Inline space="space.100" alignBlock="center">
          <Label labelFor="call-window-start">Call suppliers from</Label>
          <HourSelect
            id="call-window-start"
            hour={callWindow.startHour}
            options={HOURS.slice(0, 24)}
            onChange={(startHour) => change({ callWindow: { ...callWindow, startHour } })}
          />
          <Label labelFor="call-window-end">until</Label>
          <HourSelect
            id="call-window-end"
            hour={callWindow.endHour}
            options={HOURS.slice(1)}
            onChange={(endHour) => change({ callWindow: { ...callWindow, endHour } })}
          />
        </Inline>
        <Text>Monday to Friday, in the supplier's own time zone.</Text>
      </Stack>

      <Box>
        <Label labelFor="contact-cap">Calls per contact</Label>
        <Textfield
          id="contact-cap"
          type="number"
          min={1}
          value={settings.perContactDailyCap || ""}
          onChange={(event) => change({ perContactDailyCap: Number(event.target.value) })}
        />
        <Text>Maximum calls to one supplier contact in 24 hours.</Text>
      </Box>

      <Box>
        <Label labelFor="test-phone">Test phone number</Label>
        <Textfield
          id="test-phone"
          placeholder="+13125550142"
          value={settings.testPhone ?? ""}
          onChange={(event) => change({ testPhone: String(event.target.value ?? "") || null })}
        />
        <Text>
          Only for the test call below. Include the country code, for example +13125550142.
        </Text>
        <Button isDisabled={busy !== null || !settings.testPhone} onClick={onTestCall}>
          {busy === "test" ? "Calling..." : "Place test call"}
        </Button>
      </Box>
    </>
  );
};
