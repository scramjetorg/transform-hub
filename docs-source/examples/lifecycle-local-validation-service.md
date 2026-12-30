---
id: example-lifecycle-local-validation-service
slug: /examples/lifecycle-local-validation-service
title: Start a local validation service safely
---

# Start a local validation service safely

When your Sequence depends on a local file or another startup resource, validate it before you expose a service route. This guide packages a Sequence, runs it on an installed local Hub, and shows the difference between a usable instance and one that fails during startup. It is motivated by the public [Server Fault question about diagnosing an unreachable server](https://serverfault.com/questions/412134/server-unreachable-best-way-to-find-out-the-cause).

For lifecycle details, read [sequence lifecycle and readiness](../sequences/sequence-lifecycle.md).

## Prerequisites

- Node.js 18 or later and npm
- The Scramjet CLI (`si`) and Transform Hub CLI (`sth`) installed and available on your `PATH`
- A Sequence project that can be built with `npm run build`
- A file that the Process Adapter runner can read, or a plan to package that file with your Sequence
- `curl` and an operator-provided private HTTP API URL for the RPC example below

This example uses the Process Adapter. You can run the same Sequence with Docker or Kubernetes, but you need to account for their filesystem visibility and startup-timeout settings. Treat `dataFile` as a packaged or explicitly mounted resource, not as an arbitrary host path.

## Validation-first sequence

```typescript
import { access } from "node:fs/promises";
import type { SequenceAppContext } from "@scramjet/sequence-types";

export async function initialize(this: SequenceAppContext) {
  const file = this.config.dataFile as string;
  try {
    await access(file);
  } catch (error) {
    this.logger.error("validation failed", { code: "RESOURCE_UNAVAILABLE", error: String(error) });
    this.destroy(new this.AppError("GENERAL_ERROR", String(error)));
    throw error;
  }

  this.api.use("/status", () => ({ ready: true, instanceId: this.instanceId }));
  this.logger.info("validation passed");
}

export default async function (this: SequenceAppContext) {
  await new Promise(() => {});
}
```

Route registration follows validation. Until `access()` succeeds, no exposed listener is active. If validation fails, the Sequence writes a structured error, destroys its instance, and rethrows the original error. The instance becomes errored; start a new instance after you fix its configuration or resource instead of retrying inside the failed one. The pending promise represents the long-running phase after readiness, not a retry mechanism.

Your trust boundary is the packaged resource, configuration, and adapter mount. Validate paths and permissions without returning file contents. The Sequence does not manage Hub authentication, public ingress, or secret storage. A dropped client connection does not replay earlier requests.

## Package and run with the Process Adapter

Follow the [installed Sequence setup and run guide](../sequences/setup-and-run.md) for the complete package contract. In your Sequence project, install dependencies, build, install production dependencies, and create the archive:

Set a non-empty `exposePath` in the sequence package metadata to start the sequence API server. For example, add `"exposePath": "/validation-status"` to `package.json`; the supported instance RPC request below identifies the instance explicitly and forwards `path: "/status"` to its API.

### Packaging terminal

```sh
npm install
npm run build
npm install --production
si sequence pack . -o validation-service.tar.gz
```

## Deployment prerequisite

Use a running authenticated Verser2 deployment with a Process Adapter Hub and configure [Verser2 CLI access](../cli/verser2-cli.md) for its reachable endpoint and credentials. Confirm deployment readiness using your operator’s procedure before running the commands below. The Process Adapter runs child runners on the Hub host without container isolation.

Point `si` at the running Hub and deploy with the configuration key used by this example. `dataFile` must resolve inside the runner's packaged or explicitly mounted filesystem:

### Deploy/start terminal

```sh
si sequence deploy ./validation-service.tar.gz --config-string '{"dataFile":"/path/visible-to-the-runner/data.json"}'
# Or separate upload and start when those operations must be split:
si sequence send ./validation-service.tar.gz
si sequence start <sequence-id> --config-string '{"dataFile":"/path/visible-to-the-runner/data.json"}'
si instance list
si instance info <instance-id>
si instance log <instance-id>
```

### Instance status terminal

This HTTP v2 RPC example requires an operator-provided private HTTP API base URL in `PRIVATE_HUB_URL`; it does not connect to a Verser2 broker. The outer request is always `POST`; its JSON metadata contains the sequence request method, path, and headers:

```sh
curl --fail --request POST \
  "$PRIVATE_HUB_URL/api/v2/instances/<instance-id>/rpc/status" \
  -H 'content-type: application/json' \
  --data '{"method":"GET","path":"/status","headers":{"accept":"application/json"}}'
```

With the Process Adapter, the Hub owns the child process lifecycle and stops it when the Hub stops; it does not provide container filesystem or resource isolation. If you deploy through a Manager, connect the Hub to that Manager first and select its Verser2 profile. The Manager routes the deployment, while the connected Hub's Process Adapter runs the Runner.

## Local verification (optional)

Confirm that the Hub reports `ready: true`, then inspect the instance and its logs. The RPC response contains `status`, `headers`, and `body`; after `validation passed` appears, its `body` is the sequence response with `ready: true`. A missing or inaccessible `dataFile` instead logs `RESOURCE_UNAVAILABLE` and leaves the instance errored without an active route.

## What this demonstrates

Validation before route registration prevents a Sequence with a missing or inaccessible `dataFile` from exposing `/status` as though it were usable. The explicit instance RPC route lets you request the ready status only from the intended instance after validation succeeds. A successful run shows the instance ready, its log confirms validation passed, and the RPC response contains the bounded status.
