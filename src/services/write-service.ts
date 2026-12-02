import { AppError } from '../errors/app-error.js';
import { createGhWriteClient } from '../github/gh-write-client.js';
import {
  parseWritePolicy,
  writeAction,
  type WriteAction,
} from '../schemas/writes.js';
import { createProposalStore } from './proposal-store.js';

export function createWriteService(
  policy = parseWritePolicy(process.env),
  store = createProposalStore(),
  createOnGitHub = createGhWriteClient(),
) {
  function authorize(repo?: string) {
    if (policy.error) throw new AppError(policy.error);
    if (repo !== undefined && !policy.repos.has(repo)) {
      throw new AppError(
        'This repository is outside the GitHub write allowlist.',
      );
    }
    return policy.publicKey;
  }
  return {
    async prepare(input: WriteAction) {
      const action = writeAction.safeParse(input);
      if (!action.success) throw new AppError('Invalid GitHub write proposal.');
      authorize(action.data.repo);
      const record = await store.prepare(action.data);
      return {
        proposalId: record.id,
        expiresAt: new Date(record.expiresAt).toISOString(),
        action: record.action,
        ...(record.action.operation === 'pull_request' ? { draft: true } : {}),
        status: 'Pending local approval. No GitHub write performed.',
      };
    },
    async execute(id: string, operation: WriteAction['operation']) {
      const publicKey = authorize();
      const { action, assertFresh } = await store.claim(
        id,
        operation,
        authorize,
        publicKey,
      );
      return createOnGitHub(action, assertFresh);
    },
  };
}
