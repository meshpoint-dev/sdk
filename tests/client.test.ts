import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MeshpointClient, MeshpointError } from "../src/client.js";

type Call = { method: string; url: string; body: unknown };

function fakeFetch(handler: (call: Call) => { status: number; body?: unknown } = () => ({ status: 202, body: { accepted: 1 } })) {
  const calls: Call[] = [];
  const fn = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const call: Call = {
      method: init?.method ?? "GET",
      url: String(input),
      body: typeof init?.body === "string" ? JSON.parse(init.body) : init?.body,
    };
    calls.push(call);
    const out = handler(call);
    return new Response(out.body === undefined ? "" : JSON.stringify(out.body), { status: out.status });
  });
  return { fn: fn as unknown as typeof fetch, calls };
}

function client(fetchImpl: typeof fetch, extra: Partial<ConstructorParameters<typeof MeshpointClient>[0]> = {}) {
  return new MeshpointClient({
    baseUrl: "https://api.test/",
    token: "tok",
    project: "github.com--acme--web",
    branch: "master",
    fetch: fetchImpl,
    ...extra,
  });
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("MeshpointClient", () => {
  it("recall builds the query, sends the bearer token, and honours fresh", async () => {
    const { fn, calls } = fakeFetch(() => ({ status: 200, body: { items: [], source: "kv" } }));
    const c = client(fn);
    await c.recall({ budget: 1500 });
    await c.recall({ fresh: true });
    expect(calls[0]?.url).toBe("https://api.test/v1/recall?project=github.com--acme--web&branch=master&budget=1500");
    expect(calls[1]?.url).toContain("fresh=1");
    const init = (fn as unknown as ReturnType<typeof vi.fn>).mock.calls[0]?.[1] as RequestInit;
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer tok");
  });

  it("buffers turns and sends one capture request at the interval", async () => {
    const { fn, calls } = fakeFetch();
    const c = client(fn, { flushIntervalMs: 1000 });
    c.capture({ body: "one", paths: ["a.ts"] });
    c.capture({ body: "two" });
    c.checkpoint("summary");
    expect(calls).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.url).toBe("https://api.test/v1/capture");
    expect(calls[0]?.body).toEqual({
      project: "github.com--acme--web",
      branch: "master",
      turns: [{ body: "one", paths: ["a.ts"] }, { body: "two" }],
      checkpoint: "summary",
    });

    await vi.advanceTimersByTimeAsync(5000);
    expect(calls).toHaveLength(1);
  });

  it("sends hook health counts with the next capture and keeps them when it fails", async () => {
    let status = 503;
    const fn = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) => Response.json(status === 202 ? { accepted: 1 } : { error: "down" }, { status }));
    const c = client(fn as unknown as typeof fetch, { flushIntervalMs: 1000, onError: () => undefined });
    c.capture({ body: "one" });
    c.hooks([{ harness: "claude-code", event: "stop", fired: 3, failed: 1, ms: 420 }]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(fn).toHaveBeenCalledTimes(1);
    status = 202;
    await vi.advanceTimersByTimeAsync(1000);
    expect(fn).toHaveBeenCalledTimes(2);
    const bodies = fn.mock.calls.map((call) => JSON.parse(call[1]?.body as string));
    expect(bodies[0].hooks).toEqual([{ harness: "claude-code", event: "stop", fired: 3, failed: 1, ms: 420 }]);
    expect(bodies[1].hooks).toEqual(bodies[0].hooks);
    c.capture({ body: "two" });
    await vi.advanceTimersByTimeAsync(1000);
    expect(JSON.parse(fn.mock.calls[2]?.[1]?.body as string).hooks).toBeUndefined();
  });

  it("sends the session id with each capture when given", async () => {
    const { fn, calls } = fakeFetch();
    const c = client(fn, { session: "sess-1" });
    c.capture({ body: "hi" });
    await c.flush();
    expect(calls[0]?.body).toMatchObject({ session: "sess-1", turns: [{ body: "hi" }] });
    const plain = client(fakeFetch().fn);
    plain.capture({ body: "hi" });
    await plain.flush();
  });

  it("flushes at once when the buffer reaches the size cap", async () => {
    const { fn, calls } = fakeFetch();
    const c = client(fn, { flushMaxTurns: 3 });
    c.capture({ body: "1" });
    c.capture({ body: "2" });
    expect(calls).toHaveLength(0);
    c.capture({ body: "3" });
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toHaveLength(1);
    expect((calls[0]?.body as { turns: unknown[] }).turns).toHaveLength(3);
  });

  it("close() sends what is left and refuses later captures", async () => {
    const { fn, calls } = fakeFetch();
    const c = client(fn);
    c.capture({ body: "last" });
    await c.close();
    expect(calls).toHaveLength(1);
    expect(() => c.capture({ body: "late" })).toThrow(/closed/);
    await c.close();
    expect(calls).toHaveLength(1);
  });

  it("keeps turns in order after a failed flush and reports the error", async () => {
    let fail = true;
    const { fn, calls } = fakeFetch(() => (fail ? { status: 503, body: { error: "down" } } : { status: 202, body: {} }));
    const errors: Error[] = [];
    const c = client(fn, { flushIntervalMs: 1000, onError: (e) => errors.push(e) });
    c.capture({ body: "a" });
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toHaveLength(1);
    expect(errors[0]).toBeInstanceOf(MeshpointError);
    expect((errors[0] as MeshpointError).status).toBe(503);

    c.capture({ body: "b" });
    fail = false;
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toHaveLength(2);
    expect((calls[1]?.body as { turns: { body: string }[] }).turns.map((t) => t.body)).toEqual(["a", "b"]);
  });

  it("names the producing harness on each capture when given", async () => {
    const { fn, calls } = fakeFetch();
    const c = client(fn, { session: "imp-1", agent: "codex" });
    c.capture({ body: "hi" });
    await c.flush();
    expect(calls[0]?.body).toMatchObject({ session: "imp-1", agent: "codex", turns: [{ body: "hi" }] });
    const plain = fakeFetch();
    const own = client(plain.fn, { session: "live-1" });
    own.capture({ body: "hi" });
    await own.flush();
    expect(plain.calls[0]?.body).not.toHaveProperty("agent");
  });

  it("sessionStart awaits recall and fetches presence in the background without rejecting", async () => {
    const { fn, calls } = fakeFetch((call) =>
      call.url.includes("/v1/presence") ? { status: 500, body: { error: "boom" } } : { status: 200, body: { items: [{ id: "i1" }], source: "kv" } },
    );
    const errors: Error[] = [];
    const c = client(fn, { onError: (e) => errors.push(e) });
    const { recall, presence } = await c.sessionStart({ budget: 3000 });
    expect(recall.items).toHaveLength(1);
    expect(await presence).toEqual([]);
    expect(errors).toHaveLength(1);
    expect(calls.map((c) => c.url.split("?")[0])).toEqual(["https://api.test/v1/presence", "https://api.test/v1/recall"]);
  });

  it("presence takes all branches on request, context asks about one file, verify and confirm hit their routes", async () => {
    const { fn, calls } = fakeFetch((call) => {
      if (call.url.includes("/v1/presence")) return { status: 200, body: { presence: [{ agent: "a" }] } };
      if (call.url.includes("/v1/context")) return { status: 200, body: { items: [], presence: [] } };
      if (call.url.includes("/v1/items?")) return { status: 200, body: { items: [{ id: "i9", branch: "feat" }] } };
      if (call.url.endsWith("/v1/items/verify")) return { status: 202, body: { applied: 2 } };
      return { status: 202, body: { found: true } };
    });
    const c = client(fn);
    await c.presence();
    await c.presence({ all: true });
    await c.context("src/auth.ts");
    expect(await c.verify([{ id: "i1", result: "verified" }, { id: "i2", result: "stale" }])).toEqual({ applied: 2 });
    expect(await c.confirm("i1")).toEqual({ found: true });
    expect(await c.confirm("i2", { commit_sha: "a".repeat(40), anchors: [{ path: "src/a.ts", text: "foo" }] })).toEqual({ found: true });
    expect(await c.restore("i1")).toEqual({ found: true });
    await c.listItems();
    expect((await c.listItems({ all: true, retracted: true, limit: 5 })).items).toEqual([{ id: "i9", branch: "feat" }]);
    expect(calls.map((x) => x.url.replace("https://api.test", ""))).toEqual([
      "/v1/presence?project=github.com--acme--web&branch=master",
      "/v1/presence?project=github.com--acme--web&all=1",
      "/v1/context?project=github.com--acme--web&branch=master&path=src%2Fauth.ts",
      "/v1/items/verify",
      "/v1/items/confirm",
      "/v1/items/confirm",
      "/v1/items/restore",
      "/v1/items?project=github.com--acme--web&branch=master",
      "/v1/items?project=github.com--acme--web&all=1&retracted=1&limit=5",
    ]);
    expect(calls[3]?.body).toEqual({ project: "github.com--acme--web", sightings: [{ id: "i1", result: "verified" }, { id: "i2", result: "stale" }] });
    expect(calls[4]?.body).toEqual({ project: "github.com--acme--web", id: "i1" });
    expect(calls[5]?.body).toEqual({ project: "github.com--acme--web", id: "i2", commit_sha: "a".repeat(40), anchors: [{ path: "src/a.ts", text: "foo" }] });
  });

  it("retract treats 404 as not found instead of throwing", async () => {
    const { fn } = fakeFetch(() => ({ status: 404, body: { found: false } }));
    expect(await client(fn).retract("nope")).toEqual({ found: false });
  });

  it("throws MeshpointError with the server message on other failures", async () => {
    const { fn } = fakeFetch(() => ({ status: 401, body: { error: "unauthorized" } }));
    await expect(client(fn).stats()).rejects.toThrow(/401: unauthorized/);
  });
});

describe("team inbox", () => {
  it("sends by handle with the project and branch, masking credentials, and marks agent sends", async () => {
    const { fn, calls } = fakeFetch(() => ({ status: 201, body: { id: "m1", to: { user: "u2", handle: "alice" }, live: { sessions: 1, state: "working" } } }));
    const c = client(fn, { session: "s1" });
    const out = await c.send("@alice", "use authorization: bearer abcdefghijklmnopqrstuvwxyz0123 for the probe", { agent: true });
    expect(out.to.handle).toBe("alice");
    expect(calls[0]).toMatchObject({ method: "POST", url: "https://api.test/v1/messages" });
    const body = calls[0]!.body as { to: string; text: string; project: string; branch: string; agent: boolean };
    expect(body).toMatchObject({ to: "@alice", project: "github.com--acme--web", branch: "master", agent: true });
    expect(body.text).not.toContain("abcdefghijklmnopqrstuvwxyz0123");
    expect(body).not.toHaveProperty("wake");
    await c.send("@alice", "stop now", { wake: true });
    expect(calls[1]!.body).toMatchObject({ wake: true });
    expect(calls[1]!.body).not.toHaveProperty("agent");
  });

  it("fetches the inbox for the session, acks, lists, and names the socket", async () => {
    const { fn, calls } = fakeFetch((call) => (call.url.includes("/v1/inbox/ack") ? { status: 200, body: { read: 1 } } : { status: 200, body: { messages: [], more: 0 } }));
    const c = client(fn, { session: "s1" });
    expect(await c.inbox()).toEqual({ messages: [], more: 0 });
    expect(calls[0]!.url).toBe("https://api.test/v1/inbox?project=github.com--acme--web&branch=master&session=s1");
    await c.inbox({ session: "s2", agent: "pi" });
    expect(calls[1]!.url).toContain("session=s2&agent=pi");
    expect(await c.ackMessages(["m1"])).toEqual({ read: 1 });
    expect(calls[2]).toMatchObject({ method: "POST", url: "https://api.test/v1/inbox/ack", body: { ids: ["m1"] } });
    await c.listMessages({ direction: "out" });
    expect(calls[3]!.url).toBe("https://api.test/v1/messages?project=github.com--acme--web&direction=out");
    await c.listMessages({ project: null, all: true });
    expect(calls[4]!.url).toBe("https://api.test/v1/messages?all=1");
    const socket = c.inboxSocket();
    expect(socket.url).toBe("wss://api.test/v1/inbox/socket?project=github.com--acme--web&branch=master&session=s1");
    expect(socket.headers.authorization).toBe("Bearer tok");
    expect(() => client(fn).inbox()).toThrow("session");
    await c.inbox({ machine: "m5", harness: "pi", state: "working", pane: "block:1" });
    expect(calls.at(-1)!.url).toContain("session=s1&machine=m5&harness=pi&state=working&pane=block%3A1");
  });
});

describe("session handoff", () => {
  it("creates with the project and branch, uploads raw bytes, takes, names the bundle, keeps, continues, lists and reads the fleet", async () => {
    const { fn, calls } = fakeFetch((call) => {
      if (call.url.endsWith("/bundle") && call.method === "PUT") return { status: 200, body: { handoff: { id: "h1", state: "offered" } } };
      if (call.url.endsWith("/take")) return { status: 200, body: { handoff: { id: "h1", state: "taken" }, key: "k", bundle: "/v1/handoffs/h1/bundle", claims_moved: 1 } };
      if (call.url.endsWith("/v1/handoffs") && call.method === "POST") return { status: 201, body: { id: "h1", upload: "/v1/handoffs/h1/bundle", to: { user: "u2", handle: "alice", machine: "m5" } } };
      if (call.url.endsWith("/v1/now")) return { status: 200, body: { now: 1, members: [], offers: [], claims: [] } };
      return { status: 200, body: { handoff: { id: "h1" }, handoffs: [] } };
    });
    const c = client(fn, { session: "s1" });
    const summary = { title: "t", commits: 1, files: 2, untracked: 0, head: "a", base: "b", transcript: true };
    const made = await c.handoffCreate({ to: "@alice/m5", harness: "claude-code", session: "s1", summary, size: 3, key: "k" });
    expect(made.to.machine).toBe("m5");
    expect(calls[0]).toMatchObject({ method: "POST", url: "https://api.test/v1/handoffs", body: { to: "@alice/m5", project: "github.com--acme--web", branch: "master", size: 3 } });
    await c.handoffUpload("h1", new Uint8Array([1, 2, 3]));
    expect(calls[1]).toMatchObject({ method: "PUT", url: "https://api.test/v1/handoffs/h1/bundle" });
    const taken = await c.handoffTake("h1", { session: "s2", machine: "m5" });
    expect(taken.key).toBe("k");
    expect(calls[2]).toMatchObject({ method: "POST", body: { session: "s2", machine: "m5" } });
    expect(c.handoffBundle("h1")).toEqual({ url: "https://api.test/v1/handoffs/h1/bundle", headers: { authorization: "Bearer tok" } });
    await c.handoffKeep("h1");
    await c.handoffContinue("h1");
    expect(calls.slice(3).map((x) => x.url)).toEqual(["https://api.test/v1/handoffs/h1/keep", "https://api.test/v1/handoffs/h1/continue"]);
    await c.handoffs({ state: "offered" });
    expect(calls.at(-1)!.url).toBe("https://api.test/v1/handoffs?project=github.com--acme--web&state=offered");
    await c.handoffs({ project: null, all: true });
    expect(calls.at(-1)!.url).toBe("https://api.test/v1/handoffs?all=1");
    expect((await c.now()).members).toEqual([]);
  });
});
