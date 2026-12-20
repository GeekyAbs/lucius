import { kvs } from "@forge/kvs";
import { ConnectSettings, DEFAULT_CONNECT_SETTINGS } from "@lucius/domain";

const SETTINGS_KEY = "connect:settings";

/** Stored settings, or the defaults when nothing valid has been saved yet. */
export async function getSettings(): Promise<ConnectSettings> {
  const stored = await kvs.get(SETTINGS_KEY);
  const parsed = ConnectSettings.safeParse(stored);
  return parsed.success ? parsed.data : DEFAULT_CONNECT_SETTINGS;
}

export async function saveSettings(settings: ConnectSettings): Promise<void> {
  await kvs.set(SETTINGS_KEY, settings);
}
