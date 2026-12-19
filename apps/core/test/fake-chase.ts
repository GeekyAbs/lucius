import {
  NEW_CHASE,
  type ChaseState,
  type ConfirmLink,
  type ReviewCard,
  type Supplier,
} from "@lucius/domain";
import type { ChaseDeps } from "../src/chase/deps.ts";
import type { AdfDoc } from "../src/jira/comment.ts";

/** In-memory storage and comments for the chase, with the same claim rule as Forge storage. */
export function fakeChase(
  options: { now?: string; supplier?: Supplier; cards?: ReviewCard[] } = {},
) {
  const world = {
    now: new Date(options.now ?? "2026-12-19T10:00:00.000Z"),
    states: new Map<string, ChaseState>(),
    links: new Map<string, ConfirmLink>(),
    claims: new Set<string>(),
    comments: [] as { key: string; body: AdfDoc; isPublic: boolean }[],
    failComment: false,
  };
  let tokens = 0;
  const deps: ChaseDeps = {
    getState: async (poKey) => world.states.get(poKey) ?? NEW_CHASE,
    saveState: async (poKey, state) => void world.states.set(poKey, state),
    getLink: async (token) => world.links.get(token),
    saveLink: async (token, link) => void world.links.set(token, link),
    claim: async (key) => {
      if (world.claims.has(key)) return false;
      world.claims.add(key);
      return true;
    },
    release: async (key) => void world.claims.delete(key),
    getSupplier: async () => options.supplier,
    openCards: async () => options.cards ?? [],
    confirmUrl: async () => "https://confirm.example.com/public/x",
    newToken: () => `token${(tokens += 1)}`,
    comment: async (key, body, isPublic) => {
      if (world.failComment) throw new Error("Jira 500 on comment");
      world.comments.push({ key, body, isPublic });
      return { id: `comment-${world.comments.length}` };
    },
    now: () => world.now,
  };
  return { deps, world };
}
