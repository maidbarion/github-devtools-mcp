import { McpServer } from '@modelcontextprotocol/server';
import { issuesInput, repoInput } from './schemas/github.js';
import { createGithubService } from './services/github-service.js';
import { draftInput, draftIssue } from './services/issue-draft-service.js';
import { toolResult } from './tools/result.js';
import {
  executeInput,
  issueCreationInput,
  prCreationInput,
} from './schemas/writes.js';
import { createWriteService } from './services/write-service.js';

export function createServer(
  github = createGithubService(),
  writes = createWriteService(),
) {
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
  server.registerTool(
    'prepare_issue_creation',
    {
      description:
        'Prepare the exact issue for local human approval. Performs no GitHub write.',
      inputSchema: issueCreationInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        openWorldHint: false,
      },
    },
    (input) =>
      toolResult(() => writes.prepare({ operation: 'issue', ...input })),
  );
  server.registerTool(
    'prepare_pull_request_creation',
    {
      description:
        'Prepare a draft pull request between two remote branches for local human approval. Performs no GitHub write.',
      inputSchema: prCreationInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        openWorldHint: false,
      },
    },
    (input) =>
      toolResult(() => writes.prepare({ operation: 'pull_request', ...input })),
  );
  server.registerTool(
    'create_issue',
    {
      description:
        'Create the exact issue approved in a separate local terminal. Requires its proposal ID.',
      inputSchema: executeInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    ({ proposalId }) => toolResult(() => writes.execute(proposalId, 'issue')),
  );
  server.registerTool(
    'create_pull_request',
    {
      description:
        'Create the exact draft pull request approved in a separate local terminal. Requires its proposal ID.',
      inputSchema: executeInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    ({ proposalId }) =>
      toolResult(() => writes.execute(proposalId, 'pull_request')),
  );
  return server;
}
