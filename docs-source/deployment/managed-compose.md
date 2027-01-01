---
id: deployment-managed-compose
title: Managed containers with Compose
---

# Managed containers with Compose

This example provides runtime mounts, not a turnkey control plane. Select
operator-supplied verified `linux/amd64` image digests of the same candidate and
variant; no candidate registry or stable availability is assumed. The default
variant is Debian; Debian slim and Alpine are separate variants.

```sh
export MM_IMAGE='<repository>@sha256:<verified-manager-digest>'
export HUB_IMAGE='<repository>@sha256:<verified-hub-digest>'
docker pull --platform linux/amd64 "$MM_IMAGE"
docker pull --platform linux/amd64 "$HUB_IMAGE"
```

Place `manager.json`, `hub.yaml`, `manager-tls/` and `hub-tls/` beside
`managed-compose.yaml`. Provision certificates and keys outside the images,
readable by UID 10001, with server SANs matching reachable names and authorized
client certificates. The read-only Hub TLS mount must contain both its server
identity and the client identity and CA needed to connect to the Manager. The
data volumes persist identity and state. See the [Manager image setup](https://github.com/scramjetorg/transform-hub/blob/devel/docker/multi-manager/README.md),
[Hub image setup](https://github.com/scramjetorg/transform-hub/blob/devel/docker/sth/README.md),
and [Connecting Hubs](../manager/connecting-hubs.md) for the actual config and
peer routes. Adapt DNS and certificate names to your deployment.
Private key files must be regular files readable by UID 10001. The Manager
server key must have mode exactly 0600; SI and Hub client keys must have mode
0600 or stricter. Ownership by UID 10001 is a suitable setup.

Native Verser2 attachment needs an explicit reachable Manager Verser2 host URL,
peer IDs and trust, but does not require legacy `cpmUrl` or `platform.api`.
Conversely, a deployment using separate legacy CPM registration needs a real,
privately reachable CPM registration endpoint and its own configuration; a
Verser2 URL is not that endpoint. Do not invent a CPM URL or expose the legacy
loopback HTTP listeners. Running containers alone does not prove registration,
inventory readiness, or routed requests.

```sh
docker compose -p scramjet-managed -f managed-compose.yaml config
docker compose -p scramjet-managed -f managed-compose.yaml up -d
docker compose -p scramjet-managed -f managed-compose.yaml ps
```

No host ports or Docker socket are published by default. To opt in to
host-loopback control ports, add `-f managed-ports.yaml` to **each** Compose
command; ensure certificates and advertised URLs match the actual access path.
For remote access use an explicitly configured private ingress, not an
unreviewed wildcard binding. Stop with `docker compose -p scramjet-managed -f
managed-compose.yaml down`; retain volumes unless deliberately deleting state.
