---
id: transform-hub-configuration
slug: /transform-hub/configuration
title: Transform Hub configuration
---

# Transform Hub configuration

The Hub process accepts configuration through command-line flags, environment variables, and a configuration file. This page covers the key settings for running Transform Hub in different environments.

## Command-line flags

For a complete local startup, use the [native local Hub example](#native-local-hub).

| Flag | Default | Description |
|------|---------|-------------|
| `--port` | `8000` | Lower-security legacy Hub HTTP API port, for private localhost/development only |
| `--hostname` | `::` | Bind address (all interfaces); explicitly bind loopback for private development |
| `--runtime-adapter` | `detect` | Adapter type: `detect`, `process`, `docker`, or `kubernetes` |
| `--config` | — | Path to configuration file |

## Environment variables

Common command-line flags have corresponding environment variables:

- `SCRAMJET_PORT` — API port
- `SCRAMJET_HOSTNAME` — bind address

Pass configuration files explicitly with `--config`.

## Configuration file

The Hub reads a JSON or YAML configuration file when started with `--config`. Some settings are nested; for example:

```json
{
  "host": { "hostname": "127.0.0.1" },
  "runtimeAdapter": "detect"
}
```

## Native local Hub

Provision a server certificate and key, a server CA, and a client-auth CA at the paths below. The server certificate must include `127.0.0.1` in its SAN; authorize the CLI client certificate with the client-auth CA. Keep private keys readable only by the appropriate operator. Save this as `hub.yaml`:

```yaml
runtimeAdapter: process
host:
  hostname: 127.0.0.1
verser2:
  controlIngress:
    enabled: true
    caFile: /etc/scramjet/tls/server-ca.pem
    host:
      bindHost: 127.0.0.1
      bindPort: 2444
      publicUrl: https://127.0.0.1:2444
      tls:
        certFile: /etc/scramjet/tls/server.pem
        keyFile: /etc/scramjet/tls/server-key.pem
        clientAuthCaFile: /etc/scramjet/tls/client-ca.pem
        mtlsRequired: true
```

Adjust the file paths to the provisioned credentials, then start the Hub:

```bash
sth --config ./hub.yaml
```

Configure a [direct Hub CLI profile](../cli/verser2-cli.md#profile-configuration) with the server CA and authorized client certificate and key. For remote access, use an appropriate bind address, reachable public URL, and matching server certificate instead of loopback.

## Adapter configuration

Each [adapter](../deployment/process-adapter.md) has additional configuration options:

- **Process adapter**: `cwd` (working directory), `maxProcesses` (concurrency limit)
- **Docker adapter**: `dockerSocket` (Docker socket path), `networkName`, `defaultImage`
- **Kubernetes adapter**: `kubeConfigPath`, `namespace`, `defaultImage`

Set these under the `adapter` key in the configuration file or pass them as Hub startup options. See the [deployment documentation](../deployment/process-adapter.md) for adapter-specific guidance.

## Runner shutdown grace

The Hub can pass `SCRAMJET_RUNNER_SHUTDOWN_GRACE_MS` to newly launched outer Runner processes through the existing `runnerEnvs` setting. The default is `100` milliseconds. For example, set it in the Hub configuration file:

```json
{
  "runnerEnvs": {
    "SCRAMJET_RUNNER_SHUTDOWN_GRACE_MS": "100"
  }
}
```

Or disable the added grace for newly launched runners with the existing Hub option:

```bash
sth --config ./hub.yaml --runner-envs "SCRAMJET_RUNNER_SHUTDOWN_GRACE_MS=0"
```

The value is a trimmed decimal nonnegative integer in milliseconds, from `0` through `2147483647`; leading zeroes are accepted. An explicitly blank value, negative or fractional number, exponent or hexadecimal notation, or a value outside that range is invalid and causes the newly launched Runner's startup to fail with invalid-environment exit code `20`. The raw invalid value is not logged. A value of `0` disables the added grace without scheduling a timer.

After the child reaches `READY`, the grace gives the outer Runner a bounded opportunity to continue forwarding child stderr before its existing transport disconnect for eligible natural completion (`0`) or an unframed execution failure (translated exit code `23`). It is a forwarding-time allowance, not confirmation that output was delivered or acknowledged. Startup failures, signals, and hard shutdowns do not receive the grace. A child `SEQUENCE_STOPPED` frame is excluded, including outcomes from `context.end()` or `destroy()`; because some framed Node/Bun execution errors use that same frame, they are conservatively excluded as well. A later STOP or KILL interrupts a pending grace; existing shutdown deadlines and retention behavior are unchanged. This applies to newly launched outer runners and is not a live per-instance override.

Pass the setting through `runnerEnvs`; a bare environment export beside the Hub process is not universally forwarded to launched processes. In process-adapter development mode, an inherited environment value can override the configured `runnerEnvs` value.

## Logging

Configure log level with the `--log-level` flag or `SCRAMJET_LOG_LEVEL` environment variable. Supported levels: `debug`, `info`, `warn`, `error`. The default is `info`.

## Verser2 transport

The Hub uses the **verser2** protocol for connectivity to the Manager. Verser2-related configuration covers the connection endpoint, TLS settings, and transport options.

The connection topology is:

```
Runner → STH-local verser2 Host → STH → Manager
```

No Runner process connects directly to the Manager; all communication flows through the Hub's local verser2 host.

Important configuration areas include:

- upstream host connectivity, such as `--verser2-host-url` and `--verser2-enabled`;
- TLS trust and client certificate material, such as CA, certificate, and key file options;
- runner-local verser2 host settings used by launched runtimes;
- Manager-side mTLS requirements, configured on the Manager/MultiManager side where supported by the active command surface.

### Local port topology

The Docker MultiManager's primary Verser2 listener uses port `2443` and serves the embedded Manager `cpm-manager` as a `space` ingress. Direct Hub control uses port `2444` and `hub` ingress; the Hub's local runner Host uses `2445` by default. Both Docker control listeners require mTLS. See [CLI profiles](../cli/verser2-cli.md#profile-configuration) for route and identity settings.

Use the deployment's CA and authorized client certificate and key; the server certificate SAN must match the endpoint hostname. The authoritative option descriptors and environment mappings live in `packages/config/src/verser2-config.ts`, and the effective config schema is emitted under `schemas/`.

For the separate, controlled-deployment CSR enrollment helper, see [Controlled CSR enrollment](../manager/csr-enrollment.md). It is disabled by default and is not a production PKI or automated certificate-lifecycle system.

## Configuration file and schema

The Hub reads JSON/YAML/JSONC configuration through the `@scramjet/config` loader. The generated schema for STH configuration is `schemas/sth-config.schema.json`; sequence startup config is described by `schemas/startup-config.schema.json`.

### File-loaded autostart

The Compose-ready setup uses the process adapter, a file-loaded Hub config, and a
startup manifest that refers to a sequence already present in `sequencesRoot`. Set
`identifyExisting: true` so the Hub indexes that mounted sequence before processing the
startup manifest. The `id`, `sequenceName`, and `instanceName` values below are stable
deployment identifiers; replace them consistently if you use a different sequence.

Place the packaged sequence at `./sequence-store/status-service` next to these files. The
directory must contain the normal stored-sequence files, including its runtime metadata.
Choose a compatible IaC image and export its reference as `STH_IAC_IMAGE`. This
example contains no credentials: pass secrets through the environment or an
application-owned secret store instead of either YAML file.

```yaml
# sth.yaml
runtimeAdapter: process
identifyExisting: true
sequencesRoot: /var/lib/scramjet/sequences
startupConfig: /etc/scramjet/startup-config.yaml
host:
  hostname: 127.0.0.1
timings:
  startupTimeout: 30000
```

```yaml
# startup-config.yaml
sequences:
  - id: status-service
    sequenceName: status-service
    instanceName: status-service-prod
    required: true
    restartLimit: 3
    exposePath: /status
```

```yaml
# compose.yaml
services:
  hub:
    image: ${STH_IAC_IMAGE:?Set STH_IAC_IMAGE to a compatible IaC image}
    command: ["--config", "/etc/scramjet/sth.yaml"]
    networks:
      - hub-internal
    volumes:
      - ./sth.yaml:/etc/scramjet/sth.yaml:ro
      - ./startup-config.yaml:/etc/scramjet/startup-config.yaml:ro
      - ./sequence-store:/var/lib/scramjet/sequences:ro
networks:
  hub-internal:
    internal: true
```

Start the service with `docker compose -f compose.yaml up -d`. This private autostart example does not publish a control port. For external control, configure and publish the mTLS direct Hub ingress as described in [Docker Compose](../manager/docker-compose.md), then probe its identity and health with `si`. Poll readiness rather than relying on a fixed sleep.

This is a process-adapter example and does not require the
Docker socket. It also does not define sequence storage, secret management, authentication,
or tunnel/MCP ownership for production deployments.

For the authoritative configuration schema, refer to the generated curated reference for `@scramjet/config` and `@scramjet/types`.

The file-loaded sequence example is intentionally separate from the MCP boundary. STH owns sequence startup, readiness, and the exposed sequence route; an external MCP bridge owns MCP authentication, authorization, public ingress, and any private-network or tunnel lifecycle. STH does not provide a generic MCP gateway.

The Compose network is internal by default. Application-owned endpoints are separate from the control ingress; their authentication, authorization, ingress, and tunnel lifecycle must be managed by the application deployment.

## Hub identification

Each Hub should have a unique identity for Manager coordination:

- `--id` — explicit Hub identifier (auto-generated if omitted)
- `--cpm-id` — target Manager identifier for managed operation
- `--verser2-host-url` — explicitly configured HTTPS Manager/MultiManager Verser2 endpoint

Managed operation also needs enabled Verser2 transport, compatible peer IDs and routes, and the Manager CA and authorized Hub client credentials. The host URL may instead be supplied via `SCRAMJET_VERSER2_HOST_URL` or file setting `verser2.hostUrl`; the default alone does not activate managed mode. Use file setting `cpmId` instead of `--cpm-id` if desired. Leave `cpmUrl` and `platform.api` unset for native managed mode. `--cpm-url` / `cpmUrl` is retained for legacy compatibility, not required for native startup. See the [connecting Hubs guide](../manager/connecting-hubs.md) for a complete connection fragment and the optional strict connection setting.

## Next steps

- [Build and run workflows](build-run.md) for packaging and deploying Sequences.
- Adapter-specific settings: [Process](../deployment/process-adapter.md) | [Docker](../deployment/docker-adapter.md) | [Kubernetes](../deployment/kubernetes-adapter.md)
- [Manager configuration](../manager/running.md) for the orchestration layer.
