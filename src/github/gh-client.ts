import * as z from 'zod/v4';
import { AppError } from '../errors/app-error.js';
import { runCommand } from '../process/run-command.js';
import { issuesInput, repoInput } from '../schemas/github.js';

const command = z.discriminatedUnion('operation', [
  repoInput.extend({ operation: z.literal('repo') }),
  issuesInput.extend({ operation: z.literal('issues') }),
]);

export function createGhClient(run = runCommand) {
  return async (request: z.input<typeof command>): Promise<unknown> => {
    const parsed = command.safeParse(request);
    if (!parsed.success) throw new AppError('Invalid GitHub read request.');
    const input = parsed.data;
    const args =
      input.operation === 'repo'
        ? [
            'repo',
            'view',
            input.repo,
            '--json',
            'nameWithOwner,description,url,visibility,isPrivate,defaultBranchRef,primaryLanguage,isArchived',
          ]
        : [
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
    const stdout = await run(args);
    try {
      return JSON.parse(stdout) as unknown;
    } catch {
      throw new AppError('GitHub CLI returned invalid JSON.');
    }
  };
}
