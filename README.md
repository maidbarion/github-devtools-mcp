# GitHub DevTools MCP

A local stdio MCP server for GitHub engineering workflows in Codex.

| Tool            | Inputs and result                                                                                                                                                                            |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `get_repo_info` | Takes `repo` and returns repository identity, description, URL, visibility, privacy, default branch, primary language and archived status.                                                   |
| `list_issues`   | Takes `repo`, optional `state` (`open`, `closed` or `all`) and optional `limit` (1–100). Defaults to 20 open issues. Returns numbers, titles, states, URLs, labels and available timestamps. |
| `draft_issue`   | Takes `repo`, `title`, `description`, optional `acceptanceCriteria` and optional `labels`. Returns Markdown and `created: false` entirely locally.                                           |

Reads, local drafting and write preparation require an explicit `OWNER/REPO` identifier. Write execution takes the proposal ID and uses the repository in the signed proposal. GitHub operations target github.com and use the GitHub CLI login of the Windows user running Codex.

## Set up on Windows with PowerShell

### 1. Install prerequisites

Install [Git for Windows](https://git-scm.com/install/windows), [Node.js 26 with npm](https://nodejs.org/en/download), and [GitHub CLI](https://cli.github.com/). Keep `node` and `gh.exe` on the PATH inherited by Codex. Install the [Codex CLI](https://learn.chatgpt.com/docs/codex/cli) to use the registration and verification commands below. With npm, install it using `npm install -g @openai/codex`.

Open a new PowerShell window and check the executables.

```powershell
git --version
node --version
npm --version
gh --version
codex --version
```

Use the same Windows account for Codex and GitHub CLI. Run `gh auth status --hostname github.com`. If sign-in is needed, run `gh auth login --hostname github.com` and check status again. GitHub reads require network access and working GitHub CLI authentication. The draft tool runs locally.

### 2. Clone and build

```powershell
git clone https://github.com/maidbarion/github-devtools-mcp.git
Set-Location .\github-devtools-mcp
npm ci
npm run build
$serverPath = (Resolve-Path .\dist\index.js -ErrorAction Stop).Path
```

The build uses `src` as its source root and `dist` as its output directory, so `src/index.ts` compiles to `dist/index.js`. Keep the clone and its installed dependencies in place after registering the absolute path.

### 3. Register the server

In the same PowerShell window, register the local stdio command.

```powershell
codex mcp add github-devtools -- node "$serverPath"
```

Codex launches and manages the stdio process. You do not need to run `npm start` or leave a server terminal open.

#### Manual configuration alternative

Edit the user `config.toml`, normally at `$env:USERPROFILE\.codex\config.toml` or under `$env:CODEX_HOME` if set. Add or update the following table. Replace the example with your resolved path, using forward slashes in TOML.

```powershell
$serverPath.Replace('\', '/')
```

```toml
[mcp_servers.github-devtools]
command = "node"
args = ["C:/path/to/github-devtools-mcp/dist/index.js"]
```

The Codex CLI and VS Code extension share MCP configuration on the same Codex host. In VS Code, open the Command Palette with **Ctrl+Shift+P**, run **Developer: Reload Window**, and start a new local Codex session. For the terminal, start a fresh session with `codex` and sign in if prompted. [Official Codex MCP setup](https://learn.chatgpt.com/docs/extend/mcp?surface=cli) · [VS Code Command Palette and reload](https://code.visualstudio.com/docs/datascience/jupyter-kernel-management)

### 4. Verify the setup

| Check          | What to look for                                                                                                                                                                                                                  |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Registration   | Run `codex mcp list`. Check that `github-devtools` is enabled and the command and absolute path match step 3. This reads configuration only.                                                                                      |
| Connection     | In a fresh interactive CLI session (run `codex`), use `/mcp` to inspect the active server and check for startup errors. Codex can defer startup until the first call, so a successful live response also confirms the connection. |
| Tool discovery | In the session, check that the server exposes `get_repo_info`, `list_issues` and `draft_issue`.                                                                                                                                   |
| Invocation     | Run the prompts below and check the tool activity and returned data for each call.                                                                                                                                                |

#### Smoke-test prompts

- Use the `github-devtools` MCP tool `get_repo_info` for `cli/cli` and show the default branch and primary language.
- Use the `github-devtools` MCP tool `list_issues` for `cli/cli` with state `open` and limit 3. Show the returned issue numbers and titles.
- Use the `github-devtools` MCP tool `draft_issue` for `cli/cli` with title “Improve Windows setup docs”, description “Clarify PATH setup” and acceptance criterion “Document the required executables”. Show the Markdown and the value of `created`. Expect `created: false`.

## Troubleshooting

| Symptom                                            | Check                                                                                                                                                                                                                                         |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A command is missing                               | Use `Get-Command git,node,npm,gh.exe,codex` to check resolution. Reopen PowerShell and fully restart VS Code after changing PATH. The server looks for native `gh.exe` in absolute PATH directories.                                          |
| The registered script path is wrong                | From the clone, run `npm run build` and resolve `dist/index.js` again as in step 2. Update the registration if the clone moved.                                                                                                               |
| GitHub reads fail                                  | Repeat the GitHub CLI authentication check from step 1. Check network access to GitHub and access to the requested `OWNER/REPO`. A successful local draft does not test GitHub access.                                                        |
| Codex reports a startup or transport failure       | Check the registered `node` command, installed dependencies and script path. Review the startup error in the Codex session. The server sends startup and transport diagnostics to stderr.                                                     |
| The server is listed but the tools are unavailable | Start a fresh local session after configuring the server. In VS Code, reload the window and check that the extension uses the same Codex host as the CLI. Check whether the effective configuration disables the server or filters its tools. |

## Enable approved GitHub writes

Writes are disabled by default. The four write tools remain discoverable and return a tool error if policy blocks them. Use a test repository you control for live acceptance. GitHub CLI must be authenticated as a user who can perform the approved operation there.

| Write tool                      | Exact input                                      | Success result                                           |
| ------------------------------- | ------------------------------------------------ | -------------------------------------------------------- |
| `prepare_issue_creation`        | `repo`, `title`, `body`, optional `labels` array | `proposalId`, `expiresAt`, normalized `action`, `status` |
| `prepare_pull_request_creation` | `repo`, `title`, `body`, `base`, `head`          | Same proposal fields plus `draft: true`                  |
| `create_issue`                  | `proposalId`                                     | `repo`, `url`, `number`                                  |
| `create_pull_request`           | `proposalId`                                     | `repo`, `url`, `number`, `draft: true`                   |

All inputs are strict objects. Titles are trimmed and limited to 256 characters. Bodies must be nonblank and are limited to 32,768 UTF-16 code units. Issues support up to 10 distinct existing labels of up to 50 characters without commas, quotes or slashes. PRs require distinct, case-sensitive remote branch names of up to 200 characters, using letters, digits, underscores, hyphens, dots and slashes. They cannot be fork-qualified or full refs.

### Configure from PowerShell

1. From the clone, run `npm run build`. In a separate interactive PowerShell window outside Codex, run `npm run approve -- --init` once as the same OS user. Choose a strong unique passphrase of 20 to 256 characters. The command prints the **public** key. The encrypted private key and approval records stay in `$env:USERPROFILE\.github-devtools-mcp`. Keep this state out of the clone.
2. In your local Codex `config.toml`, keep the server command from step 3 of the Windows setup and add or update this table. Replace the example repository and public key. The same section also applies if you registered with `codex mcp add`.

```toml
[mcp_servers.github-devtools.env]
GITHUB_DEVTOOLS_WRITES = "1"
GITHUB_DEVTOOLS_WRITE_REPOS = "your-account/your-test-repo"
GITHUB_DEVTOOLS_APPROVAL_PUBLIC_KEY = "PASTE_PUBLIC_KEY_FROM_INIT"
```

`GITHUB_DEVTOOLS_WRITES` defaults to `0`. The repo list and public key default to unset, and both are required to enable writes. The list accepts up to 64 comma-separated `OWNER/REPO` entries, matched case-insensitively. Hosts, wildcards and implicit current-repo access are rejected. Keep the passphrase out of config, shell arguments and Codex prompts.

3. Exit and relaunch the Codex CLI or reload the VS Code window and start a new local Codex session. Apply the same restart after setting `GITHUB_DEVTOOLS_WRITES = "0"` to disable writes. Close other sessions still using the enabled configuration.

### Prepare, approve and execute

1. Ask Codex to call `prepare_issue_creation` with `{"repo":"your-account/your-test-repo","title":"MCP write smoke test","body":"Testing approved issue creation."}`. For a PR use `prepare_pull_request_creation` with `{"repo":"your-account/your-test-repo","title":"MCP draft PR smoke test","body":"Testing approved draft creation.","base":"main","head":"feature/smoke-test"}`. Substitute two existing remote branches with at least one head commit ahead of base and no open PR for that pair.
2. Verify that GitHub has no new issue or PR for the proposal. Copy its ID. In the separate PowerShell window, from the project directory, run the following. Review the exact payload displayed by the local command before typing `APPROVE` and entering the passphrase. Approvals expire 10 minutes after preparation.

```powershell
$proposalId = Read-Host 'Paste the proposal ID'
npm run approve -- $proposalId
```

3. Ask Codex to call `create_issue` or `create_pull_request` with `{"proposalId":"<the same ID>"}`. Open the returned URL in GitHub and check the repository, title and body. For a PR also check the branch pair and draft status. For example, an issue result is `{"repo":"your-account/your-test-repo","url":"https://github.com/your-account/your-test-repo/issues/42","number":42}`.
4. Retry the same ID to confirm it is rejected. Disable writes and confirm a fresh session rejects a new proposal with `GitHub writes are disabled.` An unapproved ID returns `Proposal has no valid local approval or has already been used.` For edits, prepare and approve a fresh proposal. Check GitHub before attempting any new write after a timeout or unclear outcome.

See [security](docs/security.md) for approval storage, threats and recovery and the GitHub CLI references for [issue creation](https://cli.github.com/manual/gh_issue_create) and [PR creation](https://cli.github.com/manual/gh_pr_create).

## Development

Run `npm run check` for type checking, linting, formatting verification, tests and compilation. Use `npm run dev` for source-mode stdio, `npm start` for compiled stdio, `npm run test:watch` for watch mode and `npm run format` to apply formatting.

The MCP factory delegates reads to a response-validating GitHub service and the draft to a deterministic local formatter. The process layer uses a native executable, fixed command shapes, timeouts and bounded output. The original three tools preserve GitHub state. See [architecture](docs/architecture.md), [security](docs/security.md), [roadmap](docs/roadmap.md) and [progress](docs/progress.md).
