# Candidate package export

## Local application builds

From the repository root, a clean `npm run build:docker` builds the default
Debian application group and runner images, staging the runner closure using
the repository npm. The existing `npm run build:docker:runners` and `npm run build:runner-images`
runner workflows remain separate. For applications only, without runner hooks:

```sh
node scripts/build-docker-apps.js
node scripts/build-docker-apps.js sth
node scripts/build-docker-apps.js multi-manager
```

The corresponding workspace commands are `npm run build:docker -w @scramjet/sth`
and `npm run build:docker -w @scramjet/multi-manager`. The helper uses the
repository-root Bake graph and builds locally; no intermediate push is needed.
Normal local builds provide canonical and historical compatibility tags. These
are local tags, not a claim that any version is available in a registry.

If supplying `CANDIDATE`, use an independently verified release-format bundle
for the same official repository, HEAD commit, tree and version as this checkout:

```sh
export CANDIDATE=/absolute/path/to/verified-bundle
node scripts/build-docker-apps.js
```

For local development with eligible uncommitted package runtime source edits, use
`node scripts/build-docker-apps.js --allow-dirty` (or add the flag after an
app selector). The snapshot excludes ignored files. An existing tracked
`docker/sth/sth.yaml` may also be edited with `--allow-dirty`; its captured
contents enter both the snapshot identity and the private Bake context. Deleting
it or replacing it with a symlink is not supported. Other Docker configuration,
recipes and build-control edits are not supported; commit those edits first. The
local-only build uses unique `localhost/scramjet-local` tags instead of normal
canonical or historical tags. It is incompatible with `CANDIDATE`; unset that
variable first. Do not treat those tags as release inputs. Alternatively,
`npm run build:docker -- --allow-dirty` builds only dirty app images, with a
notice that runner images are not rebuilt.

The app-only helper defaults to Debian. Select a variant or the full matrix
using `node scripts/build-docker-apps.js debian`,
`node scripts/build-docker-apps.js debian-slim`,
`node scripts/build-docker-apps.js alpine`, or
`node scripts/build-docker-apps.js matrix`; the same flags apply. All three
variants target `linux/amd64` and must use their matching package export.

## Export contents and replay

The scratch export is not an application image. Each linux/amd64 variant contains
independent production roots `si`, `multi-manager`, and `sth`, including their
generated manifests, locks, `node_modules/.bin`, notices and build metadata. Use
only with its matching Debian, Debian slim, or Alpine (musl) runtime; native
modules are not interchangeable. No workspace or compiler belongs in the export.

Each root is derived after lock audit and a full `npm ci` installation inspection.
Derivation version 1 records exact excluded root-relative paths in
`docker-build-metadata.json`: `tarballs/` for every variant, and, for Alpine,
`__pypackages__/` under each audited installed `@scramjet/runner-python` location,
including nested or aliased locations. The npm package and its other files remain.
Debian variants retain those Python files; the Hub image targets Node process sequences.

The relative `file:tarballs/...` paths in the frozen lock and manifest are retained,
but the export is not a self-contained npm replay bundle. To replay, use a fresh
directory on the matching target, copy its `package.json` and `package-lock.json`,
verify the original external immutable candidate bundle against its recorded bundle
checksums and candidate identities, and reconstruct `tarballs/` from that verified
bundle using the recorded candidate filenames and integrities. Run the recorded npm
version with `npm ci --omit=dev --ignore-scripts --strict-peer-deps`; do not run
`npm install` or regenerate the lock. The replay restores the full installation;
apply the recorded derivation exclusions afterwards to reproduce the exported payload.

After staging a verified release-format npm bundle, select the guarded helper
from the repository root:

```sh
export CANDIDATE=/absolute/path/to/verified-bundle
node scripts/build-docker-apps.js debian
```

Use `debian-slim`, `alpine`, or `matrix` instead of `debian`. The three variant
names are `debian`, `debian-slim`, and `alpine`; the default group is Debian.
These builds do not push. `CANDIDATE` is a named context mounted only
during resolution, not copied into the export. CI can override `HUB_DEBIAN`,
`HUB_DEBIAN_SLIM`, or `HUB_ALPINE` with a `docker-image://repository@sha256:...`
reference to the corresponding tested blank Hub when constructing IaC.

Bake is the source of truth for local builds; intermediate images need not be
pushed. To use a previously verified export as a BuildKit named context, select
the exact export digest for the same variant and platform as the runtime, e.g.
`--build-context packages=docker-image://<repository>@sha256:<verified-digest>`.
The digest must identify the tested export from the same candidate, not merely a
tag or an export built for another libc. Registry access and publication are not
implied by these instructions. See the [Bake graph](https://github.com/scramjetorg/transform-hub/blob/devel/docker/docker-bake.hcl).
