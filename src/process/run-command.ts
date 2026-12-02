import { spawn } from 'node:child_process';
import { statSync } from 'node:fs';
import { delimiter, isAbsolute, join } from 'node:path';
import { githubProcessLimits } from '../config.js';
import { AppError, CommandOutputLimitError } from '../errors/app-error.js';

function exitMessage(
  code: number | null,
  stderr: string,
  args: readonly string[],
): string {
  if (/rate limit|HTTP 429/i.test(stderr))
    return 'GitHub API rate limit reached. Try again later.';
  if (code === 4 || /gh auth login|HTTP 401|bad credentials/i.test(stderr)) {
    return 'GitHub CLI authentication failed. Check gh auth status and run gh auth login.';
  }
  if (
    args[0] === 'pr' &&
    args[1] === 'view' &&
    /could not resolve to a pull ?request|pull request not found/i.test(stderr)
  ) {
    return 'Pull request not found or inaccessible.';
  }
  if (/HTTP 40[34]|not found|could not resolve to a repository/i.test(stderr)) {
    return 'Repository not found or inaccessible. Check OWNER/REPO and your GitHub permissions.';
  }
  if (/HTTP [45]\d\d|GraphQL|error connecting/i.test(stderr)) {
    return 'GitHub API request failed. Check connectivity and try again.';
  }
  return 'GitHub CLI exited unsuccessfully.';
}

export function runCommand(
  args: readonly string[],
  limits = githubProcessLimits,
  input?: string,
): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const executable =
      process.platform === 'win32'
        ? process.env.PATH?.split(delimiter)
            .filter(isAbsolute)
            .map((dir) => join(dir, 'gh.exe'))
            .find((file) => statSync(file, { throwIfNoEntry: false })?.isFile())
        : 'gh';
    if (!executable) {
      reject(
        new AppError(
          'GitHub CLI was not found. Install gh and add it to PATH.',
        ),
      );
      return;
    }
    const child = spawn(executable, [...args], {
      shell: false,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: {
        ...process.env,
        GH_HOST: 'github.com',
        GH_DEBUG: '',
        GH_PROMPT_DISABLED: '1',
        GH_FORCE_TTY: '',
        GH_NO_UPDATE_NOTIFIER: '1',
        GH_NO_EXTENSION_UPDATE_NOTIFIER: '1',
      },
    });

    let failure: AppError | undefined;
    function fail(error: string | AppError) {
      if (failure) return;
      failure = typeof error === 'string' ? new AppError(error) : error;
      clearTimeout(timer);
      if (child.pid !== undefined) child.kill('SIGKILL');
      reject(failure);
    }

    const timer = setTimeout(
      () => fail('GitHub CLI timed out.'),
      limits.timeoutMs,
    );
    function collect(stream: NodeJS.ReadableStream, limit: number) {
      const chunks: Buffer[] = [];
      let bytes = 0;
      stream.on('error', () => fail('GitHub CLI output could not be read.'));
      stream.on('data', (chunk: Buffer) => {
        if (failure) return;
        bytes += chunk.length;
        if (bytes > limit) fail(new CommandOutputLimitError());
        else chunks.push(chunk);
      });
      return chunks;
    }
    const stdout = collect(child.stdout, limits.maxStdoutBytes);
    const stderr = collect(child.stderr, limits.maxStderrBytes);

    child.on('error', (error: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      fail(
        error.code === 'ENOENT'
          ? 'GitHub CLI was not found. Install gh and add it to PATH.'
          : 'GitHub CLI could not start. Check the executable and its permissions.',
      );
    });
    let inputFailed = false;
    child.stdin.on('error', () => {
      inputFailed = true;
    });
    child.once('close', (code) => {
      clearTimeout(timer);
      if (failure) return;
      if (code !== 0)
        reject(
          new AppError(
            exitMessage(code, Buffer.concat(stderr).toString('utf8'), args),
          ),
        );
      else if (inputFailed && input !== undefined)
        reject(new AppError('GitHub CLI could not receive the request body.'));
      else resolve(Buffer.concat(stdout).toString('utf8'));
    });
    child.stdin.end(input, 'utf8');
  }).catch((error: unknown) => {
    if (error instanceof AppError) throw error;
    throw new AppError(
      'GitHub CLI could not start. Check the executable and its permissions.',
    );
  });
}
