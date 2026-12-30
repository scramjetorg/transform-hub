---
id: cli-usage
slug: /cli/usage
title: CLI usage
---

# CLI usage

The Transform Hub CLI (`si`) is the primary command-line interface for interacting with Transform Hub. It connects to a Manager or Hub API and provides commands for deploying, monitoring, and managing Sequences, Instances, Topics, and Hubs.

## Installation

Install the CLI globally:

```bash
npm install -g @scramjet/cli
```

Verify the installation:

```bash
si --version
```

## Command structure

The CLI follows a structured command pattern:

```
si <resource> <action> [options]
```

Resources include: `sequence`, `instance`, `hub`, `topic`, `config`.

## Common patterns

### Targeting a Manager or Hub

Configure the [Verser2 profile](verser2-cli.md#profile-configuration) before using the public control plane. The Docker Manager's embedded `cpm-manager` uses `space` ingress on 2443; a direct Hub uses `hub` ingress on 2444. Both require deployment CA and client credentials. Select a connected Hub when issuing Hub-scoped commands through the Manager. Without a Verser2 profile, the CLI uses the lower-security legacy HTTP compatibility path; keep it private.

### Working with Sequences

Package, deploy, inspect, and manage Sequence packages:

```bash
si sequence pack ./sequence-dir -o output.tar.gz    # Package a Sequence
si sequence deploy ./my-sequence.tar.gz               # Deploy and start a Sequence
si sequence list                                      # List all Sequences
si sequence info <id>                                 # Inspect a Sequence
si sequence delete <id>                               # Remove a Sequence
```

### Working with Instances

Deploy, inspect, and control running Sequence Instances:

```bash
si instance list                                      # List all Instances
si instance info <id>                                 # Inspect an Instance
si instance log <id>                                  # Stream Instance logs
si instance input <id>                                # Send data to an Instance
si instance stdout <id>                               # Read Instance stdout
si instance stop <id> <timeout>                       # Stop an Instance gracefully
si instance kill <id>                                 # Force-kill an Instance
```

### Managing Hubs

List, inspect, and manage connected Hubs through a Manager profile. Select a Hub before commands that target it; direct Hub profiles cannot perform Manager inventory operations:

```bash
si hub list                                           # List all connected Hubs
si hub use <id>                                       # Select a connected Hub
si hub info                                           # Inspect the current Hub
si hub delete <id>                                    # Remove a Hub from the Manager
```

### Topic commands

Create and manage Topics for inter-Sequence communication:

```bash
si topic create my-topic                              # Create a Topic
si topic list                                         # List Topics
si topic send my-topic < data.json                    # Send data to a Topic
si topic get my-topic                                 # Read data from a Topic
si topic delete my-topic                              # Delete a Topic
```

### Configuration commands

```bash
si config print                                       # Show current CLI configuration
si config set verser2.endpoint "$MANAGER_URL"          # Set native broker endpoint
```

> **Note on API version**: Verser2 never falls back to HTTP(S)/v1; commands without a v2 counterpart exit with a deterministic error. The compatibility path remains available only for private integration or local development.

## Verser2 CLI setup

Use the [complete Manager or direct Hub profile](verser2-cli.md#profile-configuration), including deployment-issued CA, client certificate and key. Match the endpoint hostname to the server certificate SAN. Private key or PFX files must be owner-only (`chmod 600`) on POSIX systems. Secrets are redacted from `si config print`.

See the full [Verser2 CLI setup guide](verser2-cli.md) for:
- Certificate/key and PKCS#12 credential options and passphrase references
- Ingress levels: `platform` (MultiManager), `space` (Manager), or `hub` (direct Hub)
- Route domain discovery and identity verification
- Raw API syntax (`si api get <endpoint>`)
- Exit code reference and troubleshooting
- Command availability and intentionally unavailable operations

## Connecting conceptually to command help

The commands above cover common workflows. For the current listing of commands, flags, and options:

- Run `si --help` for inline usage information.
- Run `si <resource> --help` before scripting a specific command.
- Use the [generated CLI reference](../../docs/reference/cli/index.md) for the exported command, argument, and option listing.
- Use this prose guide when you need conceptual understanding of which commands to use for each workflow.

## See also

- [Transform Hub overview](../transform-hub/overview.md) for architecture context.
- [Build and run workflows](../transform-hub/build-run.md) for deployment lifecycle details.
- [API client documentation](../api/client-usage.md) for programmatic access.
- [Manager overview](../manager/overview.md) for understanding what the Manager provides.
- [Verser2 CLI setup guide](verser2-cli.md) for profile configuration and troubleshooting.
