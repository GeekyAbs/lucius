import { kvs } from "@forge/kvs";
import {
  PROPERTY,
  SeedState,
  storageKey,
  type HistoryEvent,
  type IsoDate,
  type LineProperty,
  type PoProperty,
  type Supplier,
} from "@lucius/domain";
import { expediterStore, read } from "../agent/storage.ts";
import { claim, release } from "../chase/store.ts";
import { request } from "../jira/client.ts";

export interface IssueType {
  id: string;
  name: string;
  subtask: boolean;
}

interface NewIssue {
  projectKey: string;
  typeId: string;
  summary: string;
  dueDate: IsoDate | null;
  /** Issues this one blocks. */
  blocks: readonly string[];
  parentKey?: string;
  labels?: string[];
  versionId?: string;
  line?: LineProperty;
}

/** What the demo loader touches. Jira calls run as the admin who clicked, so they own the result. */
export interface SeedDeps {
  now(): Date;
  claimLock(): Promise<boolean>;
  releaseLock(): Promise<void>;
  getState(): Promise<SeedState | undefined>;
  saveState(state: SeedState): Promise<void>;
  saveSupplier(supplier: Supplier, history: HistoryEvent[]): Promise<void>;
  /** Copies the supplier directory to a project property, where Lucius Connect can read it. */
  mirrorSuppliers(projectKey: string): Promise<void>;
  findServiceDesk(projectKey: string): Promise<{ id: string } | null>;
  /** A request type that needs nothing but a summary and description. */
  plainRequestType(deskId: string): Promise<string | null>;
  findProject(key: string): Promise<{ id: string } | null>;
  createProject(input: { key: string; name: string }): Promise<{ id: string }>;
  ensureVersion(
    projectId: string,
    release: { name: string; releaseDate: IsoDate },
  ): Promise<string>;
  issueTypes(projectKey: string): Promise<IssueType[]>;
  findIssue(projectKey: string, summary: string): Promise<string | null>;
  createIssue(input: NewIssue): Promise<string>;
  linkBlocks(key: string, blocks: readonly string[]): Promise<void>;
  createRequest(input: {
    deskId: string;
    typeId: string;
    summary: string;
    description: string;
  }): Promise<string>;
  savePo(key: string, po: PoProperty): Promise<void>;
}

const segment = encodeURIComponent;

async function orNull<T>(found: Promise<T>): Promise<T | null> {
  try {
    return await found;
  } catch (error) {
    if ((error as { status?: number }).status === 404) return null;
    throw error;
  }
}

/** Also what the admin checklist asks, so "done" there means the loader will find it. */
export const findServiceDesk: SeedDeps["findServiceDesk"] = (projectKey) =>
  orNull(request<{ id: string }>(`/rest/servicedeskapi/servicedesk/${segment(projectKey)}`));

export const getSeedState = () => read(SeedState, storageKey.seedState());

/** `accountId` is the admin who clicked: Jira refuses a new project without a lead. */
export const forgeSeedDeps = (accountId: string): SeedDeps => ({
  now: () => new Date(),
  // A little longer than the 25 seconds a resolver may live.
  claimLock: () => claim(storageKey.seedLock(), 40_000),
  releaseLock: () => release(storageKey.seedLock()),
  getState: getSeedState,
  saveState: (state) => kvs.set(storageKey.seedState(), state),
  async saveSupplier(supplier, history) {
    await expediterStore.saveSupplier(supplier);
    await expediterStore.updateHistory(supplier.id, () => history);
  },
  async mirrorSuppliers(projectKey) {
    await request(`/rest/api/3/project/${segment(projectKey)}/properties/${PROPERTY.suppliers}`, {
      method: "PUT",
      body: await expediterStore.listSuppliers(),
    });
  },
  findServiceDesk,
  async plainRequestType(deskId) {
    const path = `/rest/servicedeskapi/servicedesk/${segment(deskId)}/requesttype`;
    const { values } = await request<{ values: { id: string }[] }>(`${path}?limit=50`);
    for (const { id } of values) {
      const { requestTypeFields } = await request<{
        requestTypeFields: { fieldId: string; required: boolean }[];
      }>(`${path}/${segment(id)}/field`);
      const ids = requestTypeFields.map(({ fieldId }) => fieldId);
      const extra = requestTypeFields.some(
        ({ fieldId, required }) => required && fieldId !== "summary" && fieldId !== "description",
      );
      if (!extra && ids.includes("summary") && ids.includes("description")) return id;
    }
    return null;
  },
  async findProject(key) {
    const project = await orNull(
      request<{ id: string | number }>(`/rest/api/3/project/${segment(key)}`),
    );
    return project && { id: String(project.id) };
  },
  async createProject({ key, name }) {
    // Company-managed: due dates, releases and links work from the start.
    const create = (projectTypeKey: string, projectTemplateKey: string) =>
      request<{ id: string | number }>("/rest/api/3/project", {
        method: "POST",
        body: {
          key,
          name,
          description: "Build plan for the K2 warehouse robot. Lucius demo data, all fictional.",
          leadAccountId: accountId,
          projectTypeKey,
          projectTemplateKey,
        },
      });
    const { id } = await create(
      "software",
      "com.pyxis.greenhopper.jira:gh-simplified-kanban-classic",
    )
      .catch((error: unknown) => {
        // A site with Jira Service Management but no Jira has business spaces only.
        if (!String(error).includes("invalid project type")) throw error;
        return create(
          "business",
          "com.atlassian.jira-core-project-templates:jira-core-simplified-project-management",
        );
      })
      .catch((error: unknown) => {
        // Jira's trash keeps the key, and its own message does not say so.
        if (!String(error).includes("uses this project key")) throw error;
        throw new Error(
          `Jira still holds the key ${key}, most likely for a space in the trash. Delete it there for good (Jira settings > Spaces > Trash), then load again.`,
          { cause: error },
        );
      });
    return { id: String(id) };
  },
  async ensureVersion(projectId, { name, releaseDate }) {
    const versions = await request<{ id: string; name: string }[]>(
      `/rest/api/3/project/${segment(projectId)}/versions`,
    );
    const found = versions.find((version) => version.name === name);
    if (found) return found.id;
    const created = await request<{ id: string }>("/rest/api/3/version", {
      method: "POST",
      body: { name, releaseDate, projectId: Number(projectId) },
    });
    return created.id;
  },
  async issueTypes(projectKey) {
    const { issueTypes } = await request<{ issueTypes: IssueType[] }>(
      `/rest/api/3/issue/createmeta/${segment(projectKey)}/issuetypes`,
    );
    return issueTypes;
  },
  async findIssue(projectKey, summary) {
    // JQL only matches text loosely, so the summary is compared again here.
    const { issues } = await request<{ issues: { key: string; fields: { summary: string } }[] }>(
      "/rest/api/3/search/jql",
      {
        method: "POST",
        body: {
          jql: `project = "${projectKey}" AND summary ~ ${JSON.stringify(summary)} ORDER BY created DESC`,
          fields: ["summary"],
          maxResults: 20,
        },
      },
    );
    return issues.find(({ fields }) => fields.summary === summary)?.key ?? null;
  },
  async createIssue({ line, ...issue }) {
    const { key } = await request<{ key: string }>("/rest/api/3/issue", {
      method: "POST",
      body: {
        fields: {
          project: { key: issue.projectKey },
          issuetype: { id: issue.typeId },
          summary: issue.summary,
          ...(issue.dueDate && { duedate: issue.dueDate }),
          ...(issue.labels && { labels: issue.labels }),
          ...(issue.parentKey && { parent: { key: issue.parentKey } }),
          ...(issue.versionId && { fixVersions: [{ id: issue.versionId }] }),
        },
        // On a new issue, `outwardIssue` is the one it blocks.
        update: {
          issuelinks: issue.blocks.map((key) => ({
            add: { type: { name: "Blocks" }, outwardIssue: { key } },
          })),
        },
        ...(line && { properties: [{ key: PROPERTY.line, value: line }] }),
      },
    });
    return key;
  },
  async linkBlocks(key, blocks) {
    // Here `inwardIssue` is the one that blocks.
    for (const blocked of blocks) {
      await request("/rest/api/3/issueLink", {
        method: "POST",
        body: { type: { name: "Blocks" }, inwardIssue: { key }, outwardIssue: { key: blocked } },
      });
    }
  },
  async createRequest({ deskId, typeId, summary, description }) {
    const { issueKey } = await request<{ issueKey: string }>("/rest/servicedeskapi/request", {
      method: "POST",
      body: {
        serviceDeskId: deskId,
        requestTypeId: typeId,
        requestFieldValues: { summary, description },
      },
    });
    return issueKey;
  },
  savePo: (key, po) =>
    request(`/rest/api/3/issue/${segment(key)}/properties/${PROPERTY.po}`, {
      method: "PUT",
      body: po,
    }),
});
