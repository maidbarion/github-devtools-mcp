import * as z from 'zod/v4';

export const repository = z
  .string()
  .max(140)
  .regex(/^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}\/[a-z\d_.-]{1,100}$/i)
  .refine((value) => {
    const name = value.split('/')[1];
    return (
      name !== '.' &&
      name !== '..' &&
      !name?.startsWith('-') &&
      !/\s/.test(value)
    );
  }, 'Use a GitHub OWNER/REPO identifier.');

export const unexpectedProperties = {
  error: (issue: { code?: string }) =>
    issue.code === 'unrecognized_keys'
      ? 'Remove unexpected properties.'
      : undefined,
};

export const repoInput = z.strictObject(
  { repo: repository },
  unexpectedProperties,
);
export const issuesInput = z.strictObject(
  {
    repo: repository,
    state: z.enum(['open', 'closed', 'all']).default('open'),
    limit: z.int().min(1).max(100).default(20),
  },
  unexpectedProperties,
);

const bounded = (max: number) => z.string().max(max);
const name = z.object({ name: bounded(256).min(1) });
const url = z.url({ protocol: /^https$/ }).max(2048);
const timestamp = z.iso.datetime({ offset: true }).max(64);

export const repoResponse = z.object({
  nameWithOwner: repository,
  description: bounded(4096).nullish(),
  url,
  visibility: z.enum(['PUBLIC', 'PRIVATE', 'INTERNAL']),
  isPrivate: z.boolean(),
  defaultBranchRef: name.nullish(),
  primaryLanguage: name.nullish(),
  isArchived: z.boolean().optional(),
});

export const issuesResponse = z
  .array(
    z.object({
      number: z.int().positive(),
      title: bounded(1024),
      state: z.enum(['OPEN', 'CLOSED']),
      url,
      labels: z.array(name).max(1000),
      createdAt: timestamp.optional(),
      updatedAt: timestamp.optional(),
      closedAt: timestamp.nullish(),
    }),
  )
  .max(100);
