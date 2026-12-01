import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { createServer } from './server.js';

try {
  serveStdio(() => createServer(), {
    onerror: () =>
      console.error('GitHub DevTools MCP encountered a transport error.'),
  });
} catch {
  console.error('GitHub DevTools MCP could not start.');
  process.exitCode = 1;
}
