---
id: transform-hub-getting-started
slug: /transform-hub/getting-started
title: Getting started
---

# Getting started

For the canonical installed/package-projected workflow, follow [Set up and run an installed Sequence](../sequences/setup-and-run.md). This page remains a short overview of the same local Hub flow.

## Prerequisites

- **Node.js** 18 or later (Node.js 20 recommended)
- **npm** 9 or later
- A Unix-like environment (Linux, macOS, or WSL)

Docker and Kubernetes adapters are optional for this guide; the Process adapter is used by default.

## Install Transform Hub

Install the Transform Hub CLI and Hub runtime globally:

```bash
npm install -g @scramjet/sth @scramjet/cli
```

Verify the installation:

```bash
sth --help
```

For the complete package.json, entrypoint, build/test, archive, and readiness steps, continue with
[Set up and run an installed Sequence](../sequences/setup-and-run.md).

## Start a local Hub

Start a standalone Hub with the [native local Hub configuration](configuration.md#native-local-hub), including its provisioned mTLS credentials. Port `8000` is lower-security legacy HTTP, suitable only for private localhost/development; do not publish it. Configure a [direct Hub Verser2 profile](../cli/verser2-cli.md#profile-configuration) with `hub` ingress and an authorized client certificate, and probe identity and version before deploying. For a Manager profile instead, [select a target Hub before deploying](../sequences/setup-and-run.md#deploystart-terminal) with `si hub list` and `si hub use <id>`.

## Write a Sequence

Create a file named `hello-sequence.js`:

```javascript
import { PassThrough } from "stream";

export default class HelloSequence {
  constructor() {
    this.stream = new PassThrough({ objectMode: true });
  }

  run() {
    // Input data arrives on this.input
    this.input.on("data", (data) => {
      const input = data.toString().trim();
      this.stream.write(`Hello, ${input}!\n`);
    });
    return this.stream;
  }
}
```

This Sequence reads input data, transforms each line by prepending `"Hello, "`, and writes the result to its output stream.

## Package the Sequence

Transform Hub expects Sequences in `.tar.gz` format. The `si` CLI tool handles packaging:

```bash
si sequence pack hello-sequence.js -o hello-sequence.tar.gz
```

## Deploy and run

Deploy the Sequence to the Hub selected by the configured Verser2 profile:

```bash
si sequence deploy hello-sequence.tar.gz
```

The command returns an Instance ID. Send data to the Sequence:

```bash
echo "World" | si instance input <INSTANCE_ID>
```

You should see the output `Hello, World!`.

## Inspect the running Instance

List running Instances:

```bash
si instance list
```

View Instance logs:

```bash
si instance log <INSTANCE_ID>
```

Stop the Instance:

```bash
si instance stop <INSTANCE_ID> <timeout>
```

## Next steps

- Learn the [core concepts](core-concepts.md) to understand the architecture.
- Read about [Transform Hub configuration](configuration.md) to customize your setup.
- Explore the [build and run workflows](build-run.md) for production Sequences.
- See how the [Manager](../manager/overview.md) orchestrates multiple Hubs.
- Try different [deployment adapters](../deployment/process-adapter.md) for your environment.
