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

## Legacy automatic registration

The v1-era CPM registration flow requires both a CPM identifier and a deployment-supplied **private** CPM registration URL. This URL is not the Verser2 endpoint. Configure both independently, including deployment-specific peer identity and TLS settings; the following is a fragment, not a complete TLS configuration:

```bash
sth --cpm-id production-node-1 \
  --cpm-url "$PRIVATE_CPM_URL" \
  --verser2-host-url "$MANAGER_URL"
```

The Hub sends a registration request on startup and uses the Verser2 host URL for transport connectivity. Supply the Manager URL on port 2443, server CA, authorized client certificate and key, and peer configuration as required by the deployment. Never publish the legacy Manager REST endpoint to make registration work.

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

Each Hub should have a stable Hub identifier for operations and, when using legacy CPM registration, a CPM registration identifier. Set `--id` and use the private CPM and Verser2 settings described above.

If no Hub ID is provided, the Hub generates a random one. Using explicit IDs makes it easier to identify Hubs in the Manager's registry.

## Connection lifecycle

1. **Registration** — the Hub announces itself to the Manager with its capabilities and address.
2. **Heartbeat** — the Hub sends periodic heartbeat signals. The Manager marks a Hub as unhealthy if heartbeats stop.
3. **Command routing** — the Manager forwards deployment and control commands to the Hub.
4. **Deregistration** — when the Hub shuts down gracefully, it deregisters from the Manager. If a Hub disconnects unexpectedly, the Manager marks it as offline.

## MultiManager considerations

In a [MultiManager](overview.md#multimanager) setup, Hubs should be configured with the Manager/MultiManager Verser2 endpoint and TLS policy, plus a separate private CPM registration URL when required.

Enrollment and lifecycle behavior depends on the deployed Manager/MultiManager configuration and should be reviewed with the generated config schema and verser2 settings. This documentation makes no automatic Hub-redirection, HA, or failover claim.

## Next steps

- [Run Sequences](../transform-hub/build-run.md) through the Manager.
- Use the [CLI](../cli/usage.md) to manage Hub connections.
- Review [deployment adapters](../deployment/process-adapter.md) for Hub runtime configuration.
