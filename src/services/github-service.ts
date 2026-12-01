import { AppError } from '../errors/app-error.js';
import { createGhClient } from '../github/gh-client.js';
import {
  issuesInput,
  issuesResponse,
  repoResponse,
} from '../schemas/github.js';
import type * as z from 'zod/v4';

export function createGithubService(read = createGhClient()) {
  return {
    async getRepoInfo(repo: string) {
      const result = repoResponse.safeParse(
        await read({ operation: 'repo', repo }),
      );
      if (!result.success)
        throw new AppError('Unexpected GitHub repository response.');
      const {
        nameWithOwner,
        description,
        url,
        visibility,
        isPrivate,
        defaultBranchRef,
        primaryLanguage,
        isArchived,
      } = result.data;
      return {
        fullName: nameWithOwner,
        description: description ?? null,
        url,
        visibility,
        isPrivate,
        defaultBranch: defaultBranchRef?.name ?? null,
        primaryLanguage: primaryLanguage?.name ?? null,
        isArchived: isArchived ?? null,
      };
    },
    async listIssues(input: z.output<typeof issuesInput>) {
      const result = issuesResponse.safeParse(
        await read({ ...input, operation: 'issues' }),
      );
      if (!result.success)
        throw new AppError('Unexpected GitHub issue list response.');
      return {
        repo: input.repo,
        issues: result.data.map(({ labels, ...issue }) => ({
          ...issue,
          labels: labels.map(({ name }) => name),
        })),
      };
    },
  };
}
