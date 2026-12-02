import * as z from 'zod/v4';
import { AppError } from '../errors/app-error.js';
import { runCommand } from '../process/run-command.js';
import { canonicalRepo, writeAction } from '../schemas/writes.js';

const repoResponse = z.object({ full_name: canonicalRepo });
const branchResponse = z.object({
  name: z.string(),
  commit: z.object({ sha: z.string().regex(/^[a-f0-9]{40}$/) }),
});
const comparison = z.object({ ahead_by: z.int().nonnegative() });
const labelResponse = z.object({ name: z.string() });
const existing = z.array(z.object({ number: z.int().positive() })).max(1);
const created = z
  .string()
  .max(512)
  .regex(/^https:\/\/github\.com\/[^/]+\/[^/]+\/(?:issues|pull)\/[1-9][0-9]*$/);
const unknownOutcome =
  'Check GitHub before preparing another proposal. The approval was consumed and the outcome may be uncertain.';

export function createGhWriteClient(run = runCommand) {
  async function get<T>(
    schema: z.ZodType<T>,
    endpoint: string,
    fields: string[] = [],
  ) {
    const result = await run([
      'api',
      '--hostname',
      'github.com',
      '--method',
      'GET',
      endpoint,
      ...fields,
    ]);
    try {
      return schema.parse(JSON.parse(result));
    } catch {
      throw new AppError('GitHub CLI returned an invalid preflight response.');
    }
  }

  return async (input: unknown, assertFresh: () => void) => {
    const parsed = writeAction.safeParse(input);
    if (!parsed.success) throw new AppError('Invalid GitHub write proposal.');
    const action = parsed.data;
    const endpoint = 'repos/' + action.repo;
    const repo = await get(repoResponse, endpoint);
    if (repo.full_name !== action.repo)
      throw new AppError(
        'GitHub resolved the repository to a different name. Check the allowlist.',
      );

    let args: string[];
    const common = [
      '--repo',
      'github.com/' + action.repo,
      '--title=' + action.title,
      '--body-file',
      '-',
    ];
    if (action.operation === 'issue') {
      await Promise.all(
        action.labels.map(async (label) => {
          try {
            const result = await get(
              labelResponse,
              endpoint + '/labels/' + encodeURIComponent(label),
            );
            if (result.name.toLowerCase() !== label.toLowerCase())
              throw new AppError('GitHub returned a different label.');
          } catch (error) {
            if (
              error instanceof AppError &&
              error.message.startsWith('Repository not found')
            ) {
              throw new AppError(
                'An issue label was not found or is inaccessible. Check the repository labels and permissions.',
              );
            }
            throw error;
          }
        }),
      );
      args = [
        'issue',
        'create',
        ...common,
        ...action.labels.map((label) => '--label=' + label),
      ];
    } else {
      const [base, head] = await Promise.all(
        [action.base, action.head].map(async (name) => {
          try {
            const branch = await get(
              branchResponse,
              endpoint + '/branches/' + encodeURIComponent(name),
            );
            if (branch.name !== name)
              throw new AppError('GitHub returned a different branch.');
            return branch;
          } catch (error) {
            if (
              error instanceof AppError &&
              error.message.startsWith('Repository not found')
            ) {
              throw new AppError(
                'A requested remote branch was not found or is inaccessible.',
              );
            }
            throw error;
          }
        }),
      );
      const [diff, pulls] = await Promise.all([
        get(
          comparison,
          endpoint +
            '/compare/' +
            base.commit.sha +
            '...' +
            head.commit.sha +
            '?per_page=1',
        ),
        get(existing, endpoint + '/pulls', [
          '-f',
          'state=open',
          '-f',
          'base=' + action.base,
          '-f',
          'head=' + action.repo.split('/')[0] + ':' + action.head,
          '-f',
          'per_page=1',
        ]),
      ]);
      if (diff.ahead_by === 0)
        throw new AppError(
          'The head branch has no commits ahead of the base branch.',
        );
      if (pulls.length)
        throw new AppError(
          'An open pull request already exists for these branches.',
        );
      args = [
        'pr',
        'create',
        ...common,
        '--base=' + action.base,
        '--head=' + action.head,
        '--draft',
      ];
    }

    assertFresh();
    let output;
    try {
      output = (await run(args, undefined, action.body)).trim();
    } catch (error) {
      const reason =
        error instanceof AppError
          ? error.message
          : 'GitHub CLI failed during creation.';
      throw new AppError(reason + ' ' + unknownOutcome);
    }
    const segment = action.operation === 'issue' ? 'issues' : 'pull';
    const url = created.safeParse(output);
    const prefix = 'https://github.com/' + action.repo + '/' + segment + '/';
    const number = Number(output.slice(prefix.length));
    if (
      !url.success ||
      !output.toLowerCase().startsWith(prefix) ||
      !Number.isSafeInteger(number)
    ) {
      throw new AppError(
        'GitHub CLI did not return the expected creation URL. ' +
          unknownOutcome,
      );
    }
    return {
      repo: action.repo,
      url: url.data,
      number,
      ...(action.operation === 'pull_request' ? { draft: true } : {}),
    };
  };
}
