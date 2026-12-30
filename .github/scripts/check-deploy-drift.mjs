import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { captureRunningImage } from './deploy-rollback.mjs';

/**
 * Detects when the backend deployed to Fly (`windom-api`) has drifted behind
 * `origin/main` by more than a threshold, so production cannot again sit silently
 * stale the way it did before incident #307: release v30 deployed 25 Apr 2026 while
 * main accumulated 48 commits - including every security fix from Phases 10-13 - and
 * nothing alerted because the backend deploys only on a `v*` tag (`release.yml`).
 *
 * What is live is read, not guessed: release.yml pushes every image as
 * `registry.fly.io/windom-api:release-<sha>`, deploys that tag and verifies its digest
 * on the machines, so `flyctl machine list --json` names the commit production runs.
 * Only commits after it that change what a deploy ships are counted (affectsBackend).
 * `flyctl releases --json` supplies the release's number and age.
 *
 * If the commit cannot be established - no started machine, machines on different
 * images, an image not pushed by release.yml, a commit that is not on main - the check
 * fails and says so. It never falls back to an estimate and never reports healthy.
 */

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** Parses the JSON `flyctl releases -a <app> --json` prints. Never throws. */
export function parseReleasesJson(rawOutput) {
  if (typeof rawOutput !== 'string' || !rawOutput.trim()) {
    return { releases: undefined, error: 'flyctl produced no output' };
  }

  let parsed;
  try {
    parsed = JSON.parse(rawOutput);
  } catch {
    return { releases: undefined, error: 'flyctl output was not valid JSON' };
  }

  if (!Array.isArray(parsed)) {
    return { releases: undefined, error: 'flyctl output was not a JSON array of releases' };
  }

  const releases = parsed.map(normalizeRelease).filter((release) => release !== undefined);
  return { releases, error: undefined };
}

/** Keeps only the fields this check relies on, discarding a release flyctl can't date or number. */
function normalizeRelease(entry) {
  if (typeof entry !== 'object' || entry === null) return undefined;
  const version = typeof entry.Version === 'number' ? entry.Version : undefined;
  const createdAt = typeof entry.CreatedAt === 'string' ? entry.CreatedAt : undefined;
  if (version === undefined || createdAt === undefined || Number.isNaN(Date.parse(createdAt))) {
    return undefined;
  }
  return {
    version,
    createdAt,
    status: typeof entry.Status === 'string' ? entry.Status : undefined,
  };
}

/**
 * Picks the release flyctl considers currently live: the highest-versioned release
 * whose status is "complete" (a failed or still-running release never went live).
 * Falls back to the highest-versioned release of any status if none is marked
 * complete, so a single unexpected status string cannot hide a real deploy entirely.
 */
export function selectDeployedRelease(releases) {
  if (!Array.isArray(releases) || releases.length === 0) return undefined;
  const complete = releases.filter((release) => release.status === 'complete');
  const pool = complete.length > 0 ? complete : releases;
  return pool.reduce((latest, release) => (release.version > latest.version ? release : latest));
}

/** Whole days between an ISO timestamp and `now`. A future or unparseable timestamp clamps to 0/undefined. */
export function ageInDays(createdAt, now = new Date()) {
  const created = Date.parse(createdAt);
  if (Number.isNaN(created)) return undefined;
  const diffMs = now.getTime() - created;
  return diffMs <= 0 ? 0 : Math.floor(diffMs / MS_PER_DAY);
}

/**
 * Compares the two drift signals against their thresholds. Drift must EXCEED a
 * threshold to fail - landing exactly on it is still within bounds - so the next
 * scheduled run has room before a borderline value starts flapping the job.
 *
 * Age only counts as drift while something is waiting to ship. An old release with
 * no backend change on main since it means main IS production: failing the job daily
 * until someone cuts a pointless tag is noise that trains people to ignore the real
 * alert. So:
 *   - more than `thresholdCommits` unreleased backend commits fails on its own;
 *   - age past `thresholdDays` fails only with at least one unreleased backend commit.
 */
export function evaluateDrift({ ageDays, commitsAhead, thresholdDays, thresholdCommits }) {
  const reasons = [];
  if (ageDays > thresholdDays && commitsAhead > 0) {
    reasons.push(
      `the deployed release is ${ageDays} day(s) old (threshold ${thresholdDays}) ` +
        `with ${commitsAhead} backend commit(s) unreleased`,
    );
  }
  if (commitsAhead > thresholdCommits) {
    reasons.push(`origin/main has ${commitsAhead} unreleased backend commit(s) (threshold ${thresholdCommits})`);
  }
  return { exceeded: reasons.length > 0, reasons };
}

/**
 * The commit production runs, from the tag its machines were started from.
 *
 * @param {unknown} machines parsed `flyctl machine list --json`
 * @returns {{sha: string} | {error: string}}
 */
export function deployedRevision(machines) {
  const running = captureRunningImage(machines);
  if (!running.ok) return { error: running.reason };
  const sha = /:release-([0-9a-f]{40})$/.exec(running.image)?.[1];
  return sha ? { sha } : { error: `the running image (${running.image}) does not name the commit it was built from` };
}

/** Files under backend/ that no deploy ships: only lint, test and local tooling read them. */
const BACKEND_TOOLING = new Set(
  [
    '.env.example', '.env.test', '.gitignore', '.jscpd.json', '.lintstagedrc.json', '.prettierignore',
    '.prettierrc', 'drizzle.config.ts', 'eslint.config.js', 'knip.json', 'tsconfig.eslint.json', 'vitest.config.ts',
  ].map((name) => `backend/${name}`),
);

/**
 * Whether a change to `file` changes what a deploy ships. backend/ is the image's
 * whole build context and holds fly.toml, so nothing outside it can. Inside it the
 * rule leans towards yes: a file counts unless it is known not to ship.
 *
 * @param {string} file a repo-relative path
 */
export function affectsBackend(file) {
  if (!file.startsWith('backend/') || BACKEND_TOOLING.has(file)) return false;
  return !(file.endsWith('.md') || file.includes('/__tests__/') || file.endsWith('.test.ts'));
}

/** The commits, from `git log --format=%x00%h%x09%s --name-only` output, that affect the backend. */
export function backendCommits(log) {
  return log
    .split('\0')
    .slice(1)
    .map((entry) => {
      const [head, ...files] = entry.split('\n').filter(Boolean);
      const [sha, subject] = head.split('\t');
      return { sha, subject, files };
    })
    .filter(({ files }) => files.some(affectsBackend))
    .map(({ sha, subject }) => ({ sha, subject }));
}

/** Markdown for $GITHUB_STEP_SUMMARY: names the deployed version, the drift, and the fix. */
export function buildSummary({ error, deployed, sha, ageDays, commits, thresholdDays, thresholdCommits, drift }) {
  const lines = ['## Backend deploy drift', ''];

  if (error) {
    lines.push(
      `**Could not verify what production runs** - ${error}.`,
      '',
      'This is not a drift result: drift is unknown until it is fixed. ' +
        'Investigate: `flyctl machine list -a windom-api` and `flyctl releases -a windom-api`.',
    );
    return lines.join('\n');
  }

  lines.push(
    `- Deployed release: **v${deployed.version}**, created \`${deployed.createdAt}\``,
    `- Deployed commit: \`${sha}\``,
    `- Age: **${ageDays} day(s)** (threshold: ${thresholdDays})`,
    `- Unreleased backend commits on \`origin/main\`: **${commits.length}** (threshold: ${thresholdCommits})`,
    ...commits.map((commit) => `  - \`${commit.sha}\` ${commit.subject}`),
    '',
  );

  if (drift.exceeded) {
    lines.push(
      `**Drift threshold exceeded** - ${drift.reasons.join('; ')}.`,
      '',
      'Production has not shipped recent main. Cut a release: tag `vX.Y.Z` on `main` ' +
        '(see `release.yml`) once the next version bump is ready.',
    );
  } else {
    lines.push('Production is within the allowed drift window. No action needed.');
  }

  return lines.join('\n');
}

/** Appends to $GITHUB_STEP_SUMMARY when running in Actions; no-ops (does not throw) otherwise. */
function writeStepSummary(markdown) {
  const path = process.env.GITHUB_STEP_SUMMARY;
  if (!path) return;
  try {
    appendFileSync(path, `${markdown}\n`);
  } catch (error) {
    console.error(`::warning::Could not write GITHUB_STEP_SUMMARY: ${error.message}`);
  }
}

function git(...args) {
  return execFileSync('git', ['-c', 'core.quotePath=false', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

/** Backend commits on origin/main after `sha`. Throws if `sha` is not on origin/main. */
function unreleasedCommits(sha) {
  try {
    git('merge-base', '--is-ancestor', sha, 'origin/main');
  } catch {
    throw new Error(`the deployed commit ${sha} is not on origin/main`);
  }
  return backendCommits(
    git('log', '--first-parent', '-m', '--no-renames', '--name-only', '--format=%x00%h%x09%s', `${sha}..origin/main`),
  );
}

/** Everything the verdict needs, or a throw naming what could not be established. */
function readState() {
  const { releases, error } = parseReleasesJson(readFileSync(process.env.RELEASES_JSON_PATH, 'utf8'));
  if (error) throw new Error(error);
  const deployed = selectDeployedRelease(releases);
  if (!deployed) throw new Error('no completed Fly release was found');

  let machines;
  try {
    machines = JSON.parse(readFileSync(process.env.MACHINES_JSON_PATH, 'utf8'));
  } catch {
    throw new Error('the Fly machine list could not be read');
  }
  const revision = deployedRevision(machines);
  if (revision.error) throw new Error(revision.error);

  return {
    deployed,
    sha: revision.sha,
    ageDays: ageInDays(deployed.createdAt),
    commits: unreleasedCommits(revision.sha),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const thresholdDays = Number(process.env.DRIFT_THRESHOLD_DAYS ?? '14');
  const thresholdCommits = Number(process.env.DRIFT_THRESHOLD_COMMITS ?? '20');

  let summary;
  try {
    const state = readState();
    const drift = evaluateDrift({
      ageDays: state.ageDays, commitsAhead: state.commits.length, thresholdDays, thresholdCommits,
    });
    summary = buildSummary({ ...state, thresholdDays, thresholdCommits, drift });
    if (drift.exceeded) {
      console.error(`::error::Backend deploy drift exceeds threshold: ${drift.reasons.join('; ')}.`);
      process.exitCode = 1;
    }
  } catch (error) {
    summary = buildSummary({ error: error.message });
    console.error(`::error::Could not verify what production runs: ${error.message}.`);
    process.exitCode = 1;
  }
  console.log(summary);
  writeStepSummary(summary);
}
