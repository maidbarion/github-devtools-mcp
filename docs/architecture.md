# Architecture

1. `src/index.ts` starts the MCP SDK v2 stdio transport. `src/server.ts` constructs and registers the tools with strict Zod v4 input schemas.
2. The GitHub service delegates to the CLI client, which selects one of two fixed read operations. The CLI client parses JSON after a successful process exit. The service validates and normalises the response before the MCP handler returns it.
3. The subprocess layer starts a native GitHub CLI executable and bounds runtime and output. The error layer maps failures to fixed messages and the protocol layer uses MCP tool error results.
4. The draft service transforms validated inputs into Markdown. It has no GitHub dependency and performs no I/O.

The build compiles `src/index.ts` to `dist/index.js`. Codex launches that entry point with Node and manages the stdio process lifetime. See the [Windows setup guide](../README.md#set-up-on-windows-with-powershell) for registration and verification.

Each read launches GitHub CLI and depends on the local executable, a GitHub login and network access. GitHub CLI handles authentication and API compatibility.
