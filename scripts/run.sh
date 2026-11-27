#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p build
javac -encoding UTF-8 -d build src/*.java
java -cp build Server "${1:-8080}"
