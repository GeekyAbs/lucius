import { makeResolver } from "@forge/resolver";
import type { Request } from "@forge/resolver";
import { ConnectMarker, ConnectSettings, capabilitiesFor } from "@lucius/domain";
import { appAccountId, deleteMarker, listProjects, readMarker, writeMarker } from "../jira.ts";
import { getSettings, saveSettings } from "../settings.ts";
import { retellConfig } from "../providers/retell.ts";

interface AdminState {
  settings: ConnectSettings;
  marker: ConnectMarker | null;
  projects: { key: string; name: string }[];
  retell: ReturnType<typeof retellConfig>;
}

async function adminState(): Promise<AdminState> {
  const settings = await getSettings();
  const [marker, projects] = await Promise.all([
    settings.procurementProjectKey ? readMarker(settings.procurementProjectKey) : null,
    listProjects(),
  ]);
  return { settings, marker, projects, retell: retellConfig() };
}

export const adminResolver = makeResolver({
  getState: async () => adminState(),
  saveSettings: async ({ payload }: Request<{ settings: unknown }>) => {
    const settings = ConnectSettings.parse(payload.settings);
    const previous = await getSettings();
    let marker: ConnectMarker | null = null;

    if (settings.procurementProjectKey) {
      const existing = await readMarker(settings.procurementProjectKey);
      marker = ConnectMarker.parse({
        accountId: await appAccountId(),
        installedAt: existing?.installedAt ?? new Date().toISOString(),
        capabilities: capabilitiesFor(settings),
      });
      // Write the marker first: if the admin lacks project permission, nothing is saved.
      await writeMarker(settings.procurementProjectKey, marker);
    }

    // A marker left behind on a project Connect no longer serves would make core trust it.
    if (
      previous.procurementProjectKey &&
      previous.procurementProjectKey !== settings.procurementProjectKey
    ) {
      await deleteMarker(previous.procurementProjectKey);
    }

    await saveSettings(settings);
    return { settings, marker };
  },
});
