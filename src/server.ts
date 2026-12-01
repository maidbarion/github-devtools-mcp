import { McpServer } from '@modelcontextprotocol/server';
import { issuesInput, repoInput } from './schemas/github.js';
import { createGithubService } from './services/github-service.js';
import { draftInput, draftIssue } from './services/issue-draft-service.js';
import { toolResult } from './tools/result.js';

export function createServer(github = createGithubService()) {
  const server = new McpServer({ name: 'github-devtools', version: '1.0.0' });
  server.registerTool(
    'get_repo_info',
    {
      description: 'Read metadata for an explicit GitHub OWNER/REPO.',
      inputSchema: repoInput,
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    ({ repo }) => toolResult(() => github.getRepoInfo(repo)),
  );
  server.registerTool(
    'list_issues',
    {
      description:
        'List issues from an explicit GitHub OWNER/REPO by state and limit.',
      inputSchema: issuesInput,
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    (input) => toolResult(() => github.listIssues(input)),
  );
  server.registerTool(
    'draft_issue',
    {
      description:
        'Format a local GitHub issue draft with optional acceptance criteria and proposed labels.',
      inputSchema: draftInput,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (input) => toolResult(() => draftIssue(input)),
  );
  return server;
}
