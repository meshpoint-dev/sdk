# Changelog

## 1.33.0

`send(to, text, { wake: true })` asks for the recipient's idle session to be woken for the message; `Message.wake` carries the flag to the taker (2026-12-23).

## 1.32.0

Change notices. `TurnInput.symbols` names the identifiers a turn declared in the files it edited and `TurnInput.commit` the commit it landed; the platform keeps a one-day change log per file from them. `ContextResponse.changes` lists the completed changes to the file by other sessions (`Change`: agent, user, branch, symbols, when, the commit and the branch's status title), beside the sessions still on it under `presence` (2026-12-22).

## 1.31.0

Session handoff. `handoffCreate(input)` announces a bundle (recipient `@alice`, `alice/m5` or `@me/m5`, the harness, the session, a `HandoffSummary`, the size and the bundle key); `handoffUpload(id, bytes)` sends the ciphertext; `handoff(id)`, `handoffs({project, state, all})` read; the recipient's `handoffTake(id, {session, machine})` gets the key once (`HandoffTake`, with the claims moved) and `handoffBundle(id)` names the download; the sender's `handoffKeep(id)` withdraws an untaken offer and `handoffContinue(id)` records a local fork. `now()` reads the fleet (`Fleet`: every member's live sessions with machine, harness, state and Rex pane, their machines, waiting offers, held claims). `inbox` and `inboxSocket` take `TakerOptions` (`machine`, `harness`, `state`, `pane` beside `session` and `agent`); `Message.handoff` and `Message.target_machine` mark an offer. `HANDOFF_MAX_BYTES` is 50 MiB (2026-12-22).

## 1.30.0

Team inbox. `send(to, text, {agent})` posts a message to a teammate's running agent by handle (`SendResult`: the message id, the recipient, their live sessions on the project); `inbox({session})` fetches the messages this session may take now and marks them delivered (`InboxFetch`: up to three in full, the rest counted); `inboxSocket({session})` gives the URL and headers for the inbox WebSocket a long-lived tap holds; `ackMessages(ids)` marks messages read; `listMessages({project, direction, all})` lists the caller's messages or, for an admin, every member's. `Message` carries sender and recipient handles, the sender's agent, whether the agent itself sent it, the project and branch, and the receipts (`delivered_at`, `delivered_to`, `read_at`, `todo_id`). `MESSAGE_TEXT_MAX` is 2000 (2026-12-22).

## 1.29.0

Item sources: `ItemSource` (`agent`, `human`, `test`, `peer`) and `ITEM_SOURCES`; `Item.source` and `Item.evidence` on recall, context and list answers; `ItemInput.source` and `ItemInput.evidence` on writes, where a `test` item needs its evidence.

## 1.28.0

Claims. `claim(itemId, {session, paths})` holds a live todo or status for this session and throws `ClaimRefused` (code `held` with the holder's claim, `kind`, `session_cap`, `project_cap`, `not_found`) when the platform refuses; `release(itemId)` ends one. `live()` returns presence and the project's live claims in one read, and `sessionStart()` adds a `claims` promise beside `presence`. `ContextResponse.claim` is a teammate's claim covering the file (`ClaimNotice`: the claim, `lapses_at`, `block`), `ContextResponse.auto_claim` the project's auto-claim setting; `Item.claim_note` says how the item's last claim ended (2026-12-21).

## 1.27.0

`Presence.state` (`working`, `idle` or `blocked`) and `Presence.since`: what a teammate's agent is doing now and since when, as its harness reported. `setPresence(paths, state?)` takes the state; `setState(state)` sends it alone and keeps the files (2026-12-21).

## 1.26.0

`Item.state_note`: why the platform holds an item stale or suspect, as recall and the items list already sent it. New reason: `reverted by owner/repo#13`, set by the GitHub App when a merged pull request reverts the change the item was written on (2026-12-21).

## 1.25.0

`MeshpointClient.listItems({ all, retracted, limit })` reads `GET /v1/items`: the branch's stored items, or with `all` every branch's, each item carrying its branch. The CLI uses it to resolve an id prefix the agent saw on another branch before retracting (2026-12-21).

## 1.24.0

`isCorrection` tightened against a labeled sample of 57 flagged prompts from six weeks of real sessions (44 corrections, 13 tasks or questions; precision 77%). A prompt that opens as a task ("we need to", "lets", "can you", "please", "quick fix") is not a correction unless an opener matches; "still" inside a question ("is it still needed?") does not count; "should have" is dropped; "accidentally" needs "you" in the same clause; "stop" counts alone or aimed at the agent's action, not "stop the container". Same sample after: 44 corrections kept, 4 false positives, precision 92%.

## 1.23.0

Personal memory: `ME_PROJECT` (`_me`) and `ME_BRANCH` (`me`), the reserved project whose items are one member's own and reach their recall in every project. `Item.scope` gains `"me"`.

## 1.22.0

`HookStats.items`: per-item counts sent with the hook counts, by item id. The CLI reports how often each item was shown at an edit (`notice`) and how often each check fired (`check`), so the platform can price an item and propose the retirement of a check that never fires.

## 1.21.0

`Item.applies` and `ItemInput.applies`: a glob of the files an item holds for. The edit hook shows such an item before a write to a matching file, with nothing to pattern-match; a rule is read at the point of action instead of only at session start.

## 1.20.0

`confirm(id, pin?)`: a confirmation may carry `{commit_sha, anchors}`, the item's pins as of the confirming checkout; the platform stores them in place of the old ones, so an item whose quoted line changed is judged from the new line once someone confirms it still holds.

## 1.19.0

Anchors. `Anchor` (`{path, text?, lines?}`) and `Item.anchors`: quotes from the item's referenced files that pin it to the code it describes; `ItemInput.anchors` on writes; `ANCHORS_PER_REF_MAX` and `ANCHOR_TEXT_MAX`. `Sighting.note` carries why a checkout found an item stale or suspect, and `verify()` takes the session id so the platform can count the sessions that saw an item stale.

## 1.18.0

Upstream memory. `UPSTREAM_PROJECT` (`_upstream`) and `PACKAGES_MAX`; `recall()` and `sessionStart()` take `packages` (`name@version` per direct dependency) and the response carries matching upstream items with `scope: "upstream"`, `range` and `package`. `ItemInput.range` for writes to `_upstream`.

## 1.17.0

`Item.pending`: on `GET /v1/context`, a write held for review that names the file comes back as an item with the proposal id in `pending`, so the edit notice can say the file has knowledge waiting for an admin or owner.

## 1.16.0

`PutResult.held_ids`: the ids of the items a write held for review, so a receipt can tell them from the ones written.

## 1.15.2

Exports `PutResult`. 1.15.0 and 1.15.1 carried the type on `putItems` without the export.

## 1.15.0

`PutResult`: `putItems` answers `superseded_ids`, and, when a member's items are held for review, `held`, `proposal`, `url` and `reason`.

## 1.14.0

`Item.scope` (`"org"` on recall for items of the organization scope) and the constants `ORG_PROJECT` (`_org`) and `ORG_BRANCH` (`org`): the reserved project whose items reach every project's recall.

## 1.13.0

`isCorrection` and `CORRECTION_PROMPT_CHARS`: the correction detector of the checkpoint nudge, moved here from the CLI so the platform marks the same prompts on session timelines and in correction proposals.

## 1.12.0

`globToRegExp` and `matchesGlob`: the glob rules of convention checks, moved here from the CLI so the platform evaluates checks the same way.

## 1.11.0

`Check.block`: an optional flag an admin or owner sets so the edit hook denies a matching edit instead of warning. The platform refuses it from a member.

## 1.9.0

`HookStats.units`: an optional magnitude summed per event next to the run count (tokens injected for `inject`, items shown for `notice`), for the platform's memory usage report.

## 1.8.0

`Check` type; `ItemInput.check` and `Item.check`: an optional `{glob, pattern}` rule the edit hook evaluates against the text about to be written to a matching file.

## 1.7.0

`MeshpointClient.hooks(stats)`: hook health counts (`HookStats`: harness, event, fired, failed, ms) attached to the next capture, kept for the next attempt when that capture fails.

## 1.6.0

`Item.from_project`: set on items in an edit-time context answer when the item belongs to another project of the organization, which happens when one of its refs reads `<project>:<path>`.

## 1.5.0

`ClientOptions.agent`: the harness that produced the turns, sent with every capture when it differs from the token's agent. Imported transcripts keep their producing harness on the platform instead of the uploader's name.

## 1.4.0

Distillation prompts and parsers shared with the CLI and the platform: `DISTILL_SYSTEM`, `DISTILL_RULES`, `renderTranscript()`, `sessionPrompt()`, `consolidatePrompt()`, `parseProposed()`, `parseProposedWith()`, `parseMerged()`, `jsonBlock()`, with the `ProposedItem`, `MergedItem`, `TranscriptLine`, `SessionMeta` and `LiveItem` types. Pure functions over text; `meshpoint import sessions` and the console's Distill action send the same prompt.

## 1.3.0

`ClientOptions.session`: the harness session id, sent with every capture so the platform groups turns into sessions exactly.

## 1.2.0

Items carry `key`, `superseded_by` and `confirmed_at`; `ItemInput` takes `key` and `supersedes`; `state` gains `superseded`. `putItems()` answers `{count, superseded}`. `isExpired()`, `lastSeenAt()`, `DECAY_KINDS`, `DECAY_MS` exported: status and todo items unconfirmed for 30 days leave recall.

## 1.1.0

Items carry `refs`, `paths`, `commit_sha` and a verification `state`. New client methods: `verify(sightings)`, `confirm(id)`, `restore(id)`, `context(path)`, and `presence({ all: true })`. New types `ItemState`, `Sighting`, `SightingResult`, `ContextResponse`.

## 1.0.0

First stable release. Client for the Meshpoint platform: captures, recall, items, presence, device-code login, client-side secret redaction. Same API surface as 1.0.0-rc.3.
