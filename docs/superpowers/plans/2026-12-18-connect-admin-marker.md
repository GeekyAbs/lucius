# Connect Slice 1: Admin Page + Installed Marker Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make Lucius Connect installable and trustworthy: an admin page that configures Connect and writes the `lucius.connect` marker core reads, plus a scheduled request-pickup skeleton.

**Architecture:** `apps/connect` gains a UI Kit 2 admin page (resource + resolver), Forge-storage settings, and Jira helpers that read the marker as the app and write it as the admin (`asUser`). Pure settings and capability logic lives in `packages/domain`, unit tested. A scheduled trigger polls open Procurement requests for `lucius.request` properties and logs them; no supplier-facing actions yet.

**Tech Stack:** Forge (nodejs24.x), `@forge/api`, `@forge/react` (UI Kit 2), `@forge/resolver`, `@forge/bridge`, React 18, Zod 4, Vite+ / `vp pack`, Vitest via `vite-plus/test`.

**Spec:** Issue `Itz-Agasta/lucius#3` (slice 1) plus the agreed design in session on 2026-12-18.

## Global Constraints

- `apps/core` makes no external calls; all outside work stays in `apps/connect`.
- Types come from `packages/domain`; do not define local copies of protocol or model types.
- Evidence or drop: any quoted evidence must be an exact substring; return `null` rather than guess.
- Supplier text is untrusted.
- Demo data is fictional (`docs/demo-world.md`).
- UI Kit by default; Custom UI only for the slip-chain view.
- Manual packaging: functions ship from `apps/connect/bundle/index.cjs` via `vp pack`; keep handlers CommonJS-compatible and dependencies inlined.
- `just check-ci` and `just test` must pass before pushing.
- Look up every Forge module/API used on developer.atlassian.com and link it in the PR description.

## Review Focus

- Admin saves without "Administer projects" on Procurement: the marker write must fail loudly in the page, never report success.
- A malformed or foreign value in the `lucius.connect` project property: the admin page must show "not installed" and keep working.
- Call window with `startHour >= endHour`, or cap `<= 0`: rejected with a clear message; stored settings unchanged.
- A project key that does not exist or is not a Jira project: validated before writing, with a readable error.
- Repeated saves: `installedAt` is preserved and `capabilities` follows the switches.
- First run with no stored settings: defaults render and no marker is written until the admin saves.
- Scheduled poll with no Procurement project configured, or a malformed `lucius.request` property: no-op / skip, never throw.
- Unbounded project search: cap results and page safely.

---

### Task 1: Domain settings model

**Files:**

- Create: `packages/domain/src/connect/settings.ts`
- Modify: `packages/domain/src/connect/protocol.ts` (export `ConnectCapability`)
- Modify: `packages/domain/src/index.ts`
- Test: `packages/domain/test/connect/settings.test.ts`

**Interfaces:**

- Consumes: `ConnectMarker` from `./protocol.ts`.
- Produces: `ConnectCapability`, `CallWindow`, `ConnectSettings`, `DEFAULT_CONNECT_SETTINGS`, `capabilitiesFor(settings): ConnectCapability[]`.

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, test } from "vite-plus/test";
import { ConnectSettings, DEFAULT_CONNECT_SETTINGS, capabilitiesFor } from "../../src/index.ts";

describe("ConnectSettings", () => {
  test("defaults are valid", () => {
    expect(ConnectSettings.safeParse(DEFAULT_CONNECT_SETTINGS).success).toBe(true);
  });

  test("capabilities follow the switches", () => {
    const settings = {
      ...DEFAULT_CONNECT_SETTINGS,
      features: { call: false, track: true, quote: true, radar: false },
    };
    expect(capabilitiesFor(settings)).toEqual(["track", "quote"]);
  });

  test("rejects a call window that ends before it starts", () => {
    const bad = { ...DEFAULT_CONNECT_SETTINGS, callWindow: { startHour: 17, endHour: 9 } };
    expect(ConnectSettings.safeParse(bad).success).toBe(false);
  });

  test("rejects a non-positive contact cap", () => {
    expect(
      ConnectSettings.safeParse({ ...DEFAULT_CONNECT_SETTINGS, perContactDailyCap: 0 }).success,
    ).toBe(false);
  });

  test("rejects a malformed project key", () => {
    expect(
      ConnectSettings.safeParse({ ...DEFAULT_CONNECT_SETTINGS, procurementProjectKey: "proc-1" })
        .success,
    ).toBe(false);
  });
});
```

- [ ] **Step 2: Run it and watch it fail**

Run: `just test`
Expected: FAIL because `ConnectSettings` is not exported.

- [ ] **Step 3: Implement**

In `protocol.ts`, export:

```ts
export const ConnectCapability = z.enum([...ConnectKind.options, "radar"]);
export type ConnectCapability = z.infer<typeof ConnectCapability>;
```

and use it for `ConnectMarker.capabilities` and `ConnectResult.source` (source is `ConnectCapability`).

In `settings.ts`:

```ts
import { z } from "zod";

export const ProjectKey = z.string().regex(/^[A-Z][A-Z0-9_]+$/);

export const CallWindow = z
  .object({ startHour: z.int().min(0).max(23), endHour: z.int().min(1).max(24) })
  .refine((w) => w.startHour < w.endHour, {
    message: "call window must start before it ends",
    path: ["endHour"],
  });

export const ConnectSettings = z.object({
  procurementProjectKey: ProjectKey.nullable(),
  features: z.object({
    call: z.boolean(),
    track: z.boolean(),
    quote: z.boolean(),
    radar: z.boolean(),
  }),
  callWindow: CallWindow,
  perContactDailyCap: z.int().positive(),
});
export type ConnectSettings = z.infer<typeof ConnectSettings>;

export const DEFAULT_CONNECT_SETTINGS: ConnectSettings = {
  procurementProjectKey: null,
  features: { call: true, track: true, quote: false, radar: true },
  callWindow: { startHour: 9, endHour: 17 },
  perContactDailyCap: 1,
};

export function capabilitiesFor(settings: ConnectSettings): ConnectCapability[] {
  const all = ConnectCapability.options;
  return all.filter((capability) => settings.features[capability]);
}
```

Export the new names from `packages/domain/src/index.ts`.

- [ ] **Step 4: Run the tests**

Run: `just test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/domain
git commit -m "domain: connect settings and capability derivation"
```

---

### Task 2: Admin page walking skeleton

**Files:**

- Modify: `apps/connect/manifest.yml`
- Modify: `apps/connect/package.json`
- Modify: `apps/connect/tsconfig.json`
- Modify: `pnpm-workspace.yaml`
- Modify: `knip.json`
- Modify: `apps/connect/src/index.ts`
- Create: `apps/connect/src/admin/resolver.ts`
- Create: `apps/connect/src/frontend/index.tsx`

**Interfaces:**

- Consumes: nothing yet.
- Produces: `adminResolver` handler; resource key `admin-page`; resolver function key `admin-resolver`.

- [ ] **Step 1: Add dependencies**

Add to the catalog (latest verified on 2026-12-18): `@forge/react ^12.6.2`, `@forge/resolver ^2.0.2`, `@forge/bridge ^7.5.1`, `react ^18.3.1`, `@types/react ^18.3.33`. Add `@forge/api`, `@forge/bridge`, `@forge/react`, `@forge/resolver`, `@types/react`, `react` to `apps/connect/package.json` devDependencies as `catalog:`.

- [ ] **Step 2: Add the manifest module and resource**

```yaml
modules:
  jira:adminPage:
    - key: connect-admin
      resource: admin-page
      render: native
      title: Lucius Connect
      resolver:
        function: admin-resolver
  ...
  function:
    - key: admin-resolver
      handler: index.adminResolver
resources:
  - key: admin-page
    path: src/frontend/index.tsx
```

Keep the existing web trigger.

- [ ] **Step 3: Add the minimal frontend and resolver**

`src/frontend/index.tsx` renders one `Text` with `ForgeReconciler.render`. `src/admin/resolver.ts` defines `ping` returning `"pong"`. Export it from `src/index.ts`. Add `"jsx": "react-jsx"` to `apps/connect/tsconfig.json`.

- [ ] **Step 4: Build and check**

Run: `just build && just check-ci`
Expected: PASS.

- [ ] **Step 5: Deploy the skeleton and verify it renders**

```bash
just deploy connect
cd apps/connect && forge install --upgrade
```

Open Jira admin -> Apps -> Lucius Connect on the dev site. Expected: the page renders. If Forge rejects a mixed manual/auto resource, switch the resource to `bundler: manual@2026` with a pre-built Vite output directory and re-verify. Record the outcome.

- [ ] **Step 6: Commit**

```bash
git add apps/connect pnpm-workspace.yaml knip.json pnpm-lock.yaml
git commit -m "connect: admin page skeleton"
```

---

### Task 3: Settings storage and marker backend

**Files:**

- Create: `apps/connect/src/settings.ts`
- Create: `apps/connect/src/jira.ts`
- Modify: `apps/connect/src/admin/resolver.ts`
- Test: `packages/domain/test/connect/settings.test.ts` (already covers the pure logic)

**Interfaces:**

- Produces: `getSettings()`, `saveSettings()`, `appAccountId()`, `readMarker(projectKey)`, `writeMarker(projectKey, marker)`, `listProjects()`.
- Resolver invokes: `getState` -> `{ settings, marker, projects }`; `saveSettings` payload `{ settings }` -> `{ settings, marker }`.

- [ ] **Step 1: Implement storage**

`settings.ts` uses `storage` from `@forge/api`, key `connect:settings`, `ConnectSettings.safeParse` on read with `DEFAULT_CONNECT_SETTINGS` as fallback.

- [ ] **Step 2: Implement Jira helpers**

`jira.ts`:

```ts
export async function appAccountId(): Promise<string>; // GET /rest/api/3/myself asApp, throws on non-ok
export async function readMarker(projectKey: string): Promise<ConnectMarker | null>; // GET project property asApp, 404 -> null
export async function writeMarker(projectKey: string, marker: ConnectMarker): Promise<void>; // PUT asUser, throws with status + body
export async function listProjects(): Promise<{ key: string; name: string }[]>;
```

All property bodies are parsed with the domain schemas; a bad value reads as `null`.

- [ ] **Step 3: Wire the resolver**

On `saveSettings`: parse `ConnectSettings`; if `procurementProjectKey` is set, read the existing marker, build `{ accountId: await appAccountId(), installedAt: existing?.installedAt ?? new Date().toISOString(), capabilities: capabilitiesFor(settings) }`, and write it as the admin _before_ persisting settings. Return the new marker. On failure, throw so the UI shows the error and nothing is saved.

- [ ] **Step 4: Check**

Run: `just check-ci && just test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/connect
git commit -m "connect: settings storage and installed marker"
```

---

### Task 4: Admin page form

**Files:**

- Modify: `apps/connect/src/frontend/index.tsx`

**Interfaces:**

- Consumes: resolver invokes `getState` and `saveSettings`.

- [ ] **Step 1: Build the form**

Load state on mount. Render: project `Select` (from `projects`), `Toggle` per feature (call, track, quote, radar), start/end hour `Select`s, a numeric `TextField` for the per-contact cap, a `Button` to save, and a `SectionMessage` for the marker status or errors. Disable save while a request is in flight.

- [ ] **Step 2: Handle the states**

- No project selected: save disabled, hint "Choose the Procurement project".
- Marker present: show "Installed <installedAt>, capabilities: ...".
- Save error: `SectionMessage appearance="error"` with the server message; keep the form values.
- Save success: update status, show a success message.

- [ ] **Step 3: Check and deploy**

Run: `just check-ci && just build`, then `just deploy connect` and `forge install --upgrade`.
Expected: the form loads, saves, and the marker appears in Jira (verify with the REST API or the admin page after reload).

- [ ] **Step 4: Commit**

```bash
git add apps/connect
git commit -m "connect: admin page form"
```

---

### Task 5: Request pickup skeleton

**Files:**

- Modify: `apps/connect/manifest.yml`
- Modify: `apps/connect/src/index.ts`
- Create: `apps/connect/src/triggers/poll.ts`

**Interfaces:**

- Consumes: `getSettings()`, `ConnectRequest`, `PROPERTY.request`.
- Produces: `pollRequests` handler for a `scheduledTrigger` with `interval: fiveMinute`.

- [ ] **Step 1: Add the scheduled trigger**

```yaml
scheduledTrigger:
  - key: request-poller
    function: poll-requests
    interval: fiveMinute
function:
  - key: poll-requests
    handler: index.pollRequests
    timeoutSeconds: 60
```

- [ ] **Step 2: Implement the poll**

Return immediately when no Procurement project is configured. Search open issues with `project = "<key>" AND statusCategory != Done`, requesting `properties: [PROPERTY.request]` and no fields, paging with `nextPageToken`. For each issue, `ConnectRequest.safeParse` the property and `console.log` the PO key plus the request. Malformed properties are skipped silently (no throw). Do not mark anything handled yet: no handler exists, so nothing may be lost.

- [ ] **Step 3: Check**

Run: `just check-ci && just test && just build`
Expected: PASS.

- [ ] **Step 4: Deploy and watch**

```bash
just deploy connect
just logs connect
```

Set a `lucius.request` property on a test PO and confirm the next five-minute run logs it.

- [ ] **Step 5: Commit**

```bash
git add apps/connect
git commit -m "connect: scheduled request pickup skeleton"
```

---

### Task 6: Final verification

- [ ] **Step 1: Run the full gate**

```bash
just check-ci
just test
just build
just knip
```

Expected: all PASS. Fix anything knip reports about the new frontend dependencies by adding `src/**/*.tsx` to the `apps/*` knip project (or documenting the ignore).

- [ ] **Step 2: Review the diff against the Review Focus list**

Walk each line in Review Focus and confirm the code or a test covers it.

- [ ] **Step 3: Push the branch**

```bash
git push -u origin feat/connect-admin-marker
```
