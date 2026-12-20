import { webTrigger } from "@forge/api";
import { makeResolver } from "@forge/resolver";
import type { Request } from "@forge/resolver";
import { ConnectMarker, ConnectSettings, capabilitiesFor, normalizePhone } from "@lucius/domain";
import {
  appAccountId,
  deleteMarker,
  listProjects,
  projectExists,
  readMarker,
  writeMarker,
} from "../jira/marker.ts";
import { getSettings, saveSettings } from "../settings.ts";
import { createPhoneCall, missingRetellVariables } from "../providers/retell.ts";

export interface AdminState {
  settings: ConnectSettings;
  marker: ConnectMarker | null;
  projects: { key: string; name: string }[];
  /** Variable names nobody has set yet, by provider. */
  missing: { retell: string[]; tracking: string[]; radar: string[] };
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
    missing: {
      retell: missingRetellVariables(),
      tracking: process.env.SHIPMENT_TRACKING_API_KEY ? [] : ["SHIPMENT_TRACKING_API_KEY"],
      radar: process.env.EXA_API_KEY ? [] : ["EXA_API_KEY"],
    },
  };
}

export const adminResolver = makeResolver({
  getState: async () => adminState(),
  saveSettings: async ({ payload }: Request<{ settings: unknown }>) => {
    const settings = ConnectSettings.parse(payload.settings);
    const previous = await getSettings();
    const project = settings.procurementProjectKey;
    let marker: ConnectMarker | null = null;

    if (project) {
      if (!(await projectExists(project))) {
        throw new Error(`Project ${project} was not found, or you cannot see it`);
      }
      const existing = await readMarker(project);
      marker = ConnectMarker.parse({
        accountId: await appAccountId(),
        installedAt: existing?.installedAt ?? new Date().toISOString(),
        capabilities: capabilitiesFor(settings),
      });
    }

    // Settings first: if a marker write fails after this, the page reloads the new
    // project and the admin can simply save again (no half-marked pair of projects).
    await saveSettings(settings);

    if (previous.procurementProjectKey && previous.procurementProjectKey !== project) {
      await deleteMarker(previous.procurementProjectKey);
    }
    if (project && marker) await writeMarker(project, marker);

    return { settings, marker };
  },
  testCall: async ({ payload }: Request<{ phone: unknown }>) => {
    const phone = normalizePhone(typeof payload?.phone === "string" ? payload.phone : "");
    if (!phone) throw new Error("Enter a valid phone number in E.164, for example +13125550142");
    return createPhoneCall({
      toNumber: phone,
      webhookUrl: await webTrigger.getUrl("provider-callback"),
      requestId: `test_${Date.now()}`,
      metadata: { test: "true" },
      variables: {
        po_number: "TEST",
        supplier_name: "Test supplier",
        contact_name: "Test contact",
        reason: "Testing the Lucius call setup",
        line_details: "no PO lines",
        call_purpose: "Say this is a short test call, then hang up",
      },
    });
  },
});
