---
id: manager-docker-compose
slug: /manager/docker-compose
title: Run a Manager and Hubs with Docker Compose
---

# Run a Manager and Hubs with Docker Compose

This example starts the Docker MultiManager image with its embedded Manager and a direct Hub. They start independently: adding a connected Hub requires deployment-specific private CPM registration and Verser2 peer configuration described in [Connecting Hubs](connecting-hubs.md). Running containers alone do not prove registration or routing.

## Prerequisites

- Set `MM_IMAGE` and `HUB_IMAGE` to the corresponding built images. The Hub image uses the process adapter and runs Node sequences; it does not require the Docker socket.
- Provision separate server certificates and keys, client-auth CAs, and an authorized client certificate and key. Each server certificate SAN must match the hostname in the URL clients use. Use an established PKI and protect keys.
- Set `MANAGER_URL` to the reachable Manager HTTPS URL on 2443. The Hub URL uses 2444. Resolve the names from the client and the containers that need them.
- Place the Manager files in `./manager-tls` and Hub files in `./hub-tls` with names shown below. Mount them read-only and make them readable by UID 10001. Give the named data volumes suitable ownership for that user.

The legacy Manager REST and CPM registration surfaces are private integration only. A deployment-supplied private CPM URL is separate from the Verser2 URL and must not be used as an `si` endpoint. Do not publish the legacy HTTP listeners; the Hub's port 8000 is lower-security HTTP for private localhost/development only.

## Configure and start

Save this Hub configuration as `hub.yaml`, replacing the public URL with the reachable Hub DNS name and port 2444. If you set an explicit Hub ID, retain it for the client profile; otherwise obtain the actual configured/generated ID from the deployment.

```yaml
runtimeAdapter: process
host:
  hostname: 127.0.0.1
verser2:
  controlIngress:
    enabled: true
    caFile: /run/tls/server-ca.pem
    host:
      bindHost: 0.0.0.0
      bindPort: 2444
      publicUrl: https://hub.example.com:2444
      tls:
        certFile: /run/tls/server.pem
        keyFile: /run/tls/server-key.pem
        clientAuthCaFile: /run/tls/client-ca.pem
        mtlsRequired: true
```

Save the following as `compose.yaml`. The Manager image's built-in configuration starts `cpm-manager`; do not replace it without retaining the embedded Manager, loopback REST binding and mTLS settings.

```yaml
services:
  manager:
    image: "${MM_IMAGE:?set MM_IMAGE}"
    init: true
    command:
      - --config
      - /opt/scramjet/etc/scramjet/multi-manager.json
      - --verser2-host-public-url
      - "${MANAGER_URL:?set MANAGER_URL}"
      - --verser2-host-cert-file
      - /run/tls/server.pem
      - --verser2-host-key-file
      - /run/tls/server-key.pem
      - --verser2-host-client-auth-ca-file
      - /run/tls/client-ca.pem
    ports:
      - "2443:2443"
    volumes:
      - ./manager-tls:/run/tls:ro
      - manager-data:/var/lib/scramjet
  hub:
    image: "${HUB_IMAGE:?set HUB_IMAGE}"
    init: true
    command: ["--config", "/run/hub.yaml"]
    ports:
      - "2444:2444"
    volumes:
      - ./hub.yaml:/run/hub.yaml:ro
      - ./hub-tls:/run/tls:ro
      - hub-data:/var/lib/scramjet
volumes:
  manager-data:
  hub-data:
```

```sh
docker compose -f compose.yaml config
docker compose -f compose.yaml up -d
docker compose -f compose.yaml ps
docker compose -f compose.yaml logs --tail=100 manager hub
```

The example publishes only the mTLS control ports. Adapt network access and firewall rules to your environment. For managed operation, add the private CPM and peer configuration to the Hub deployment; verify registration and inventory readiness through the Manager before routing work. Do not assume the Manager is ready merely because the container is running.

## Use `si`

Configure the [Manager profile](../cli/verser2-cli.md#profile-configuration): use `space`, expected ID `cpm-manager`, and route `manager.cpm-manager.scramjet.internal`. The primary listener does not expose a root `platform` route. Probe identity and version as shown there, then list connected Hubs with `si hub list` and select the intended Hub with `si hub use <id>` before deploying.

Alternatively use the [direct Hub profile](../cli/verser2-cli.md#profile-configuration), with `hub` ingress, the exact Hub ID and default route `sth.default.control.scramjet.internal`. Direct access does not traverse to the Manager. Both profiles require the deployment's CA and authorized client certificate and key. Commands without a native v2 capability fail instead of falling back to HTTP.

After selecting a target and packaging a Sequence, use the supported CLI commands:

```sh
si sequence deploy ./my-sequence.tar.gz
si instance list
si instance log <instance-id>
si instance stop <instance-id> 10000
```

See [CLI usage](../cli/usage.md) and [Build and run workflows](../transform-hub/build-run.md) for additional operations.

## Stop

```sh
docker compose -f compose.yaml down --remove-orphans
```

Add `--volumes` only when you intend to delete the named volumes and their data.
