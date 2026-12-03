#!/usr/bin/env bash
# Scan the whole repo (web + backend + scripts + workflows) into a SonarQube server.
# Local tool, not a CI step: it needs Docker and a reachable SonarQube.
#   SONAR_HOST_URL  default http://127.0.0.1:9111 (bothy-sonarqube on the dev box)
#   SONAR_TOKEN     default: read from ~/.config/sonar/bothy-token
# Run from web/ or backend/ with `npm run audit:sonar`, or from anywhere.
set -euo pipefail
root="$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
host="${SONAR_HOST_URL:-http://127.0.0.1:9111}"
token="${SONAR_TOKEN:-$(cat "${HOME}/.config/sonar/bothy-token")}"
# The extension's version: the project's new-code period starts at each version change.
version="$(node -p "require('$root/web/package.json').version")"
docker run --rm --network host -e SONAR_TOKEN="$token" -v "$root:/usr/src" \
  sonarsource/sonar-scanner-cli:12.0 \
  -Dsonar.host.url="$host" \
  -Dsonar.projectKey=windom \
  -Dsonar.projectVersion="$version" \
  -Dsonar.sources=web/src,backend/src,web/scripts,.github \
  -Dsonar.tests=web/src,backend/src \
  "-Dsonar.test.inclusions=**/__tests__/**,**/*.test.ts,**/*.test.tsx" \
  "-Dsonar.exclusions=**/node_modules/**,**/dist/**,**/coverage/**,**/__fixtures__/**,**/.stryker-tmp/**,**/reports/**"
echo "Results: ${host}/dashboard?id=windom"
