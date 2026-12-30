// CANDIDATE is a local directory containing the verified release-format bundle.
variable "CANDIDATE" { default = "." }
// Override these with docker-image://<repository>@sha256:<digest> in CI.
variable "HUB_DEBIAN" { default = "target:sth-debian" }
variable "HUB_DEBIAN_SLIM" { default = "target:sth-debian-slim" }
variable "HUB_ALPINE" { default = "target:sth-alpine" }

group "default" { targets = ["packages-debian", "si-debian", "multi-manager-debian", "sth-debian", "sth-iac-debian"] }
group "debian" { targets = ["packages-debian", "si-debian", "multi-manager-debian", "sth-debian", "sth-iac-debian"] }
group "debian-slim" { targets = ["packages-debian-slim", "si-debian-slim", "multi-manager-debian-slim", "sth-debian-slim", "sth-iac-debian-slim"] }
group "alpine" { targets = ["packages-alpine", "si-alpine", "multi-manager-alpine", "sth-alpine", "sth-iac-alpine"] }
group "matrix" { targets = ["debian", "debian-slim", "alpine"] }

target "base" {
  name = "base-${variant}"
  matrix = { variant = ["debian", "debian-slim", "alpine"] }
  context = "."
  dockerfile = "docker/base/Dockerfile"
  target = variant
  platforms = ["linux/amd64"]
}

target "packages" {
  name = "packages-${variant}"
  matrix = { variant = ["debian", "debian-slim", "alpine"] }
  context = "."
  dockerfile = "docker/build/Dockerfile"
  target = "export"
  args = { VARIANT = variant }
  contexts = { runtime = "target:base-${variant}", candidate = CANDIDATE }
  platforms = ["linux/amd64"]
  tags = ["scramjet-build-packages:${variant}"]
}

target "si" {
  name = "si-${variant}"
  matrix = { variant = ["debian", "debian-slim", "alpine"] }
  context = "."
  dockerfile = "docker/si/Dockerfile"
  contexts = { runtime = "target:base-${variant}", packages = "target:packages-${variant}" }
  platforms = ["linux/amd64"]
  tags = ["scramjet-si:${variant}"]
}

target "multi-manager" {
  name = "multi-manager-${variant}"
  matrix = { variant = ["debian", "debian-slim", "alpine"] }
  context = "."
  dockerfile = "docker/multi-manager/Dockerfile"
  contexts = { runtime = "target:base-${variant}", packages = "target:packages-${variant}" }
  platforms = ["linux/amd64"]
  tags = ["scramjet-multi-manager:${variant}"]
}

target "sth" {
  name = "sth-${variant}"
  matrix = { variant = ["debian", "debian-slim", "alpine"] }
  context = "."
  dockerfile = "docker/sth/Dockerfile"
  contexts = { runtime = "target:base-${variant}", packages = "target:packages-${variant}" }
  platforms = ["linux/amd64"]
  tags = ["scramjet-sth:${variant}"]
}

target "sth-iac" {
  name = "sth-iac-${variant}"
  matrix = { variant = ["debian", "debian-slim", "alpine"] }
  context = "docker/sth-iac"
  dockerfile = "Dockerfile"
  contexts = { hub = variant == "debian" ? HUB_DEBIAN : variant == "debian-slim" ? HUB_DEBIAN_SLIM : HUB_ALPINE }
  platforms = ["linux/amd64"]
  tags = ["scramjet-sth-iac:${variant}"]
}
