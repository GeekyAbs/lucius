import { makeResolver } from "@forge/resolver";
import type { Request } from "@forge/resolver";
import { ConnectMarker, ConnectSettings, capabilitiesFor, normalizePhone } from "@lucius/domain";
import {
  appAccountId,
  deleteMarker,
  listProjects,
  readMarker,
  webTriggerUrl,
  writeMarker,
} from "../jira.ts";
import { getSettings, saveSettings } from "../settings.ts";
import { createPhoneCall, retellConfig } from "../providers/retell.ts";

interface AdminState {
  settings: ConnectSettings;
  marker: ConnectMarker | null;
  projects: { key: string; name: string }[];
  retell: ReturnType<typeof retellConfig>;
  trackingKey: boolean;
  exaKey: boolean;
}

async function adminState(): Promise<AdminState> {
  const settings = await getSettings();
  const [marker, projects] = await Promise.all([
    settings.procurementProjectKey ? readMarker(settings.procurementProjectKey) : null,
    listProjects(),
  ]);
  return {
    settings,
    marker,
    projects,
    retell: retellConfig(),
    trackingKey: Boolean(process.env.SHIPMENT_TRACKING_API_KEY),
    exaKey: Boolean(process.env.EXA_API_KEY),
  };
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
  testCall: async ({ payload }: Request<{ phone: unknown }>) => {
    const phone = normalizePhone(String(payload?.phone ?? ""));
    if (!phone) throw new Error("Enter a valid phone number in E.164, for example +13125550142");
    return createPhoneCall({
      toNumber: phone,
      webhookUrl: await webTriggerUrl("provider-callback"),
      requestId: `test_${Date.now()}`,
      metadata: { test: "true" },
      variables: {
        po_number: "TEST",
        supplier_name: "Test supplier",
        contact_name: "Test contact",
        reason: "Testing the Lucius call setup",
        line_details: "no PO lines",
      },
    });
  },
});
