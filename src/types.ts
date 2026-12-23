// Wire types for the platform's /v1 API. Kept in step with meshpoint-dev/platform src/types.ts.

export type Kind = "fact" | "decision" | "gotcha" | "convention" | "status" | "todo";

// Where an item's knowledge came from, declared at the write. `agent`: the writing agent's own
// observation (default). `human`: a person wrote it. `test`: the agent ran something; `evidence`
// carries the command and what it showed. `peer`: relayed from what a teammate said, unverified.
export type ItemSource = "agent" | "human" | "test" | "peer";
export const ITEM_SOURCES: readonly ItemSource[] = ["agent", "human", "test", "peer"];

export const KINDS: readonly Kind[] = ["fact", "decision", "gotcha", "convention", "status", "todo"];

// Verification state: `ok` is unverified or verified, `suspect` means the code the item quotes moved
// or its line changed after the item was written, `stale` means the quoted text or a referenced path
// is gone, `dropped` means enough users saw it stale that recall skips it (it stays in storage and in
// the console).
export type ItemState = "ok" | "suspect" | "stale" | "dropped" | "superseded";

// Session-level kinds leave recall once nobody has confirmed them for this long. Derived, not stored.
export const DECAY_KINDS: readonly Kind[] = ["status", "todo"];

// The organization scope: a reserved project and branch whose items reach every project's recall.
// Admins and owners write it; it is never registered as a project or counted against a plan.
export const ORG_PROJECT = "_org";
export const ORG_BRANCH = "org";

// Upstream memory: a reserved project whose branches are npm package names. An item there carries a
// semver range and reaches the recall of every project whose lockfile resolves the package to a
// version in the range. Admins and owners write it; it is no project and counts against no plan.
export const UPSTREAM_PROJECT = "_upstream";

// Personal memory: a reserved project whose items are one member's own, about how they work. They
// reach that member's recall in every project and harness and nobody else's. Every member writes
// their own; it is no project and counts against no plan. The branch is always `me`.
export const ME_PROJECT = "_me";
export const ME_BRANCH = "me";
// Most dependencies one recall may name.
export const PACKAGES_MAX = 300;
export const DECAY_MS = 30 * 86_400_000;

export function lastSeenAt(item: Pick<Item, "created_at" | "verified_at" | "confirmed_at">): number {
  return Math.max(item.created_at, item.verified_at, item.confirmed_at);
}

export function isExpired(item: Pick<Item, "kind" | "created_at" | "verified_at" | "confirmed_at">, now: number): boolean {
  return DECAY_KINDS.includes(item.kind) && now - lastSeenAt(item) > DECAY_MS;
}

// A short quote from a referenced file that pins the item to the code it describes. The CLI marks the
// item stale when the text is gone from the file and `?` when the line holding it changed after the
// item was written. An anchor with `lines` and no `text` pins a line range instead (`path:L10-L20`).
export interface Anchor {
  path: string;
  text?: string;
  // 1-based, inclusive.
  lines?: [number, number];
}

export const ANCHORS_PER_REF_MAX = 3;
export const ANCHOR_TEXT_MAX = 200;

export interface Item {
  id: string;
  branch: string;
  kind: Kind;
  title: string;
  body: string;
  created_at: number;
  confirmations: number;
  retracted: number;
  provenance: string;
  // Repo-relative paths named in the item and present when it was written.
  refs: string[];
  // Quotes from those files that pin the item; absent on items written before anchors existed.
  anchors?: Anchor[];
  // Set on edit-time context only: the project the item belongs to when it is not the one asked.
  from_project?: string;
  // Set on recall: the item belongs to the organization scope and applies in every project, to
  // upstream memory and applies because the project depends on the package it names, or to the
  // caller's personal memory and applies wherever they work.
  scope?: "org" | "upstream" | "me";
  // Upstream items only: the semver range of the package the item holds for. Empty: every version.
  range?: string;
  // Set on recall for upstream items: the dependency that matched, as `name@version`.
  package?: string;
  // Set on edit-time context only: the item waits in this import proposal for an admin or owner.
  pending?: string;
  // Repo-relative paths edited on the branch around the time the item was written.
  paths: string[];
  // HEAD when the item was written; empty when unknown.
  commit_sha: string;
  state: ItemState;
  // Why the item is stale or suspect, as the platform last recorded it: the sighting's reason from
  // a checkout, or `reverted by owner/repo#13` when the change it was written on was reverted.
  // Absent when the state is ok.
  state_note?: string;
  // How the last claim on this item ended, for whoever picks it up next: holder, harness, held
  // from and to, how it ended, last files. Set when a claim lapses or is released; cleared by a new claim.
  claim_note?: string;
  // Declared at the write; platforms before sources leave it out, which reads as `agent`.
  source?: ItemSource;
  // What the item rests on: a test item's command and result, a distilled item's transcript quote.
  evidence?: string;
  verified_at: number;
  stale_count: number;
  // Optional slot per branch and kind; a new item with the same key supersedes the old one.
  key: string;
  // Id of the item that replaced this one, when state is superseded.
  superseded_by: string;
  // Last explicit confirmation; verified sightings update verified_at.
  confirmed_at: number;
  check?: Check;
  // A glob of the files the item holds for. The edit hook shows the item before a write to a
  // matching file, with no pattern to match: the rule is read at the point of action.
  applies?: string;
}

// The answer to a write. `superseded_ids` names the items the new ones replaced. When the project
// reviews members' writes, or an item carries a check, a member's items are held: `held` counts
// them, `proposal` and `url` point at the pending proposal, `reason` says why.
export interface PutResult {
  count: number;
  superseded: number;
  superseded_ids?: string[];
  held?: number;
  held_ids?: string[];
  proposal?: string;
  url?: string;
  reason?: string;
}

export interface ItemInput {
  id: string;
  kind: Kind;
  title: string;
  body: string;
  created_at?: number;
  confirmations?: number;
  provenance?: string;
  // Where the knowledge came from; absent means the agent's own observation. A `test` item
  // needs `evidence`, the command run and what it showed, or the platform refuses the write.
  source?: ItemSource;
  evidence?: string;
  refs?: string[];
  anchors?: Anchor[];
  paths?: string[];
  commit_sha?: string;
  key?: string;
  // Full ids of items this one replaces; the platform marks them superseded.
  supersedes?: string[];
  check?: Check;
  // Glob of the files the item applies to; the edit hook shows it before a write to one of them.
  applies?: string;
  // Upstream items only (project `_upstream`): the semver range the item holds for. Empty: every version.
  range?: string;
}

// A rule the edit hook evaluates: a change to a file matching `glob` whose new text matches
// `pattern` (a regular expression, as the platform compiles it) gets a warning naming the item.
export interface Check {
  glob: string;
  pattern: string;
  // Set by an admin or owner: the edit hook denies the edit instead of warning.
  block?: boolean;
}

export type SightingResult = "verified" | "suspect" | "stale";

// One checkout's verdict on one item: anchors present on unchanged lines (verified), a line that
// holds an anchor changed since the item or its file moved (suspect), or an anchor or a ref gone
// (stale). `note` says which, for the console.
export interface Sighting {
  id: string;
  result: SightingResult;
  note?: string;
}

// Edit-time context for one file: items on the branch that name it, and others on it right now.
export interface ContextResponse {
  items: Item[];
  presence: Presence[];
  // A teammate's live claim covering the file, with whether the project denies the edit. Absent
  // from platforms older than claims.
  claim?: ClaimNotice | null;
  // The project lets the first edit of a session hold the branch's status item.
  auto_claim?: boolean;
  // Completed changes to the file by other sessions in the last day, newest first; sessions still
  // on the file appear under `presence` instead. Absent from platforms older than change notices.
  changes?: Change[];
}

// A todo or status item held by one session: the item text is the intent, the paths its scope
// (the item's refs plus every file the holder's session edits while the claim is live).
export interface Claim {
  item_id: string;
  title: string;
  kind: Kind;
  user: string;
  agent: string;
  session: string;
  branch: string;
  started_at: number;
  renewed_at: number;
  paths: string[];
}

export interface ClaimNotice extends Claim {
  // When the claim lapses without activity from its holder.
  lapses_at: number;
  // The project denies edits inside the claim (Pro, per-project setting).
  block: boolean;
}

export type ClaimError = "held" | "not_found" | "kind" | "session_cap" | "project_cap";

export class ClaimRefused extends Error {
  constructor(
    readonly code: ClaimError,
    readonly claim?: Claim,
    readonly lapses_at?: number,
  ) {
    super(code === "held" && claim ? `held by ${claim.user} (${claim.agent})` : code);
    this.name = "ClaimRefused";
  }
}

export interface Checkpoint {
  body: string;
  created_at: number;
}

// What an agent's session is doing, as its harness last reported: working (a turn is in progress),
// idle (waiting for its user), blocked (waiting on a permission prompt).
export type PresenceState = "working" | "idle" | "blocked";

export interface Presence {
  agent: string;
  user: string;
  branch: string;
  paths: string[];
  updated_at: number;
  state: PresenceState;
  // When the current state began.
  since: number;
}

// A team inbox message: a short text from one member to a teammate's running agent. The platform
// routes it to one of the recipient's live sessions (the message's project and branch first) and
// keeps receipts: delivered when a tap took it, read when the recipient or their agent acknowledged.
export interface Message {
  id: string;
  from: string;
  from_handle: string;
  // The sender's CLI agent name, and whether the agent itself sent it (skill or MCP) rather than the person.
  from_agent: string;
  by_agent: boolean;
  to: string;
  to_handle: string;
  project: string;
  branch: string;
  text: string;
  sent_at: number;
  delivered_at: number | null;
  // The agent of the session that took it.
  delivered_to: string | null;
  read_at: number | null;
  // The personal-memory todo the message became when no session took it within a day.
  todo_id: string | null;
  // A session handoff offer: the handoff id, and the recipient's machine it is for when the sender
  // named one. Absent from platforms older than handoffs.
  handoff?: string | null;
  target_machine?: string | null;
  // The sender asked for an idle session to be woken for it (`meshpoint send --wake`); the relay
  // pushes it in at once instead of holding it for the next hook. Absent from older platforms.
  wake?: boolean;
}

export const MESSAGE_TEXT_MAX = 2000;

// Session handoff: one member's live agent session moved to a teammate or another machine. The CLI
// packs the harness transcript, the commits not on origin and the tracked diff into one bundle,
// encrypts it with a key only the platform holds sealed, and uploads the ciphertext; the recipient
// takes the offer, gets the key once, downloads and lands the session.
export type HandoffState = "pending" | "offered" | "taken" | "kept" | "expired";

export interface HandoffSummary {
  // The sender's one-line description of where the work stands.
  title: string;
  commits: number;
  files: number;
  untracked: number;
  head: string;
  base: string;
  transcript: boolean;
}

export interface Handoff {
  id: string;
  from: string;
  from_handle: string;
  from_agent: string;
  from_session: string;
  from_machine: string;
  to: string;
  to_handle: string;
  // Empty unless the sender aimed the offer at one of the recipient's machines.
  to_machine: string;
  project: string;
  branch: string;
  harness: string;
  summary: HandoffSummary;
  size: number;
  state: HandoffState;
  created_at: number;
  offered_at: number | null;
  taken_at: number | null;
  taken_agent: string | null;
  taken_session: string | null;
  taken_machine: string | null;
  // Set when the sender forked the session locally and went on.
  continued_at: number | null;
  downloaded_at: number | null;
  message_id: string | null;
}

export const HANDOFF_MAX_BYTES = 50 * 1024 * 1024;

export interface HandoffCreate {
  // `@alice`, `alice/m5`, `@me/m5`.
  to: string;
  harness: string;
  session: string;
  machine?: string;
  summary: HandoffSummary;
  size: number;
  // The bundle's AES-256-GCM key, 32 bytes base64url; the platform keeps it sealed.
  key: string;
}

export interface HandoffTake {
  handoff: Handoff;
  key: string;
  // Path of the bundle download, relative to the base URL.
  bundle: string;
  claims_moved: number;
}

// One member's live session as the fleet view shows it.
export interface FleetSession {
  session: string;
  agent: string;
  project: string;
  branch: string;
  at: number;
  machine?: string;
  harness?: string;
  state?: string;
  pane?: string;
}

export interface FleetMember {
  user: string;
  handle: string;
  name: string | null;
  sessions: FleetSession[];
  machines: Array<{ label: string; agent: string; last_seen: number }>;
}

export interface Fleet {
  now: number;
  members: FleetMember[];
  offers: Handoff[];
  claims: Array<Claim & { project: string }>;
}

export interface InboxFetch {
  messages: Message[];
  // Messages this session may take that did not fit in this answer.
  more: number;
}

export interface SendResult {
  id: string;
  to: { user: string; handle: string };
  // The recipient's live sessions on the project right now, and the state of the first.
  live: { sessions: number; state: PresenceState | null };
}

// The organization's team principles block (the console's Team AGENTS.md), as last generated.
export interface Principles {
  markdown: string;
  generated_at: number;
}

export interface RecallResponse {
  project: string;
  branch: string;
  checkpoint: Checkpoint | null;
  items: Item[];
  generated_at: number;
  source: "kv" | "do";
  // Rides along on every recall of every project in the organization; null before the first generation.
  // Absent from platforms older than this field.
  principles?: Principles | null;
}

export interface TurnInput {
  body: string;
  paths?: string[];
  at?: number;
  // Identifiers the turn declared or redeclared in the files it edited (functions, classes, types,
  // constants), read from the edit tool's input. The change notice names them.
  symbols?: string[];
  // Set when the turn ran a commit: HEAD afterwards, so the change notice can say what landed.
  commit?: TurnCommit;
}

export interface TurnCommit {
  sha: string;
  subject: string;
}

// A completed change to one file by another session within the last day: who, on which branch,
// which symbols, when, what the branch's status item says and the commit it landed in, when one
// did. Shown at the edit so an agent reads the new shape instead of the one it remembers.
export interface Change {
  agent: string;
  user: string;
  branch: string;
  path: string;
  symbols: string[];
  at: number;
  commit?: TurnCommit;
  // The title of the live status item on the change's branch, when there is one.
  status?: string;
}

// Counts of one hook event since the previous report: how often it ran, how often the platform
// was not reached in time (the hook then failed open), and the time spent in all runs.
export interface HookStats {
  harness: string;
  event: string;
  fired: number;
  failed: number;
  ms: number;
  // A magnitude summed per event alongside the run count: tokens injected for `inject`, items
  // shown for `notice`. Absent or 0 for events that only count runs.
  units?: number;
  // Per-item counts for this event: how often each item was shown at an edit (`notice`) or how
  // often its check fired (`check`), by item id. Absent for events that do not concern one item.
  items?: Record<string, number>;
}

export interface Stats {
  items: number;
  checkpoints: number;
  turn_batches: number;
  buffered: number;
  presence: number;
  bytes: number;
}

export interface ForkResult {
  project: string;
  items: number;
  turn_batches: number;
  ms: number;
}
