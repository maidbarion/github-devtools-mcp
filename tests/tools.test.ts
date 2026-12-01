import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AppError } from '../src/errors/app-error.js';
import { createServer } from '../src/server.js';

const github = { getRepoInfo: vi.fn(), listIssues: vi.fn() };
const repo = 'octocat/hello-world';
let client: Client;
let server: ReturnType<typeof serveStdio>;

beforeEach(async () => {
  vi.resetAllMocks();
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  server = serveStdio(() => createServer(github), {
    transport: serverTransport,
  });
  client = new Client({ name: 'test-client', version: '1.0.0' });
  await client.connect(clientTransport);
});

afterEach(async () => {
  await client.close();
  await server.close();
});

it('registers all three tools with read-only annotations', async () => {
  const { tools } = await client.listTools();
  expect(tools.map(({ name }) => name).sort()).toEqual([
    'draft_issue',
    'get_repo_info',
    'list_issues',
  ]);
  expect(tools.every(({ annotations }) => annotations?.readOnlyHint)).toBe(
    true,
  );
});

it.each([
  ['get_repo_info', { repo: '--help' }],
  ['list_issues', { repo, limit: 101 }],
  ['list_issues', { repo, limit: 1.5 }],
  ['list_issues', { repo, state: 'pending' }],
  ['list_issues', { repo, extra: true }],
  ['draft_issue', { repo, title: ' ', description: 'Example' }],
  [
    'draft_issue',
    {
      repo,
      title: 'Example',
      description: 'Example',
      acceptanceCriteria: [' '],
    },
  ],
])('rejects invalid %s arguments', async (name, args) => {
  const result = await client.callTool({ name, arguments: args });
  expect(result.isError).toBe(true);
  expect(github.getRepoInfo).not.toHaveBeenCalled();
  expect(github.listIssues).not.toHaveBeenCalled();
});

it('returns structured drafts without calling either GitHub operation', async () => {
  const result = await client.callTool({
    name: 'draft_issue',
    arguments: { repo, title: 'Title', description: 'Description' },
  });
  expect(result.structuredContent).toMatchObject({
    repo,
    created: false,
    title: 'Title',
  });
  expect(github.getRepoInfo).not.toHaveBeenCalled();
  expect(github.listIssues).not.toHaveBeenCalled();
});

it('does not echo unexpected property names or values', async () => {
  const result = await client.callTool({
    name: 'get_repo_info',
    arguments: { repo, 'sensitive-key': 'sensitive-value' },
  });
  expect(result.isError).toBe(true);
  expect(JSON.stringify(result)).not.toContain('sensitive-');
});

it('returns a tool error and stays available for the next call', async () => {
  github.getRepoInfo.mockRejectedValue(
    new AppError('Repository not found or inaccessible.'),
  );
  expect(
    await client.callTool({ name: 'get_repo_info', arguments: { repo } }),
  ).toMatchObject({
    isError: true,
    content: [{ type: 'text', text: 'Repository not found or inaccessible.' }],
  });
  github.listIssues.mockResolvedValue({ repo, issues: [] });
  const result = await client.callTool({
    name: 'list_issues',
    arguments: { repo },
  });
  expect(result.structuredContent).toEqual({ repo, issues: [] });
  expect(github.listIssues).toHaveBeenCalledWith({
    repo,
    state: 'open',
    limit: 20,
  });
});
