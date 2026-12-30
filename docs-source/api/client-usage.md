---
id: api-client-usage
slug: /api/client-usage
title: API client usage
---

# API client usage

Transform Hub exposes v2 API contracts at the Hub and Manager levels. For public control, use native Verser2 over TLS with the [Manager or direct Hub profile](../cli/verser2-cli.md#profile-configuration). This page covers the contracts and client helpers in `@scramjet/rest-api2`.

> The legacy v1 API (via `@scramjet/api-client` and the `/api/v1` route tree) remains supported for backwards compatibility. See the [legacy v1 API client documentation](legacy/v1-api-client.md) if you are using the v1 client.

> Internally, new Hub, Manager, runner, and sequence-facing integrations should use the v2 route contracts and fluent clients. v1 routes are compatibility boundaries for existing callers.

## API surfaces

There are two API surfaces:

- **Hub API** — direct control of a single Hub. Used internally by the Manager and by advanced users for direct Hub access.
- **Manager API** — unified control plane for a fleet of Hubs. This is the primary API for operators.

Both APIs follow RESTful conventions with JSON request and response bodies.

## rest-api2 package

The `@scramjet/rest-api2` package provides schema-generated TypeScript types and client helpers for the current API surface. Its route tree powers the v2 runtime routers and client implementations. The package scope includes:

- Type definitions for API request and response payloads.
- Client helper functions that mirror the v2 API contracts.
- Generic `createRestAPI2Client()` usage with a manifest and transport.
- Fluent clients: `createRootClient`, `createSpaceClient`, `createHubClient`, `createInstanceClient`, and `createFluentClientFromRouteTreeNode`.
- HTTP and verser2 transports exported by `packages/rest-api2/src/client.ts`.

Standalone docs site or server generation from rest-api2 route definitions is a separate concern from the client and server contracts.

> **Scope**: The package is labeled experimental in the curated reference. Its type contracts inform both client and server implementations. The package does not include MCP (Model Context Protocol); MCP is an external integration.

### Basic usage

The rest-api2 client is transport-agnostic. The following HTTP examples are for an explicitly provisioned **private** REST integration only, not the public Verser2 listener. Set `PRIVATE_REST_URL` to the appropriate private API base URL supplied by the deployment. Do not expose legacy HTTP or substitute the Verser2 endpoint; plain HTTP clients cannot speak Verser2. Select the corresponding root, space or Hub API surface for each example.

```typescript
import { RestAPI2Routes, createHttpClientTransport, createRestAPI2Client } from "@scramjet/rest-api2";

const manifest = RestAPI2Routes.root.router("/api/v2").collect({ expandResolvers: true });
const transport = createHttpClientTransport({ baseUrl: process.env.PRIVATE_REST_URL!, fetch });
const client = createRestAPI2Client({
  manifest,
  transport,
});

const health = await client.request({ operationId: "GET /api/v2/health" });
```

### Fluent client examples

```typescript
import { createHttpClientTransport, createRootClient } from "@scramjet/rest-api2";

const transport = createHttpClientTransport({ baseUrl: process.env.PRIVATE_REST_URL!, fetch });
const root = createRootClient({ transport });

// Root-level operations
const spaces = await root.spaces.get();

// Space and Hub traversal
const hub = root.space("space-id").hub("hub-id");
const sequences = await hub.sequences.get();

// Instance-scoped operations
const instance = hub.instance("instance-id");
const health = await instance.health.get();
```

The same clients expose lifecycle and stream methods; the method name is the route-tree
operation, not a second API abstraction:

```typescript
const uploaded = await client.request({
  operationId: "POST /api/v2/sequences",
  body: { source: packageTarball, config: { threshold: 42 } }
});
const started = await client.request({
  operationId: "POST /api/v2/sequences/:sequenceId/instances",
  params: { sequenceId: uploaded.body.result?.sequence.id ?? "sequence-id" },
  body: { args: ["--verbose"], config: { threshold: 42 } }
});
const output = await hub.instance(started.body.result?.instance.id ?? "instance-id").output.get();
```

`sendSequence`, `startSequence`, `output`, `input`, `logs`, and `health` are representative
typed operations. Check the generated reference for the exact response envelope and use the
stream body rather than assuming that every response is JSON. `rpc` is an opaque instance route,
so this private REST example calls it as an HTTP request when an exposed instance endpoint is required. The application endpoint is owned and secured separately from the control plane:

```bash
curl --fail --request POST \
  "$PRIVATE_REST_URL/api/v2/spaces/space-1/hubs/hub-2/instances/instance-7/rpc/status" \
  -H 'content-type: application/json' \
  --data '{"method":"GET","path":"/status","headers":{"accept":"application/json"}}'
```

The RPC response is a request/response envelope containing `status`, `headers`, and an optional
`body`. It is not a durable queue and it does not turn the sequence into an MCP server.

### Sequence context clients

Node.js sequences can access the same v2 fluent route contracts from the runtime `AppContext`:

```typescript
import type { AppConfig, SequenceAppContext } from "@scramjet/sequence-types";
import type { HubClient, SpaceClient } from "@scramjet/rest-api2";

type Context = SequenceAppContext<AppConfig, unknown, HubClient, SpaceClient>;

export default async function (this: Context) {
  const hubHealth = await this.hubClient().health.get();
  const hubs = await this.spaceClient().hubs.get();

  return {
    hub: hubHealth.body,
    hubCount: hubs.body.items.length,
  };
}
```

Use `this.hubClient()` for current-Hub operations and `this.spaceClient()` for Manager/Space-level operations. Existing `this.hub` and `this.space` properties remain available as legacy v1-compatible clients.

### Watching Hub state

The Hub client exposes a snapshot-and-change watch for `sequence`, `instance`, `topic`, and `health` state. Each watch first yields its current snapshot, then yields ordered changes for that kind:

```typescript
import { HubWatchError, createHubClient, createHttpClientTransport } from "@scramjet/rest-api2";

const hub = createHubClient({
  transport: createHttpClientTransport({ baseUrl: process.env.PRIVATE_REST_URL!, fetch }),
  basePath: "/api/v2",
});
const controller = new AbortController();
const watch = hub.events.watch("sequence", { signal: controller.signal });

try {
  for await (const event of watch) {
    if (event.type === "snapshot") {
      // The initial inventory is delivered before any changes.
      console.log("initial sequences", event.items);
    } else {
      console.log("sequence change", event.cursor, event);
    }
  }
} catch (error: unknown) {
  if (error instanceof HubWatchError) {
    // Loss is terminal for this watch. Decide whether and when to open another.
    console.warn("watch ended", error.code, error.cursor, error.cause);
  } else if (error instanceof Error && error.name === "AbortError") {
    // The supplied AbortSignal cancelled this watch.
  } else {
    throw error;
  }
} finally {
  // Idempotent; for-await break/return also closes the iterator.
  await watch.close();
}
```

The same API is available to a hosted Node sequence through `this.hubClient()`:

```typescript
const controller = new AbortController();
const watch = this.hubClient().events.watch("health", { signal: controller.signal });
```

Use `watch.health` and `watch.onHealthChange(listener)` for the **connection** state (`opening`, `live`, then a terminal state); `onHealthChange` returns an unsubscribe function. To receive Hub operational-health inventory and changes, open `events.watch("health")` instead. `close()` returns a promise, is idempotent, settles local reads promptly, and requests cancellation of the underlying resource. Aborting the supplied signal rejects pending reads with an `AbortError`; unexpected transport/source loss rejects them with a typed `HubWatchError`.

Unexpected loss ends that subscription. The client does not automatically reconnect, replay, or resume from the old cursor. If the caller elects to recover, it opens a new watch, which starts with a fresh snapshot. A cursor is for ordering/linkage, not a resume token. Current support covers the common HubClient over external HTTP and native/routed transports, plus hosted Node and native Bun 1.4.2+; it does not claim browser or Python support.

The protocol sends heartbeats every 5 seconds and uses 15-second open and silence deadlines. The documented 16-second silence-detection bound assumes timer scheduling lag of at most 1 second and a stream able to deliver healthy frames within the silence budget. Each subscriber has a bounded queue of 256 live changes on the server and client; this is a change-count bound, not a snapshot or byte-size limit. Overflow is terminal and reported as `WATCH_OVERFLOW` rather than silently dropping changes.

### Discovering a remote Hub and calling its instance

Space-level discovery is the cross-Hub path. First list Hubs or Instances through the Manager/Space
client, then select the owning Hub from the returned record; do not assume that an instance is on
the current Hub:

```typescript
const space = this.spaceClient();
const hubs = await space.hubs.get();
const instances = await space.instances.get();
const remote = instances.body.items.find(instance => instance.hubId === "hub-2");
if (!remote?.hubId) throw new Error("remote instance is not available");

const remoteHealth = await space.hub(remote.hubId).instance(remote.id).health.get();
```

The equivalent HTTP route is nested under `/api/v2/spaces/:spaceId/hubs/:hubId`; Manager routing
selects the connected Hub. A Hub must be connected and authorized before discovery or RPC can
succeed. `hubClient()` remains the direct current-Hub surface; it does not discover a fleet.

### Health and readiness

Hub health is canonical at `GET /api/v2/health`. `GET /api/v1/health` remains available as a compatibility route and returns the same operational health information for legacy callers.

Manager health is canonical at `GET /api/v2/health`. Its response details include aggregation readiness information for connected Hubs, including active Hub counts, aggregated sequence/instance counts, and per-Hub inventory readiness. This signal is intended for polling instead of arbitrary sleeps when waiting for Manager aggregation to settle. Manager and MultiManager v1 health routes remain compatibility endpoints.

MultiManager health is canonical at `GET /api/v2/health` on the MultiManager API surface. It reports root-level control-plane health and scope details for the managed spaces/Managers. `GET /api/v1/health` remains available for backwards-compatible MultiManager callers.

For a sequence-exposed route, readiness is a separate contract: validation completes before the listener becomes active. Poll the relevant health/readiness response and handle an unavailable route as not ready. An HTTP listener or process response alone is not proof that the sequence has passed validation.

The API clients expose Hub and Manager/Space operations. MCP is an external integration: its bridge owns MCP authentication, authorization, ingress, and tunnel lifecycle.

### Transport options

- **HTTP transport** — standard HTTP client for private REST API access; not a Verser2 client.
- **Verser2 transport** — experimental native transport for v2 contracts over Verser2. The CLI profile handles TLS credentials, routing and identity verification for operator access.

See the generated curated reference for full type signatures and transport configuration.

## When to use which

| Approach | When to use |
|----------|-------------|
| `@scramjet/rest-api2` (v2) | New projects, type-safe client development |
| `@scramjet/api-client` (v1) | Existing deployments using the legacy API |
| Direct HTTP calls | Private REST integrations and local compatibility testing; not the public Verser2 listener |

## Legacy v1 API

The v1 API (`@scramjet/api-client`, `/api/v1` route tree) remains supported for backwards compatibility. See the [legacy v1 API client documentation](legacy/v1-api-client.md) for details.

## Generated API reference

The API v2 route tree is documented in the [generated API v2 reference](../../docs/reference/api/v2/index.md), which is produced from the canonical route definitions in `packages/rest-api2/src/routes.ts`. It covers all route nodes (root, space, hub, sequence, instance), operations, schemas, route kinds, and resolver relationships.

For the legacy v1 API (backwards-compatible), see the [generated legacy v1 API reference](../../docs/reference/api/legacy/v1/index.md), which mirrors the legacy client documentation.

## Next steps

- [CLI usage patterns](../cli/usage.md) for command-line interaction.
- [Build and run workflows](../transform-hub/build-run.md) for lifecycle management.
- [Transform Hub core concepts](../transform-hub/core-concepts.md) for API context.
