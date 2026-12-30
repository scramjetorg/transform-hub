Scramjet Transform Hub (STH) is the host-side runtime and CLI entrypoint that starts the Hub API, deploys Sequences, launches and supervises Runners, and reports lifecycle and monitoring state. It is the primary server component of the Transform Hub platform.

## When to use

Install and run `@scramjet/sth` in either standalone mode for a single Hub or in Manager-connected mode for a connected-Hub control plane. The Hub manages Sequence lifecycle, host communication, health monitoring, and adapter-based Runner execution through the process, Docker, or Kubernetes adapters.

For multi-Hub orchestration, connect STH instances to a [Manager](../../docs-source/manager/overview.md) or configure them for a [MultiManager](../../docs-source/readmes/packages/multi-manager.md) deployment. The Manager routes control/API operations; STH remains responsible for execution on its host.

## Quick start

Install globally:

```bash
npm install -g @scramjet/sth
```

Start a local Hub using the [native mTLS configuration example](../../docs-source/transform-hub/configuration.md#native-local-hub) and provisioned credentials.

With the CLI installed, configure a direct Hub [Verser2 profile](../../docs-source/cli/verser2-cli.md) before deploying, using `hub` ingress, the reachable Hub endpoint, and an authorized client certificate. For a Manager profile instead, [select a target Hub before deploying](../../docs-source/sequences/setup-and-run.md#deploystart-terminal) with `si hub list` and `si hub use <id>`. Then deploy from another terminal:

```bash
si sequence pack /path/to/sequence -o sequence.tar.gz
si sequence deploy sequence.tar.gz
```

## Configuration

STH accepts command-line flags and a configuration file. Common options:

- `--port`, `-P` — legacy HTTP API port (default: 8000); lower-security private/local compatibility only, not public ingress
- `--hostname`, `-H` — API bind address (default: 0.0.0.0)
- `--log-level`, `-L` — log level (trace, debug, info, warn, error)
- `--cpm-id` — target Manager identifier for managed operation
- `--verser2-host-url` — explicitly configured HTTPS Manager/MultiManager Verser2 endpoint
- `--runtime-adapter` — runner adapter: `process`, `docker`, or `kubernetes`
- `--config`, `-c` — path to JSON configuration file

Run `scramjet-transform-hub --help` for the full option listing.
For managed startup, configure compatible routes and peer IDs, the Manager CA, and authorized Hub client credentials as shown in [Connecting Hubs](../../docs-source/manager/connecting-hubs.md). `--cpm-url` / `cpmUrl` remains a legacy compatibility option, not a requirement for native managed startup.

## Stability

This package is **stable**. The core Hub runtime contract is part of the public API surface.

## See also

- [Transform Hub overview](../../docs-source/transform-hub/overview.md) for architecture and workflow.
- [Transform Hub configuration](../../docs-source/transform-hub/configuration.md) for detailed configuration reference.
- [Build and run workflows](../../docs-source/transform-hub/build-run.md) for Sequence lifecycle details.
- [Manager overview](../../docs-source/manager/overview.md) for multi-host orchestration.
