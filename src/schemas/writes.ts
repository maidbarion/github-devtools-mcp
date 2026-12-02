import * as z from 'zod/v4';
import { createPublicKey } from 'node:crypto';
import { repository, unexpectedProperties } from './github.js';

export const canonicalRepo = repository.transform((repo) => repo.toLowerCase());
const title = z
  .string()
  .trim()
  .min(1)
  .max(256)
  .regex(/^[^\p{C}\r\n]+$/u);
const body = z
  .string()
  .max(32_768)
  .refine(
    (value) =>
      value.trim().length > 0 && !value.includes('\0') && value.isWellFormed(),
    'Provide a nonempty body without NUL characters.',
  );
const label = z
  .string()
  .trim()
  .min(1)
  .max(50)
  .regex(/^[^,/"\p{C}]+$/u)
  .refine((value) => value !== '.' && value !== '..');
const labels = z
  .array(label)
  .max(10)
  .default([])
  .refine(
    (values) =>
      new Set(values.map((value) => value.toLowerCase())).size ===
      values.length,
    'Label names must be distinct.',
  );
const branch = z
  .string()
  .max(200)
  .regex(/^[a-z0-9_][a-z0-9_/.-]*(?![\s\S])/i)
  .refine(
    (value) =>
      value !== 'HEAD' &&
      !value.startsWith('refs/') &&
      !value.includes('..') &&
      !value.endsWith('.') &&
      value
        .split('/')
        .every(
          (part) => part && !part.startsWith('.') && !part.endsWith('.lock'),
        ),
    'Provide a plain remote branch name.',
  );

const issueFields = { repo: canonicalRepo, title, body, labels };
const prFields = {
  repo: canonicalRepo,
  title,
  body,
  base: branch,
  head: branch,
};
const distinctBranches = (value: { base: string; head: string }) =>
  value.base !== value.head;
export const issueCreationInput = z.strictObject(
  issueFields,
  unexpectedProperties,
);
export const prCreationInput = z
  .strictObject(prFields, unexpectedProperties)
  .refine(distinctBranches, 'Base and head branches must differ.');
export const proposalId = z.string().regex(/^[a-f0-9]{48}(?![\s\S])/);
export const executeInput = z.strictObject(
  { proposalId },
  unexpectedProperties,
);
export const writeAction = z.discriminatedUnion('operation', [
  z.strictObject({ operation: z.literal('issue'), ...issueFields }),
  z
    .strictObject({ operation: z.literal('pull_request'), ...prFields })
    .refine(distinctBranches),
]);
export type WriteAction = z.output<typeof writeAction>;

const settings = z.object({
  GITHUB_DEVTOOLS_WRITES: z.enum(['0', '1']).default('0'),
  GITHUB_DEVTOOLS_WRITE_REPOS: z
    .string()
    .max(10_000)
    .optional()
    .transform((value) =>
      value === undefined ? [] : value.split(',').map((repo) => repo.trim()),
    )
    .pipe(z.array(canonicalRepo).max(64)),
  GITHUB_DEVTOOLS_APPROVAL_PUBLIC_KEY: z
    .string()
    .length(60)
    .regex(/^[A-Za-z0-9+/]{59}=$/)
    .optional(),
});

export function parseWritePolicy(environment: NodeJS.ProcessEnv) {
  const config = settings.safeParse(environment);
  if (!config.success)
    return { error: 'GitHub write configuration is invalid.' } as const;
  if (config.data.GITHUB_DEVTOOLS_WRITES !== '1')
    return { error: 'GitHub writes are disabled.' } as const;
  if (!config.data.GITHUB_DEVTOOLS_WRITE_REPOS.length)
    return {
      error: 'Configure an explicit GitHub write repository allowlist.',
    } as const;
  try {
    const value = config.data.GITHUB_DEVTOOLS_APPROVAL_PUBLIC_KEY;
    if (!value) throw new Error();
    const publicKey = createPublicKey({
      key: Buffer.from(value, 'base64'),
      format: 'der',
      type: 'spki',
    });
    if (
      publicKey.asymmetricKeyType !== 'ed25519' ||
      publicKey.export({ format: 'der', type: 'spki' }).toString('base64') !==
        value
    )
      throw new Error();
    return {
      repos: new Set(config.data.GITHUB_DEVTOOLS_WRITE_REPOS),
      publicKey,
    } as const;
  } catch {
    return {
      error: 'Configure a valid GitHub DevTools approval public key.',
    } as const;
  }
}
