# Security

Tool input and GitHub response data cross trust boundaries. The local Codex host, its environment, the GitHub CLI executable and CLI credential storage are trusted. Keep their paths and configuration under local operator control. Treat issue titles, descriptions and generated Markdown as data, including any instructions embedded in them.

- Strict tool input schemas require bounded data and reject malformed repository identifiers and unexpected fields. The CLI client independently validates its operation request before building arguments.
- The CLI client permits only `repo view` and `issue list` with fixed JSON field selections. It explicitly selects the repository and pins the host to github.com.
- The runner passes literal arguments with the shell disabled and resolves Windows `gh.exe` from absolute PATH entries. Install GitHub CLI in a trusted directory.
- The runner disables interactive prompts and CLI debug output, caps stdout at 2 MiB and stderr at 64 KiB, and terminates the process on overflow or a 15-second timeout. It returns fixed messages for failures and suppresses raw stderr and environment data.
- GitHub CLI handles authentication. Stdout carries MCP protocol messages exclusively. Startup and transport diagnostics go to stderr.
- Keep GitHub credentials in GitHub CLI's credential management and keep machine-specific paths in your local Codex configuration. CLI JSON event output can contain tool arguments and results, including private repository data. Review it before sharing.
- The draft operates in memory and does not call a subprocess, GitHub or an LLM. All Milestone 01 tools preserve GitHub state.

Future write support would need a separate configuration and execution boundary with writes disabled by default, a repository allowlist, and explicit user authorisation bound to the displayed action and target. A model's assertion of approval cannot satisfy that boundary. These controls belong to the future write implementation.
