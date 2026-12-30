The Transform Hub CLI (`si`) is the primary command-line interface for interacting with Transform Hub. It connects to a Hub or Manager API and provides commands for deploying, monitoring, and managing Sequences, Instances, Topics, and connected Hubs.

## When to use

Install `@scramjet/cli` on any machine that needs to interact with a Transform Hub — developer workstations for local testing, CI/CD pipelines for automated deployments, or operator consoles for production monitoring.

## Quick start

Install globally:

```bash
npm install -g @scramjet/cli
```

Verify installation:

```bash
si --version
```

### Targeting a Hub or Manager

Configure a [Verser2 profile](../../docs-source/cli/verser2-cli.md) before using the public control plane. Use Manager `https://manager:2443` with `space` ingress (embedded Manager route `manager.cpm-manager.scramjet.internal`), or direct Hub `https://hub:2444` with `hub` ingress and a client certificate. Adapt hostnames and credentials to the deployment.

### Common commands

Manage Sequences:

```bash
si sequence pack ./sequence-dir -o output.tar.gz
si sequence deploy ./my-sequence.tar.gz
si sequence list
```

Manage running Instances:

```bash
si instance list
si instance info <id>
si instance log <id>
si instance stop <id> <timeout>
si instance kill <id>
```

Manage Topics:

```bash
si topic create my-topic
si topic list
si topic send my-topic < data.json
```

Inspect Hubs where hub commands are available in the active profile/environment:

```bash
si hub list
si hub info
```

Run `si --help` for all commands, or `si <resource> --help` for resource-specific options.

> A configured Verser2 profile does not fall back to v1; commands without a native counterpart are unavailable. See the profile guide for capabilities and compatibility details.

## Configuration

The CLI stores profiles and configuration in `~/.si/` by default, with session/temp state in the OS temporary directory under `.si-tmp/`. Set `SCRAMJET_HOME` to use a different CLI data root: CLI-managed profiles and configuration default to `$SCRAMJET_HOME/.si/`, while session/temp state uses `$SCRAMJET_HOME/.si-tmp/`. Unset or empty values preserve the defaults. Relative values resolve against the current working directory; use an absolute path to share the same CLI state across directories. Explicitly selected configuration files retain their existing path semantics, and this setting does not relocate STH runtime storage. Use `si config` to view and update settings:

```bash
si config print
si config set <key> <value>
```

## Stability

This package is **stable**. The CLI command surface is part of the public API.

## See also

- [CLI usage](../../docs-source/cli/usage.md) for detailed command patterns and examples.
- [Generated CLI reference](../../docs/reference/cli/index.md) for command, argument, and option details.
- [Transform Hub overview](../../docs-source/transform-hub/overview.md) for platform architecture.
- [API client documentation](../../docs-source/api/client-usage.md) for programmatic access.
