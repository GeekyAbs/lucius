import { getAppContext } from "@forge/api";
import { PLAN_PROJECT_KEY, PROCUREMENT_KEY } from "@lucius/domain";
import { request } from "../jira/client.ts";

/** A Forge issue panel is hidden until someone adds it to a work item, or an app pins it to the space. */
const PANELS = ["po-panel", "build-panel"];
const SPACES = [PROCUREMENT_KEY, PLAN_PROJECT_KEY];

// https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issue-panels/
const API = "/rest/api/3/forge/panel/action/bulk";

const moduleIds = () => {
  const { appAri, environmentAri } = getAppContext();
  return PANELS.map(
    (key) =>
      `ari:cloud:ecosystem::extension/${appAri.appId}/${environmentAri.environmentId}/static/${key}`,
  );
};

interface PinStatus {
  statuses: { projectIdOrKey: string; pinned: boolean; error?: string | null }[];
}

const statusOf = (moduleId: string) =>
  request<PinStatus>(`${API}/status`, { method: "POST", body: { moduleId, projectList: SPACES } });

/** Whether both panels show on every work item in both spaces. */
export async function panelsShown(): Promise<boolean> {
  const all = await Promise.all(moduleIds().map(statusOf));
  return all.every(({ statuses }) => statuses.length > 0 && statuses.every((s) => s.pinned));
}

/** Pins both panels as the admin who asked, and waits a few seconds for Jira to finish. */
export async function showPanels(): Promise<{ spaces: string[] }> {
  for (const moduleId of moduleIds()) {
    await request(`${API}/async`, {
      method: "POST",
      body: {
        moduleId,
        projectList: SPACES.map((projectIdOrKey) => ({ action: "PIN", projectIdOrKey })),
      },
    });
  }
  // The pins are queued already, so a failed check only means the checklist catches up later.
  for (let tries = 0; tries < 5; tries++) {
    await new Promise((done) => setTimeout(done, 1000));
    if (await panelsShown().catch(() => false)) break;
  }
  return { spaces: SPACES };
}
