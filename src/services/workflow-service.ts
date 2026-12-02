import * as z from 'zod/v4';
import { AppError, CommandOutputLimitError } from '../errors/app-error.js';
import { createGhClient, healthSampleLimit } from '../github/gh-client.js';
import {
  pullRequestInput,
  pullRequestResponse,
  pullSummary,
  workflowFailureInput,
  workflowRun,
  workflowRunDetail,
  workflowRunsInput,
} from '../schemas/workflows.js';
import { extractFailureExcerpts } from './failure-excerpts.js';
import { createGithubService } from './github-service.js';

const failureConclusions = new Set([
  'failure',
  'timed_out',
  'startup_failure',
  'action_required',
]);
const pendingStatuses = new Set([
  'queued',
  'requested',
  'waiting',
  'pending',
  'in_progress',
]);
const maxDescription = 4096;
const maxChecks = 30;
const maxFailedJobs = 20;
const maxFailedSteps = 20;

function response<T>(schema: z.ZodType<T>, raw: unknown, subject: string) {
  const result = schema.safeParse(raw);
  if (!result.success)
    throw new AppError('Unexpected GitHub ' + subject + ' response.');
  return result.data;
}

function summarizeRun(run: z.output<typeof workflowRun>) {
  return {
    runId: run.databaseId,
    workflowName: run.workflowName || run.name || null,
    branch: run.headBranch || null,
    status: run.status,
    conclusion: run.conclusion || null,
    createdAt: run.createdAt,
    url: run.url,
  };
}

function sample<T>(result: PromiseSettledResult<T>) {
  if (result.status === 'fulfilled') return { data: result.value };
  const error: unknown = result.reason;
  return {
    error: error instanceof AppError ? error.message : 'GitHub query failed.',
  };
}

export function createWorkflowService(
  read = createGhClient(),
  github = createGithubService(read),
) {
  async function listWorkflowRuns(input: z.output<typeof workflowRunsInput>) {
    const runs = response(
      z.array(workflowRun).max(input.limit),
      await read({ ...input, operation: 'runs' }),
      'workflow list',
    );
    return { repo: input.repo, runs: runs.map(summarizeRun) };
  }

  return {
    async getPullRequest(input: z.output<typeof pullRequestInput>) {
      const pr = response(
        pullRequestResponse,
        await read({ ...input, operation: 'pull' }),
        'pull request',
      );
      if (pr.number !== input.number)
        throw new AppError('GitHub returned a different pull request.');
      const checks = pr.statusCheckRollup ?? [];
      return {
        repo: input.repo,
        number: pr.number,
        title: pr.title,
        description: pr.body?.slice(0, maxDescription).toWellFormed() ?? null,
        descriptionTruncated: (pr.body?.length ?? 0) > maxDescription,
        state: pr.state,
        url: pr.url,
        author: pr.author?.login || null,
        base: pr.baseRefName,
        head: pr.headRefName,
        draft: pr.isDraft,
        mergeability: pr.mergeable ?? 'UNKNOWN',
        reviewDecision: pr.reviewDecision || null,
        checks: checks.slice(0, maxChecks).map((check) =>
          check.__typename === 'CheckRun'
            ? {
                name: check.name,
                workflowName: check.workflowName || null,
                status: check.status,
                conclusion: check.conclusion || null,
                url: check.detailsUrl ?? null,
              }
            : {
                name: check.context,
                status: check.state,
                url: check.targetUrl ?? null,
              },
        ),
        checksAvailable: pr.statusCheckRollup != null,
        checksTruncated: checks.length > maxChecks,
      };
    },

    listWorkflowRuns,

    async investigateWorkflowFailure(
      input: z.output<typeof workflowFailureInput>,
    ) {
      const run = response(
        workflowRunDetail,
        await read({ ...input, operation: 'run' }),
        'workflow run',
      );
      if (run.databaseId !== input.runId)
        throw new AppError('GitHub returned a different workflow run.');
      const failed = (run.jobs ?? []).filter(
        (job) =>
          failureConclusions.has(job.conclusion ?? '') ||
          job.steps?.some((step) =>
            failureConclusions.has(step.conclusion ?? ''),
          ),
      );
      const result = {
        repo: input.repo,
        run: { ...summarizeRun(run), attempt: run.attempt },
        jobsAvailable: run.jobs != null,
        failedJobsTruncated: failed.length > maxFailedJobs,
        failedJobs: failed.slice(0, maxFailedJobs).map(({ steps, ...job }) => {
          const failedSteps = (steps ?? []).filter((step) =>
            failureConclusions.has(step.conclusion ?? ''),
          );
          return {
            ...job,
            stepsAvailable: steps != null,
            failedSteps: failedSteps.slice(0, maxFailedSteps),
            failedStepsTruncated: failedSteps.length > maxFailedSteps,
          };
        }),
      };

      if (run.status !== 'completed')
        return {
          ...result,
          logs: {
            status: pendingStatuses.has(run.status) ? 'pending' : 'unavailable',
            excerpts: [],
          },
        };
      if (!failureConclusions.has(run.conclusion ?? ''))
        return { ...result, logs: { status: 'not_requested', excerpts: [] } };

      try {
        const raw = await read({
          ...input,
          operation: 'failedLogs',
          attempt: run.attempt,
        });
        if (typeof raw !== 'string' || !raw.trim())
          return { ...result, logs: { status: 'unavailable', excerpts: [] } };
        const { excerpts, truncated, incomplete } = extractFailureExcerpts(raw);
        return {
          ...result,
          logs: {
            status: excerpts.length === 0 ? 'unavailable' : 'excerpts',
            excerpts,
            truncated,
            incomplete,
          },
        };
      } catch (error) {
        const truncated = error instanceof CommandOutputLimitError;
        return {
          ...result,
          logs: {
            status: truncated ? 'capture_limit' : 'unavailable',
            excerpts: [],
            truncated,
            message:
              error instanceof AppError
                ? error.message
                : 'Failed workflow logs could not be retrieved.',
          },
        };
      }
    },

    async getRepositoryHealth(repo: string) {
      const [repository, issues, pulls, workflows] = await Promise.allSettled([
        github.getRepoInfo(repo),
        github
          .listIssues({ repo, state: 'open', limit: healthSampleLimit })
          .then(({ issues }) =>
            issues
              .slice(0, healthSampleLimit)
              .map(({ number, title, url, updatedAt }) => ({
                number,
                title,
                url,
                updatedAt,
              })),
          ),
        read({ operation: 'pulls', repo }).then((raw) =>
          response(
            z.array(pullSummary).max(healthSampleLimit),
            raw,
            'open pull request list',
          ),
        ),
        listWorkflowRuns({ repo, limit: healthSampleLimit }).then(
          ({ runs }) => runs,
        ),
      ]);
      const repositorySample = sample(repository);
      const issueSample = sample(issues);
      const pullSample = sample(pulls);
      const workflowSample = sample(workflows);
      const runs = workflowSample.data;
      return {
        repo,
        repository: repositorySample,
        openIssues: issueSample,
        openPullRequests: pullSample,
        workflowRuns: workflowSample,
        sampleLimit: healthSampleLimit,
        sampleCounts: {
          openIssues: issueSample.data?.length ?? null,
          openPullRequests: pullSample.data?.length ?? null,
          workflowRuns: runs?.length ?? null,
        },
        ci:
          runs === undefined
            ? { status: 'unavailable' }
            : {
                status: runs.length ? 'sampled' : 'no_runs',
                failedRuns: runs.filter(
                  (run) =>
                    run.status === 'completed' &&
                    failureConclusions.has(run.conclusion ?? ''),
                ).length,
                pendingRuns: runs.filter((run) =>
                  pendingStatuses.has(run.status),
                ).length,
              },
      };
    },
  };
}
