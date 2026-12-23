import { ClaimRefused, PACKAGES_MAX, type Anchor, type Claim, type ClaimError, type ContextResponse, type Fleet, type ForkResult, type Handoff, type HandoffCreate, type HandoffState, type HandoffTake, type HookStats, type InboxFetch, type Item, type ItemInput, type Message, type Presence, type PresenceState, type PutResult, type RecallResponse, type SendResult, type Sighting, type Stats, type TurnInput } from "./types.js";
import { redact } from "./redact.js";

export interface ClientOptions {
  baseUrl: string;
  token: string;
  project: string;
  branch: string;
  // The harness session these turns belong to; sent with every capture so the console can show runs.
  session?: string;
  // The harness that produced the turns when it is not the token's own agent, as when a transcript
  // is imported; the platform then attributes the session to it and shows the uploader as present.
  agent?: string;
  // Buffered turns are sent this often and on close(). Default 60s, matching the platform's own flush.
  flushIntervalMs?: number;
  // A buffer this long is sent at once instead of waiting for the interval.
  flushMaxTurns?: number;
  fetch?: typeof fetch;
  // Background failures (flush, presence prefetch) are reported here instead of thrown.
  onError?: (err: Error) => void;
}

// What a tap says about the session on its inbox calls.
export interface TakerOptions {
  session?: string;
  agent?: string;
  machine?: string;
  harness?: string;
  state?: string;
  pane?: string;
}

export class MeshpointError extends Error {
  constructor(
    readonly status: number,
    message: string,
    // The parsed JSON body of the refusal, when there was one.
    readonly body?: unknown,
  ) {
    super(message);
    this.name = "MeshpointError";
  }
}

const DEFAULT_FLUSH_INTERVAL_MS = 60_000;
const DEFAULT_FLUSH_MAX_TURNS = 200;
const BUFFER_HARD_CAP_MULTIPLIER = 10;

export class MeshpointClient {
  private readonly baseUrl: string;
  private readonly token: string;
  readonly project: string;
  readonly branch: string;
  private readonly session: string | undefined;
  private readonly agent: string | undefined;
  private readonly flushIntervalMs: number;
  private readonly flushMaxTurns: number;
  private readonly fetchImpl: typeof fetch;
  private readonly onError: (err: Error) => void;

  private buffer: TurnInput[] = [];
  private pendingCheckpoint: string | undefined;
  private pendingHooks: HookStats[] | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private inflight: Promise<void> | undefined;
  private closed = false;

  constructor(opts: ClientOptions) {
    this.baseUrl = opts.baseUrl.replace(/\/+$/, "");
    this.token = opts.token;
    this.project = opts.project;
    this.branch = opts.branch;
    this.session = opts.session;
    this.agent = opts.agent;
    this.flushIntervalMs = opts.flushIntervalMs ?? DEFAULT_FLUSH_INTERVAL_MS;
    this.flushMaxTurns = opts.flushMaxTurns ?? DEFAULT_FLUSH_MAX_TURNS;
    this.fetchImpl = opts.fetch ?? globalThis.fetch;
    this.onError = opts.onError ?? (() => undefined);
  }

  // Items for the session-start inject. Served from the edge unless `fresh` is set. `packages` names
  // the checkout's direct dependencies as `name@version`; upstream items matching them ride along.
  recall(opts: { budget?: number; fresh?: boolean; packages?: string[] } = {}): Promise<RecallResponse> {
    const q = new URLSearchParams({ project: this.project, branch: this.branch });
    if (opts.budget !== undefined) q.set("budget", String(opts.budget));
    if (opts.fresh) q.set("fresh", "1");
    if (opts.packages && opts.packages.length > 0) q.set("packages", opts.packages.slice(0, PACKAGES_MAX).join(","));
    return this.request<RecallResponse>("GET", `/v1/recall?${q}`);
  }

  // The branch's items as stored (no budget, no org or personal items), or every branch's with
  // `all`, each item carrying its branch: how a client resolves an id it saw on another branch.
  listItems(opts: { all?: boolean; retracted?: boolean; limit?: number } = {}): Promise<{ items: Item[] }> {
    const q = new URLSearchParams({ project: this.project });
    if (opts.all) q.set("all", "1");
    else q.set("branch", this.branch);
    if (opts.retracted) q.set("retracted", "1");
    if (opts.limit !== undefined) q.set("limit", String(opts.limit));
    return this.request<{ items: Item[] }>("GET", `/v1/items?${q}`);
  }

  // Live agents on this branch, or on every branch of the project with `all`.
  async presence(opts: { all?: boolean } = {}): Promise<Presence[]> {
    return (await this.live(opts)).presence;
  }

  // Presence and the project's live claims (every branch) in one origin read.
  async live(opts: { all?: boolean } = {}): Promise<{ presence: Presence[]; claims: Claim[] }> {
    const q = new URLSearchParams({ project: this.project });
    if (opts.all) q.set("all", "1");
    else q.set("branch", this.branch);
    const out = await this.request<{ presence: Presence[]; claims?: Claim[] }>("GET", `/v1/presence?${q}`);
    return { presence: out.presence, claims: out.claims ?? [] };
  }

  // Holds a live todo or status for this session. Throws ClaimRefused with the holder when someone
  // else has it, or with the cap or kind that refused it.
  async claim(itemId: string, opts: { session?: string; paths?: string[] } = {}): Promise<{ claim: Claim; lapses_at: number }> {
    const body = { project: this.project, branch: this.branch, item: itemId, ...(opts.session ? { session: opts.session } : {}), ...(opts.paths ? { paths: opts.paths } : {}) };
    try {
      return await this.request<{ claim: Claim; lapses_at: number }>("POST", "/v1/claims", body);
    } catch (err) {
      if (err instanceof MeshpointError && (err.status === 409 || err.status === 404) && err.body && typeof err.body === "object") {
        const b = err.body as { error?: ClaimError; claim?: Claim; lapses_at?: number };
        throw new ClaimRefused(err.status === 404 ? "not_found" : (b.error ?? "held"), b.claim, b.lapses_at);
      }
      throw err;
    }
  }

  release(itemId: string): Promise<{ released: boolean }> {
    return this.request<{ released: boolean }>("POST", "/v1/claims/release", { project: this.project, item: itemId });
  }

  // What to know before editing one repo-relative file: items naming it and others on it now.
  // A message to a teammate's running agent, by handle (with or without the @). Credentials are
  // masked before it leaves. `agent` marks a message the agent itself sends; the platform caps those.
  // `wake` asks for the recipient's idle session to be woken for it instead of waiting for its next hook.
  send(to: string, text: string, opts: { agent?: boolean; wake?: boolean } = {}): Promise<SendResult> {
    return this.request<SendResult>("POST", "/v1/messages", { to, text: redact(text), project: this.project, branch: this.branch, ...(opts.agent ? { agent: true } : {}), ...(opts.wake ? { wake: true } : {}) });
  }

  // The messages this session may take now; the platform marks them delivered to it.
  inbox(opts: TakerOptions = {}): Promise<InboxFetch> {
    const session = opts.session ?? this.session;
    if (!session) throw new Error("inbox needs a session id");
    return this.request<InboxFetch>("GET", `/v1/inbox?${this.takerQuery(session, opts)}`);
  }

  // The session's project, branch and id, plus what the tap says about itself: the harness, the
  // machine label, the presence state and the Rex pane, for the fleet view and machine-aimed handoffs.
  private takerQuery(session: string, opts: TakerOptions): URLSearchParams {
    const q = new URLSearchParams({ project: this.project, branch: this.branch, session });
    for (const k of ["agent", "machine", "harness", "state", "pane"] as const) if (opts[k]) q.set(k, opts[k]!);
    return q;
  }

  // Where a long-lived tap opens its inbox WebSocket: frames arrive as `{type: "message", message}`
  // and `{type: "ack", ids}` may be sent back. The caller opens the socket with these headers.
  inboxSocket(opts: TakerOptions = {}): { url: string; headers: Record<string, string> } {
    const session = opts.session ?? this.session;
    if (!session) throw new Error("inboxSocket needs a session id");
    return { url: `${this.baseUrl.replace(/^http/, "ws")}/v1/inbox/socket?${this.takerQuery(session, opts)}`, headers: { authorization: `Bearer ${this.token}` } };
  }

  // Session handoff. `handoffCreate` announces the bundle and answers where to upload it;
  // `handoffUpload` sends the ciphertext; the recipient's `handoffTake` gets the key once and
  // `handoffBundle` names the download (a raw body, fetched by the caller with these headers).
  handoffCreate(input: HandoffCreate): Promise<{ id: string; upload: string; to: { user: string; handle: string; machine: string } }> {
    return this.request("POST", "/v1/handoffs", { ...input, project: this.project, branch: this.branch });
  }

  async handoffUpload(id: string, bytes: Uint8Array): Promise<{ handoff: Handoff }> {
    const res = await this.fetchImpl(`${this.baseUrl}/v1/handoffs/${id}/bundle`, {
      method: "PUT",
      headers: { authorization: `Bearer ${this.token}`, "content-type": "application/octet-stream", "content-length": String(bytes.length) },
      body: bytes as unknown as BodyInit,
    });
    const text = await res.text();
    let parsed: { handoff: Handoff; error?: string } | undefined;
    try {
      parsed = text ? (JSON.parse(text) as { handoff: Handoff; error?: string }) : undefined;
    } catch {
      parsed = undefined;
    }
    if (res.status !== 200 || !parsed) throw new MeshpointError(res.status, `PUT /v1/handoffs/${id}/bundle -> ${res.status}: ${parsed?.error ?? text}`, parsed);
    return parsed;
  }

  handoff(id: string): Promise<{ handoff: Handoff }> {
    return this.request("GET", `/v1/handoffs/${id}`);
  }

  handoffTake(id: string, opts: { session?: string; agent?: string; machine?: string } = {}): Promise<HandoffTake> {
    return this.request<HandoffTake>("POST", `/v1/handoffs/${id}/take`, opts);
  }

  handoffBundle(id: string): { url: string; headers: Record<string, string> } {
    return { url: `${this.baseUrl}/v1/handoffs/${id}/bundle`, headers: { authorization: `Bearer ${this.token}` } };
  }

  handoffKeep(id: string): Promise<{ handoff: Handoff }> {
    return this.request("POST", `/v1/handoffs/${id}/keep`, {});
  }

  handoffContinue(id: string): Promise<{ handoff: Handoff }> {
    return this.request("POST", `/v1/handoffs/${id}/continue`, {});
  }

  // The caller's handoffs either way, newest first; `project: null` for every project, `all` for an
  // admin's view of every member's.
  handoffs(opts: { project?: string | null; state?: HandoffState; all?: boolean } = {}): Promise<{ handoffs: Handoff[] }> {
    const q = new URLSearchParams();
    if (opts.project !== null) q.set("project", opts.project ?? this.project);
    if (opts.state) q.set("state", opts.state);
    if (opts.all) q.set("all", "1");
    return this.request("GET", `/v1/handoffs?${q}`);
  }

  // The fleet: every member's live sessions, machines, waiting offers and held claims.
  now(): Promise<Fleet> {
    return this.request<Fleet>("GET", "/v1/now");
  }

  ackMessages(ids: string[]): Promise<{ read: number }> {
    return this.request<{ read: number }>("POST", "/v1/inbox/ack", { ids });
  }

  // The caller's messages, newest first; with `all`, an admin or owner reads every member's received
  // messages on the project.
  listMessages(opts: { project?: string | null; direction?: "in" | "out"; all?: boolean } = {}): Promise<{ messages: Message[] }> {
    const q = new URLSearchParams();
    if (opts.project !== null) q.set("project", opts.project ?? this.project);
    if (opts.direction) q.set("direction", opts.direction);
    if (opts.all) q.set("all", "1");
    return this.request<{ messages: Message[] }>("GET", `/v1/messages?${q}`);
  }

  context(filePath: string): Promise<ContextResponse> {
    const q = new URLSearchParams({ project: this.project, branch: this.branch, path: filePath });
    return this.request<ContextResponse>("GET", `/v1/context?${q}`);
  }

  // Recall is awaited; presence comes from the origin and is fetched in the background so a far
  // origin never delays the inject. The presence promise never rejects: failures go to onError.
  async sessionStart(opts: { budget?: number; packages?: string[] } = {}): Promise<{ recall: RecallResponse; presence: Promise<Presence[]>; claims: Promise<Claim[]> }> {
    const live = this.live().catch((err: unknown) => {
      this.onError(toError(err));
      return { presence: [] as Presence[], claims: [] as Claim[] };
    });
    const recall = await this.recall(opts);
    return { recall, presence: live.then((l) => l.presence), claims: live.then((l) => l.claims) };
  }

  // Buffers a turn; nothing is sent until the interval, the size cap, flush() or close().
  // Credentials are masked here, before the turn is buffered; see redact.ts.
  capture(turn: TurnInput): void {
    if (this.closed) throw new Error("client is closed");
    this.buffer.push({ ...turn, body: redact(turn.body) });
    if (this.buffer.length >= this.flushMaxTurns) {
      void this.flush();
      return;
    }
    this.armTimer();
  }

  // Attached to the next flush; a later call before the flush replaces it.
  checkpoint(body: string): void {
    if (this.closed) throw new Error("client is closed");
    this.pendingCheckpoint = redact(body);
    this.armTimer();
  }

  // Hook health counts, attached to the next flush; a later call before the flush replaces them.
  hooks(stats: HookStats[]): void {
    if (this.closed) throw new Error("client is closed");
    this.pendingHooks = stats;
  }

  // Sends buffered turns and any pending checkpoint. Flushes never overlap. On failure the turns
  // go back to the front of the buffer for the next attempt and the error is reported to onError.
  flush(): Promise<void> {
    if (this.inflight) return this.inflight;
    this.inflight = this.sendBuffer().finally(() => {
      this.inflight = undefined;
    });
    return this.inflight;
  }

  setPresence(paths: string[], state?: PresenceState): Promise<void> {
    return this.request<unknown>("POST", "/v1/presence", { project: this.project, branch: this.branch, paths, ...(state ? { state } : {}) }).then(() => undefined);
  }

  // The session's live state without touching its files; the platform keeps the paths it has.
  setState(state: PresenceState): Promise<void> {
    return this.request<unknown>("POST", "/v1/presence", { project: this.project, branch: this.branch, state }).then(() => undefined);
  }

  putItems(items: ItemInput[]): Promise<PutResult> {
    const clean = items.map((i) => ({ ...i, title: redact(i.title), body: redact(i.body) }));
    return this.request<PutResult>("POST", "/v1/items", { project: this.project, branch: this.branch, items: clean });
  }

  retract(id: string): Promise<{ found: boolean }> {
    return this.request<{ found: boolean }>("POST", "/v1/retract", { project: this.project, id }, [202, 404]);
  }

  // Verification results from this checkout; the platform adjusts confirmations and state. The
  // session id lets it count how many sessions saw an item stale.
  verify(sightings: Sighting[], session?: string): Promise<{ applied: number }> {
    return this.request<{ applied: number }>("POST", "/v1/items/verify", { project: this.project, sightings, ...(session ? { session } : {}) });
  }

  // A confirm with a pin says the item holds at this commit: the platform replaces the item's
  // anchors and commit, so later checkouts judge it from here and a changed-line mark clears.
  confirm(id: string, pin?: { commit_sha: string; anchors: Anchor[] }): Promise<{ found: boolean }> {
    return this.request<{ found: boolean }>("POST", "/v1/items/confirm", { project: this.project, id, ...(pin ?? {}) }, [202, 404]);
  }

  // Admin action: clears a stale or dropped state so the item returns to recall.
  restore(id: string): Promise<{ found: boolean }> {
    return this.request<{ found: boolean }>("POST", "/v1/items/restore", { project: this.project, id }, [202, 404]);
  }

  fork(target: string, mode: "items" | "full" = "items"): Promise<ForkResult> {
    return this.request<ForkResult>("POST", "/v1/fork", { project: this.project, target, mode });
  }

  stats(): Promise<Stats> {
    return this.request<Stats>("GET", `/v1/stats?${new URLSearchParams({ project: this.project })}`);
  }

  // Final flush, then no more captures. Safe to call more than once.
  async close(): Promise<void> {
    this.closed = true;
    this.disarmTimer();
    await this.flush();
  }

  private armTimer(): void {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.flush();
    }, this.flushIntervalMs);
    (this.timer as { unref?: () => void }).unref?.();
  }

  private disarmTimer(): void {
    if (!this.timer) return;
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  private async sendBuffer(): Promise<void> {
    this.disarmTimer();
    if (this.buffer.length === 0 && this.pendingCheckpoint === undefined) return;
    const turns = this.buffer;
    const checkpoint = this.pendingCheckpoint;
    const hooks = this.pendingHooks;
    this.buffer = [];
    this.pendingCheckpoint = undefined;
    this.pendingHooks = undefined;
    try {
      await this.request<unknown>("POST", "/v1/capture", {
        project: this.project,
        branch: this.branch,
        turns,
        ...(checkpoint === undefined ? {} : { checkpoint }),
        ...(this.session === undefined ? {} : { session: this.session }),
        ...(this.agent === undefined ? {} : { agent: this.agent }),
        ...(hooks === undefined ? {} : { hooks }),
      });
    } catch (err) {
      this.buffer = [...turns, ...this.buffer];
      if (checkpoint !== undefined && this.pendingCheckpoint === undefined) this.pendingCheckpoint = checkpoint;
      if (hooks !== undefined && this.pendingHooks === undefined) this.pendingHooks = hooks;
      const cap = this.flushMaxTurns * BUFFER_HARD_CAP_MULTIPLIER;
      if (this.buffer.length > cap) {
        const dropped = this.buffer.length - cap;
        this.buffer = this.buffer.slice(dropped);
        this.onError(new Error(`dropped ${dropped} oldest buffered turns after repeated flush failures`));
      }
      this.onError(toError(err));
      if (!this.closed) this.armTimer();
    }
  }

  private async request<T>(method: string, path: string, body?: unknown, okStatuses: number[] = [200, 201, 202]): Promise<T> {
    const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${this.token}`,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await res.text();
    let parsed: unknown = undefined;
    try {
      parsed = text ? JSON.parse(text) : undefined;
    } catch {
      parsed = undefined;
    }
    if (!okStatuses.includes(res.status)) {
      const message = (parsed as { error?: string } | undefined)?.error ?? text ?? res.statusText;
      throw new MeshpointError(res.status, `${method} ${path} -> ${res.status}: ${message}`, parsed);
    }
    return parsed as T;
  }
}

function toError(err: unknown): Error {
  return err instanceof Error ? err : new Error(String(err));
}
