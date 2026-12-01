# GitHub DevTools MCP

- Keep Milestone 01 limited to repository metadata, issue listing and local issue drafts.
- Require explicit OWNER/REPO input and validate tool inputs and GitHub CLI responses with Zod v4.
- Route GitHub reads through the allowlisted CLI client. Use argument arrays and native executable launches with the shell disabled.
- Reserve stdout for MCP protocol output and send sanitised diagnostics to stderr.
- Keep tests independent of the network and GitHub authentication. Run `npm run check` before reporting verification.
- Keep the dependency lockfile with package changes. Use Node 26, strict ESM TypeScript and stable MCP SDK v2.
- Leave machine-specific Codex configuration to the operator. Keep credentials out of code, logs and examples.
- Record implementation and verification separately. Begin later milestones only when requested.
