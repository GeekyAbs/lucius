import { kvs } from "@forge/kvs";
import {
  DemoTeam,
  HistoryEvent,
  IsoDate,
  SeedState,
  SimulatorReplyView,
  Supplier,
  type SupplierId,
  storageKey,
} from "@lucius/domain";
import { request } from "../jira/client.ts";

export interface IssueType {
  id: string;
  name: string;
  subtask: boolean;
}

export interface CreateSeedIssue {
  projectKey: string;
  issueTypeId: string;
  summary: string;
  description?: string;
  dueDate?: IsoDate;
  labels?: string[];
  parentKey?: string;
  fixVersions?: { id: string }[];
  properties?: { key: string; value: unknown }[];
}

/**
 * Everything the demo loader touches: Jira, JSM, and Forge storage.
 * The admin page runs it as the installing admin, who can create the project and requests.
 */
export interface SeedDeps {
  now(): Date;
  getSeedState(): Promise<SeedState | undefined>;
  saveSeedState(state: SeedState): Promise<void>;
  /** Claims the single-writer lock for a load; false when another load holds it. */
  claimSeedLock(): Promise<boolean>;
  releaseSeedLock(): Promise<void>;
  /** An existing issue with this exact summary, so a retry adopts a create whose save was lost. */
  findIssue(projectKey: string, summary: string): Promise<string | null>;
  saveSupplier(supplier: Supplier): Promise<void>;
  saveHistory(supplierId: SupplierId, history: HistoryEvent[]): Promise<void>;
  saveTeams(teams: DemoTeam[]): Promise<void>;
  saveReplies(replies: SimulatorReplyView[]): Promise<void>;
  findProject(key: string): Promise<{ id: string; key: string } | null>;
  createProject(input: {
    key: string;
    name: string;
    description: string;
  }): Promise<{ id: string; key: string }>;
  findVersion(projectId: string, name: string): Promise<{ id: string } | null>;
  createVersion(input: {
    projectId: string;
    name: string;
    releaseDate: IsoDate;
  }): Promise<{ id: string }>;
  issueTypes(projectKey: string): Promise<IssueType[]>;
  createIssue(input: CreateSeedIssue): Promise<{ id: string; key: string }>;
  /** Creates a Jira "Blocks" link: the blocking issue blocks the blocked issue. */
  linkBlocks(blockingKey: string, blockedKey: string): Promise<void>;
  /** Issues a "Blocks" link already points at, so a retry does not duplicate links. */
  blockedKeys(blockingKey: string): Promise<string[]>;
  findServiceDesk(key: string): Promise<{ id: string; projectKey: string } | null>;
  requestTypes(serviceDeskId: string): Promise<{ id: string; name: string }[]>;
  createRequest(input: {
    serviceDeskId: string;
    requestTypeId: string;
    summary: string;
    description: string;
  }): Promise<{ issueKey: string }>;
  setProperty(issueKey: string, key: string, value: unknown): Promise<void>;
}

async function statusOf(error: unknown): Promise<number | undefined> {
  return (error as { status?: number }).status;
}

const adf = (text: string) => ({
  type: "doc",
  version: 1,
  content: [{ type: "paragraph", content: [{ type: "text", text }] }],
});

interface Paged<T> {
  values?: T[];
  isLastPage?: boolean;
  start?: number;
}

/** Paged JSM endpoints; every page is small on a new site, but follow the flag anyway. */
async function paged<T>(path: string): Promise<T[]> {
  const values: T[] = [];
  for (let page = 0; page < 10; page += 1) {
    const separator = path.includes("?") ? "&" : "?";
    const response = await request<Paged<T>>(`${path}${separator}start=${page * 50}&limit=50`);
    const batch = response.values ?? [];
    values.push(...batch);
    if (response.isLastPage !== false || batch.length === 0) break;
  }
  return values;
}

export const forgeSeedDeps: SeedDeps = {
  now: () => new Date(),

  async getSeedState() {
    const raw = await kvs.get(storageKey.seedState());
    if (raw === undefined) return undefined;
    const parsed = SeedState.safeParse(raw);
    if (parsed.success) return parsed.data;
    console.error(JSON.stringify({ event: "demo.state.invalid" }));
    return undefined;
  },
  saveSeedState: (state) => kvs.set(storageKey.seedState(), state),

  // FAIL_IF_EXISTS makes the claim atomic; the TTL lets a crashed run's lock expire.
  async claimSeedLock() {
    const key = storageKey.seedLock();
    try {
      await kvs.set(
        key,
        { at: new Date().toISOString() },
        { keyPolicy: "FAIL_IF_EXISTS", ttl: { value: 10, unit: "MINUTES" } },
      );
      return true;
    } catch (error) {
      if ((await kvs.get(key)) !== undefined) return false;
      throw error;
    }
  },
  releaseSeedLock: () => kvs.delete(storageKey.seedLock()),

  async findIssue(projectKey, summary) {
    // JQL text search is fuzzy, so only an exact summary match is adopted.
    const escaped = summary.replaceAll("\\", "\\\\").replaceAll('"', '\\"');
    const response = await request<{ issues?: { key: string; fields?: { summary?: string } }[] }>(
      "/rest/api/3/search/jql",
      {
        method: "POST",
        body: {
          jql: `project = "${projectKey}" AND summary ~ "${escaped}" ORDER BY created ASC`,
          fields: ["summary"],
          maxResults: 5,
        },
        asApp: true,
      },
    );
    return response.issues?.find((issue) => issue.fields?.summary === summary)?.key ?? null;
  },

  saveSupplier: (supplier) => kvs.set(storageKey.supplier(supplier.id), supplier),
  saveHistory: (supplierId, history) => kvs.set(storageKey.history(supplierId), history),
  saveTeams: (teams) => kvs.set(storageKey.demoTeams(), teams),
  saveReplies: (replies) => kvs.set(storageKey.simulatorReplies(), replies),

  async findProject(key) {
    try {
      const project = await request<{ id: string | number; key: string }>(
        `/rest/api/3/project/${encodeURIComponent(key)}`,
      );
      return { id: String(project.id), key: project.key };
    } catch (error) {
      if ((await statusOf(error)) === 404) return null;
      throw error;
    }
  },
  createProject: async ({ key, name, description }) => {
    const created = await request<{ id: string | number; key: string }>("/rest/api/3/project", {
      method: "POST",
      body: {
        key,
        name,
        description,
        projectTypeKey: "software",
        projectTemplateKey: "com.pyxis.greenhopper.jira:gh-simplified-agility-scrum",
      },
    });
    return { id: String(created.id), key: created.key };
  },

  async findVersion(projectId, name) {
    const versions = await request<{ id: string | number; name: string }[]>(
      `/rest/api/3/project/${encodeURIComponent(projectId)}/versions`,
    );
    const found = versions.find((version) => version.name === name);
    return found ? { id: String(found.id) } : null;
  },
  createVersion: async ({ projectId, name, releaseDate }) => {
    const created = await request<{ id: string | number }>("/rest/api/3/version", {
      method: "POST",
      body: {
        name,
        description: "Kestrel Robotics demo release",
        projectId: Number(projectId),
        releaseDate,
        released: false,
      },
    });
    return { id: String(created.id) };
  },

  async issueTypes(projectKey) {
    type Raw = { id: string | number; name: string; subtask?: boolean };
    const types: IssueType[] = [];
    for (let startAt = 0; startAt < 200; startAt += 50) {
      const page = await request<{ issueTypes?: Raw[]; total?: number }>(
        `/rest/api/3/issue/createmeta/${encodeURIComponent(projectKey)}/issuetypes?startAt=${startAt}&maxResults=50`,
      );
      const batch = page.issueTypes ?? [];
      types.push(
        ...batch.map((type) => ({
          id: String(type.id),
          name: type.name,
          subtask: type.subtask === true,
        })),
      );
      if (batch.length === 0 || types.length >= (page.total ?? 0)) break;
    }
    return types;
  },
  createIssue: ({
    projectKey,
    issueTypeId,
    summary,
    description,
    dueDate,
    labels,
    parentKey,
    fixVersions,
    properties,
  }) =>
    request<{ id: string; key: string }>("/rest/api/3/issue", {
      method: "POST",
      body: {
        fields: {
          project: { key: projectKey },
          issuetype: { id: issueTypeId },
          summary,
          ...(description ? { description: adf(description) } : {}),
          ...(dueDate ? { duedate: dueDate } : {}),
          ...(labels && labels.length > 0 ? { labels } : {}),
          ...(parentKey ? { parent: { key: parentKey } } : {}),
          ...(fixVersions && fixVersions.length > 0 ? { fixVersions } : {}),
        },
        ...(properties && properties.length > 0 ? { properties } : {}),
      },
    }),
  linkBlocks: (blockingKey, blockedKey) =>
    request("/rest/api/3/issueLink", {
      method: "POST",
      body: {
        type: { name: "Blocks" },
        outwardIssue: { key: blockingKey },
        inwardIssue: { key: blockedKey },
      },
    }),
  async blockedKeys(blockingKey) {
    const issue = await request<{
      fields?: {
        issuelinks?: { type?: { name?: string }; outwardIssue?: { key: string } }[];
      };
    }>(`/rest/api/3/issue/${encodeURIComponent(blockingKey)}?fields=issuelinks`, {
      asApp: true,
    });
    return (issue.fields?.issuelinks ?? []).flatMap((link) =>
      link.type?.name?.toLowerCase() === "blocks" && link.outwardIssue
        ? [link.outwardIssue.key]
        : [],
    );
  },

  async findServiceDesk(key) {
    try {
      const desks = await paged<{ id: string | number; projectKey: string }>(
        "/rest/servicedeskapi/servicedesk",
      );
      const found = desks.find((desk) => desk.projectKey === key);
      return found ? { id: String(found.id), projectKey: found.projectKey } : null;
    } catch (error) {
      const status = await statusOf(error);
      if (status === 404 || status === 403) return null;
      throw error;
    }
  },
  async requestTypes(serviceDeskId) {
    const types = await paged<{ id: string | number; name: string }>(
      `/rest/servicedeskapi/servicedesk/${encodeURIComponent(serviceDeskId)}/requesttype`,
    );
    return types.map((type) => ({ id: String(type.id), name: type.name }));
  },
  async createRequest({ serviceDeskId, requestTypeId, summary, description }) {
    const created = await request<{ issueKey: string }>("/rest/servicedeskapi/request", {
      method: "POST",
      body: {
        serviceDeskId,
        requestTypeId,
        isAdfRequest: false,
        requestFieldValues: { summary, description },
      },
    });
    return { issueKey: created.issueKey };
  },
  setProperty: (issueKey, key, value) =>
    request(
      `/rest/api/3/issue/${encodeURIComponent(issueKey)}/properties/${encodeURIComponent(key)}`,
      { method: "PUT", body: value },
    ),
};
