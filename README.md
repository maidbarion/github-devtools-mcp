# GitHub DevTools MCP

A local stdio MCP server for GitHub engineering workflows in Codex.

| Tool            | Inputs and result                                                                                                                                                                            |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `get_repo_info` | Takes `repo` and returns repository identity, description, URL, visibility, privacy, default branch, primary language and archived status.                                                   |
| `list_issues`   | Takes `repo`, optional `state` (`open`, `closed` or `all`) and optional `limit` (1–100). Defaults to 20 open issues. Returns numbers, titles, states, URLs, labels and available timestamps. |
| `draft_issue`   | Takes `repo`, `title`, `description`, optional `acceptanceCriteria` and optional `labels`. Returns Markdown and `created: false` entirely locally.                                           |

Every tool requires an explicit `OWNER/REPO` identifier. GitHub reads target github.com and use the GitHub CLI login of the Windows user running Codex.

## Install and build on Windows

Install Node.js 26 LTS, GitHub CLI and either Codex CLI or the Codex extension for VS Code. Run these commands in PowerShell from the project directory.

```powershell
node --version
gh --version
gh auth status --hostname github.com
npm ci
npm run build
(Resolve-Path .\dist\index.js).Path.Replace('\', '/')
```

If GitHub CLI needs a login, run `gh auth login --hostname github.com` as the same Windows user and repeat the status check.

## Configure Codex

Edit your Codex `config.toml` (by default `$env:USERPROFILE\.codex\config.toml`). Paste the absolute path printed above in `args`. Keep Node and GitHub CLI available on the PATH inherited by Codex.

```toml
[mcp_servers.github-devtools]
command = "node"
args = ["C:/path/to/github-devtools-mcp/dist/index.js"]
```

- **CLI.** Run `codex mcp list` to check the configuration, then start a new `codex` session. Use `/mcp` to check that the server and its tools are active.
- **VS Code.** In the Codex sidebar, use the gear menu and check **MCP servers**. If you need to open the file from the editor, use **Codex Settings → Open config.toml**. Restart the extension or reload VS Code, then open a new local Codex session and run the example prompts. [Codex MCP setup](https://developers.openai.com/codex/mcp)

### Example prompts

- Use `get_repo_info` for `cli/cli` and show its default branch and primary language.
- Use `list_issues` for `cli/cli` to show three open issues.
- Use `draft_issue` for `cli/cli` with title “Improve Windows setup docs”, description “Clarify PATH setup”, acceptance criterion “Document the required executables” and label `documentation`. Show the Markdown and confirm the issue was not created.

Confirm each prompt uses the named MCP tool. For the draft, check that the result has `created: false`.

## Development

Run `npm run check` for type checking, linting, formatting verification, tests and compilation. Use `npm run dev` for source-mode stdio, `npm start` for compiled stdio, `npm run test:watch` for watch mode and `npm run format` to apply formatting.

The MCP factory delegates reads to a response-validating GitHub service and the draft to a deterministic local formatter. The process layer uses a native executable, fixed command shapes, timeouts and bounded output. All three operations preserve GitHub state. See [architecture](docs/architecture.md), [security](docs/security.md), [roadmap](docs/roadmap.md) and [progress](docs/progress.md).
