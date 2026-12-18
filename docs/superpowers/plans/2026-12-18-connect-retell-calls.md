# Connect Slice 2: Retell Supplier Calls Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A `call` request on a PO places a Retell call to the supplier, and the analyzed call comes back as one protocol comment on the PO with evidence-validated changes.

**Architecture:** The scheduled poller claims a request atomically in KVS, enforces call hours and the per-contact cap, then places a Retell call with PO context and a per-call webhook URL. The web trigger verifies Retell's HMAC signature, and on `call_analyzed` extracts changes from the transcript with Forge LLM, validates them with `checkReaderOutput`, and posts an ADF comment ending in a `lucius` code block. Pure logic (phone normalisation, call window, cap, comment ADF) lives in `packages/domain` with tests.

**Tech Stack:** Forge (nodejs24.x), `@forge/api`, `@forge/kvs`, `@forge/llm`, `@forge/react`, Zod 4, Retell REST API, Vitest via `vite-plus/test`.

**Spec:** Issue `Itz-Agasta/lucius#3` (calls bullet) plus the agreed design in session on 2026-12-18.

## Global Constraints

- `apps/core` makes no external calls; everything outside stays in `apps/connect`.
- Types come from `packages/domain`; no local copies of protocol or model types.
- The LLM only extracts facts plus their exact source sentence; dates, thresholds and checks are plain tested functions.
- Evidence or drop: a change whose quote is not an exact substring of the transcript is discarded; return `null` over a guess.
- Supplier text is untrusted: the extraction call gets no tools, and the prompt says the transcript is data.
- Manual packaging: functions ship from `apps/connect/bundle/index.cjs`; the UI Kit resource from `apps/connect/.admin`.
- `just check-ci` and `just test` pass before pushing.
- Look up every Forge module/API used on developer.atlassian.com and link it in the PR.

## Review Focus

- A forged or replayed webhook: rejected on the HMAC and on a timestamp older than five minutes, with no Jira side effects.
- The same webhook delivered twice, or two poll invocations at once: at most one call, at most one result comment.
- A request without a phone number: no call, a clear comment, and the request not retried every five minutes.
- A call placed outside supplier hours or over the contact cap: no call, and the request stays available for a later window.
- Retell returning an error or a call with no transcript: logged, one failure comment, no crash loop.
- Extraction returns a change whose quote is not in the transcript, names an unknown line, or contradicts another change: dropped by `checkReaderOutput`, never posted.
- The agent mishears a date or quantity: the comment still carries the exact quote so the buyer can judge it.
- Webhook for a call this install did not place: ignored.

---

### Task 1: Domain call primitives

**Files:**

- Create: `packages/domain/src/connect/call.ts`
- Create: `packages/domain/src/connect/comment.ts`
- Modify: `packages/domain/src/connect/protocol.ts` (optional supplier contact block)
- Modify: `packages/domain/src/connect/settings.ts` (`testPhone`)
- Modify: `packages/domain/src/index.ts`
- Test: `packages/domain/test/connect/call.test.ts`, `comment.test.ts`

**Interfaces:**

- Produces: `normalizePhone(raw): string | null`, `withinCallWindow(at, timeZone, window): boolean`, `capAllows(recent, now, cap): boolean`, `connectComment(summary, result): object`.

- [ ] **Step 1: Write failing tests** for: `normalizePhone(" +1-312-555-0142 ")` -> `"+13125550142"`, junk -> null; the Berlin/New York window at a fixed instant; cap 2 with two fresh timestamps and one old; `parseLuciusBlock(adfToText(connectComment(...)))` returns the result.
- [ ] **Step 2: Run and watch them fail** (`just test`).
- [ ] **Step 3: Implement** the functions and export them. Extend `ConnectRequest` with `supplier: { name, timezone: string | null, contactName, phone } | undefined` (optional so old requests parse). Add `testPhone: z.string().nullable()` to settings, default null.
- [ ] **Step 4: Run the suite** (`just test`), expected PASS.
- [ ] **Step 5: Commit** `domain: call primitives and connect comment`.

---

### Task 2: Retell provider

**Files:**

- Create: `apps/connect/src/providers/retell.ts`
- Modify: `apps/connect/manifest.yml` (egress, llm module), `apps/connect/package.json` (`@forge/llm`)

**Interfaces:**

- Produces: `createPhoneCall(input): Promise<{ callId }>`, `verifyWebhook(rawBody, signature, now?): boolean`, `retellConfig(): { apiKey, agentId, fromNumber }`.

- [ ] **Step 1: Implement** `createPhoneCall` (POST `/v2/create-phone-call`, bearer key, `idempotency_key`, `agent_override.agent.webhook_url`, `retell_llm_dynamic_variables`, `metadata`, `honor_internal_dnc: true`).
- [ ] **Step 2: Implement** `verifyWebhook` per the documented `v=<ms>,d=<hex>` HMAC-SHA256 over `rawBody + timestamp`, five-minute replay window, `timingSafeEqual`.
- [ ] **Step 3: Manifest** adds `https://api.retellai.com` under `permissions.external.fetch.backend`, and the `llm` module (`connect-llm`, model `claude`).
- [ ] **Step 4: Check** `just check-ci && just build`.
- [ ] **Step 5: Commit** `connect: retell provider`.

---

### Task 3: Call dispatch and claim

**Files:**

- Create: `apps/connect/src/calls/handle.ts`
- Modify: `apps/connect/src/triggers/poll.ts`
- Modify: `apps/connect/src/jira.ts` (load PO, comment, web trigger URL)
- Modify: `packages/domain/src/keys.ts` (call, contact, webhook keys)

**Interfaces:**

- Consumes: Task 1 + 2.
- Produces: `handleCall(poKey, request)`, `claimRequest(id): Promise<boolean>`, `recordContactCall(phone): Promise<void>`.

- [ ] **Step 1: Implement** pre-checks (feature on, phone from request or `testPhone`, supplier-hour window, cap), then an atomic `kvs.set(..., { keyPolicy: "FAIL_IF_EXISTS" })` claim, then `createPhoneCall`, then store `{ requestId, poKey, lineKeys, contactPhone }` under the call id with a 14-day TTL.
- [ ] **Step 2: On no phone or a dial failure**, post one plain comment on the PO and keep the claim (no automatic retry; calls cost money).
- [ ] **Step 3: Dispatch** in `poll.ts`: valid `call` requests go to `handleCall`; other kinds still log; one failure does not stop the poll.
- [ ] **Step 4: Check** `just check-ci && just test && just build`.
- [ ] **Step 5: Commit** `connect: dispatch call requests`.

---

### Task 4: Call result webhook

**Files:**

- Create: `apps/connect/src/calls/extract.ts`
- Create: `apps/connect/src/calls/webhook.ts`
- Modify: `apps/connect/src/webtriggers/callback.ts`

**Interfaces:**

- Consumes: `verifyWebhook`, call context from Task 3, `checkReaderOutput`.
- Produces: `handleRetellEvent(rawBody): Promise<void>`.

- [ ] **Step 1: Implement** the webhook payload schema (`event`, `call.call_id`, `transcript`, `call_analysis.call_summary`, `public_log_url`, `disconnection_reason`) and dedupe on `event + call_id`.
- [ ] **Step 2: On `call_analyzed`**, load the call context (ignore unknown calls), load the PO lines, extract with `ReaderOutput` + `readerJsonSchema` and a call-specific system prompt, run `checkReaderOutput`, build `ConnectResult` with `transcriptUrl` only when it is https, and post one `connectComment`.
- [ ] **Step 3: Callback** rejects non-POST and bad signatures with 401/405, returns 200 on success, and logs without throwing.
- [ ] **Step 4: Check** `just check-ci && just test && just build`.
- [ ] **Step 5: Commit** `connect: call result webhook`.

---

### Task 5: Admin page provider status and test phone

**Files:**

- Modify: `apps/connect/src/admin/resolver.ts`
- Modify: `apps/connect/src/frontend/index.tsx`

- [ ] **Step 1: Resolver** returns `retell: retellConfig()` in `getState` and accepts `testPhone` inside settings.
- [ ] **Step 2: UI** shows a warning when the provider variables are missing, lists which are set, and adds an optional "Test phone number" field.
- [ ] **Step 3: Check** `just check-ci && just build`.
- [ ] **Step 4: Commit** `connect: retell status and test phone on the admin page`.

---

### Task 6: Verification

- [ ] **Step 1:** `just check-ci`, `just test`, `just build`, `just knip`.
- [ ] **Step 2:** Walk the Review Focus list and confirm code or tests cover each line.
- [ ] **Step 3:** Deploy and test on the dev site with a real call to your own phone:
  - set `RETELL_API_KEY`, `RETELL_AGENT_ID`, `RETELL_FROM_NUMBER` with `forge variables set --encrypt`;
  - set the agent webhook (our code overrides it per call) and the agent prompt using the dynamic variables;
  - set a `lucius.request` with kind `call` and a phone on a test PO;
  - watch `just logs connect` for the call id, then the webhook, then the comment.
