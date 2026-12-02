# Architecture

1. `src/index.ts` starts the MCP SDK v2 stdio transport. `src/server.ts` constructs and registers the tools with strict Zod v4 input schemas.
2. The GitHub and developer workflow services delegate to the read CLI client, which validates an operation and selects a fixed command shape. The client parses JSON after a successful process exit. The service validates and normalises the response before the MCP handler returns it.
3. The subprocess layer starts a native GitHub CLI executable and bounds runtime and output. The error layer maps failures to fixed messages and the protocol layer uses MCP tool error results.
4. The draft service transforms validated inputs into Markdown. It has no GitHub dependency and performs no I/O.
5. The write service checks its validated startup policy when preparing and executing. It stages an expiring normalized proposal. A separate interactive command reviews it and signs its digest using an encrypted local Ed25519 key. The server verifies the signature with the configured public key and claims the proposal before any GitHub preflight or write.
6. The write client checks the target repository, existing labels or same-repository remote branch comparison, then invokes a fixed GitHub CLI create command with the body on stdin. Pull requests always use the draft flag and an explicit head to skip pushing and forking. Creation results are validated against the intended GitHub URL.
7. The developer workflow service inspects PRs and Actions runs through fixed JSON field selections. It fetches failed-step logs only for a completed failure, using the attempt reported in metadata. It then sanitises and selects excerpts locally. Codex reasons over those results.
8. Repository health runs four independent queries in parallel and reuses repository, issue and workflow run reads. Each list requests at most five items. Per-query failures preserve the successful sections and the resulting counts describe only the samples.

The build compiles `src/index.ts` to `dist/index.js`. Codex launches that entry point with Node and manages the stdio process lifetime. See the [Windows setup guide](../README.md#set-up-on-windows-with-powershell) for registration and verification.

Each read launches GitHub CLI and depends on the local executable, a GitHub login and network access. GitHub CLI handles authentication and API compatibility.
