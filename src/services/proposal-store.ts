import {
  createHash,
  randomBytes,
  sign,
  verify,
  type KeyObject,
} from 'node:crypto';
import {
  lstat,
  mkdir,
  open,
  readdir,
  rm,
  rmdir,
  writeFile,
} from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import * as z from 'zod/v4';
import { AppError } from '../errors/app-error.js';
import {
  proposalId,
  writeAction,
  type WriteAction,
} from '../schemas/writes.js';

const lifetime = 10 * 60_000;
const stateLimit = 64;
const maxRecordBytes = 256 * 1024;
const recordSchema = z.strictObject({
  id: proposalId,
  expiresAt: z.int().positive(),
  action: writeAction,
});
type Proposal = z.output<typeof recordSchema>;

const digest = (record: Proposal) =>
  createHash('sha256')
    .update('github-devtools-approval-v1\0')
    .update(JSON.stringify(record))
    .digest();
const unavailable = () =>
  new AppError(
    'Proposal state is unavailable. Check the local approval store.',
  );
const missing = () =>
  new AppError(
    'Proposal is missing, invalid or expired. Prepare a new proposal.',
  );
const unapproved = () =>
  new AppError(
    'Proposal has no valid local approval or has already been used.',
  );

export function createProposalStore(
  root = join(homedir(), '.github-devtools-mcp'),
  now = Date.now,
) {
  function recordPath(id: string, entry: 'pending' | 'approval' | 'used') {
    if (!proposalId.safeParse(id).success) throw missing();
    return join(root, id + '.' + entry);
  }

  async function verifyRoot() {
    try {
      await mkdir(root, { mode: 0o700 });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST')
        throw unavailable();
    }
    const stat = await lstat(root).catch(() => {
      throw unavailable();
    });
    if (
      !stat.isDirectory() ||
      stat.isSymbolicLink() ||
      (process.platform !== 'win32' && (stat.mode & 0o077) !== 0)
    )
      throw unavailable();
  }

  async function readBounded(path: string, limit: number) {
    const handle = await open(path, 'r');
    try {
      const buffer = Buffer.alloc(limit + 1);
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
      if (bytesRead > limit) throw unavailable();
      return buffer.subarray(0, bytesRead).toString('utf8');
    } finally {
      await handle.close();
    }
  }

  function live(expiresAt: number) {
    const time = now();
    return expiresAt > time && expiresAt <= time + lifetime;
  }

  async function read(id: string) {
    await verifyRoot();
    try {
      const record = recordSchema.parse(
        JSON.parse(
          await readBounded(recordPath(id, 'pending'), maxRecordBytes),
        ),
      );
      if (record.id !== id || !live(record.expiresAt)) throw missing();
      return record;
    } catch {
      throw missing();
    }
  }

  return {
    async saveSigningKey(encryptedKey: string) {
      await verifyRoot();
      await writeFile(join(root, 'approval-key.pem'), encryptedKey, {
        flag: 'wx',
        mode: 0o600,
      }).catch(() => {
        throw new AppError(
          'Approval key could not be saved. A local key may already exist.',
        );
      });
    },
    async readSigningKey() {
      await verifyRoot();
      return readBounded(join(root, 'approval-key.pem'), 4096).catch(() => {
        throw new AppError(
          'Approval key is unavailable. Run npm run approve -- --init to initialize a key.',
        );
      });
    },
    async prepare(action: WriteAction) {
      await verifyRoot();
      const lock = join(root, 'prepare.lock');
      await mkdir(lock, { mode: 0o700 }).catch(() => {
        throw new AppError(
          'Proposal store is busy. Try preparing again later.',
        );
      });
      try {
        let active = 0;
        for (const name of await readdir(root)) {
          const [id, suffix] = name.split('.');
          if (suffix !== 'pending' || !proposalId.safeParse(id).success)
            continue;
          const stat = await lstat(recordPath(id, 'pending'));
          if (stat.mtimeMs + lifetime <= now()) {
            await rm(recordPath(id, 'approval'), { force: true });
            await rm(recordPath(id, 'used'), { force: true });
            await rm(recordPath(id, 'pending'), { force: true });
          } else {
            active++;
          }
        }
        if (active >= stateLimit)
          throw new AppError(
            'Too many recent proposals. Wait for them to expire.',
          );
        const record = {
          id: randomBytes(24).toString('hex'),
          expiresAt: now() + lifetime,
          action,
        };
        await writeFile(
          recordPath(record.id, 'pending'),
          JSON.stringify(record),
          { flag: 'wx', mode: 0o600 },
        );
        return record;
      } catch (error) {
        if (error instanceof AppError) throw error;
        throw unavailable();
      } finally {
        await rmdir(lock).catch(() => {
          throw unavailable();
        });
      }
    },
    read,
    async approve(reviewed: Proposal, privateKey: KeyObject) {
      const record = await read(reviewed.id);
      const fingerprint = digest(record);
      if (!fingerprint.equals(digest(reviewed)) || !live(record.expiresAt))
        throw missing();
      try {
        const signature = sign(null, fingerprint, privateKey).toString(
          'base64',
        );
        await writeFile(recordPath(record.id, 'approval'), signature, {
          flag: 'wx',
          mode: 0o600,
        });
      } catch {
        throw new AppError(
          'Approval could not be recorded. It may already exist.',
        );
      }
    },
    async claim(
      id: string,
      operation: WriteAction['operation'],
      authorize: (repo: string) => void,
      publicKey: KeyObject,
    ) {
      const record = await read(id);
      if (record.action.operation !== operation) throw unapproved();
      authorize(record.action.repo);
      try {
        const approval = Buffer.from(
          await readBounded(recordPath(id, 'approval'), 88),
          'base64',
        );
        if (
          approval.length !== 64 ||
          !verify(null, digest(record), publicKey, approval)
        )
          throw unapproved();
        await writeFile(recordPath(id, 'used'), '', {
          flag: 'wx',
          mode: 0o600,
        });
      } catch {
        throw unapproved();
      }
      function assertFresh() {
        if (!live(record.expiresAt)) throw missing();
      }
      assertFresh();
      return { action: record.action, assertFresh };
    },
  };
}

export type ProposalStore = ReturnType<typeof createProposalStore>;
