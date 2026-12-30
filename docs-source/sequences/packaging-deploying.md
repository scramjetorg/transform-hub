---
id: sequences-packaging
slug: /sequences/packaging
title: Packaging and deploying sequences
---

# Packaging and deploying sequences

For an end-to-end installed/package-projected workflow, use [Set up and run an installed Sequence](setup-and-run.md).
That guide is the source of truth for `npm install`, `npm install --production`, `si sequence pack`,
the installed `sth`/`si` commands, local readiness, upload/start, and direct versus Manager-routed
deployment. The examples below only describe package shape and API alternatives; they do not repeat
Hub setup.

## Sequence package structure

A sequence is distributed as a directory (or tarball) containing at minimum:

```
my-sequence/
├── package.json          # Metadata, engines, main entry
├── index.js              # Sequence code (or compiled output)
├── dist/                 # (optional) Compiled output directory
│   └── index.js
└── node_modules/         # (optional) Production dependencies
```

For Node.js sequences, dependencies should be installed before packaging. The host does not run `npm install` — the sequence package must be self-contained at deploy time.

For Python sequences:

```
my-python-sequence/
├── package.json          # Metadata with "main": "sequence.py"
├── sequence.py           # Sequence code
└── requirements.txt      # (optional) Python dependencies
```

## Package.json requirements

The `package.json` is the primary metadata source. Minimal example:

```json
{
  "name": "@my-org/hello-sequence",
  "version": "1.0.0",
  "main": "index.js",
  "engines": {
    "node": ">=18"
  },
  "scramjet": {
    "sequence": {
      "type": "node"
    }
  }
}
```

### Engine declarations

At least one of `engines.node`, `engines.bun`, or `engines.python3` must be present. The platform selects the runtime using (in order):

1. `engines.node` → Node.js runtime via `runner-node`
2. `engines.bun` → native Bun sequence runtime via `runner-bun` (Bun 1.4.2+; host channels are required)
3. `engines.python3` → Python runtime via `runner-python`

## Deploying a sequence

Deployment is done through the Hub API or CLI. The typical flow:

1. **Package** the sequence into a tarball
2. **Send** the package to the Hub
3. **Start** an instance with optional arguments and config

### Via legacy v1 API

These examples use the legacy `/api/v1` route tree over an operator-provided private compatibility endpoint, `LEGACY_HUB_URL`. They do not address the public Verser2 ingress. For public CLI access, configure a [Verser2 profile](../cli/verser2-cli.md).

```bash
# Upload the sequence package
curl -X POST "$LEGACY_HUB_URL/api/v1/sequence" \
  -F "package=@my-sequence.tar.gz"

# Start an instance
curl -X POST "$LEGACY_HUB_URL/api/v1/sequence/:id/start" \
  -H "Content-Type: application/json" \
  -d '{"appConfig": {"threshold": 42}, "args": ["--verbose"]}'

# Get instance output
curl "$LEGACY_HUB_URL/api/v1/instance/:instanceId/output"
```

### Via CLI

```bash
# Package and deploy a sequence (see setup-and-run.md for installation and Hub startup)
si sequence pack ./my-sequence/ -o my-sequence.tar.gz
si sequence deploy my-sequence.tar.gz

# List running instances
si instance list

# Stop an instance
si instance stop <instance-id> <timeout>
```

## Packaging considerations

### Dependencies

- **Node.js**: Install production dependencies (`npm install --production`) in the package directory before creating the tarball
- **Python**: List dependencies in `requirements.txt`; the Python runner installs them at startup if the file is present
- **Bun**: Same as Node.js; dependencies are resolved by Bun at runtime

### Ignoring files with `.siignore`

The CLI packager (`si sequence pack`) respects a `.siignore` file in the package root using the
same glob syntax as `.gitignore`. Exclude test fixtures, source maps, and build intermediates.
**Do not exclude `node_modules/`** — the Hub does not install dependencies, so the production
`node_modules/` must be present in the archive. See the [setup guide](setup-and-run.md#ignoring-files-with-siignore) for details.

### Size limits

- Sequence packages should be kept under 50 MB for efficient transfer
- Large model files or data should be downloaded at startup rather than bundled
- The platform may enforce configurable size limits via Hub configuration

### Build step

TypeScript sequences should be compiled before packaging:

```bash
npx tsc --outDir dist
```

The `package.json` `main` field should point to the compiled entry point.

### Versioning

- Use semantic versioning for sequence packages
- The Hub stores version history for deployed sequences
- Instances reference a specific version at start time
- When no version is specified, the latest uploaded version is used

## Runtime deployment paths

The host uses the adapter pattern to deploy sequences:

| Adapter | Deployment target | Details |
|---------|------------------|---------|
| Process adapter | Local process | Sequences run as child processes on the host machine |
| Docker adapter | Docker container | Sequences run in isolated Docker containers with runner images |
| Kubernetes adapter | Kubernetes pod | Sequences run as Kubernetes pods with configurable resources |

The adapter is selected in the STH configuration. See the [deployment documentation](../deployment/process-adapter.md) for adapter-specific setup.

For local Process Adapter deployment, follow [Set up and run an installed Sequence](setup-and-run.md)
through `si sequence deploy`; for Docker or Kubernetes, keep the same package/upload/start lifecycle
and change only the adapter configuration. The returned Instance ID is then usable with the CLI,
the Hub client, or the Manager/Space routes described in [API client usage](../api/client-usage.md).
