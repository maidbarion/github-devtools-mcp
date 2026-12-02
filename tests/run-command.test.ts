import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { spawn } from 'node:child_process';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { runCommand } from '../src/process/run-command.js';
import { CommandOutputLimitError } from '../src/errors/app-error.js';

vi.mock('node:child_process', () => ({ spawn: vi.fn() }));
vi.mock('node:fs', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:fs')>()),
  statSync: () => ({ isFile: () => true }),
}));

function mockChild() {
  return Object.assign(new EventEmitter(), {
    pid: 100,
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    kill: vi.fn(),
  });
}

let child: ReturnType<typeof mockChild>;
const args = ['repo', 'view', 'a/b', '--json', 'url'];

beforeEach(() => {
  child = mockChild();
  vi.mocked(spawn).mockReturnValue(
    child as unknown as ReturnType<typeof spawn>,
  );
});

it('streams a write body as UTF-8 data without putting it in the command arguments', async () => {
  const body = 'line one\n$(); --repo café';
  const result = runCommand(args, undefined, body);
  expect(child.stdin.read()?.toString()).toBe(body);
  expect(spawn).toHaveBeenLastCalledWith(
    expect.any(String),
    args,
    expect.objectContaining({ shell: false }),
  );
  child.emit('close', 0);
  await expect(result).resolves.toBe('');
});
afterEach(() => vi.useRealTimers());

it('executes a native gh binary with a literal argument array and no shell', async () => {
  const literal = [...args, '$(whoami); &'];
  const result = runCommand(literal);
  const executable =
    process.platform === 'win32' ? expect.stringMatching(/\\gh\.exe$/) : 'gh';
  expect(spawn).toHaveBeenCalledWith(
    executable,
    literal,
    expect.objectContaining({ shell: false }),
  );
  child.stdout.write('{}');
  child.emit('close', 0);
  await expect(result).resolves.toBe('{}');
});

it.each([
  ['ENOENT', 'was not found'],
  ['EACCES', 'could not start'],
])('handles spawn errors %s', async (code, message) => {
  const result = runCommand(args);
  child.emit('error', Object.assign(new Error('secret'), { code }));
  child.emit('close', null);
  await expect(result).rejects.toThrow(message);
});

it.each([
  [
    4,
    'auth secret=example',
    'GitHub CLI authentication failed. Check gh auth status and run gh auth login.',
  ],
  [
    1,
    'HTTP 404 secret=example',
    'Repository not found or inaccessible. Check OWNER/REPO and your GitHub permissions.',
  ],
  [
    1,
    'HTTP 429 secret=example',
    'GitHub API rate limit reached. Try again later.',
  ],
  [
    1,
    'HTTP 502 secret=example',
    'GitHub API request failed. Check connectivity and try again.',
  ],
  [2, 'secret=example', 'GitHub CLI exited unsuccessfully.'],
])('sanitises exit code %s and stderr %s', async (code, stderr, message) => {
  const result = runCommand(args);
  child.stderr.write(stderr);
  child.emit('close', code);
  await expect(result).rejects.toThrow(new Error(message));
});

it.each(['stdout', 'stderr'] as const)(
  'terminates on %s overflow by bytes',
  async (stream) => {
    const result = runCommand(args, {
      timeoutMs: 50,
      maxStdoutBytes: 3,
      maxStderrBytes: 3,
    });
    child[stream].write('éé');
    child.emit('close', null);
    await expect(result).rejects.toThrow(CommandOutputLimitError);
    expect(child.kill).toHaveBeenCalledExactlyOnceWith('SIGKILL');
  },
);

it('maps missing pull request diagnostics to a fixed error', async () => {
  const result = runCommand(['pr', 'view', '12', '--repo', 'github.com/a/b']);
  child.stderr.write(
    'GraphQL: Could not resolve to a PullRequest with the number of 12. (secret=example)',
  );
  child.emit('close', 1);
  await expect(result).rejects.toThrow(
    new Error('Pull request not found or inaccessible.'),
  );
});

it('terminates on timeout and handles a subsequent close', async () => {
  vi.useFakeTimers();
  const result = runCommand(args, {
    timeoutMs: 50,
    maxStdoutBytes: 3,
    maxStderrBytes: 3,
  });
  vi.advanceTimersByTime(50);
  child.emit('close', null);
  await expect(result).rejects.toThrow('timed out');
  expect(child.kill).toHaveBeenCalledExactlyOnceWith('SIGKILL');
});
