import type { Request } from "@forge/resolver";
import {
  resolvers,
  type ResolverInput,
  type ResolverName,
  type ResolverOutput,
} from "@lucius/domain";

interface Caller {
  accountId: string;
  cloudId: string;
}

/** A resolver that checks its payload against the contract in `@lucius/domain` before it runs. */
export const handle =
  <N extends ResolverName>(
    name: N,
    run: (
      input: ReturnType<(typeof resolvers)[N]["input"]["parse"]>,
      caller: Caller,
    ) => Promise<ResolverOutput<N>>,
  ) =>
  ({ payload, context }: Request<ResolverInput<N>>): Promise<ResolverOutput<N>> =>
    run(
      resolvers[name].input.parse(payload ?? {}) as ReturnType<
        (typeof resolvers)[N]["input"]["parse"]
      >,
      context as unknown as Caller,
    );
