# SI command-line client

SI runs one command at a time as UID/GID 10001. Mount a writable volume at
`/var/lib/si` to reuse your profile between runs. Mount a workspace separately
when packaging a sequence.

```sh
docker run --rm --network scramjet-dev -v scramjet-si:/var/lib/si "$SI_IMAGE" config set apiUrl http://hub:8000/api/v1
docker run --rm --network scramjet-dev -v scramjet-si:/var/lib/si "$SI_IMAGE" hub info
```

No ports are exposed. Apply the target deployment's authentication and TLS
configuration; see `docker/sth/README.md` for Hub startup.
