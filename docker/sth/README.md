# Blank Transform Hub

Candidate image, not yet published or runtime-verified. Runs as UID/GID 10001
with the process adapter and no startup manifest. Node process sequences are the
initial target; Python and Bun support is not claimed. The default sequence
store is `/var/lib/scramjet/.scramjet_sequences`; persist it with suitable
volume ownership, or select a different path using `--sequences-root`.

```sh
docker run --rm --init -p 127.0.0.1:8000:8000 "$HUB_IMAGE" --runtime-adapter=process --hostname=0.0.0.0 --port=8000
```

REST defaults to port 8000; runner callback 8001 and Verser2 2444/2445 are
separate listeners and are not published by default. Configure authentication,
TLS, bind addresses and advertised endpoints before exposing services. No Docker
socket is required for the process adapter. See `docker/sth-iac/README.md` for
declarative startup.
