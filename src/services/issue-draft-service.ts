import * as z from 'zod/v4';
import { repository, unexpectedProperties } from '../schemas/github.js';

const required = (max: number) => z.string().max(max).trim().min(1);

export const draftInput = z.strictObject(
  {
    repo: repository,
    title: required(256).regex(/^[^\r\n]+$/),
    description: required(12_000),
    acceptanceCriteria: z.array(required(1000)).max(25).optional(),
    labels: z
      .array(required(50).regex(/^[^\r\n]+$/))
      .max(20)
      .optional(),
  },
  unexpectedProperties,
);

export function draftIssue(input: z.output<typeof draftInput>) {
  const sections = ['## Description', '', input.description];
  if (input.acceptanceCriteria?.length) {
    sections.push(
      '',
      '## Acceptance criteria',
      '',
      ...input.acceptanceCriteria.map(
        (criterion) => '- [ ] ' + criterion.replace(/\r\n?|\n/g, '\n  '),
      ),
    );
  }
  return {
    repo: input.repo,
    title: input.title,
    body: sections.join('\n'),
    labels: input.labels ?? [],
    created: false,
    status: 'Draft only. The issue has not been created.',
  };
}
