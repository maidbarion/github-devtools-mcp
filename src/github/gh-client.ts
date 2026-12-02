import * as z from 'zod/v4';
import { AppError } from '../errors/app-error.js';
import { runCommand } from '../process/run-command.js';
import { issuesInput, repoInput } from '../schemas/github.js';
import {
  pullRequestInput,
  workflowFailureInput,
  workflowRunsInput,
} from '../schemas/workflows.js';

const command = z.discriminatedUnion('operation', [
  repoInput.extend({ operation: z.literal('repo') }),
  issuesInput.extend({ operation: z.literal('issues') }),
  pullRequestInput.extend({ operation: z.literal('pull') }),
  repoInput.extend({ operation: z.literal('pulls') }),
  workflowRunsInput.extend({ operation: z.literal('runs') }),
  workflowFailureInput.extend({ operation: z.literal('run') }),
  workflowFailureInput.extend({
    operation: z.literal('failedLogs'),
    attempt: z.int().positive(),
  }),
]);

const runFields =
  'databaseId,workflowName,name,headBranch,status,conclusion,createdAt,url';
export const healthSampleLimit = 5;
const logLimits = {
  timeoutMs: 10_000,
  maxStdoutBytes: 256 * 1024,
  maxStderrBytes: 16 * 1024,
};

function commandArgs(input: z.output<typeof command>): string[] {
  const target = ['--repo', 'github.com/' + input.repo];
  switch (input.operation) {
    case 'repo':
      return [
        'repo',
        'view',
        input.repo,
        '--json',
        'nameWithOwner,description,url,visibility,isPrivate,defaultBranchRef,primaryLanguage,isArchived',
      ];
    case 'issues':
      return [
        'issue',
        'list',
        '--repo',
        input.repo,
        '--state',
        input.state,
        '--limit',
        String(input.limit),
        '--json',
        'number,title,state,url,labels,createdAt,updatedAt,closedAt',
      ];
    case 'pull':
      return [
        'pr',
        'view',
        String(input.number),
        ...target,
        '--json',
        'number,title,body,state,url,author,baseRefName,headRefName,isDraft,mergeable,reviewDecision,statusCheckRollup',
      ];
    case 'pulls':
      return [
        'pr',
        'list',
        ...target,
        '--state',
        'open',
        '--limit',
        String(healthSampleLimit),
        '--json',
        'number,title,url,isDraft,updatedAt',
      ];
    case 'runs':
      return [
        'run',
        'list',
        ...target,
        '--limit',
        String(input.limit),
        '--json',
        runFields,
        ...(input.branch === undefined ? [] : ['--branch=' + input.branch]),
        ...(input.status === undefined ? [] : ['--status=' + input.status]),
      ];
    case 'run':
      return [
        'run',
        'view',
        String(input.runId),
        ...target,
        '--json',
        runFields + ',attempt,jobs',
      ];
    case 'failedLogs':
      return [
        'run',
        'view',
        String(input.runId),
        ...target,
        '--attempt',
        String(input.attempt),
        '--log-failed',
      ];
  }
}

export function createGhClient(run = runCommand) {
  return async (request: z.input<typeof command>): Promise<unknown> => {
    const parsed = command.safeParse(request);
    if (!parsed.success) throw new AppError('Invalid GitHub read request.');
    const input = parsed.data;
    const args = commandArgs(input);
    if (input.operation === 'failedLogs') return run(args, logLimits);
    const stdout = await run(args);
    try {
      return JSON.parse(stdout) as unknown;
    } catch {
      throw new AppError('GitHub CLI returned invalid JSON.');
    }
  };
}
