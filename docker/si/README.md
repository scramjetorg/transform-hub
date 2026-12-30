# SI command-line client

Candidate image, not yet published or runtime-verified. This is a one-shot
outbound client, running as UID/GID 10001. Persist `/var/lib/si` with matching
volume ownership to share a profile across invocations; never bake credentials
into the image. Mount a workspace separately when packaging a sequence.

```sh
docker run --rm --network scramjet-dev -v scramjet-si:/var/lib/si "$SI_IMAGE" config set apiUrl http://hub:8000/api/v1
docker run --rm --network scramjet-dev -v scramjet-si:/var/lib/si "$SI_IMAGE" hub info
```

No ports are exposed. Apply the target deployment's authentication and TLS
configuration; see `docker/sth/README.md` for Hub startup.
