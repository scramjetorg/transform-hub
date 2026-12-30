---
id: manager-connecting-hubs
slug: /manager/connecting-hubs
title: Connecting Hubs to a Manager
---

# Connecting Hubs to a Manager

A Hub connects to a Manager so the Manager can route lifecycle/API commands, aggregate status, and broker live topic/service-discovery streams. This page covers Hub registration and connection management.

## Connection topology

The Hub-to-Manager connection uses the **verser2** transport protocol. The communication path is:

```mermaid
flowchart LR
    S1[Sequence] --> H1[owning Hub]
    H1 -->|control/API| C1[TLS/verser2]
    C1 -->|control/API| R[Manager API/router]
    R -->|control/API| C2[TLS/verser2]
    C2 --> H2[remote Hub]
    H2 --> S2[Sequence]
    H1 -->|live topic-stream| T1[TLS/verser2]
    T1 -->|live topic-stream| M[Manager topic multiplexer]
    M -->|live topic-stream| T2[TLS/verser2]
    T2 --> H2
```

The Hub's local verser2 host carries the Manager connection; a Runner does not connect directly to the Manager. The Manager API/router control path is separate from the Manager topic multiplexer live-stream path shown above. Topic streams are not persisted or replayable, and the Manager does not establish direct Sequence-to-Sequence network connections.

The Docker Manager's primary Verser2 listener requires TLS and client certificates. Provision deployment-issued trust and identity for Hub peers, including a server certificate whose SAN matches the reachable Manager hostname. See [Transform Hub configuration](../transform-hub/configuration.md) and the generated reference for the exact peer settings.

## Controlled CSR enrollment

CSR enrollment is disabled by default. Enable it only for a controlled deployment with a private CA key, a private grant directory, and a non-default local operator approval. The Manager validates the CA/key pair and refuses Hub registration unless the presented client-certificate fingerprint is persisted as authorized. Revoking that fingerprint blocks subsequent registrations.

Bearer grants are sent only in the HTTPS `Authorization: Bearer ...` header; never put a grant in the JSON request body or logs. The Hub must pin the Manager CA fingerprint and verify the complete certificate constraints before atomically installing the certificate. Protect the local operator approval and CA key as secrets, and disable enrollment after issuing the required identities.

See [Controlled CSR enrollment](csr-enrollment.md) for the complete API, configuration, trust, recovery, rotation, and limitation details.

## Managed Hub startup

Provision a Manager that accepts the Hub's client certificate, then configure the Hub with the Manager identifier, an explicitly supplied HTTPS Verser2 host URL, and compatible peer identities and routes. For the Docker embedded Manager, its identifier is `cpm-manager` and its route is `manager.cpm-manager.scramjet.internal`. Replace the Hub ID and peer names with unique values for each Hub, and adjust the URL and credential paths for your deployment:

```bash
sth --id hub-1 --cpm-id cpm-manager \
  --verser2-enabled=true \
  --verser2-host-url https://manager.example.com:2443 \
  --verser2-broker-peer-id sth.hub-1.broker \
  --verser2-broker-target-domain manager.cpm-manager.scramjet.internal \
  --verser2-guest-peer-id sth.hub-1.guest \
  --verser2-guest-route-domain sth.hub-1.scramjet.internal \
  --verser2-ca-file /etc/scramjet/tls/manager-ca.pem \
  --verser2-cert-file /etc/scramjet/tls/hub-client.pem \
  --verser2-key-file /etc/scramjet/tls/hub-client-key.pem
```

The Manager server certificate SAN must match the URL hostname, and its client-auth policy must authorize the Hub certificate. Protect the private key. The URL must be explicitly supplied via `--verser2-host-url`, `SCRAMJET_VERSER2_HOST_URL`, or `verser2.hostUrl` in the configuration file; the default URL alone does not activate managed mode. Set `cpmId` in the file instead of `--cpm-id` if preferred. Leave legacy `cpmUrl` and `platform.api` unset for this mode. Optionally add `--strict-platform-connection` to require the connection at startup and stop if reconnection is exhausted.

`--cpm-url` / `cpmUrl` remains a compatibility setting for existing legacy deployments; it is not the Verser2 host URL and is not needed for native managed startup. Do not expose a legacy HTTP listener for registration.

## Manual registration

If a Hub is already running, use the Manager API route documented by the active Manager version. This page intentionally avoids a hard-coded manual registration route until the v1/v2 Manager route documentation is generated from source.

## Managing registered Hubs

First configure the [Manager Verser2 profile](../cli/verser2-cli.md#profile-configuration) and probe its identity. List registered Hubs:

```bash
si hub list
```

View a Hub's status and load:

```bash
si hub info
```

Remove a Hub from the Manager:

```bash
si hub delete <hub-id>
```

## Hub identity

Each Hub should have a stable Hub identifier for operations and a Manager identifier. Set `--id` and `--cpm-id` and use the Verser2 settings described above.

If no Hub ID is provided, the Hub generates a random one. Using explicit IDs makes it easier to identify Hubs in the Manager's registry.

## Connection lifecycle

1. **Registration** — the Hub announces itself to the Manager with its capabilities and address.
2. **Heartbeat** — the Hub sends periodic heartbeat signals. The Manager marks a Hub as unhealthy if heartbeats stop.
3. **Command routing** — the Manager forwards deployment and control commands to the Hub.
4. **Deregistration** — when the Hub shuts down gracefully, it deregisters from the Manager. If a Hub disconnects unexpectedly, the Manager marks it as offline.

## MultiManager considerations

In a [MultiManager](overview.md#multimanager) setup, configure Hubs with the Manager/MultiManager Verser2 endpoint, Manager identifier, compatible routes and TLS policy.

Enrollment and lifecycle behavior depends on the deployed Manager/MultiManager configuration and should be reviewed with the generated config schema and verser2 settings. This documentation makes no automatic Hub-redirection, HA, or failover claim.

## Next steps

- [Run Sequences](../transform-hub/build-run.md) through the Manager.
- Use the [CLI](../cli/usage.md) to manage Hub connections.
- Review [deployment adapters](../deployment/process-adapter.md) for Hub runtime configuration.
