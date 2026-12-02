import { stripVTControlCharacters } from 'node:util';

const maxExcerpts = 6;
const maxExcerptChars = 800;
const likelyFailure =
  /##\[error\]|\b(?:error|fatal|fail(?:ed|ure)?|exception|panic|timed out)\b|exit(?:ed)? (?:with )?code [1-9]/i;

function failureIndex(line: string) {
  const jobSeparator = line.indexOf('\t');
  const messageStart = line.indexOf('\t', jobSeparator + 1) + 1;
  const match = likelyFailure.exec(line.slice(messageStart));
  return match ? messageStart + match.index : -1;
}

export function extractFailureExcerpts(raw: string) {
  const clean = stripVTControlCharacters(raw)
    .replace(/\r\n?/g, '\n')
    .replace(/[\p{Cc}\p{Cf}]/gu, (character) => {
      return character === '\n' || character === '\t' ? character : '';
    })
    .replace(
      /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/g,
      '[redacted private key]',
    )
    .replace(/\b(?:bearer|basic) [^\s"'<>]+/gi, '[redacted credential]')
    .replace(
      /\b(?:gh[pousr]_[a-z\d]{30,}|github_pat_[a-z\d_]{30,})\b/gi,
      '[redacted token]',
    );
  // The CLI prefixes log entries with job and step names, which can also be untrusted.
  const lines = clean.split('\n');
  if (lines.at(-1) === '') lines.pop();
  const windows: { start: number; end: number }[] = [];
  let truncated = false;
  for (const [index, line] of lines.entries()) {
    if (failureIndex(line) === -1) continue;
    const start = Math.max(0, index - 1);
    const end = Math.min(lines.length, index + 2);
    const last = windows.at(-1);
    // Keep adjacent failures from producing duplicate excerpts, while retaining the focus line.
    if (last && index < last.end) continue;
    if (windows.length === maxExcerpts) {
      truncated = true;
      break;
    }
    windows.push({ start: Math.max(start, last?.end ?? 0), end });
  }
  if (windows.length === 0 && clean.trim()) {
    windows.push({ start: Math.max(0, lines.length - 3), end: lines.length });
  }
  const excerpts = windows.map(({ start, end }) => {
    const snippet = lines
      .slice(start, end)
      .map((line) => {
        // Give each context line room without letting it hide the failure line.
        if (line.length <= 260) return line.replaceAll('\t', ' ');
        truncated = true;
        const offset = Math.max(0, failureIndex(line) - 60);
        const end = offset + 258;
        return (
          (offset > 0 ? '…' : '') +
          line.slice(offset, end).replaceAll('\t', ' ') +
          (end < line.length ? '…' : '')
        );
      })
      .join('\n');
    return snippet.slice(0, maxExcerptChars).toWellFormed();
  });
  return {
    excerpts,
    truncated,
    incomplete: /\tUNKNOWN STEP\t/.test(raw),
  };
}
