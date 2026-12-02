# GitHub DevTools MCP

- Preserve the Milestone 01 read and local draft tools. Milestone 02 adds issue and draft PR creation only.
- Keep writes disabled by default, allowlist explicit repositories and consume one locally signed approval per attempt. Never run live writes in tests.
- Require explicit OWNER/REPO input and validate tool inputs and GitHub CLI responses with Zod v4.
- Route GitHub operations through allowlisted CLI clients. Use argument arrays and native executable launches with the shell disabled.
- Reserve stdout for MCP protocol output and send sanitised diagnostics to stderr.
- Keep tests independent of the network and GitHub authentication. Run `npm run check` before reporting verification.
- Keep the dependency lockfile with package changes. Use Node 26, strict ESM TypeScript and stable MCP SDK v2.
- Leave machine-specific Codex configuration to the operator. Keep credentials out of code, logs and examples.
- Record implementation and verification separately. Begin later milestones only when requested.
