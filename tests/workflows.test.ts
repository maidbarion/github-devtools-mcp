import { generateKeyPairSync } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { AppError, CommandOutputLimitError } from '../src/errors/app-error.js';
import { createGhClient } from '../src/github/gh-client.js';
import { createWorkflowService } from '../src/services/workflow-service.js';
import { createWriteService } from '../src/services/write-service.js';
import { parseWritePolicy } from '../src/schemas/writes.js';
import { extractFailureExcerpts } from '../src/services/failure-excerpts.js';

const repo = 'example/project';
const url = 'https://github.com/' + repo;
const timestamp = '2026-11-30T12:00:00Z';
const run = {
  databaseId: 42,
  workflowName: 'Build',
  headBranch: 'main',
  status: 'completed',
  conclusion: 'failure',
  createdAt: timestamp,
  url: url + '/actions/runs/42',
};
const job = {
  databaseId: 50,
  name: 'Test',
  status: 'completed',
  conclusion: 'failure',
  url: run.url + '/job/50',
  steps: [
    { number: 1, name: 'Install', status: 'completed', conclusion: 'success' },
    { number: 2, name: 'Test', status: 'completed', conclusion: 'failure' },
  ],
};
const runDetail = { ...run, attempt: 2, jobs: [job] };
const pull = {
  number: 12,
  title: 'Improve docs',
  body: 'Details',
  state: 'OPEN',
  url: url + '/pull/12',
  author: { login: 'contributor' },
  baseRefName: 'main',
  headRefName: 'docs/update',
  isDraft: true,
  mergeable: 'UNKNOWN',
  reviewDecision: '',
  statusCheckRollup: [
    {
      __typename: 'CheckRun',
      name: 'Test',
      status: 'COMPLETED',
      conclusion: 'SUCCESS',
      detailsUrl: run.url,
    },
    {
      __typename: 'StatusContext',
      context: 'Build',
      state: 'PENDING',
      targetUrl: '',
    },
  ],
};

function fixture() {
  const execute = vi.fn<(args: readonly string[]) => Promise<string>>();
  const service = createWorkflowService(createGhClient(execute));
  return { execute, service };
}

it('inspects a pull request with both GitHub check types and unavailable review data', async () => {
  const { execute, service } = fixture();
  execute.mockResolvedValueOnce(JSON.stringify(pull));
  await expect(
    service.getPullRequest({ repo, number: 12 }),
  ).resolves.toMatchObject({
    repo,
    number: 12,
    title: pull.title,
    description: pull.body,
    url: pull.url,
    author: 'contributor',
    base: 'main',
    head: 'docs/update',
    draft: true,
    mergeability: 'UNKNOWN',
    reviewDecision: null,
    checksAvailable: true,
    checksTruncated: false,
    checks: [
      {
        name: 'Test',
        status: 'COMPLETED',
        conclusion: 'SUCCESS',
        url: run.url,
      },
      { name: 'Build', status: 'PENDING', url: null },
    ],
  });
  expect(execute.mock.calls[0]?.[0]).toEqual([
    'pr',
    'view',
    '12',
    '--repo',
    'github.com/' + repo,
    '--json',
    'number,title,body,state,url,author,baseRefName,headRefName,isDraft,mergeable,reviewDecision,statusCheckRollup',
  ]);
});

it('bounds PR descriptions and check lists independently', async () => {
  const { execute, service } = fixture();
  execute.mockResolvedValueOnce(
    JSON.stringify({
      ...pull,
      body: 'x'.repeat(5000),
      statusCheckRollup: Array(40).fill(pull.statusCheckRollup[0]),
    }),
  );
  const result = await service.getPullRequest({ repo, number: 12 });
  expect(result.description).toHaveLength(4096);
  expect(result.checks).toHaveLength(30);
  expect(result).toMatchObject({
    descriptionTruncated: true,
    checksTruncated: true,
  });
});

it.each([
  'Pull request not found or inaccessible.',
  'Repository not found or inaccessible.',
  'GitHub CLI authentication failed.',
  'GitHub CLI timed out.',
])('keeps the sanitized CLI failure %s', async (message) => {
  const { execute, service } = fixture();
  execute.mockRejectedValueOnce(new AppError(message));
  await expect(service.getPullRequest({ repo, number: 12 })).rejects.toThrow(
    message,
  );
});

it.each([
  ['not JSON', 'GitHub CLI returned invalid JSON.'],
  ['{"number":12}', 'Unexpected GitHub pull request response.'],
  [
    JSON.stringify({ ...pull, number: 13 }),
    'GitHub returned a different pull request.',
  ],
])('rejects invalid or mismatched PR responses', async (stdout, expected) => {
  const { execute, service } = fixture();
  execute.mockResolvedValueOnce(stdout);
  await expect(service.getPullRequest({ repo, number: 12 })).rejects.toThrow(
    expected,
  );
});

it('uses one run-list command with literal filters and returns an empty list', async () => {
  const { execute, service } = fixture();
  execute.mockResolvedValueOnce('[]');
  await expect(
    service.listWorkflowRuns({
      repo,
      limit: 10,
      branch: 'feature/a;b',
      status: 'failure',
    }),
  ).resolves.toEqual({ repo, runs: [] });
  expect(execute).toHaveBeenCalledExactlyOnceWith([
    'run',
    'list',
    '--repo',
    'github.com/' + repo,
    '--limit',
    '10',
    '--json',
    'databaseId,workflowName,name,headBranch,status,conclusion,createdAt,url',
    '--branch=feature/a;b',
    '--status=failure',
  ]);
});

it('validates read operations before invoking the CLI and keeps the write allowlist separate', async () => {
  const { execute, service } = fixture();
  const read = createGhClient(execute);
  await expect(
    read({ operation: 'runs', repo: 'https://github.com/example/project' }),
  ).rejects.toThrow('Invalid GitHub read request.');
  await expect(
    read({ operation: 'runs', repo, branch: '--help' }),
  ).rejects.toThrow('Invalid GitHub read request.');
  const { publicKey } = generateKeyPairSync('ed25519');
  const writes = createWriteService(
    parseWritePolicy({
      GITHUB_DEVTOOLS_WRITES: '1',
      GITHUB_DEVTOOLS_WRITE_REPOS: 'other/project',
      GITHUB_DEVTOOLS_APPROVAL_PUBLIC_KEY: publicKey
        .export({ type: 'spki', format: 'der' })
        .toString('base64'),
    }),
  );
  await expect(
    writes.prepare({
      repo,
      operation: 'issue',
      title: 'Example',
      body: 'Example',
      labels: [],
    }),
  ).rejects.toThrow('This repository is outside the GitHub write allowlist.');
  expect(execute).not.toHaveBeenCalled();
  execute.mockResolvedValueOnce('[]');
  await expect(service.listWorkflowRuns({ repo, limit: 10 })).resolves.toEqual({
    repo,
    runs: [],
  });
  expect(execute).toHaveBeenCalledTimes(1);
});

it('reads metadata first, pins logs to the attempt, and sanitizes excerpt text', async () => {
  const { execute, service } = fixture();
  const token = 'ghp_' + 'a'.repeat(36);
  execute
    .mockResolvedValueOnce(JSON.stringify(runDetail))
    .mockResolvedValueOnce(
      'Test\tTest\tPreparing\nTest\tUNKNOWN STEP\t\u001b[31mERROR\u001b[0m\u0007\u202e Authorization: Bearer ' +
        token +
        '\nTest\tTest\tExited',
    );
  const result = await service.investigateWorkflowFailure({ repo, runId: 42 });
  expect(result).toMatchObject({
    run: {
      runId: 42,
      attempt: 2,
      workflowName: 'Build',
      conclusion: 'failure',
    },
    failedJobs: [
      { databaseId: 50, failedSteps: [{ number: 2, name: 'Test' }] },
    ],
    logs: { status: 'excerpts', truncated: false, incomplete: true },
  });
  expect(result.logs.excerpts).toEqual([
    'Test Test Preparing\nTest UNKNOWN STEP ERROR Authorization: [redacted credential]\nTest Test Exited',
  ]);
  expect(execute).toHaveBeenCalledTimes(2);
  expect(execute.mock.calls[0]?.[0]).toEqual([
    'run',
    'view',
    '42',
    '--repo',
    'github.com/' + repo,
    '--json',
    'databaseId,workflowName,name,headBranch,status,conclusion,createdAt,url,attempt,jobs',
  ]);
  expect(execute).toHaveBeenNthCalledWith(
    2,
    [
      'run',
      'view',
      '42',
      '--repo',
      'github.com/' + repo,
      '--attempt',
      '2',
      '--log-failed',
    ],
    { timeoutMs: 10000, maxStdoutBytes: 262144, maxStderrBytes: 16384 },
  );
});

it.each([
  ['completed', 'success', 'not_requested'],
  ['in_progress', '', 'pending'],
  ['queued', null, 'pending'],
  ['completed', 'cancelled', 'not_requested'],
])(
  'reports %s / %s without fetching logs',
  async (status, conclusion, logStatus) => {
    const { execute, service } = fixture();
    execute.mockResolvedValueOnce(
      JSON.stringify({ ...run, status, conclusion, attempt: 1, jobs: [] }),
    );
    await expect(
      service.investigateWorkflowFailure({ repo, runId: 42 }),
    ).resolves.toMatchObject({
      run: { status, conclusion: conclusion || null },
      failedJobs: [],
      logs: { status: logStatus, excerpts: [] },
    });
    expect(execute).toHaveBeenCalledTimes(1);
  },
);

it('preserves run metadata if logs are empty or jobs are unavailable', async () => {
  const { execute, service } = fixture();
  execute
    .mockResolvedValueOnce(JSON.stringify({ ...runDetail, jobs: null }))
    .mockResolvedValueOnce('');
  await expect(
    service.investigateWorkflowFailure({ repo, runId: 42 }),
  ).resolves.toMatchObject({
    jobsAvailable: false,
    logs: { status: 'unavailable', excerpts: [] },
  });
});

it.each([
  [new Error('raw credential'), 'unavailable'],
  [new AppError('GitHub CLI timed out.'), 'unavailable'],
  [new CommandOutputLimitError(), 'capture_limit'],
])(
  'classifies log capture errors without discarding evidence',
  async (error, status) => {
    const { execute, service } = fixture();
    execute
      .mockResolvedValueOnce(JSON.stringify(runDetail))
      .mockRejectedValueOnce(error);
    const result = await service.investigateWorkflowFailure({
      repo,
      runId: 42,
    });
    expect(result.logs).toMatchObject({
      status,
      truncated: status === 'capture_limit',
      excerpts: [],
    });
    expect(result.failedJobs).toHaveLength(1);
    expect(JSON.stringify(result)).not.toContain('raw credential');
  },
);

it('caps excerpt length and count while retaining failure and adjacent context', async () => {
  const { execute, service } = fixture();
  const raw = Array.from(
    { length: 10 },
    (_, index) =>
      'before ' +
      index +
      '\n' +
      'a'.repeat(400) +
      ' ERROR at ' +
      index +
      '\nafter ' +
      index +
      '\n',
  ).join('');
  execute
    .mockResolvedValueOnce(JSON.stringify(runDetail))
    .mockResolvedValueOnce(raw);
  const result = await service.investigateWorkflowFailure({ repo, runId: 42 });
  expect(result.logs).toMatchObject({ status: 'excerpts', truncated: true });
  expect(result.logs.excerpts).toHaveLength(6);
  expect(result.logs.excerpts[0]).toMatch(/before 0\n.*ERROR at 0\nafter 0/);
  expect(result.logs.excerpts.every((excerpt) => excerpt.length <= 800)).toBe(
    true,
  );
  expect(result.logs.excerpts.join('').length).toBeLessThanOrEqual(4800);
});

it('looks for failure evidence in log messages even if the step name contains failure words', () => {
  const lines = Array.from(
    { length: 20 },
    () => 'Test\tCheck for failure\tRunning',
  );
  lines.push(
    'Test\tCheck for failure\tERROR: expected 2 results',
    'Test\tCheck for failure\tFinished',
  );
  expect(extractFailureExcerpts(lines.join('\n'))).toEqual({
    excerpts: [
      'Test Check for failure Running\nTest Check for failure ERROR: expected 2 results\nTest Check for failure Finished',
    ],
    truncated: false,
    incomplete: false,
  });
});

function healthFixture(actions: () => string) {
  const { execute, service } = fixture();
  execute.mockImplementation(async ([command]) => {
    if (command === 'repo')
      return JSON.stringify({
        nameWithOwner: repo,
        visibility: 'PUBLIC',
        isPrivate: false,
        url,
      });
    if (command === 'issue') return '[]';
    if (command === 'pr')
      return JSON.stringify([
        {
          number: 12,
          title: pull.title,
          url: pull.url,
          isDraft: true,
          updatedAt: timestamp,
        },
      ]);
    return actions();
  });
  return { execute, service };
}

it('returns a partial health snapshot if Actions is disabled or inaccessible', async () => {
  const { execute, service } = healthFixture(() => {
    throw new AppError('Repository not found or inaccessible.');
  });
  await expect(service.getRepositoryHealth(repo)).resolves.toMatchObject({
    repository: { data: { fullName: repo } },
    openIssues: { data: [] },
    openPullRequests: { data: [{ number: 12 }] },
    workflowRuns: { error: 'Repository not found or inaccessible.' },
    sampleLimit: 5,
    sampleCounts: { openIssues: 0, openPullRequests: 1, workflowRuns: null },
    ci: { status: 'unavailable' },
  });
  expect(execute.mock.calls.map(([args]) => args.slice(0, 2))).toEqual([
    ['repo', 'view'],
    ['issue', 'list'],
    ['pr', 'list'],
    ['run', 'list'],
  ]);
});

it('counts failed and pending runs only within the health sample', async () => {
  const { service } = healthFixture(() =>
    JSON.stringify([
      run,
      { ...run, databaseId: 43, status: 'queued', conclusion: '' },
      { ...run, databaseId: 44, conclusion: 'cancelled' },
    ]),
  );
  await expect(service.getRepositoryHealth(repo)).resolves.toMatchObject({
    sampleCounts: { workflowRuns: 3 },
    ci: { status: 'sampled', failedRuns: 1, pendingRuns: 1 },
  });
});
