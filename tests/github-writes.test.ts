import { generateKeyPairSync } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AppError } from '../src/errors/app-error.js';
import { createGhWriteClient } from '../src/github/gh-write-client.js';
import {
  issueCreationInput,
  parseWritePolicy,
  prCreationInput,
  type WriteAction,
} from '../src/schemas/writes.js';
import { createProposalStore } from '../src/services/proposal-store.js';
import { createWriteService } from '../src/services/write-service.js';

const repo = 'example/project';
const body = 'example\n' + '$(whoami); --repo other/target\n'.repeat(500);
const issue = {
  operation: 'issue',
  repo,
  title: '--help; $(whoami)',
  body,
  labels: ['help wanted'],
} satisfies WriteAction;
const pr = {
  operation: 'pull_request',
  repo,
  title: 'Review change',
  body,
  base: 'main',
  head: 'feature/fix',
} satisfies WriteAction;
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const settings = {
  GITHUB_DEVTOOLS_WRITES: '1',
  GITHUB_DEVTOOLS_WRITE_REPOS: 'Example/Project',
  GITHUB_DEVTOOLS_APPROVAL_PUBLIC_KEY: publicKey
    .export({ format: 'der', type: 'spki' })
    .toString('base64'),
};
const allowed = parseWritePolicy(settings);
let root: string;
let now: number;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'github-devtools-write-test-'));
  now = Date.now();
});
afterEach(async () => {
  await rm(root, { force: true, recursive: true });
});

function fixture() {
  const store = createProposalStore(root, () => now);
  const approver = createProposalStore(root, () => now);
  const write = vi.fn().mockResolvedValue({ repo, number: 42 });
  const service = createWriteService(allowed, store, write);
  return { service, approver, write };
}

it('defaults off and rejects missing, malformed, wildcard or hosted allowlists', () => {
  expect(parseWritePolicy({})).toEqual({
    error: 'GitHub writes are disabled.',
  });
  expect(parseWritePolicy({ GITHUB_DEVTOOLS_WRITES: '1' })).toHaveProperty(
    'error',
  );
  for (const value of [
    'example/*',
    'github.com/example/project',
    'example/project,',
    'https://example/project',
  ]) {
    expect(
      parseWritePolicy({
        GITHUB_DEVTOOLS_WRITES: '1',
        GITHUB_DEVTOOLS_WRITE_REPOS: value,
      }),
    ).toHaveProperty('error');
  }
});

it('validates strict fields, unsafe branch names, blank bodies, and CSV labels', () => {
  expect(issueCreationInput.safeParse({ ...issue }).success).toBe(false);
  expect(
    issueCreationInput.safeParse({ repo, title: issue.title, body }).success,
  ).toBe(true);
  expect(
    issueCreationInput.safeParse({ repo, title: issue.title, body: '\0' })
      .success,
  ).toBe(false);
  expect(
    issueCreationInput.safeParse({
      repo,
      title: issue.title,
      body,
      labels: ['one,two'],
    }).success,
  ).toBe(false);
  for (const head of [
    'main',
    'owner:branch',
    '../x',
    'refs/tags/v1',
    '--help',
    'feature\n',
  ]) {
    expect(
      prCreationInput.safeParse({
        repo,
        title: pr.title,
        body,
        base: 'main',
        head,
      }).success,
    ).toBe(false);
  }
});

it('normalizes the allowlisted repo and rejects disallowed repositories before staging', async () => {
  const { service, write } = fixture();
  await expect(
    service.prepare({ ...issue, repo: 'other/repo' }),
  ).rejects.toThrow('outside');
  const proposal = await service.prepare({ ...issue, repo: 'EXAMPLE/PROJECT' });
  expect(proposal).toMatchObject({
    action: issue,
    proposalId: expect.stringMatching(/^[a-f0-9]{48}$/),
  });
  expect(write).not.toHaveBeenCalled();
});

it('rejects missing approval, wrong operation and revoked repository policy', async () => {
  const { service, approver, write } = fixture();
  await expect(service.execute('0'.repeat(48), 'issue')).rejects.toThrow(
    'missing',
  );
  const { proposalId } = await service.prepare(issue);
  await expect(service.execute(proposalId, 'issue')).rejects.toThrow(
    'no valid local approval',
  );
  await approver.approve(await approver.read(proposalId), privateKey);
  await expect(service.execute(proposalId, 'pull_request')).rejects.toThrow(
    'no valid local approval',
  );
  const restricted = createWriteService(
    parseWritePolicy({
      ...settings,
      GITHUB_DEVTOOLS_WRITE_REPOS: 'other/repo',
    }),
    approver,
    write,
  );
  await expect(restricted.execute(proposalId, 'issue')).rejects.toThrow(
    'outside',
  );
  expect(write).not.toHaveBeenCalled();
});

it('binds review and approval to the payload and expiry', async () => {
  const { service, approver, write } = fixture();
  const { proposalId } = await service.prepare(issue);
  const record = await approver.read(proposalId);
  await expect(
    approver.approve(
      { ...record, action: { ...record.action, title: 'Changed' } },
      privateKey,
    ),
  ).rejects.toThrow('invalid');
  await approver.approve(record, privateKey);
  const path = join(root, proposalId + '.pending');
  const original = await readFile(path, 'utf8');
  await writeFile(
    path,
    JSON.stringify({
      ...record,
      action: { ...record.action, body: 'Changed after approval' },
    }),
  );
  await expect(service.execute(proposalId, 'issue')).rejects.toThrow(
    'no valid local approval',
  );
  await writeFile(path, original);
  now += 600_000;
  await expect(service.execute(proposalId, 'issue')).rejects.toThrow('expired');
  expect(write).not.toHaveBeenCalled();
});

it('allows only one attempt across independent services even on timeout', async () => {
  const { service, approver, write } = fixture();
  write.mockRejectedValue(new AppError('GitHub CLI timed out.'));
  const { proposalId } = await service.prepare(pr);
  await approver.approve(await approver.read(proposalId), privateKey);
  const second = createWriteService(
    allowed,
    createProposalStore(root, () => now),
    write,
  );
  const results = await Promise.allSettled([
    service.execute(proposalId, 'pull_request'),
    second.execute(proposalId, 'pull_request'),
  ]);
  expect(
    results
      .map((result) =>
        result.status === 'rejected' ? String(result.reason) : '',
      )
      .sort(),
  ).toEqual([
    'Error: GitHub CLI timed out.',
    'Error: Proposal has no valid local approval or has already been used.',
  ]);
  await expect(second.execute(proposalId, 'pull_request')).rejects.toThrow(
    'already been used',
  );
  expect(write).toHaveBeenCalledExactlyOnceWith(pr, expect.any(Function));
});

it('rejects a signature made with an unpinned key', async () => {
  const { service, approver, write } = fixture();
  const { proposalId } = await service.prepare(issue);
  const attacker = generateKeyPairSync('ed25519');
  await approver.approve(await approver.read(proposalId), attacker.privateKey);
  await expect(service.execute(proposalId, 'issue')).rejects.toThrow(
    'no valid local approval',
  );
  expect(write).not.toHaveBeenCalled();
});

function mockRunner() {
  return vi.fn(async (args: readonly string[]) => {
    switch (args[5]) {
      case 'repos/example/project':
        return JSON.stringify({ full_name: 'Example/Project' });
      case 'repos/example/project/labels/help%20wanted':
        return JSON.stringify({ name: 'help wanted' });
      case 'repos/example/project/branches/main':
        return JSON.stringify({
          name: 'main',
          commit: { sha: 'a'.repeat(40) },
        });
      case 'repos/example/project/branches/feature%2Ffix':
        return JSON.stringify({
          name: 'feature/fix',
          commit: { sha: 'b'.repeat(40) },
        });
      case 'repos/example/project/compare/' +
        'a'.repeat(40) +
        '...' +
        'b'.repeat(40) +
        '?per_page=1':
        return '{"ahead_by":2}';
      case 'repos/example/project/pulls':
        return '[]';
    }
    if (args[0] === 'issue')
      return 'https://github.com/Example/Project/issues/42\n';
    if (args[0] === 'pr') return 'https://github.com/Example/Project/pull/43\n';
    throw new Error('Unexpected mocked command');
  });
}

it('creates an issue using exact arguments and a body pipe', async () => {
  const run = mockRunner();
  await expect(createGhWriteClient(run)(issue, () => {})).resolves.toEqual({
    repo,
    number: 42,
    url: 'https://github.com/Example/Project/issues/42',
  });
  expect(run).toHaveBeenLastCalledWith(
    [
      'issue',
      'create',
      '--repo',
      'github.com/example/project',
      '--title=' + issue.title,
      '--body-file',
      '-',
      '--label=help wanted',
    ],
    undefined,
    body,
  );
});

it('preflights both remote branches, comparison and existing PRs and requests a draft', async () => {
  const run = mockRunner();
  await expect(createGhWriteClient(run)(pr, () => {})).resolves.toEqual({
    repo,
    number: 43,
    url: 'https://github.com/Example/Project/pull/43',
    draft: true,
  });
  expect(run).toHaveBeenCalledTimes(6);
  expect(run).toHaveBeenCalledWith([
    'api',
    '--hostname',
    'github.com',
    '--method',
    'GET',
    'repos/example/project/pulls',
    '-f',
    'state=open',
    '-f',
    'base=main',
    '-f',
    'head=example:feature/fix',
    '-f',
    'per_page=1',
  ]);
  expect(run).toHaveBeenLastCalledWith(
    [
      'pr',
      'create',
      '--repo',
      'github.com/example/project',
      '--title=Review change',
      '--body-file',
      '-',
      '--base=main',
      '--head=feature/fix',
      '--draft',
    ],
    undefined,
    body,
  );
});

it.each([
  [
    'repo redirect',
    'repos/example/project',
    '{"full_name":"other/project"}',
    'different name',
  ],
  [
    'missing branch',
    'repos/example/project/branches/main',
    new AppError('Repository not found or inaccessible.'),
    'remote branch',
  ],
  [
    'existing PR',
    'repos/example/project/pulls',
    '[{"number":43}]',
    'already exists',
  ],
  [
    'no commits',
    'repos/example/project/compare/' +
      'a'.repeat(40) +
      '...' +
      'b'.repeat(40) +
      '?per_page=1',
    '{"ahead_by":0}',
    'no commits',
  ],
])('blocks PR creation on %s', async (_case, endpoint, response, message) => {
  const fallback = mockRunner();
  const run = vi.fn(async (args: readonly string[]) => {
    if (args[5] !== endpoint) return fallback(args);
    if (response instanceof Error) throw response;
    return response;
  });
  await expect(createGhWriteClient(run)(pr, () => {})).rejects.toThrow(message);
  expect(run.mock.calls.every(([args]) => args[0] === 'api')).toBe(true);
});

it('checks approval freshness after preflights and before creating', async () => {
  const run = mockRunner();
  await expect(
    createGhWriteClient(run)(pr, () => {
      throw new AppError('expired');
    }),
  ).rejects.toThrow('expired');
  expect(run.mock.calls.every(([args]) => args[0] === 'api')).toBe(true);
});

it.each([
  'GitHub CLI authentication failed.',
  'Repository not found or inaccessible.',
  'GitHub CLI timed out.',
])(
  'reports sanitized creation failure and ambiguous outcome for %s',
  async (reason) => {
    const fallback = mockRunner();
    const run = vi.fn((args: readonly string[]) =>
      args[0] === 'issue'
        ? Promise.reject(new AppError(reason))
        : fallback(args),
    );
    await expect(createGhWriteClient(run)(issue, () => {})).rejects.toThrow(
      reason + ' Check GitHub',
    );
  },
);

it('checks that every issue label exists before attempting creation', async () => {
  const run = mockRunner()
    .mockResolvedValueOnce('{"full_name":"example/project"}')
    .mockRejectedValueOnce(
      new AppError('Repository not found or inaccessible.'),
    );
  await expect(createGhWriteClient(run)(issue, () => {})).rejects.toThrow(
    'issue label was not found',
  );
  expect(run).toHaveBeenCalledTimes(2);
});

it('rejects malformed or misdirected URLs even when the CLI reports success', async () => {
  const fallback = mockRunner();
  const run = (args: readonly string[]) =>
    args[0] === 'issue'
      ? Promise.resolve('https://github.com/other/project/issues/5')
      : fallback(args);
  await expect(createGhWriteClient(run)(issue, () => {})).rejects.toThrow(
    'expected creation URL',
  );
});
