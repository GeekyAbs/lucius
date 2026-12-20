import { invoke as bridgeInvoke } from "@forge/bridge";
import { useCallback, useEffect, useState } from "react";
import type { ResolverInput, ResolverName, ResolverOutput } from "@lucius/domain";

export const invoke = <N extends ResolverName>(name: N, input: ResolverInput<N>) =>
  bridgeInvoke(name, input) as Promise<ResolverOutput<N>>;

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Loads once, again on `reload`, and drops an answer to an older request. */
export function useLoad<N extends ResolverName>(name: N, input: ResolverInput<N>) {
  const [data, setData] = useState<ResolverOutput<N> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const key = JSON.stringify(input);
  useEffect(() => {
    let current = true;
    invoke(name, JSON.parse(key) as ResolverInput<N>).then(
      (loaded) => current && (setData(loaded), setError(null)),
      (caught: unknown) => current && setError(message(caught)),
    );
    return () => {
      current = false;
    };
  }, [name, key, version]);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { data, error, reload };
}

/** One action at a time, with its outcome kept beside the control that started it. */
export function useAction(onDone: () => void) {
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const run = useCallback(
    async (id: string, action: () => Promise<string>) => {
      setBusy(id);
      setResult(null);
      try {
        setResult({ ok: true, text: await action() });
        onDone();
      } catch (caught) {
        setResult({ ok: false, text: message(caught) });
      } finally {
        setBusy(null);
      }
    },
    [onDone],
  );
  return { busy, result, run };
}
