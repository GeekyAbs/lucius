import { invoke as bridgeInvoke } from "@forge/bridge";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ResolverInput, ResolverName, ResolverOutput } from "@lucius/domain";

export const invoke = <N extends ResolverName>(name: N, input: ResolverInput<N>) =>
  bridgeInvoke(name, input) as Promise<ResolverOutput<N>>;

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Loads once, again on `reload`, and drops an answer to an older request. */
export function useLoad<N extends ResolverName>(
  name: N,
  input: ResolverInput<N>,
  /** Bump to load again in place, keeping what the person typed. */
  refresh = 0,
) {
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
  }, [name, key, version, refresh]);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { data, error, reload };
}

/** One action at a time, with its outcome kept beside the control that started it. */
export function useAction(onDone: (text: string) => void) {
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const running = useRef(false);
  const run = useCallback(
    async (id: string, action: () => Promise<string>) => {
      if (running.current) return;
      running.current = true;
      setBusy(id);
      setResult(null);
      try {
        const text = await action();
        setResult({ ok: true, text });
        onDone(text);
      } catch (caught) {
        setResult({ ok: false, text: message(caught) });
      } finally {
        running.current = false;
        setBusy(null);
      }
    },
    [onDone],
  );
  return { busy, result, run };
}
