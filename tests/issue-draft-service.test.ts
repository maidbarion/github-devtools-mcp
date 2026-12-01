import { expect, it } from 'vitest';
import { draftInput, draftIssue } from '../src/services/issue-draft-service.js';

it('formats a local uncreated issue and preserves literal content', () => {
  const input = draftInput.parse({
    repo: 'octocat/hello-world',
    title: '  Improve docs  ',
    description: 'Explain `$HOME`.',
    acceptanceCriteria: ['Document installation\nInclude Windows'],
    labels: ['docs'],
  });
  expect(draftIssue(input)).toEqual({
    repo: input.repo,
    title: 'Improve docs',
    body: '## Description\n\nExplain `$HOME`.\n\n## Acceptance criteria\n\n- [ ] Document installation\n  Include Windows',
    labels: ['docs'],
    created: false,
    status: 'Draft only. The issue has not been created.',
  });
});

it('omits empty sections and defaults labels', () => {
  const draft = draftIssue(
    draftInput.parse({
      repo: 'octocat/hello-world',
      title: 'Title',
      description: 'Body',
    }),
  );
  expect(draft.body).toBe('## Description\n\nBody');
  expect(draft.labels).toEqual([]);
});
