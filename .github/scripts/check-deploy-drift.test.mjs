import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  affectsBackend,
  ageInDays,
  backendCommits,
  buildSummary,
  deployedRevision,
  evaluateDrift,
  parseReleasesJson,
  selectDeployedRelease,
} from './check-deploy-drift.mjs';

// ── parseReleasesJson ──────────────────────────────────────────────────────────

test('parses a well-formed flyctl releases --json array', () => {
  const raw = JSON.stringify([
    { Version: 30, Status: 'complete', CreatedAt: '2026-04-25T10:00:00Z' },
    { Version: 29, Status: 'complete', CreatedAt: '2026-03-01T10:00:00Z' },
  ]);
  const { releases, error } = parseReleasesJson(raw);
  assert.equal(error, undefined);
  assert.equal(releases.length, 2);
  assert.deepEqual(releases[0], { version: 30, status: 'complete', createdAt: '2026-04-25T10:00:00Z' });
});

test('reports an error on empty flyctl output', () => {
  const { releases, error } = parseReleasesJson('');
  assert.equal(releases, undefined);
  assert.match(error, /no output/);
});

test('reports an error on output that is not JSON', () => {
  const { releases, error } = parseReleasesJson('flyctl: app not found');
  assert.equal(releases, undefined);
  assert.match(error, /not valid JSON/);
});

test('reports an error when the JSON is not an array', () => {
  const { releases, error } = parseReleasesJson(JSON.stringify({ Version: 30 }));
  assert.equal(releases, undefined);
  assert.match(error, /not a JSON array/);
});

test('drops entries missing a usable version, status, or date rather than failing the whole parse', () => {
  const raw = JSON.stringify([
    { Version: 30, Status: 'complete', CreatedAt: '2026-04-25T10:00:00Z' },
    { Status: 'complete', CreatedAt: '2026-04-25T10:00:00Z' }, // no Version
    { Version: 28, Status: 'complete', CreatedAt: 'not-a-date' }, // bad date
    'not an object',
    null,
  ]);
  const { releases, error } = parseReleasesJson(raw);
  assert.equal(error, undefined);
  assert.equal(releases.length, 1);
  assert.equal(releases[0].version, 30);
});

// ── selectDeployedRelease ──────────────────────────────────────────────────────

test('selects the highest-versioned complete release', () => {
  const releases = [
    { version: 28, status: 'complete', createdAt: '2026-01-01T00:00:00Z' },
    { version: 30, status: 'complete', createdAt: '2026-04-25T00:00:00Z' },
    { version: 31, status: 'failed', createdAt: '2026-05-01T00:00:00Z' },
  ];
  assert.equal(selectDeployedRelease(releases).version, 30);
});

test('falls back to the highest-versioned release of any status when none is complete', () => {
  const releases = [
    { version: 30, status: 'failed', createdAt: '2026-04-25T00:00:00Z' },
    { version: 29, status: undefined, createdAt: '2026-03-01T00:00:00Z' },
  ];
  assert.equal(selectDeployedRelease(releases).version, 30);
});

test('returns undefined when no releases are found', () => {
  assert.equal(selectDeployedRelease([]), undefined);
  assert.equal(selectDeployedRelease(undefined), undefined);
});

// ── ageInDays ──────────────────────────────────────────────────────────────────

test('computes whole days between a timestamp and now', () => {
  const now = new Date('2026-10-20T00:00:00Z');
  assert.equal(ageInDays('2026-04-25T00:00:00Z', now), 178);
});

test('clamps a release dated in the future to zero rather than a negative age', () => {
  const now = new Date('2026-04-25T00:00:00Z');
  assert.equal(ageInDays('2026-05-01T00:00:00Z', now), 0);
});

test('returns undefined for an unparseable timestamp', () => {
  assert.equal(ageInDays('not-a-date', new Date()), undefined);
});

// ── evaluateDrift ──────────────────────────────────────────────────────────────

test('reports no drift when both signals are zero', () => {
  const result = evaluateDrift({ ageDays: 0, commitsAhead: 0, thresholdDays: 14, thresholdCommits: 20 });
  assert.deepEqual(result, { exceeded: false, reasons: [] });
});

test('does not exceed when drift lands exactly on the threshold', () => {
  const result = evaluateDrift({ ageDays: 14, commitsAhead: 20, thresholdDays: 14, thresholdCommits: 20 });
  assert.deepEqual(result, { exceeded: false, reasons: [] });
});

test('exceeds on age once at least one commit is unreleased, one day over the threshold', () => {
  const result = evaluateDrift({ ageDays: 15, commitsAhead: 1, thresholdDays: 14, thresholdCommits: 20 });
  assert.equal(result.exceeded, true);
  assert.equal(result.reasons.length, 1);
  assert.match(result.reasons[0], /15 day\(s\) old/);
});

test('does not exceed on age when main has nothing newer than the deploy', () => {
  const result = evaluateDrift({ ageDays: 178, commitsAhead: 0, thresholdDays: 14, thresholdCommits: 20 });
  assert.deepEqual(result, { exceeded: false, reasons: [] });
});

test('exceeds on commit count alone, one commit over the threshold', () => {
  const result = evaluateDrift({ ageDays: 0, commitsAhead: 21, thresholdDays: 14, thresholdCommits: 20 });
  assert.equal(result.exceeded, true);
  assert.equal(result.reasons.length, 1);
  assert.match(result.reasons[0], /21 unreleased backend commit\(s\)/);
});

test('reports both reasons together when both signals exceed', () => {
  const result = evaluateDrift({ ageDays: 178, commitsAhead: 48, thresholdDays: 14, thresholdCommits: 20 });
  assert.equal(result.exceeded, true);
  assert.equal(result.reasons.length, 2);
});

// ── deployedRevision ───────────────────────────────────────────────────────────

const SHA = '97e191706f19d20668d81240642a0a0106421e7d';
const machine = (tag, { digest = 'a', ...over } = {}) => ({
  id: 'm1',
  state: 'started',
  config: { metadata: { fly_process_group: 'app' } },
  image_ref: {
    registry: 'registry.fly.io', repository: 'windom-api', tag, digest: `sha256:${digest.repeat(64)}`,
  },
  ...over,
});

test('reads the deployed commit from the running image tag', () => {
  assert.deepEqual(deployedRevision([machine(`release-${SHA}`)]), { sha: SHA });
});

test('refuses to name a commit when it cannot be established', () => {
  assert.match(deployedRevision(null).error, /no machine list/);
  assert.match(deployedRevision([]).error, /no started app machine/);
  assert.match(deployedRevision([machine(`release-${SHA}`, { state: 'stopped' })]).error, /no started app machine/);
  assert.match(deployedRevision([machine('deployment-01ABC')]).error, /does not name the commit/);
  assert.match(deployedRevision([machine('release-97e1917')]).error, /does not name the commit/);
  assert.match(deployedRevision([machine(undefined)]).error, /does not name the commit/);
  assert.match(
    deployedRevision([machine(`release-${SHA}`), machine(`release-${'b'.repeat(40)}`, { digest: 'b' })]).error,
    /2 different images/,
  );
});

// ── affectsBackend / backendCommits ────────────────────────────────────────────

test('counts everything a deploy ships', () => {
  for (const file of [
    'backend/src/index.ts', 'backend/drizzle/0014_x.sql', 'backend/package.json', 'backend/package-lock.json',
    'backend/Dockerfile', 'backend/.dockerignore', 'backend/fly.toml', 'backend/entrypoint.sh',
    'backend/tsconfig.json', 'backend/something-new.json',
  ]) {
    assert.equal(affectsBackend(file), true, file);
  }
});

test('ignores what no deploy ships', () => {
  for (const file of [
    'web/package-lock.json', 'web/src/App.tsx', 'player/player.js', 'README.md', 'docs/monitoring.md',
    'package.json', 'docker-compose.yml', '.github/workflows/deploy-drift.yml', 'backend/README.md',
    'backend/src/routes/__tests__/auth.test.ts', 'backend/src/lib/a.test.ts', 'backend/eslint.config.js',
  ]) {
    assert.equal(affectsBackend(file), false, file);
  }
});

test('keeps only the commits with a backend change, mixed ones included', () => {
  const log =
    '\0aaa\tci: drift\n\n.github/workflows/deploy-drift.yml\n' +
    '\0bbb\tfix: both\n\nweb/src/App.tsx\nbackend/src/index.ts\n' +
    '\0ccc\tchore: empty\n';
  assert.deepEqual(backendCommits(log), [{ sha: 'bbb', subject: 'fix: both' }]);
  assert.deepEqual(backendCommits(''), []);
});

// ── buildSummary ───────────────────────────────────────────────────────────────

const deployed = { version: 30, status: 'complete', createdAt: '2026-04-25T10:00:00Z' };
const limits = { thresholdDays: 14, thresholdCommits: 20 };

test('summary names the release, the commit, what waits and what to do when drift is exceeded', () => {
  const commits = [{ sha: 'abc1234', subject: 'fix: a hole' }];
  const drift = evaluateDrift({ ageDays: 178, commitsAhead: 1, ...limits });
  const summary = buildSummary({ deployed, sha: SHA, ageDays: 178, commits, ...limits, drift });
  assert.match(summary, /v30/);
  assert.match(summary, new RegExp(SHA));
  assert.match(summary, /178 day\(s\)/);
  assert.match(summary, /abc1234.*fix: a hole/);
  assert.match(summary, /tag `vX\.Y\.Z`/);
});

test('summary says no action is needed when drift is within bounds', () => {
  const drift = evaluateDrift({ ageDays: 19, commitsAhead: 0, ...limits });
  const summary = buildSummary({ deployed, sha: SHA, ageDays: 19, commits: [], ...limits, drift });
  assert.match(summary, /within the allowed drift window/);
});

test('summary does not call an unverifiable state healthy', () => {
  const summary = buildSummary({ error: 'no started app machine' });
  assert.match(summary, /Could not verify what production runs.*no started app machine/);
  assert.doesNotMatch(summary, /within the allowed/);
});

// ── the whole check, against a real repository ─────────────────────────────────

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), 'check-deploy-drift.mjs');

/** Runs the script in a throwaway repo: one deployed commit, then one commit per path in `after`. */
function runCheck(t, { ageDays, after = [], machines }) {
  const dir = mkdtempSync(join(tmpdir(), 'drift-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: dir, encoding: 'utf8' });
  const commit = (path) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), 'x');
    git('add', '.');
    git('-c', 'commit.gpgsign=false', 'commit', '-qm', `change ${path}`);
  };
  git('init', '-q');
  commit('backend/src/index.ts');
  const sha = git('rev-parse', 'HEAD').trim();
  after.forEach(commit);
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');

  const CreatedAt = new Date(Date.now() - ageDays * 86_400_000).toISOString();
  writeFileSync(join(dir, 'releases.json'), JSON.stringify([{ Version: 54, Status: 'complete', CreatedAt }]));
  writeFileSync(join(dir, 'machines.json'), machines ?? JSON.stringify([machine(`release-${sha}`)]));
  const env = {
    ...process.env,
    RELEASES_JSON_PATH: join(dir, 'releases.json'),
    MACHINES_JSON_PATH: join(dir, 'machines.json'),
    GITHUB_STEP_SUMMARY: '',
    DRIFT_THRESHOLD_DAYS: '14',
    DRIFT_THRESHOLD_COMMITS: '20',
  };
  const { status, stdout, stderr } = spawnSync(process.execPath, [SCRIPT], { cwd: dir, env, encoding: 'utf8' });
  return { status, output: stdout + stderr };
}

test('an old deploy passes when only the web app and CI have changed since (#754)', (t) => {
  const { status, output } = runCheck(t, {
    ageDays: 19, after: ['web/package.json', '.github/workflows/deploy-drift.yml', 'docs/a.md'],
  });
  assert.equal(status, 0, output);
  assert.match(output, /Unreleased backend commits on `origin\/main`: \*\*0\*\*/);
});

test('an old deploy fails on one unreleased backend change, and names it', (t) => {
  const { status, output } = runCheck(t, { ageDays: 19, after: ['web/a.ts', 'backend/package-lock.json'] });
  assert.equal(status, 1, output);
  assert.match(output, /change backend\/package-lock\.json/);
});

test('a deploy on the age threshold passes with a backend change waiting', (t) => {
  const { status, output } = runCheck(t, { ageDays: 14, after: ['backend/src/a.ts'] });
  assert.equal(status, 0, output);
});

test('fails, without claiming drift, when the deployed commit is unknown or not on main', (t) => {
  for (const machines of ['', '[]', JSON.stringify([machine('deployment-01ABC')]), JSON.stringify([machine(`release-${SHA}`)])]) {
    const { status, output } = runCheck(t, { ageDays: 1, machines });
    assert.equal(status, 1, output);
    assert.match(output, /Could not verify what production runs/);
    assert.doesNotMatch(output, /within the allowed/);
  }
});
