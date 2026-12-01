import { describe, expect, it, vi } from 'vitest';
import { createGhClient } from '../src/github/gh-client.js';
import { repository, issuesInput } from '../src/schemas/github.js';
import { createGithubService } from '../src/services/github-service.js';

const repo = 'prime-org/example.repo';
const url = 'https://github.com/' + repo;

describe('GitHub reads', () => {
  it.each([
    '../repo',
    'owner/..',
    'owner/.',
    'owner/-x',
    'owner/a;whoami',
    'owner/a&b',
    'owner/a\n',
    ' owner/a',
    '--help',
    'a/b/c',
    'owner/a\\b',
  ])('rejects %j before spawning', async (invalid) => {
    const run = vi.fn();
    expect(repository.safeParse(invalid).success).toBe(false);
    await expect(
      createGhClient(run)({ operation: 'repo', repo: invalid }),
    ).rejects.toThrow('Invalid');
    expect(run).not.toHaveBeenCalled();
  });

  it('rejects unsupported command shapes', async () => {
    const run = vi.fn();
    const read = createGhClient(run);
    await expect(read({ operation: 'create', repo } as never)).rejects.toThrow(
      'Invalid',
    );
    await expect(
      read({ operation: 'repo', repo, flag: '--web' } as never),
    ).rejects.toThrow('Invalid');
    expect(run).not.toHaveBeenCalled();
  });

  it('selects the repository explicitly and normalises metadata', async () => {
    const run = vi.fn().mockResolvedValue(
      JSON.stringify({
        nameWithOwner: repo,
        url,
        visibility: 'PUBLIC',
        isPrivate: false,
        defaultBranchRef: { name: 'main' },
        primaryLanguage: { name: 'TypeScript' },
        isArchived: false,
      }),
    );
    await expect(
      createGithubService(createGhClient(run)).getRepoInfo(repo),
    ).resolves.toEqual({
      fullName: repo,
      url,
      visibility: 'PUBLIC',
      isPrivate: false,
      description: null,
      defaultBranch: 'main',
      primaryLanguage: 'TypeScript',
      isArchived: false,
    });
    expect(run).toHaveBeenCalledWith([
      'repo',
      'view',
      repo,
      '--json',
      expect.any(String),
    ]);
  });

  it('handles empty lists and default options', async () => {
    const run = vi.fn().mockResolvedValue('[]');
    const service = createGithubService(createGhClient(run));
    await expect(
      service.listIssues(issuesInput.parse({ repo })),
    ).resolves.toEqual({ repo, issues: [] });
    expect(run).toHaveBeenCalledWith([
      'issue',
      'list',
      '--repo',
      repo,
      '--state',
      'open',
      '--limit',
      '20',
      '--json',
      expect.any(String),
    ]);
  });

  it('uses explicit filters and normalises issue labels', async () => {
    const issue = {
      number: 10,
      title: 'Example',
      state: 'CLOSED',
      url: url + '/issues/10',
      labels: [{ name: 'bug', id: 'extra' }],
      createdAt: '2026-01-01T00:00:00Z',
    };
    const run = vi.fn().mockResolvedValue(JSON.stringify([issue]));
    await expect(
      createGithubService(createGhClient(run)).listIssues({
        repo,
        state: 'closed',
        limit: 100,
      }),
    ).resolves.toEqual({ repo, issues: [{ ...issue, labels: ['bug'] }] });
    expect(run).toHaveBeenCalledWith([
      'issue',
      'list',
      '--repo',
      repo,
      '--state',
      'closed',
      '--limit',
      '100',
      '--json',
      expect.any(String),
    ]);
  });

  it.each([
    ['secret malformed payload', 'invalid JSON'],
    ['[{"number":0}]', 'Unexpected GitHub issue list response'],
  ])('sanitises invalid payloads', async (payload, message) => {
    const service = createGithubService(
      createGhClient(vi.fn().mockResolvedValue(payload)),
    );
    await expect(
      service.listIssues(issuesInput.parse({ repo })),
    ).rejects.toThrow(message);
  });

  it('rejects incompatible repository metadata', async () => {
    await expect(
      createGithubService(vi.fn().mockResolvedValue({ url })).getRepoInfo(repo),
    ).rejects.toThrow('Unexpected GitHub repository response.');
  });
});
