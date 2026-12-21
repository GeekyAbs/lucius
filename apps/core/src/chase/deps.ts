import { randomBytes } from "node:crypto";
import { webTrigger } from "@forge/api";
import type {
  BuildAsk,
  ChaseState,
  ConfirmLink,
  ReviewCard,
  Supplier,
  SupplierId,
} from "@lucius/domain";
import { expediterStore } from "../agent/storage.ts";
import { addComment, type CommentResult } from "../jira/client.ts";
import type { AdfDoc } from "../jira/comment.ts";
import {
  claim,
  finish,
  getAsks,
  getLink,
  getState,
  release,
  saveAsk,
  saveLink,
  saveState,
} from "./store.ts";
import { reword } from "./wording.ts";

/** Everything a chase touches, so tests run on an in-memory one. */
export interface ChaseDeps {
  getState(poKey: string): Promise<ChaseState>;
  saveState(poKey: string, state: ChaseState): Promise<void>;
  getLink(token: string): Promise<ConfirmLink | undefined>;
  saveLink(token: string, link: ConfirmLink, days: number): Promise<void>;
  getAsks(poKey: string): Promise<BuildAsk[]>;
  saveAsk(ask: BuildAsk): Promise<void>;
  claim(key: string): Promise<boolean>;
  finish(key: string, days: number): Promise<void>;
  release(key: string): Promise<void>;
  getSupplier(id: SupplierId): Promise<Supplier | undefined>;
  openCards(poKey: string): Promise<ReviewCard[]>;
  /** The email in the supplier's language and tone. Never fails: the original is the fallback. */
  reword(body: AdfDoc, supplier: Supplier): Promise<AdfDoc>;
  confirmUrl(): Promise<string>;
  newToken(): string;
  comment(key: string, body: AdfDoc, isPublic: boolean): Promise<CommentResult>;
  now(): Date;
}

export const forgeChaseDeps: ChaseDeps = {
  getState,
  saveState,
  getLink,
  saveLink,
  getAsks,
  saveAsk,
  claim,
  finish,
  release,
  getSupplier: (id) => expediterStore.getSupplier(id),
  openCards: (poKey) => expediterStore.openCards(poKey),
  reword: (body, supplier) => reword(body, supplier),
  confirmUrl: () => webTrigger.getUrl("supplier-confirm"),
  newToken: () => randomBytes(32).toString("hex"),
  comment: addComment,
  now: () => new Date(),
};
