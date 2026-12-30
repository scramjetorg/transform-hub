# SI command-line client

Choose an operator-supplied verified SI candidate digest for `linux/amd64`.
Debian is the default; Debian slim and Alpine are separate variants. No
candidate repository or stable availability is assumed.

```sh
SI_IMAGE='<repository>@sha256:<verified-digest>'
docker pull --platform linux/amd64 "$SI_IMAGE"
```

SI runs one command at a time as UID/GID 10001. Mount a writable volume at
`/var/lib/si` to reuse a profile, and mount TLS files read-only at `/run/tls`.
The client key must be a regular file owned by UID 10001 with mode 0600 or
stricter. Mount a workspace separately when packaging a sequence. No ports are
exposed by this image.

Set `SI_NETWORK` to an existing Docker network shared with the target, such as
the actual network created by your Compose project. The endpoint hostname must
resolve on that network and match the server certificate SAN. Alternatively,
create a network and connect the running server with a certificate-name alias:

```sh
docker network create scramjet-dev
docker network connect --alias manager.example.com scramjet-dev "$MANAGER_CONTAINER"
SI_NETWORK=scramjet-dev
MANAGER_URL=https://manager.example.com:2443
```

For a direct Hub, connect its container similarly with its certificate hostname
as the alias and set `HUB_URL` to that hostname on port 2444. The server must
listen on the network interface and its configured public URL and certificate
must match the chosen hostname. See the server setup links below.

The following configures native Verser2 for the embedded Manager on 2443. Set
`MANAGER_URL` to its reachable HTTPS URL and use the CA and client certificate
issued for this deployment. `brokerId` is a unique client peer ID; `expectedId`
is the actual Manager service ID. These defaults match the image's embedded
Manager unless it has been reconfigured.

Use a fresh, writable volume for this profile, with ownership suitable for UID
10001; choose a new volume name if one already exists.

```sh
SI_VOLUME=scramjet-si-manager
si_docker() { docker run --rm --platform linux/amd64 --network "$SI_NETWORK" -v "$SI_VOLUME:/var/lib/si" --mount "type=bind,src=$PWD/tls,dst=/run/tls,readonly" "$SI_IMAGE" "$@"; }
si_docker config set verser2.endpoint "$MANAGER_URL"
si_docker config set verser2.brokerId si.operator.broker
si_docker config set verser2.ingress.level space
si_docker config set verser2.ingress.expectedId cpm-manager
si_docker config set verser2.ingress.routeDomain manager.cpm-manager.scramjet.internal
si_docker config set verser2.tls.caFile /run/tls/server-ca.pem
si_docker config set verser2.tls.certFile /run/tls/client.pem
si_docker config set verser2.tls.keyFile /run/tls/client-key.pem
si_docker space info
```

For direct Hub ingress instead, use a separate fresh writable volume, and select
the Hub's reachable HTTPS URL on 2444, its actual service ID and its advertised
route domain. Set all TLS fields to the Hub's CA and authorized client pair:

```sh
SI_VOLUME=scramjet-si-hub
si_docker config set verser2.endpoint "$HUB_URL"
si_docker config set verser2.brokerId si.operator.broker
si_docker config set verser2.ingress.level hub
si_docker config set verser2.ingress.expectedId "$HUB_ID"
si_docker config set verser2.ingress.routeDomain sth.default.control.scramjet.internal
si_docker config set verser2.tls.caFile /run/tls/server-ca.pem
si_docker config set verser2.tls.certFile /run/tls/client.pem
si_docker config set verser2.tls.keyFile /run/tls/client-key.pem
si_docker api get /api/v2/ingress/identity
si_docker hub version
```

The primary MultiManager listener provides the embedded Manager's
`space` route, not a root `platform` route. See `docker/sth/README.md` and
`docker/multi-manager/README.md` for server setup.
See [SI usage](https://github.com/scramjetorg/transform-hub/blob/devel/docs-source/cli/usage.md)
and [Hub image](https://github.com/scramjetorg/transform-hub/blob/devel/docker/sth/README.md).
