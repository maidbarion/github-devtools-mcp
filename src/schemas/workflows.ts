import * as z from 'zod/v4';
import { repository, unexpectedProperties } from './github.js';

const id = z.int().positive();
const name = z.string().min(1).max(1024);
const httpsUrl = z
  .url({ protocol: /^https$/ })
  .max(2048)
  .refine((value) => {
    const url = URL.parse(value);
    return url !== null && !url.username && !url.password;
  });
const status = z.string().min(1).max(64);
const conclusion = z.string().max(64).nullish();
const branch = z
  .string()
  .min(1)
  .max(255)
  .regex(/^[^\s\p{C}~^:?*\[\\]+$/u)
  .refine(
    (value) =>
      value !== 'HEAD' &&
      !value.startsWith('refs/') &&
      !value.startsWith('-') &&
      !value.includes('..') &&
      !value.includes('@{') &&
      value !== '@' &&
      !value.endsWith('.') &&
      value
        .split('/')
        .every(
          (part) => part && !part.startsWith('.') && !part.endsWith('.lock'),
        ),
  );

const runFilter = z.enum([
  'queued',
  'completed',
  'in_progress',
  'requested',
  'waiting',
  'pending',
  'action_required',
  'cancelled',
  'failure',
  'neutral',
  'skipped',
  'stale',
  'startup_failure',
  'success',
  'timed_out',
]);
export const pullRequestInput = z.strictObject(
  { repo: repository, number: id },
  unexpectedProperties,
);
export const workflowRunsInput = z.strictObject(
  {
    repo: repository,
    limit: z.int().min(1).max(20).default(10),
    branch: branch.optional(),
    status: runFilter.optional(),
  },
  unexpectedProperties,
);
export const workflowFailureInput = z.strictObject(
  { repo: repository, runId: id },
  unexpectedProperties,
);

const checkLink = httpsUrl.nullish().catch(null);
const check = z.discriminatedUnion('__typename', [
  z.object({
    __typename: z.literal('CheckRun'),
    name,
    workflowName: z.string().max(1024).nullish(),
    status,
    conclusion,
    detailsUrl: checkLink,
  }),
  z.object({
    __typename: z.literal('StatusContext'),
    context: name,
    state: status,
    targetUrl: checkLink,
  }),
]);

export const pullSummary = z.object({
  number: id,
  title: name,
  url: httpsUrl,
  isDraft: z.boolean(),
  updatedAt: z.iso.datetime({ offset: true }),
});
export const pullRequestResponse = pullSummary
  .omit({ updatedAt: true })
  .extend({
    body: z.string().nullish(),
    state: z.enum(['OPEN', 'CLOSED', 'MERGED']),
    author: z.object({ login: z.string().max(256).nullish() }).nullish(),
    baseRefName: name,
    headRefName: name,
    mergeable: status.nullish(),
    reviewDecision: z.string().max(64).nullish(),
    statusCheckRollup: z.array(check).nullish(),
  });

export const workflowRun = z.object({
  databaseId: id,
  workflowName: z.string().max(1024).nullish(),
  name: z.string().max(1024).nullish(),
  headBranch: z.string().max(1024).nullish(),
  status,
  conclusion,
  createdAt: z.iso.datetime({ offset: true }),
  url: httpsUrl,
});
export const workflowRunDetail = workflowRun.extend({
  attempt: id,
  jobs: z
    .array(
      z.object({
        databaseId: id,
        name,
        status,
        conclusion,
        url: httpsUrl.nullish(),
        steps: z
          .array(z.object({ number: id, name, status, conclusion }))
          .nullish(),
      }),
    )
    .nullish(),
});
