// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * GitHub webhook payload types plus signature verification and dispatch.
 *
 * `Webhooks` routes deliveries by event name, `event.action` and `event.*`
 * wildcards, verifies `x-hub-signature-256` with a timing-safe comparison, and
 * `createWebhookHandler` turns it into a fetch handler with the status codes
 * GitHub expects.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

// ------------------------------------------------------------------ payloads

export interface WebhookPayloadBase {
  action?: string;
  sender?: User;
  repository?: Repository;
  organization?: Organization;
  installation?: Installation;
  enterprise?: { id: number; slug: string; name: string };
}

export interface User {
  login: string;
  id: number;
  node_id?: string;
  avatar_url?: string;
  type?: "User" | "Organization" | "Bot";
  site_admin?: boolean;
}

export interface Organization {
  login: string;
  id: number;
  node_id?: string;
  description?: string | null;
}

export interface Repository {
  id: number;
  node_id?: string;
  name: string;
  full_name: string;
  private: boolean;
  owner: User;
  default_branch: string;
  html_url?: string;
  description?: string | null;
  topics?: string[];
  archived?: boolean;
  fork?: boolean;
}

export interface Installation {
  id: number;
  node_id?: string;
  account: User;
  app_id: number;
  repository_selection: "all" | "selected";
  access_tokens_url?: string;
  repositories_url?: string;
  permissions?: Record<string, string>;
  events?: string[];
}

export interface Label {
  id: number;
  name: string;
  color?: string;
  description?: string | null;
}

export interface Milestone {
  id: number;
  number: number;
  title: string;
  state: "open" | "closed";
  due_on?: string | null;
}

export interface Issue {
  id: number;
  number: number;
  title: string;
  body?: string | null;
  state: "open" | "closed";
  user: User;
  labels: Array<Label | string>;
  assignee?: User | null;
  assignees?: User[];
  milestone?: Milestone | null;
  locked?: boolean;
  comments?: number;
  created_at: string;
  updated_at: string;
  closed_at?: string | null;
  html_url?: string;
  pull_request?: { url: string; html_url: string };
}

export interface PullRequest {
  id: number;
  number: number;
  title: string;
  body?: string | null;
  state: "open" | "closed";
  draft?: boolean;
  merged?: boolean;
  mergeable?: boolean | null;
  user: User;
  head: { ref: string; sha: string; repo: Repository | null };
  base: { ref: string; sha: string; repo: Repository | null };
  additions?: number;
  deletions?: number;
  changed_files?: number;
  created_at: string;
  updated_at: string;
  merged_at?: string | null;
  html_url?: string;
}

export interface Commit {
  id: string;
  message: string;
  timestamp?: string;
  author?: { name: string; email: string; username?: string };
  added?: string[];
  removed?: string[];
  modified?: string[];
}

export interface PushPayload extends WebhookPayloadBase {
  ref: string;
  before: string;
  after: string;
  created: boolean;
  deleted: boolean;
  forced: boolean;
  base_ref: string | null;
  compare?: string;
  commits: Commit[];
  head_commit: Commit | null;
  pusher?: { name: string; email?: string };
}

export interface IssuesPayload extends WebhookPayloadBase {
  action: "opened" | "edited" | "deleted" | "transferred" | "pinned" | "unpinned" | "closed" | "reopened" | "assigned" | "unassigned" | "labeled" | "unlabeled" | "locked" | "unlocked" | "milestoned" | "demilestoned";
  issue: Issue;
  label?: Label;
  assignee?: User;
}

export interface PullRequestPayload extends WebhookPayloadBase {
  action: "opened" | "edited" | "closed" | "reopened" | "synchronize" | "ready_for_review" | "converted_to_draft" | "labeled" | "unlabeled" | "assigned" | "unassigned" | "review_requested" | "review_request_removed" | "auto_merge_enabled" | "auto_merge_disabled";
  number: number;
  pull_request: PullRequest;
  label?: Label;
  requested_reviewer?: User;
}

export interface InstallationPayload extends WebhookPayloadBase {
  action: "created" | "deleted" | "suspend" | "unsuspend" | "new_permissions_accepted";
  installation: Installation;
  repositories?: Repository[];
}

export interface InstallationRepositoriesPayload extends WebhookPayloadBase {
  action: "added" | "removed";
  installation: Installation;
  repositories_added?: Repository[];
  repositories_removed?: Repository[];
  repository_selection: "all" | "selected";
}

export interface ReleasePayload extends WebhookPayloadBase {
  action: "published" | "unpublished" | "created" | "edited" | "deleted" | "prereleased" | "released";
  release: { id: number; tag_name: string; name: string | null; draft: boolean; prerelease: boolean; html_url?: string };
}

export interface WorkflowRunPayload extends WebhookPayloadBase {
  action: "completed" | "requested" | "in_progress";
  workflow_run: { id: number; name: string | null; head_branch: string | null; head_sha: string; status: string | null; conclusion: string | null; html_url?: string };
}

export interface CheckRunPayload extends WebhookPayloadBase {
  action: "created" | "completed" | "rerequested" | "requested_action";
  check_run: { id: number; name: string; status: string; conclusion: string | null; head_sha: string };
}

export interface PingPayload extends WebhookPayloadBase {
  zen: string;
  hook_id: number;
  hook?: { type: string; id: number; events: string[] };
}

export interface WebhookEventMap {
  ping: PingPayload;
  push: PushPayload;
  issues: IssuesPayload;
  pull_request: PullRequestPayload;
  installation: InstallationPayload;
  installation_repositories: InstallationRepositoriesPayload;
  release: ReleasePayload;
  workflow_run: WorkflowRunPayload;
  check_run: CheckRunPayload;
}

export type WebhookEventName = keyof WebhookEventMap;
export type WebhookEvent = { [K in WebhookEventName]: { name: K; payload: WebhookEventMap[K] } }[WebhookEventName];
export type AnyWebhookPayload = WebhookEventMap[WebhookEventName] | (WebhookPayloadBase & { [key: string]: unknown });

// ---------------------------------------------------------------- signatures

export class WebhookVerificationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WebhookVerificationError";
  }
}

/** Computes `sha256=<hex>` for a payload. */
export function signPayload(secret: string, payload: string | Uint8Array): string {
  return `sha256=${createHmac("sha256", secret).update(payload).digest("hex")}`;
}

/** Timing-safe verification of `x-hub-signature-256` (sha1 legacy accepted). */
export function verifySignature(options: { secret: string; payload: string | Uint8Array; signature: string | null | undefined }): boolean {
  if (!options.signature) return false;
  const [algorithm, digest] = options.signature.split("=");
  if (!digest || (algorithm !== "sha256" && algorithm !== "sha1")) return false;
  const expected = createHmac(algorithm, options.secret).update(options.payload).digest();
  let received: Buffer;
  try {
    received = Buffer.from(digest, "hex");
  } catch {
    return false;
  }
  if (received.length !== expected.length) return false;
  return timingSafeEqual(received, expected);
}

// ------------------------------------------------------------------ dispatch

export type WebhookHandler<T = AnyWebhookPayload> = (event: { name: string; payload: T; id: string | undefined }) => void | Promise<void>;

export interface WebhooksOptions {
  secret?: string;
  /** Called when a handler throws; defaults to collecting into `errors`. */
  onError?: (error: unknown, event: { name: string; payload: AnyWebhookPayload }) => void;
}

export interface DeliveryResult {
  name: string;
  id: string | undefined;
  action: string | undefined;
  handled: number;
  errors: unknown[];
}

export class Webhooks {
  private readonly handlers: Array<{ event: string; handler: WebhookHandler }> = [];
  readonly errors: Array<{ error: unknown; event: string }> = [];

  constructor(private readonly options: WebhooksOptions = {}) {}

  /** Registers `event`, `event.action`, `event.*` or `*` handlers. */
  on(event: string, handler: WebhookHandler): this {
    if (!event) throw new TypeError("event name is required");
    this.handlers.push({ event, handler });
    return this;
  }

  onError(handler: WebhookHandler): this {
    return this.on("error", handler);
  }

  /** Verifies (when a secret is configured) and dispatches a raw delivery. */
  async receive(delivery: { payload: string | Uint8Array; signature?: string | null; id?: string; event?: string }): Promise<DeliveryResult> {
    if (this.options.secret) {
      if (!verifySignature({ secret: this.options.secret, payload: delivery.payload, signature: delivery.signature })) {
        throw new WebhookVerificationError("signature verification failed");
      }
    }

    let payload: AnyWebhookPayload;
    try {
      payload = JSON.parse(typeof delivery.payload === "string" ? delivery.payload : new TextDecoder().decode(delivery.payload)) as AnyWebhookPayload;
    } catch (error) {
      throw new WebhookVerificationError(`invalid JSON payload: ${(error as Error).message}`);
    }

    const name = delivery.event ?? detectEventName(payload);
    const action = (payload as WebhookPayloadBase).action;
    const matching = this.handlers.filter((entry) => matches(entry.event, name, action));

    const errors: unknown[] = [];
    for (const entry of matching) {
      try {
        await entry.handler({ name, payload, id: delivery.id });
      } catch (error) {
        errors.push(error);
        this.errors.push({ error, event: name });
        this.options.onError?.(error, { name, payload });
      }
    }

    return { name, id: delivery.id, action, handled: matching.length, errors };
  }

  /** Fetch handler: 401 on bad signature, 400 on bad payload, 202 on success. */
  handler(): (request: Request) => Promise<Response> {
    return async (request: Request) => {
      const raw = new Uint8Array(await request.arrayBuffer());
      try {
        const result = await this.receive({
          payload: raw,
          signature: request.headers.get("x-hub-signature-256") ?? request.headers.get("x-hub-signature"),
          id: request.headers.get("x-github-delivery") ?? undefined,
          event: request.headers.get("x-github-event") ?? undefined,
        });
        return Response.json({ ok: true, event: result.name, handled: result.handled }, { status: 202 });
      } catch (error) {
        const status = error instanceof WebhookVerificationError && /signature/.test(error.message) ? 401 : 400;
        return Response.json({ ok: false, error: (error as Error).message }, { status });
      }
    };
  }
}

export function createWebhooks(options: WebhooksOptions = {}): Webhooks {
  return new Webhooks(options);
}

/** Best-effort event detection when `x-github-event` is unavailable. */
export function detectEventName(payload: AnyWebhookPayload): string {
  const record = payload as Record<string, unknown>;
  if (typeof record.zen === "string") return "ping";
  if (typeof record.ref === "string" && Array.isArray(record.commits)) return "push";
  if (record.issue) return "issues";
  if (record.pull_request) return "pull_request";
  if (record.release) return "release";
  if (record.workflow_run) return "workflow_run";
  if (record.check_run) return "check_run";
  if (record.installation && record.repositories_added) return "installation_repositories";
  if (record.installation) return "installation";
  return "unknown";
}

function matches(registered: string, name: string, action: string | undefined): boolean {
  if (registered === "*" || registered === name) return true;
  const [event, actionPattern] = registered.split(".");
  if (!actionPattern || event !== name || action === undefined) return false;
  if (actionPattern === "*") return true;
  return actionPattern.split(",").map((value) => value.trim()).includes(action);
}
