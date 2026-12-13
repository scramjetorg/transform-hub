# Scramjet Transform Hub Changelog

This is the changelog for Scramjet Transform Hub. It holds only notable commits, others are grouped without commit info.

## [2.4.0] - Current release

### Changed

- Manager now uses `aws-lite` for S3-compatible sequence storage and supports RustFS as a storage backend.
- Updated dependencies and adapted to their newer APIs.

### Fixed

- Return a clear error when a Hub v1 RPC target is unavailable.
- Handle failures in locally routed response streams without leaving requests hanging.

## [2.3.2]

### Changed

- Updated dependencies with compatible security and maintenance fixes.
- Added `SCRAMJET_HOME` support to select CLI configuration and session storage independently of the user's home directory.

### Fixed

- Prevented partial JSON reads during concurrent CLI commands by writing profile and global configuration files atomically.

## [2.3.0]

### Features
- Added instance-owned runtime manifest publication and retrieval through HubClient v2, with per-instance revisions and audited publication, update, and removal changes.
- Added an abortable, snapshot-first HubClient v2 watch for sequence, instance, topic, and health inventory, with ordered linked changes and explicit terminal loss/overflow detection.
- Added prompt local cleanup for explicit close, iterator termination, and AbortSignal cancellation; callers can observe watch connection health separately from watched Hub health.

### Changed
- Aligned the Verser2 guest SDK to 0.9.3 across Node, Bun, and Python runtimes.
- Raised the Python runner minimum supported version to Python 3.11; Python 3.9 and 3.10 are no longer supported.

### Fixed
- Improved runner route readiness and health recovery when a supervised runner restarts.

## [2.2.1] - 2026-10-02

### Fixed
- Fixed Verser2 guest stream capacity and lease configuration.

## [2.2.0] - 2026-09-26

## [2.1.0] - 2026-09-07

### Features
- Added raw and contract-bound typed clients for v2 instance RPC endpoints, including streaming request and response support.
- Added Host forwarding for arbitrary v2 RPC methods and application payloads.

### Changed
- Disabled ANSI log colors by default; `--colors`/`--no-colors` now explicitly controls output without overriding configured values when omitted.
- Improved CI coverage reporting, restricted trusted workflow branches, and parallelized BDD validation.

### Fixed
- Hardened deep configuration merging against prototype-pollution keys while preserving safe extension merging.

> Compatibility caveat: `@scramjet/rest-api2` now treats exported `RestAPI2.RpcRequest` and `RpcResponse` as opaque (`unknown`), so consumers accessing their former envelope fields must update.

## [Pre-2.0.0]

This is a historical release record of completed work and is not an npm publication or release.

### 2024-03

## Features

* Added CLI topic-create connection handling and completed the topic service-discovery routing path.
* Added runtime-configurable log levels for runners and CSI, including protocol messages, DTO validation, and logger support.
* Passed development environment variables through the process runner.

## Changed

* Improved space-client response handling and Kubernetes behavior when a pod no longer exists.

## Fixed

* Fixed null CSI configuration handling.
* Fixed reconnect logging and a runner memory leak, including output-stream error handling.
* Updated the `follow-redirects` dependency to address its security and maintenance fixes.

### 2024-04

## Fixed

* Corrected post-rebase dependency and adapter package state so the workspace could be rebuilt reliably.
* Fixed HTTP response handling that could attempt to send headers twice.
* Preserved the Kubernetes pod-not-found fix through its merged regression coverage.

### 2024-10

## Changed

* Split Docker, Kubernetes, and process adapters out of the main STH package and gave each adapter its own package boundary.
* Moved adapter defaults and runtime-adapter options out of the general STH configuration into adapter-owned configuration modules.
* Added lazy Kubernetes-client loading and reduced adapter memory footprint during initialization.
* Improved adapter initialization, package identification, and build integration across source and Docker workflows.

## Fixed

* Fixed Dockerode integration and runner Docker builds after the adapter refactor.
* Fixed reconnect logging and memory handling in Host, runner, and CSI paths.
* Fixed platform compilation and refapp locations used by the E2E suite.
* Updated CI workflows and lockfiles for the refactored adapter packages.

### 2024-11

## Changed

* Improved runtime configuration construction and added browser custom-agent support to the client utilities.
* Added a Docker build context for producing Transform Hub packages more quickly.

## Fixed

* Fixed adapter detection and schema-validation typings after the configuration refactor.

### 2025-01

## Changed

* Reworked deprecated dependency usage and Kubernetes client handling for current supported package versions.
* Updated dependency metadata and lockfiles while preserving the adapter package boundaries.

## Fixed

* Removed deprecated package references that caused installation and build failures.

### 2025-02

## Features

* Added RPC expose forwarding with route strategies, instance integration, and an initial API-server BDD fixture.
* Added CRUD handler registration and expanded RPC-focused integration tests.

## Changed

* Added a working STH RPC configuration and moved the BDD support utilities to `tsx`.
* Added an opt-in switch to disable automatic runner reconnection.
* Removed the legacy Verser export from the active type surface.

## Fixed

* Updated the repository and refapp dependencies for Node 18 compatibility.
* Hardened RPC forwarding, instance routing, and runner wiring through iterative integration fixes.

### 2025-03

## Features

* Added file-backed local storage for sequences and runners, with configurable storage paths and storage protocol messages.
* Added a CouchDB storage adapter, configuration, lifecycle cleanup, and adapter unit tests.
* Refactored Host and CSI APIs into independently testable handlers and controllers.

## Changed

* Added the API server to runner Docker builds and synchronized package dependencies for the new storage and API surfaces.
* Improved local-storage documentation and type ownership for storage adapters.

## Fixed

* Corrected storage adapter imports, naming, async length handling, initialization, and package dependency placement.
* Removed redundant local-storage selection and noisy data-receive logging.

### 2025-04

## Features

* Added Kubernetes pod tags and Docker runner-image export support.
* Exposed RPC clients through InstanceClient and expanded API-server forwarding capabilities.

## Changed

* Moved sequence package identification and adapter dependency utilities into `adapters-common`.
* Reworked adapter packaging to use the tar module and shared package-identification logic.

## Fixed

* Fixed numeric error-code serialization and prevented API request responses from being printed unintentionally.
* Restored missing tags from configuration and repaired the linter/tooling integration.

### 2025-05

## Features

* Added Kubernetes readiness reporting, explicit host exposure, and improved IP selection for process and Kubernetes runners.
* Added a local BPMux fork and upgraded the verser2 integration with reconnection and cleanup handling.
* Added Node 22 validation, TypeScript-mode runner support, and the `frame-stream` package for shared framing.

## Changed

* Reduced health-reporting CPU use and made CPM disconnection and instance cleanup safer.
* Exposed ManagerClient from the shared types and reorganized Host domain types for clearer boundaries.

## Fixed

* Fixed Kubernetes adapter configuration, build/runtime errors, full-stack error reporting, and cleanup after host exit.

### 2025-06

## Changed

* Updated Dockerfiles and runtime images to Node 22 Bookworm Slim.
* Added the initial STH-side Space Events implementation.
* Tuned monitoring intervals to reduce unnecessary health traffic.

## Fixed

* Fixed monitoring cadence and follow-up adapter/runtime integration issues from the Node 22 migration.

### 2025-07

## Fixed

* Fixed tag iteration in Hub operations.

### 2026-02

## Fixed

* Added credential refresh and fresh API-client creation after Hub API requests begin returning 401 responses.
* Improved logging while failing adapter pods are removed.

### 2026-05

## Features

* Added stable startup naming and required-restart handling for Hosts, sequences, and instances, with BDD coverage.
* Delivered runner-node spawn isolation with a separate Node runtime wrapper, process executor, lifecycle observers, stream forwarding, and extensive protocol tests; exposed API/AppContext work remained deferred.
* Added BDD runner containerization and safe execution fixtures for runner-node completion, errors, streaming, and harness timeouts.

## Changed

* Added split-runner transport contracts, ordering/lifecycle specifications, metadata boot configuration, and safe host-input channel closure.

## Fixed

* Fixed runner-node handshakes, PING emission, exit tracking, and forward-handler compatibility during the runtime split.

### 2026-06

## Features

* Added `@scramjet/sequence-test`, a scoped test-runner-agnostic sequence harness with lifecycle, input/output, monitoring, logs, API requests, fixtures, and Hub/context assertions.
* Added richer targeted Hub-harness behavior for package metadata, API calls, topics, RPC, lifecycle, events, local storage, logging, and exposed API registration.
* Created `@scramjet/config` with Zod-backed config files, JSON/YAML loading, environment and CLI precedence, masked output, and typed validation errors.
* Replaced direct Commander usage with Scramjet-owned runtime option registries and added an invariant guard against reintroducing it.
* Added `@scramjet/api-router` and `@scramjet/rest-api2` as schema-aware routing, OpenAPI, transport, and generic-client foundations.
* Delivered the API revamp across Host, Manager, and MultiManager with v2 route contracts and bindings while preserving v1 compatibility.
* Finalized the public Root → Space → Hub → Instance v2 route tree and fluent clients, including runtime binding and OpenAPI coverage guards.
* Added v2 health/readiness, aggregation metadata, host identity, sequence clients, and `hubClient()`/`spaceClient()` AppContext accessors while retaining legacy accessors.
* Added full API Verser2 forwarding for v2 instance RPC, trusted downward tunnels, authorized upward route resolution, header sanitization, and configurable waiting streams.
* Upgraded Verser2 integration to native 308 redirects and upstream Host federation, with an isolated routing BDD gate.
* Removed active legacy Verser/BPMux callsites, migration modes, socket transport paths, and active dependencies; standalone legacy packages remain buildable.
* Added public npmjs resolution for Verser2 packages and removed public GitHub Packages token requirements.
* Added runtime-neutral, sequence-author, and API-facing type packages through the typings split, while retaining `@scramjet/types` as a deprecated compatibility barrel.
* Added local AppContext fixtures, sequence-test validation commands, and full AppContext BDD coverage, including cross-hub topic forwarding fixes.
* Added Python runner scaffolding, protocol modules, pytest infrastructure, golden parity fixtures, and sequence-format parity; end-to-end Python BDD/refapp completion remained pending.
* Added Bun runner scaffolding, boot-config validation, executor selection, and Node-delegating wrapper parity tests; end-to-end Bun BDD completion remained pending.

## Changed

* Migrated repository linting and formatting from ESLint/Prettier to Biome, with bounded parallelism and memory-safe AVA defaults.
* Added supported AVA and BDD runners with memory limits, Docker-default BDD execution, bounded process cleanup, leak detection, and documented safe commands.
* Added STH configuration/startup JSON schemas and agentic usage guidance for headless sequence deployment.
* Replaced the old documentation pipeline with prose-first `docs-source/`, curated references, generated READMEs, API v2 references, CLI references, and deterministic exports.
* Added runner host identity derivation from stable Host IDs to prevent multi-STH broker collisions.
* Added Manager aggregation registration ordering, rollback cleanup, communication-ready inventory snapshots, raw/wrapped event normalization, and Kubernetes BDD regression coverage.
* Established the supported Verser2 topology of runtime wrappers through the STH-local Host, with separate trust domains, inline CA handoff, and explicit unsupported route classes.

## Fixed

* Fixed API route trust and spoofing boundaries, route-domain handling, response forwarding, and external upward 308 behavior.
* Fixed Host/Manager/MultiManager readiness and aggregation state so inventory and health summaries remain deterministic.
* Fixed AppContext event visibility, local-storage monitoring/control roundtrips, exposed API lifetime metadata, and standalone local-space routing.

### 2026-07

## Features

* Completed the cleanup roadmap by retiring proven-dead documentation/refapp surfaces, replacing stale Python refapps with local fixtures, and recording retained compatibility boundaries.
* Added deterministic documentation indexes, controlled-deployment CSR enrollment guidance and commands, and Manager pre-test typechecking with hardened command diagnostics.

## Changed

* Moved generated documentation ownership to `docs/`, protected README synchronization, and separated Hub and Manager product/security documentation.
* Completed Python sequence contract documentation and parity validation, while explicitly retaining deferred local-only AppContext capabilities and future Python BDD/refapp work.

## Fixed

* Hardened BDD teardown with current-run process scoping, awaited TERM-to-KILL escalation, temporary cleanup, and opt-in leak failure.

## [2.0.0] - 2026-07-30

Repository-scoped release record for the 2.0.0 baseline assembled on 2026-07-30
(commit `db54d058fb4d71dca958272ca67fccff793a9970`).  This section documents the
aligned package set, MIT license migration, breaking changes, and material
highlights since the 1.0.1 release.  It is not an npm publication or GitHub
release; see the appendix for the tracked inventory boundary.

### Release scope and aligned package set

The 2.0.0 candidate set aligns the following included first-party `@scramjet/*`
workspaces to version 2.0.0 under the MIT license.  Excluded packages retain
their existing versions and licensing.

| Package(s) | Prior version | License change | 2.0.0 disposition |
| --- | --- | --- | --- |
| `@scramjet/sth`, `@scramjet/cli` | 1.1.0 | AGPL-3.0 → MIT | 2.0.0, MIT |
| `@scramjet/manager`, `@scramjet/multi-manager` | 0.35.1 | AGPL-3.0 → MIT | 2.0.0, MIT |
| `@scramjet/host`, `@scramjet/pre-runner` | 1.1.0 | AGPL-3.0 → MIT | 2.0.0, MIT |
| `@scramjet/runner`, `@scramjet/runner-node`, `@scramjet/runner-bun` | 1.1.0 | MIT (retained) | 2.0.0, MIT |
| `@scramjet/api-client`, `@scramjet/client-utils`, `@scramjet/sequence-test` | 1.1.0 | MIT (retained) | 2.0.0, MIT |
| `@scramjet/config`, `@scramjet/rest-api2`, `@scramjet/api-router`, `@scramjet/api-server` | 1.1.0 | AGPL-3.0 → MIT | 2.0.0, MIT |
| `@scramjet/api-types`, `@scramjet/runtime-types`, `@scramjet/sequence-types`, `@scramjet/types` | 1.1.0 | AGPL-3.0 → MIT | 2.0.0, MIT |
| `@scramjet/symbols`, `@scramjet/model` | 1.1.0 | AGPL-3.0 → MIT | 2.0.0, MIT |
| `@scramjet/utility`, `@scramjet/telemetry` | 1.1.0 | ISC → MIT | 2.0.0, MIT |
| `@scramjet/adapters`, `@scramjet/adapters-common`, `@scramjet/adapter-docker`, `@scramjet/adapter-kubernetes`, `@scramjet/adapter-process` | 1.1.0 | AGPL-3.0 → MIT | 2.0.0, MIT |
| `@scramjet/load-check`, `@scramjet/monitoring-server`, `@scramjet/obj-logger`, `@scramjet/logger`, `@scramjet/module-loader` | 1.1.0 | AGPL-3.0 → MIT | 2.0.0, MIT |
| `@scramjet/middleware-api-client`, `@scramjet/multi-manager-api-client` | 1.1.0 | AGPL-3.0 → MIT | 2.0.0, MIT |
| `@scramjet/runner-python` | — | — | 2.0.0, MIT (release target) |
| `scramjet-bdd` | 1.1.0 | ISC → MIT | Version/publish excluded; MIT metadata only |

**Excluded from the 2.0.0 set** (preserved at prior version and license):

| Package | Preserved version | License |
| --- | --- | --- |
| `@scramjet/verser` | 1.1.0 | AGPL-3.0 |
| `@scramjet/bpmux` | 9.0.0 | MIT (upstream-derived) |
| `@scramjet/frame-stream` | 5.0.0 | MIT (upstream-derived) |

### MIT license migration

The license for included first-party packages has migrated from
AGPL-3.0 (or, in the case of `@scramjet/utility`, `@scramjet/telemetry`, and
`scramjet-bdd`, ISC) to the MIT license.  Packages that were already MIT
retain their existing terms.

Each migrated package includes an updated `LICENSE` file and MIT notice.
Upstream-derived packages (`@scramjet/bpmux`, `@scramjet/frame-stream`)
preserve their existing attributions.  The `scramjet-bdd` test-only workspace
receives MIT metadata and a notice file without entering the 2.0.0 version or
publish set.

### Runner Python release target

`@scramjet/runner-python` is included in the 2.0.0 release set as a publishable package target
under the MIT license.  The package includes:

- Python sequence protocol modules and contract documentation
- Pytest infrastructure and golden-parity fixtures
- Sequence-format parity validation
- Python sequence contract documentation and parity validation (2026-07)

### Breaking changes and migration guidance

1. **Adapter package split** — Docker, Kubernetes, and process adapters moved
   out of `@scramjet/sth` into their own packages
   (`@scramjet/adapter-docker`, `@scramjet/adapter-kubernetes`,
   `@scramjet/adapter-process`) with a shared `@scramjet/adapters-common`
   dependency.  Imports from the STH package must be updated to reference the
   adapter-specific packages.

2. **Legacy Verser/BPMux removal** — Active callsites for the original Verser
   and BPMux transports have been removed.  Standalone legacy packages remain
   buildable.  Users depending on the legacy transport layer must migrate to
   Verser2.

3. **Commander replacement** — Direct Commander usage has been replaced with
   Scramjet-owned runtime option registries (`@scramjet/config`).  Argument
   parsing across STH, CLI, and runner surfaces now uses the new option
   registry.  An invariant guard prevents reintroduction of Commander.

4. **Lint/format tooling migration** — ESLint and Prettier have been replaced
   by Biome across the repository.  Legacy ESLint configurations are no longer
   maintained.

5. **Type package deprecation** — `@scramjet/types` is deprecated in favor of
   the split type packages:
   - `@scramjet/runtime-types` for runtime-neutral contracts
   - `@scramjet/sequence-types` for sequence-author types
   - `@scramjet/api-types` for API DTOs and client stubs

   Existing imports continue to resolve through the compatibility barrel.

6. **Manager and MultiManager version alignment** — Both packages have been
   aligned from 0.35.1 to 2.0.0.  Internal `@scramjet/manager: ^0.35.1`
   dependency references are updated to `^2.0.0`.

### Shipped track highlights

The following material work was completed between the 1.0.1 release
(2024-03-13) and this 2.0.0 baseline.  See the Pre-2.0.0 section above for
the full historical record.

- **2024-10/11**: Docker, Kubernetes, and process adapters split from STH
- **2025-02/05**: RPC/API/storage foundations, Node 22 support, local BPMux
  fork, frame-stream package
- **2026-05**: Runner-node isolation, process executor, lifecycle/stream
  forwarding, BDD runner-container fixtures
- **2026-06**: Sequence-test and Config packages, Commander replacement,
  API v2 and Verser2 topology, typings split, Biome migration,
  memory-safe tooling (AVA/BDD memory guards), Python and Bun runner
  scaffolding
- **2026-07**: Cleanup roadmap, documentation ownership migration,
  Python sequence contract documentation, BDD teardown hardening

### Acknowledgments

This release includes contributions from: @patuwwy, @piotrek6641, @gzukowski,
@a-tylenda, @alicja-gruzdz, @karoltylenda, @MichalCz, @ErykSol, @S4adam,
@mcdominik, @tomekcrm, @kociolekscramjet, @daro1337, @Tatarinho, @gierwialo,
@RayNawfal, and dependabot.

The 2.0.0 alignment and MIT licensing migration were prepared on behalf of the
Scramjet organization.

### Appendix: Source and package-version evidence

- **1.0.1 release point**: Commit
  `7f97c217b958bb8723d390d5d75336cf38361392` (tag `v1.0.1`,
  2024-03-13T11:38:48Z)
- **Pre-2.0.0 baseline**: Commit
  `db54d058fb4d71dca958272ca67fccff793a9970` (2026-07-30T00:16:50Z)
- **Range**: 967 commits between release points; 271 first-parent commits
- **Track inventory**:
  `conductor/archive/release_2_0_0_package_alignment_mit_license_20260729/inventory.md`
  — reconciled package boundary, excluded packages, release tooling safeguards
- **Release history evidence**:
  `conductor/archive/release_2_0_0_package_alignment_mit_license_20260729/release-history.md`
  — curated evidence from the Pre-2.0.0 historical entries and git history

## [1.0.1] - 2024-03-13

## Fixed

* Add logs to trace missing exit code by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/1059>

## [1.0.0] - 2024-03-08

## Features

* Runner Reconnect: Connection Process Revamp by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/900>
* Py runner reconnect by @piotrek6641 in <https://github.com/scramjetorg/transform-hub/pull/959>
* Allow to get binary output from `/output` by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/1029>
* Store clear with prune by @gzukowski in <https://github.com/scramjetorg/transform-hub/pull/1036>

## Fixed

* [Fix] Log objects in one line by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/1052>
* [Fix] Runner log by @a-tylenda in <https://github.com/scramjetorg/transform-hub/pull/1050>
* [Fix] Refapps update after release 0.26.0 by @a-tylenda in <https://github.com/scramjetorg/transform-hub/pull/1048>

## [0.39.3] - 2024-02-15

## Fixed

* Allow to omit expect header in topic by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/1045>

## [0.39.2] - 2024-02-13

## Fixed

* Remove docs for manager-api-client by @alicja-gruzdz in <https://github.com/scramjetorg/transform-hub/pull/1038>
* Move enums from @types to @symbols by @alicja-gruzdz in <https://github.com/scramjetorg/transform-hub/pull/1041>
* Fix HTTP vs HTTPS issue in clients  by @alicja-gruzdz in <https://github.com/scramjetorg/transform-hub/pull/1040>

## [0.39.1] - 2024-02-12

## Features

* [TEST CLI] Test Reading App Config in Python Sequence by @karoltylenda in <https://github.com/scramjetorg/transform-hub/pull/1030>

## Fixed

* [FIX] topic list command by @karoltylenda in <https://github.com/scramjetorg/transform-hub/pull/1031>
* [FIX] Cyclic dependency in api-client and manager-client by @a-tylenda in <https://github.com/scramjetorg/transform-hub/pull/1034>

## [0.39.0] - 2024-02-06

## Features

* Send 100 Continue when ready to receive topic downstream by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/1010>
* Event Hub by @MichalCz in <https://github.com/scramjetorg/transform-hub/pull/1012>
* Added alias to delete hub by @karoltylenda in <https://github.com/scramjetorg/transform-hub/pull/1017>
* [CLI TEST] Error handling when sequence is uploaded by @karoltylenda in <https://github.com/scramjetorg/transform-hub/pull/1022>
* [CLI TEST] siseq-startup-config by @karoltylenda in <https://github.com/scramjetorg/transform-hub/pull/1025>

## Fixed

* Remove cpu-features and systeminformation modules by @MichalCz in <https://github.com/scramjetorg/transform-hub/pull/532>
* Type change in order to achieve coherent structure for displaying by @gzukowski in <https://github.com/scramjetorg/transform-hub/pull/960>
* Python Runner: Topics provided on runtime by @RayNawfal in <https://github.com/scramjetorg/transform-hub/pull/1023>
* Fix this.space.getHostClient when using custom Agent by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/1021>
* Do not create or commit .nojekyll files by @alicja-gruzdz in <https://github.com/scramjetorg/transform-hub/pull/1016>

## [0.37.0] - 2023-11-27

## Features

* [TEST CLI] Feat/Instance restart  by @karoltylenda in <https://github.com/scramjetorg/transform-hub/pull/965>
* [CLI] Add `si seq start <seq-id> --inst-id` to CLI command by @a-tylenda in <https://github.com/scramjetorg/transform-hub/pull/966>
* Add option to provide file with arguments to start/deploy sequence by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/971>
* Feat/cli yaml config by @piotrek6641 in <https://github.com/scramjetorg/transform-hub/pull/980>
* Example configs by @a-tylenda in <https://github.com/scramjetorg/transform-hub/pull/968>
* add create and remove new profile by @karoltylenda in <https://github.com/scramjetorg/transform-hub/pull/975>
* GPU in Python Runner (docker) by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/928>
* [CLI]add path option to si init by @karoltylenda in <https://github.com/scramjetorg/transform-hub/pull/989>
* Pagination-support by @gzukowski in <https://github.com/scramjetorg/transform-hub/pull/949>
* [CLI TEST] si init by @karoltylenda in <https://github.com/scramjetorg/transform-hub/pull/990>
* Set default runner envs with `--runner-envs` STH param by @piotrek6641 in <https://github.com/scramjetorg/transform-hub/pull/986>

## Fixed

* [FIX] Instance ID replacement in `si inst restart -` by @a-tylenda in <https://github.com/scramjetorg/transform-hub/pull/963>
* Bump @babel/traverse from 7.20.13 to 7.23.2 by @dependabot in <https://github.com/scramjetorg/transform-hub/pull/964>
* fix variable name by @piotrek6641 in <https://github.com/scramjetorg/transform-hub/pull/967>
* [CLI] Remove session configs with write access by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/970>
* Show Node version on Host start by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/974>
* Auto set content-type in PANG by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/972>
* Fix ObjLogger arguments reference by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/973>
* Fix logging circular args by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/977>
* Set Node to 18 in STH and Runner Dockerfiles by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/979>
* Change node in workflow and as default input from 16 to 18 by @tomekcrm in <https://github.com/scramjetorg/transform-hub/pull/981>
* [FIX] Add missing hostClient types by @a-tylenda in <https://github.com/scramjetorg/transform-hub/pull/982>
* Fix linting and duplicated code by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/984>
* [FIX] add missed description by @karoltylenda in <https://github.com/scramjetorg/transform-hub/pull/992>
* Change in makeRequest method by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/991>
* Small cleanup in host and runner logs by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/995>

## [0.36.1] - 2023-10-02

## Fixed

* Add missing dependency in STH Dockerfile by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/956>

## [0.36.0] - 2023-09-25

## Features

* Monitoring Server by @piotrek6641 in <https://github.com/scramjetorg/transform-hub/pull/944>

## Fixed

* Disconnect Hub errors enum + types by @piotrek6641 in <https://github.com/scramjetorg/transform-hub/pull/941>
* Fix runner exit by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/951>
* Bump systeminformation from 5.21.4 to 5.21.7 by @dependabot in <https://github.com/scramjetorg/transform-hub/pull/950>
* Fix build docs for ModuleLoader and MonitoringServer by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/953>

## [0.35.3] - 2023-09-04

## Features

* Delete hub in Client/CLI by @piotrek6641 in <https://github.com/scramjetorg/transform-hub/pull/927>
* Display space version by @piotrek6641 in <https://github.com/scramjetorg/transform-hub/pull/909>
* Feat/get sequence by @piotrek6641 in <https://github.com/scramjetorg/transform-hub/pull/919>
* Feat/remove config logs by @piotrek6641 in <https://github.com/scramjetorg/transform-hub/pull/923>

## Fixed

* Remove redundant files by @a-tylenda in <https://github.com/scramjetorg/transform-hub/pull/929>
* Bump protobufjs from 6.11.3 to 6.11.4 by @dependabot in <https://github.com/scramjetorg/transform-hub/pull/931>
* Fix workflows - delete node14 and step to install pigz by @tomekcrm in <https://github.com/scramjetorg/transform-hub/pull/938>
* Show HTTP status/code returned by platform by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/934>
* Fix CLI not to read space state when it's not needed by @MichalCz in <https://github.com/scramjetorg/transform-hub/pull/930>
* Fix topic streaming bug by @MichalCz in <https://github.com/scramjetorg/transform-hub/pull/932>
* Update tips in hub logs by @a-tylenda in <https://github.com/scramjetorg/transform-hub/pull/943>
* Changes in types and messages by @gzukowski in <https://github.com/scramjetorg/transform-hub/pull/926>

**Full Changelog**: <https://github.com/scramjetorg/transform-hub/compare/v0.35.2...v0.35.3>

## [0.35.2] - 2023-07-26

## Features

* Feat/all sequences by @gzukowski in <https://github.com/scramjetorg/transform-hub/pull/903>

## [0.35.1] - 2023-07-21

## Features

* option to revoke all keys using --all flag by @piotrek6641 in <https://github.com/scramjetorg/transform-hub/pull/907>

## Fixed

* VDM-1021: add script to bump dependencies version by @tomekcrm in <https://github.com/scramjetorg/transform-hub/pull/898>
* Add prepack:pub command to execute installing dependencies for the packages to be released by @alicja-gruzdz in <https://github.com/scramjetorg/transform-hub/pull/906>

## [0.35.0] - 2023-07-10

## Features

* Add space client to AppContext by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/836>
* Feat/CLI Topic Create Delete by @ErykSol in <https://github.com/scramjetorg/transform-hub/pull/857>

## Fixed

* Bump semver from 7.3.8 to 7.5.2 by @dependabot in <https://github.com/scramjetorg/transform-hub/pull/890>
* Fixed bug with missing content-type by @gzukowski in <https://github.com/scramjetorg/transform-hub/pull/893>
* New AuditStream codes for CPM by @piotrek6641 in <https://github.com/scramjetorg/transform-hub/pull/891>
* Python runner stderr fix for crashlog() by @S4adam in <https://github.com/scramjetorg/transform-hub/pull/895>
* added "clickup task" field in PR template by @piotrek6641 in <https://github.com/scramjetorg/transform-hub/pull/896>

## [0.34.4] - 2023-06-21

## ## Fixed

* fix/proper-permissions-after-unpack by @tomekcrm in <https://github.com/scramjetorg/transform-hub/pull/881>
* Add crash log feature to Kube Adapter by @MichalCz in <https://github.com/scramjetorg/transform-hub/pull/792>
* si seq delete SEQ_ID --force by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/884>
* Fix: Unable to set platform defaults by @piotrek6641 in <https://github.com/scramjetorg/transform-hub/pull/883>
* Fix/prod only messages by @piotrek6641 in <https://github.com/scramjetorg/transform-hub/pull/886>

## [0.34.3] and [0.34.2] - 2023-06-05

## ## Fixed

* Visible log on connect to SCP by @ErykSol in <https://github.com/scramjetorg/transform-hub/pull/875>
* Fix/linter erorrs by @ErykSol in <https://github.com/scramjetorg/transform-hub/pull/878>
* Fix space id for seq store in self-hosted hub by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/876>

## [0.34.1] - 2023-05-31

## Fixed

* Fix prerunner, runner image versions by @alicja-gruzdz in <https://github.com/scramjetorg/transform-hub/pull/871>
* Destroy verser connection by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/869>
* Check instance id by @piotrek6641 in <https://github.com/scramjetorg/transform-hub/pull/863>
* Fixed tags when starting sth with config file by @piotrek6641 in <https://github.com/scramjetorg/transform-hub/pull/872>

## Features

* New Cli command that allows restarting instance by @piotrek6641 in <https://github.com/scramjetorg/transform-hub/pull/861>

## [0.34.0] - 2023-05-29

## Fixed

* Fix/workflow warnings by @tomekcrm in <https://github.com/scramjetorg/transform-hub/pull/847>
* Fix "sequence unpack failed" error with kubernetes by @S4adam in <https://github.com/scramjetorg/transform-hub/pull/852>
* Fix KeyError on event emit by @gierwialo in <https://github.com/scramjetorg/transform-hub/pull/851>
* Fix: README help command by @tomekcrm in <https://github.com/scramjetorg/transform-hub/pull/859>
* STH identifiers by @piotrek6641 in <https://github.com/scramjetorg/transform-hub/pull/858>
* Bump packages version in bdd directory by @a-tylenda in <https://github.com/scramjetorg/transform-hub/pull/864>
* Missing handling of disconnect on Id drop by @ErykSol in <https://github.com/scramjetorg/transform-hub/pull/866>
* Add Patch method to api server by @ErykSol in <https://github.com/scramjetorg/transform-hub/pull/867>

## Features

* Connect Scramjet Transform Hub to Scramjet Cloud Platform by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/824>

## [0.33.5] - 2023-04-19

## Fixed

* Add missing getLogStream to InstanceClient by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/840>
* Catch channel error in SocketServer by @S4adam in <https://github.com/scramjetorg/transform-hub/pull/842>
* Fix for Hub Client error on Broken Streams by @MichalCz in <https://github.com/scramjetorg/transform-hub/pull/843>

## [0.33.5] - 2023-04-06

## Fixed

* Update dependencies v0.33.3 by @alicja-gruzdz in <https://github.com/scramjetorg/transform-hub/pull/829>
* Remove duplicated method for listing entities by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/831>
* Fix sending topic info by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/833>
* python-runner: replace classic EventEmitter with asynchronous one by @mcdominik in <https://github.com/scramjetorg/transform-hub/pull/832>
* Expose Instance Id in AppContext. by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/837>
* Fix normalize-url for Safari by @MichalCz in <https://github.com/scramjetorg/transform-hub/pull/838>

## [0.33.3] - 2023-03-16

## Fixed

* Add --debug flag to attach debugger to runner by @S4adam in <https://github.com/scramjetorg/transform-hub/pull/808>
* Fix/Typedoc settings for client-utils docs generation by @a-tylenda in <https://github.com/scramjetorg/transform-hub/pull/823>
* cli init sequence by @ErykSol in <https://github.com/scramjetorg/transform-hub/pull/807>
* si inst inout by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/826>

## [0.33.1] - 2023-02-27

## Fixed

* Autodetect runtime adapter when not specifically set by @MichalCz in <https://github.com/scramjetorg/transform-hub/pull/795>
* Add CLI docs by @a-tylenda in <https://github.com/scramjetorg/transform-hub/pull/812>
* Add missing build:docs script by @a-tylenda in <https://github.com/scramjetorg/transform-hub/pull/813>
* Fixed setting max memory from cli by @mcdominik in <https://github.com/scramjetorg/transform-hub/pull/817>
* Fixed audit stream type by @a-tylenda in <https://github.com/scramjetorg/transform-hub/pull/819>

## [0.33.0] - 2023-02-23

## Fixed

* Change sequence paths in HostClient tests by @a-tylenda in <https://github.com/scramjetorg/transform-hub/pull/804>
* Hide `client` field in `HostClient` class. by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/793>
* Readme update by @MichalCz in <https://github.com/scramjetorg/transform-hub/pull/794>
* Add host id to logs by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/802>

## Features

* Add audit and log endpoints to cli by @MichalCz in <https://github.com/scramjetorg/transform-hub/pull/801>
* cli_docs_generator by @ErykSol in <https://github.com/scramjetorg/transform-hub/pull/806>

## [0.32.1] - 2023-01-27

## Fixed

* Clear host in test E2E-007 TC-002 by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/797>
* HostClient declarations for AppContext by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/790>

## [0.32.0] - 2023-01-27

## Features

* Feature runnerjs hostclient by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/789>
* Tests for runnerjs hostclient by @a-tylenda in <https://github.com/scramjetorg/transform-hub/pull/791>

## Fixed

* Add missing description for `--progress` flag by @a-tylenda in <https://github.com/scramjetorg/transform-hub/pull/779>
* Fixed missing check for array in the network interfaces by @kociolekscramjet in <https://github.com/scramjetorg/transform-hub/pull/782>
* Edit CLI descriptions by @a-tylenda in <https://github.com/scramjetorg/transform-hub/pull/780>
* chore(helm): sequencesRoot path as variable by @daro1337 in <https://github.com/scramjetorg/transform-hub/pull/785>
* Align Sequences root dir name for all Adapters by @alicja-gruzdz in <https://github.com/scramjetorg/transform-hub/pull/784>

## [0.31.4] - 2023-01-05

## Fixed

* Fix typo in CLI description by @a-tylenda in <https://github.com/scramjetorg/transform-hub/pull/773>
* Generate api-client docs by @a-tylenda in <https://github.com/scramjetorg/transform-hub/pull/774>
* Add logs from loadcheck by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/772>
* Add apibase/entities endpoint by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/771>
* Entities, verser missing methods, types by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/775>
* Fix/topics by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/748>

## [0.31.3] - 2022-12-22

## Fixed

* Fix missing socket methods by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/766>
* Update banner by @S4adam in <https://github.com/scramjetorg/transform-hub/pull/765>
* New banner button text by @S4adam in <https://github.com/scramjetorg/transform-hub/pull/767>

## [0.31.2] - 2022-12-16

## Fixed

* Keep instance failed to start long as other errored instances by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/760>
* Change instance limit error message by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/761>
* Fix missing error reason by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/762>

## [0.31.1] - 2022-12-14

## Fixed

* Fix errored instance status by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/756>

## [0.31.0] - 2022-12-09

## Features

* Get package size information by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/752>

## [0.30.4] - 2022-12-01

## Fixed

* Unhealthy bug by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/745>

## [0.30.3] - 2022-11-17

## Fixed

* Fix changing profiles by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/734>
* Better validation messages with SchemaValidator utility by @kociolekscramjet in <https://github.com/scramjetorg/transform-hub/pull/740>
* Added http url typeguard and validator by @kociolekscramjet in <https://github.com/scramjetorg/transform-hub/pull/742>

## Features

* [CLI] config & profile tests by @a-tylenda in <https://github.com/scramjetorg/transform-hub/pull/741>

## [0.30.2] - 2022-11-10

## Fixed

* Fix setting platform defaults by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/731>
* Disable Nagle algorithm by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/563>
* Show components id, objects in one line by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/732>

## Features

* `si store` by @ErykSol in <https://github.com/scramjetorg/transform-hub/pull/710>

## [0.30.1] - 2022-11-03

## Fixed

* Fix creating profiles by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/726>
* Fix validating ids by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/728>

## Features

* Add SequenceStore operations to ManagerClient by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/727>

## [0.30.0] - 2022-10-28

## Fixed

* Reject topic upstream request with conflicting content-type by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/717>
* Make passing k8s pod limit value quota optional by @alicja-gruzdz in <https://github.com/scramjetorg/transform-hub/pull/723>

## Features

* Get sequence from SequenceStore if not found locally by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/648>

## [0.29.0] - 2022-10-26

## Fixed

* [CLI] Fix: c pr use config validation by @alicja-gruzdz in <https://github.com/scramjetorg/transform-hub/pull/712>
* (helm) liveness & readiness probe, fix port mapping by @daro1337 in <https://github.com/scramjetorg/transform-hub/pull/714>
* Configuration validation by @ErykSol in <https://github.com/scramjetorg/transform-hub/pull/709>
* Fix/eslintup by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/718>

## Features

* Show sequence upload progress in CLI with --progress flag by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/708>
* Check k8s quota before instance start by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/704>
* Remove instance when failed to start by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/711>
* Removing api-client-py by @Tatarinho in <https://github.com/scramjetorg/transform-hub/pull/702>
* (helm) sth support configMap by @daro1337 in <https://github.com/scramjetorg/transform-hub/pull/713>
* New instance/inout endpoint by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/628>

## [0.28.5] - 2022-09-28

## Fixed

* Readme code fixing by @S4adam in <https://github.com/scramjetorg/transform-hub/pull/693>
* (feat) transform-hub helm chart by @daro1337 in <https://github.com/scramjetorg/transform-hub/pull/689>
* Start host default on :: by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/687>
* Unpipe instance streams when it is ended by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/695>
* Replace localhost with ip (bdd tests) by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/696>
* [CLI] fix loading of broken profile files by @ErykSol in <https://github.com/scramjetorg/transform-hub/pull/697>
* Add version to telemetry by @MichalCz in <https://github.com/scramjetorg/transform-hub/pull/698>
* Add args field to instance, change sequenceArgs to args in sequences by @ErykSol in <https://github.com/scramjetorg/transform-hub/pull/700>
* Add method to get audit stream in MultiManager by @alicja-gruzdz in <https://github.com/scramjetorg/transform-hub/pull/701>
* [SHN-854] add nodejs 18.x LTS by @daro1337 in <https://github.com/scramjetorg/transform-hub/pull/684>
* cli/tests, default to ipv4 by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/690>
* (feat) adds initContainer to helm chart by @daro1337 in <https://github.com/scramjetorg/transform-hub/pull/703>

## [0.28.4] - 2022-09-16

## Fixed

* Small fixes by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/680>
* Fix telemetry sizes and environment by @MichalCz in <https://github.com/scramjetorg/transform-hub/pull/682>
* Rename Telemetry ENV to the one described in the [SHN-832] task by @alicja-gruzdz in <https://github.com/scramjetorg/transform-hub/pull/685>
* Instruction fixes by @a-tylenda in <https://github.com/scramjetorg/transform-hub/pull/675>

## Features

* Allow to merge if target key not exists by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/679>
* [SHN-832] telemetry ENV SCP_ENV_VALUE=GH_CI by @daro1337 in <https://github.com/scramjetorg/transform-hub/pull/683>
* Add `getTopics()` method in manager client by @a-tylenda in <https://github.com/scramjetorg/transform-hub/pull/688>
* [STH] line count and coverage script added by @ErykSol in <https://github.com/scramjetorg/transform-hub/pull/686>

## [0.28.3] - 2022-09-09

## Fixed

* [STH] (fix) missing telemetry dependency in Dockerfile

## [0.28.2] - 2022-09-08

## Fixed

* [STH] Unify error responses by @ErykSol in <https://github.com/scramjetorg/transform-hub/pull/658>
* Disable Nagle in Runner connections by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/655>
* Fix the dependencies update script by @MichalCz in <https://github.com/scramjetorg/transform-hub/pull/660>
* [CLI] fix-reset all not clearing session by @ErykSol in <https://github.com/scramjetorg/transform-hub/pull/669>
* Fix: topic data lost by @alicja-gruzdz in <https://github.com/scramjetorg/transform-hub/pull/670>
* Test scenario for topics: completeness of data transmission by @a-tylenda in <https://github.com/scramjetorg/transform-hub/pull/672>
* Validate topic name by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/625>
* Unpipe input from topic when instance is terminated by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/666>
* [CLI] fix returned exit codes by @ErykSol in <https://github.com/scramjetorg/transform-hub/pull/665>
* [STH] Instance stop and kill body params fix by @ErykSol in <https://github.com/scramjetorg/transform-hub/pull/673>
* Update main README by @a-tylenda in <https://github.com/scramjetorg/transform-hub/pull/671>
* (fix) docker compose for sth by @daro1337 in <https://github.com/scramjetorg/transform-hub/pull/674>

### Features

* Loki telemetry adapter by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/632>
* si seq send `<dir>` by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/664>

## [0.28.1] - 2022-08-26

## Fixed

* [STH] Add missing repository field to /sequences by @ErykSol in <https://github.com/scramjetorg/transform-hub/pull/653>
* [CLI] display object depth null by @ErykSol in <https://github.com/scramjetorg/transform-hub/pull/654>
* [CLI] Fix broken prod_env check by @ErykSol in <https://github.com/scramjetorg/transform-hub/pull/659>

## [0.28.0] - 2022-08-18

## Changed

* Rewrite STH-SCP connection by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/617>

## Features

* [CLI] Add session id display by @a-tylenda in <https://github.com/scramjetorg/transform-hub/pull/633>
* Allow to configure CPMConnector by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/642>
* Add --no-colors flag by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/641>
* Support x-name header on sequence post|put by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/643>

## Fixed

* CLI clean session config on profile change by @ErykSol in <https://github.com/scramjetorg/transform-hub/pull/646>
* sth add error msg on invalid instance id by @ErykSol in <https://github.com/scramjetorg/transform-hub/pull/647>
* STH add missing sequence info by @ErykSol in <https://github.com/scramjetorg/transform-hub/pull/650>
* Add missing commands to the start snippet by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/636>

## [0.27.0] - 2022-08-11

### Changed

* Update pull_request_template.md by @MichalCz in <https://github.com/scramjetorg/transform-hub/pull/614>
* Remove stream object from topics response by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/615>
* Update sinon and tar deps by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/618>
* Change the way of choosing content-type for Python Sequences by @Tatarinho in <https://github.com/scramjetorg/transform-hub/pull/613>
* Allow to send event without payload by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/626>

### Features

* Add yaml loader by @MichalCz in <https://github.com/scramjetorg/transform-hub/pull/572>
* Added jsdoc descriptions to middleware-api-client by @kociolekscramjet in <https://github.com/scramjetorg/transform-hub/pull/599>
* [CLI] Add session config display command by @a-tylenda in <https://github.com/scramjetorg/transform-hub/pull/600>

### Fixed

* Fix description in AppContext by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/593>
* Fixing installation of python-runner libs by @Tatarinho in <https://github.com/scramjetorg/transform-hub/pull/609>
* Fix handling binary input by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/612>
* Allow Arrays in AppConfig by @MichalCz in <https://github.com/scramjetorg/transform-hub/pull/603>
* Fix delete Sequence with running Instances by @Tatarinho in <https://github.com/scramjetorg/transform-hub/pull/621>
* Use response code if error code not provided in body by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/619>
* Change Stopped / Killed instance status to `completed`, provide exit info by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/622>
* Return 400 if stop request is not valid by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/630>
* Use correct hub in tests by @patuwwy in <https://github.com/scramjetorg/transform-hub/pull/627>
* Fix for #634 by @MichalCz in <https://github.com/scramjetorg/transform-hub/pull/635>

## [0.26.1] - 2022-07-12

### Fixed

* Fix dependencies by @MichalCz in #597

## [0.26.0] - 2022-07-11

### Features

* #570 - allow changing the same operation limits for operation on Raspberry Pi's.

### Fixed

* #578 - fixed docs with better naming conventions
* #585 - fixes in CLI tests and minor improvements
* #570 - fixes path resolution on STH command lines

### Removed

* #580 - removal of refapps in favor of [scramjetorg/reference-apps repo](https://github.com/scramjetorg/reference-apps/)

## Previous releases

### Added

- 6eef4229 - Every topic test scenario starts own host
- eb32427b - Remove unnecessary pipe on adding new topic
- f31916d7 - Fixes for stream ending with `x-stream-end` header.
- ceb4362d - Make `fetchOnlyIfExists` truly optional in docker image pulling procedure.
- 250d9f31 - Fix docker adapter to wait until image pull is finished.
- 547eeb8e - Allow to publish Sequence ports, both TCP and UDP
- 48d59c69 - Temporary restoring wait before detaching endpoint
- 424bd67d - Colorize logger function name, update logs
- da503b9b - Enable starting runner with ts-node in --no-docker mode, which is very useful for development contributors
- 542080ed - Introducing in consistent response type from STH API endpoints, also implementation of type-layer error mechanism for StartSequence and DeleteSequence
- a60bf30e - Added configurable Instance Adapter exit delay to sth config
- 9eb223dc - Improved error handling in api server
- c37bed19 - Reduce size of Common Logs Pipe buffer
- 80c46760 - Improve Dockerfile for runner
- 28cb2bc2 - Replace one multiplex connection with multiple TCP connections between Host and Runner
- e4fdcdde - Add Decorator method in api-server
- 13539c51 - Improved method for stopping Host
- 23b6baaf - Host now communicates with Manager using a Verser module
- 986b9793 - Improved Host logging
- ea5211dc - Runner connects with Host via TCP
- 51310043 - STH CLI extended with a new functionality that replaces the ID number of the last item the user interacted with "-" alias
- 1c4ce2f2 - Reenable STH to be run inside a docker container
- 3f0b4494 - Listen and reconnect on VerserClient error in Host to Manager connection
- d0f7bdc4 - Python runner work in progress
- f0963d02 - Logger upgrade, now it operates on objects not strings
- e89113b2 - CLI: fix for saving Instance id in config
- 5217044e - Introduce a new, faster building for development using esbuild
- fe364b1a - Add support for complex packages in python apps
- 2d193278 - Introduce HTTPS support in the API Server
- 38d69826 - The Docker Sequence and Instance Adapters specify the volume permissions
- e46e9d80 - Scramjet community moving to Discord documentation update
- 7dc49fea - Sapphire fetch wrapper integration
- 13d08d36 - BDD tests for Python Runner
- de177100 - Setup for installing dependencies in Python Runner
- d7ae4019 - Implementation of Instance event handling in Python Runner
- f477555 - Transform-Hub supports running programs on Kubernetes cluster
- cbebb3e - Docker Runtime Adapter for Python Runner
- 2e0e504 - Added Kubernetes manifests for Transform-Hub deployment on Kubernetes
- 5538ac52 - STH: update docker to bullseye, silent yarn
- 8c54e56e - Restore proper STOP/KILL supervisor mechanisms.
- b214a8d4 - Add HTTPS support to Verser.
- 7f2484f16 - CLI commands for interacting with Scramjet Cloud Platform
- 417685b07 - Switch topic requests to https.
- ac15ee4e4 - Do not close topic when producing output stream is ended.
- 22f1a1656 - Add python3 to STH docker image
- 7417b7a98 - Enable assigning output topic on Sequence start.
- 018e6975d - CLI commands update
- 913b8877 - IaC startup mode (#239)
- 93391784 - Introduce Auditor class to provide audit stream

### Features

- **Topics** - You can now send data to STH without having to have a Sequence
- **Cloud Platform Connection** - Scramjet will allow to connect multiple STH to allow multipoint data sharing between them
- **New Adapters** - New adapters added to Instance and Sequence which doesn't depend on Docker
- **Log endpoint** - New endpoint '/logs' that streams all Instances logs
- **Verser module** - New module for reverse server functionality
- **Comments** - Improved code documentation
- **TCP Runner** - Connection between Runner and Host is replaced from socket to TCP
- **CLI extension** - Last uploaded/added Sequence can now be referenced when starting etc. This will massively improve the CLI experience, as there's no longer need to parse the previous command line if we want to do quick deployment of a Sequence
- **Python runner WIP** - Running STH without docker can now spawn Sequences written in python
- **HTTPS Upgrade** - The API server can now be secured using HTTPS
- **Instance stop improvement** - Support for graceful stop of Instance in Python Runner
- **Typed responses for api-client** - Integrate sapphire fetch wrapper in api-cli
- **Python Runner BDD tests** - Introduce BDD tests for Python Runner
- **PYTHONPATH** - Configured PYTHONPATH for loading dependencies
- **Python Instance events** - Handle Instance events in Python Runner
- **Kubernetes Runtime Adapters** - new Sequence and Instance Adapters allow running programs on Kubernetes
- **Dockerized Python Runner** - Python programs can now be run in Docker containers
- **Reusable topics** - Topic streams don't end when input ends, you can always send more input
- **Python in Docker image** - When running STH from docker image, you will have python installed to run python Sequences inside
- **Infrastructure as Code mode** - allow configuring Sequences that should be started automatically when STH is started.
- **Audit stream** - Adds middleware to Host API Server to intercept all requests and push their details to Audit stream.
- **API client** in Python (basic implemantation).
- **Resource limits** for runner pod in kubernetes adapter.
- **Runner crashlog** - logs from a crashed runner should be available in host, even if the runner crashed before connecting.

### Fixed

- Fix for spawning runner process
- Container close issues now show not occur
- Introduced fixes that close
- Improved test stability
- Improved Github Actions workflows
- Fix for Service Discovery, where API endpoint '/input' is not blocking after the second PANG message.
- Verify if package exists before sending it to STH
- Fix for STH version unknown from response API endpoint '/version'
- Add missing import in packages/types/sth-rest-api/src/index.ts.
- Fix for dependencies in sth/package.json, types/package.json and bdd/package.json
- Change default STH host from localhost to 0.0.0.0
- Fix for Runner output when output stream is in `{ objectMode: true }`
- Fix for CLI when input is provided from command line
- Fix for log duplication
- Fix process.stdin ending
- Fix STH to be able to run from within a docker container (bugged since 0.13 and TCP Runner)
- STH is able to reconnect to Scramjet Cloud Platform automatically
- Fix for the id replacement in CLI.
- Improved chunk size handling for the input and controls streams in the Python Runner
- Smarter Python Runner selection based on the Sequence configuration
- Sequence configuration can now be provided to Python Sequence on startup
- Python Runner operates on the JSON logs (aligned with the new ObjLogger used in the Host)
- Better error handling in the ObjectLogger and the CommunicationHandler
- Added Docker Sequence and Instance Adapter volume permissions
- Python Runner implements the complete Host handshake (including the default topic messages)
- Fix for starting STH with the identify Sequences flag `-E`
- Fix for deleting Sequence which was causing STH crash
- Fix for starting the Transform-Hub with mutually exclusive runtime adapters options
- Fix for Instance Client response type
- Faster building of the reference apps
- Improvement of 'upgrade:all' script for aligning and updating all dependencies in all packages in the Transform-Hub project
- Simplify usage of fetch and add browser entrypoint in client-utils
- Ensure reinstalling Python dependencies if required
- Add responding to OPTIONS requests and setting CORS in the Transform-Hub API server
- Revert appending the Sequence main file extension to Sequence entrypoint in the Runner
- Removing overlapping BDD tests
- Speed up the execution of BDD tests by force-closing Runner in the specific tests
- Improve BDD tests performance by removing explicit waits
- Fix Python logging test
- Upgrade Python installation from `pip install` to `pip3 install`
- Add missing scripts to python-runner
- Fix missing dependencies
- Fix python-runner image in sth-config
- Docker image is built from Debian Bullseye (instead of Buster)
- Fixes providing error details in client-utils
- Fix not passing error from prerunner
- Restore proper STOP/KILL supervisor mechanisms in CSIController
- Dependencies security upgrade
- HTTPS support for connecting to cloud platform manager
- CLI commands for interacting with Scramjet Cloud Platform
- Shell autocompletion for cli
- Session and global configuration for cli
- Encrypt all Host-Manager communication with TLS
- Fix the build scripts of @scramjet/cli so that completion is added
- Add cli utility for coloring JSON logs obtained from remote STH
- Add /config API endpoint for checking STH/Host config
- Fix for adding Python Sequence library to path
- Choosing runner image in kubernetes adapter (so that either python or node runner can be used)
- Provide more information about the service on /version endpoint (service name, commit ID)
- API base url (e.g. the one provided to CLI) is normalized
- Fixes for CLI
- Make version endpoint type consistent
- Fix passing args to Sequence through CLI
- Introduce si seq prune for bulk Sequence removal
- Add docs on how to write a Sequence
- Enable ending input stream through CLI
- Enable closing HTTP connection in API Clients
- Select first healthy hub as default in CLI
- Make rebuilding STH much faster
- Ability to pass a RequestInit object to stream requests in Api clients (Fix ClientUtils for browser)
- Handle async generator in python runner
- Include the original API response status code and message in the api-client error type
- Add sequence add/del, instance start/end status change to audit stream
- Various improvements in CLI output and option handling
- Handle Runner failure and Sequence errors on Sequence start, show errors
- Move (almost all) reference apps to separate repository
- Show more information with `si hub info` command
- Fix CLI output format
- Rewrite build scripts
- Added getSequenceClient and getInstanceClient methods to MiddlewareApiClient
- Exit runner when sequence is damged rather than falling into infinite loop
- Refactor build scripts
- Fix reported instance statuses
- Fix CLI errors on Windows
- AuditStream limit info
- Remove zombie instances
- Update missing types for kill/stop responses
- Restore instances details in /instances endpoint
- Fix si seq prune command
- Fix workflow (npm publish)
- Do not return empty object in get op
- Python runner support for keepalive
- Force killing runner when hanged
- Fix si seq deploy
