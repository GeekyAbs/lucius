import { useCallback, useEffect, useState, type ReactNode } from "react";
import ForgeReconciler, {
  DynamicTable,
  EmptyState,
  Heading,
  Inline,
  Label,
  Link,
  List,
  ListItem,
  LoadingButton,
  Lozenge,
  ProgressBar,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Text,
  Textfield,
} from "@forge/react";
import { invoke as bridgeInvoke } from "@forge/bridge";
import type { ResolverInput, ResolverName, ResolverOutput } from "@lucius/domain";

const invoke = <N extends ResolverName>(name: N, input: ResolverInput<N>) =>
  bridgeInvoke(name, input) as Promise<ResolverOutput<N>>;

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Runs one action at a time and keeps its failure next to the button that caused it. */
function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (caught) {
      setError(message(caught));
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, error, run };
}

/** Loads on mount and whenever `version` changes; an answer to an older request is dropped. */
function useLoaded<N extends "getSetupChecks" | "listSimulatorReplies" | "listSuppliers">(
  name: N,
  version: number,
) {
  const [data, setData] = useState<ResolverOutput<N> | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    invoke(name, {} as ResolverInput<N>).then(
      (loaded) => {
        if (!current) return;
        setData(loaded);
        setError(null);
      },
      (caught: unknown) => current && setError(message(caught)),
    );
    return () => {
      current = false;
    };
  }, [name, version]);
  return { data, error };
}

const Section = ({
  title,
  intro,
  error,
  children,
}: {
  title: string;
  intro: string;
  error: string | null;
  children: ReactNode;
}) => (
  <Stack space="space.150">
    <Heading size="medium">{title}</Heading>
    <Text>{intro}</Text>
    {children}
    {error && (
      <SectionMessage appearance="error">
        <Text>{error}</Text>
      </SectionMessage>
    )}
  </Stack>
);

const STATUS = {
  done: <Lozenge appearance="success">Done</Lozenge>,
  todo: <Lozenge appearance="inprogress">To do</Lozenge>,
  manual: <Lozenge>Check yourself</Lozenge>,
};

const Setup = ({ version, onChanged }: { version: number; onChanged: () => void }) => {
  const { data: checks, error } = useLoaded("getSetupChecks", version);
  const shown = useAction();
  const showPanels = () =>
    shown.run(async () => {
      await invoke("showPanels", {});
      onChanged();
    });
  return (
    <Section
      title="Setup"
      intro="Work through these once, from top to bottom. The last two are optional."
      error={error ?? shown.error}
    >
      {checks ? (
        <DynamicTable
          head={{
            cells: [
              { key: "step", content: "Step", width: 25 },
              { key: "status", content: "Status", width: 15 },
              { key: "how", content: "How", width: 60 },
            ],
          }}
          rows={checks.map(({ id, title, status, detail }) => ({
            key: id,
            cells: [
              { key: "step", content: <Text weight="medium">{title}</Text> },
              { key: "status", content: STATUS[status] },
              {
                key: "how",
                content:
                  id === "panels" && status === "todo" ? (
                    <Stack space="space.100">
                      <Text>{detail}</Text>
                      <Inline>
                        <LoadingButton isLoading={shown.busy} onClick={showPanels}>
                          Show the panels
                        </LoadingButton>
                      </Inline>
                    </Stack>
                  ) : (
                    <Text>{detail}</Text>
                  ),
              },
            ],
          }))}
        />
      ) : (
        !error && <Spinner />
      )}
    </Section>
  );
};

const DemoData = ({ onLoaded }: { onLoaded: () => void }) => {
  const [progress, setProgress] = useState<ResolverOutput<"seedWorld"> | null>(null);
  const { busy, error, run } = useAction();
  const load = () =>
    run(async () => {
      let latest;
      do {
        latest = await invoke("seedWorld", {});
        setProgress(latest);
      } while (!latest.done);
      // The panels show on every work item only once pinned, so a judge sees them straight away.
      await invoke("showPanels", {}).catch(() => undefined);
      onLoaded();
      await invoke("syncGraph", {});
    });
  return (
    <Section
      title="Demo data"
      intro="Kestrel Robotics is a fictional company nine days from its first K2 robot build. Loading takes about a minute and creates a K2 build space, 14 purchase orders from six suppliers, and their delivery history, all dated from today. Nothing already loaded is created twice."
      error={error}
    >
      <Inline>
        <LoadingButton appearance="primary" isLoading={busy} onClick={load}>
          Load demo data
        </LoadingButton>
      </Inline>
      {progress && !progress.done && (
        <Stack space="space.050">
          <ProgressBar value={progress.created / progress.total} ariaLabel="Loading demo data" />
          <Text>
            {progress.created} of {progress.total} work items created
          </Text>
        </Stack>
      )}
      {progress?.done && (
        <SectionMessage appearance="success">
          <Text>
            Loaded, dated from {progress.seededOn}. Open the{" "}
            <Link href="/browse/K2">K2 build plan</Link> or the{" "}
            <Link href="/browse/PRC">purchase orders</Link>.
          </Text>
        </SectionMessage>
      )}
    </Section>
  );
};

const read = ({ changes, unclear }: ResolverOutput<"simulateReply">) =>
  [
    changes.length === 1 ? "1 change" : `${changes.length} changes`,
    unclear.length > 0 && `${unclear.length} left for you to decide`,
  ]
    .filter(Boolean)
    .join(", ");

const Replies = ({ version }: { version: number }) => {
  const { data: replies, error } = useLoaded("listSimulatorReplies", version);
  const sent = useAction();
  const [sending, setSending] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<Record<string, string>>({});
  const send = (beat: string, poKey: string, text: string) => {
    setSending(beat);
    void sent.run(async () => {
      const result = await invoke("simulateReply", { poKey: poKey as never, text });
      setOutcome((was) => ({ ...was, [beat]: `Read: ${read(result)}.` }));
    });
  };
  return (
    <Section
      title="Supplier replies to try"
      intro="One reply for each thing suppliers do. Send one as the supplier on its purchase order and watch the plan move. It goes in as an internal note, so no email is sent."
      error={error ?? sent.error}
    >
      {replies ? (
        <DynamicTable
          head={{
            cells: [
              { key: "beat", content: "Shows", width: 15 },
              { key: "po", content: "Purchase order", width: 15 },
              { key: "text", content: "Reply", width: 50 },
              { key: "send", content: "", width: 20 },
            ],
          }}
          rows={replies.map(({ beat, poKey, poNumber, text }) => ({
            key: beat,
            cells: [
              { key: "beat", content: <Text weight="medium">{beat}</Text> },
              {
                key: "po",
                content: poKey ? <Link href={`/browse/${poKey}`}>{poNumber}</Link> : poNumber,
              },
              { key: "text", content: <Text>{text}</Text> },
              {
                key: "send",
                content: poKey ? (
                  <Stack space="space.050">
                    <LoadingButton
                      isLoading={sent.busy && sending === beat}
                      isDisabled={(sent.busy && sending !== beat) || Boolean(outcome[beat])}
                      onClick={() => send(beat, poKey, text)}
                    >
                      Send as supplier
                    </LoadingButton>
                    {outcome[beat] && <Text>{outcome[beat]}</Text>}
                  </Stack>
                ) : null,
              },
            ],
          }))}
        />
      ) : (
        !error && <Spinner />
      )}
    </Section>
  );
};

const AUTONOMY = [
  { value: "lead", label: "Lucius" },
  { value: "assist", label: "A buyer, from the digest" },
  { value: "off", label: "Nobody" },
] as const;

const PLAN_ON = [
  { value: "promised", label: "Their promise" },
  { value: "predicted", label: "Promise plus usual delay" },
] as const;

type Row = ResolverOutput<"listSuppliers">[number];

const Suppliers = ({ version, onChanged }: { version: number; onChanged: () => void }) => {
  const { data: loaded, error } = useLoaded("listSuppliers", version);
  // Every save writes the whole record, so the next one has to start from what was just saved.
  const [edited, setEdited] = useState<Record<string, Row>>({});
  const suppliers = loaded?.map((supplier) => edited[supplier.id] ?? supplier);
  const saved = useAction();
  const save = (supplier: Row) =>
    saved.run(async () => {
      const stored = await invoke("saveSupplier", supplier);
      setEdited((before) => ({ ...before, [stored.id]: stored }));
      onChanged();
    });
  const planOn = (supplier: Row, value: string) =>
    save({ ...supplier, planOn: value as Row["planOn"] });
  // One choice for the whole supplier, as the Rovo action does: per-playbook exceptions go.
  const choose = (supplier: Row, autonomy: string) =>
    save({ ...supplier, autonomy: autonomy as Row["autonomy"], playbooks: {} });
  return (
    <Section
      title="Suppliers"
      intro="Lucius emails a late supplier itself and applies clear answers. A buyer gets the late lines in their daily digest and chases them from the order. Nobody turns chasing off for that supplier. When a supplier slips, the plan can move to the date they promise, or add the days they usually run over."
      error={error ?? saved.error}
    >
      {suppliers ? (
        <DynamicTable
          head={{
            cells: [
              { key: "name", content: "Supplier", width: 34 },
              { key: "autonomy", content: "Chased by", width: 33 },
              { key: "planOn", content: "Plan moves to", width: 33 },
            ],
          }}
          rows={suppliers.map((supplier) => ({
            key: supplier.id,
            cells: [
              { key: "name", content: <Text weight="medium">{supplier.name}</Text> },
              {
                key: "autonomy",
                content: (
                  <Select
                    aria-label={`Who chases ${supplier.name}`}
                    options={[...AUTONOMY]}
                    value={AUTONOMY.find(({ value }) => value === supplier.autonomy) ?? null}
                    isDisabled={saved.busy}
                    onChange={(option: { value: string }) => void choose(supplier, option.value)}
                  />
                ),
              },
              {
                key: "planOn",
                content: (
                  <Select
                    aria-label={`Which date the plan takes from ${supplier.name}`}
                    options={[...PLAN_ON]}
                    value={PLAN_ON.find(({ value }) => value === supplier.planOn) ?? null}
                    isDisabled={saved.busy}
                    onChange={(option: { value: string }) => void planOn(supplier, option.value)}
                  />
                ),
              },
            ],
          }))}
          emptyView={<Text>Load the demo data, or add suppliers, to set this.</Text>}
        />
      ) : (
        !error && <Spinner />
      )}
    </Section>
  );
};

const Scorecard = ({ onPublished }: { onPublished: () => void }) => {
  const [scorecard, setScorecard] = useState<ResolverOutput<"getScorecard"> | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const { busy, error, run } = useAction();
  useEffect(() => {
    void run(async () => setScorecard(await invoke("getScorecard", {})));
  }, [run]);

  const options = (scorecard?.spaces ?? []).map(({ key, name }) => ({ label: name, value: key }));
  const spaceKey = picked ?? scorecard?.page?.spaceKey ?? null;
  const publish = () =>
    run(async () => {
      if (!spaceKey) return;
      const page = await invoke("publishScorecard", { spaceKey });
      setScorecard((current) => ({ spaces: current?.spaces ?? [], page }));
      onPublished();
    });
  return (
    <Section
      title="Supplier scorecard"
      intro="A Confluence page with each supplier's late lines, on-time rate and reply time. Publish once to pick the space; after that Lucius adds each new week's page itself, and publishing again updates this week's."
      error={error}
    >
      <Stack space="space.050">
        <Label labelFor="scorecard-space">Confluence space</Label>
        <Select
          inputId="scorecard-space"
          options={options}
          value={options.find(({ value }) => value === spaceKey) ?? null}
          onChange={(option: { value: string }) => setPicked(option.value)}
        />
        {scorecard && options.length === 0 && (
          <Text>Confluence has no spaces yet. Create one there, then reload this page.</Text>
        )}
      </Stack>
      <Inline>
        <LoadingButton isLoading={busy} isDisabled={!spaceKey} onClick={publish}>
          Publish scorecard
        </LoadingButton>
      </Inline>
      {scorecard?.page && (
        <Text>
          Latest: <Link href={scorecard.page.url}>week of {scorecard.page.weekOf}</Link>
        </Text>
      )}
      {scorecard?.page?.problem && (
        <Text>
          This week's page could not be written on its own:{" "}
          {scorecard.page.problem.replace(/\.$/, "")}. Publish it here, or let the app add pages in
          that space.
        </Text>
      )}
    </Section>
  );
};

const Teams = () => {
  const [poKey, setPoKey] = useState("");
  const [teams, setTeams] = useState<ResolverOutput<"getTeamsForPo"> | null>(null);
  const { busy, error, run } = useAction();
  const find = () =>
    run(async () => {
      setTeams(null);
      setTeams(await invoke("getTeamsForPo", { poKey: poKey.trim().toUpperCase() }));
    });
  return (
    <Section
      title="Teams behind a purchase order"
      intro="Teamwork Graph shows who owns the build work a purchase order holds up, and where those teams work."
      error={error}
    >
      <Stack space="space.050">
        <Label labelFor="team-po">Purchase order key</Label>
        <Textfield
          id="team-po"
          placeholder="PRC-3"
          value={poKey}
          onChange={(event) => setPoKey(event.target.value)}
        />
      </Stack>
      <Inline>
        <LoadingButton isLoading={busy} isDisabled={!poKey.trim()} onClick={find}>
          Show teams
        </LoadingButton>
      </Inline>
      {teams?.length === 0 && <EmptyState header="This order holds up no team's work" />}
      {teams && teams.length > 0 && (
        <List type="unordered">
          {teams.map(({ name, ari, spaces }) => (
            <ListItem key={name}>
              {name}
              {ari
                ? spaces.length > 0 && `: works in ${spaces.map((space) => space.name).join(", ")}`
                : ": link an Atlassian team with this name to the build space to see where it works"}
            </ListItem>
          ))}
        </List>
      )}
    </Section>
  );
};

const AdminPage = () => {
  // Bumped when something the checklist or the replies depend on has changed.
  const [version, setVersion] = useState(0);
  const changed = () => setVersion((current) => current + 1);
  return (
    <Stack space="space.400">
      <Setup version={version} onChanged={changed} />
      <DemoData onLoaded={changed} />
      <Replies version={version} />
      <Suppliers version={version} onChanged={changed} />
      <Scorecard onPublished={changed} />
      <Teams />
    </Stack>
  );
};

ForgeReconciler.render(<AdminPage />);
