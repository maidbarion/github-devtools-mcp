# GitHub DevTools MCP

Work with GitHub from Codex using plain English. Inspect a pull request, investigate a failing GitHub Actions run, or get a snapshot of recent repository activity. You can also draft an issue locally or prepare an issue or draft pull request to publish after you approve it.

You describe the task and name the repository. Codex selects the appropriate MCP tool and constructs its parameters from your request. You can start with the examples below and leave tool names and JSON to the [Tool Reference](#tool-reference).

## Set up on Windows with PowerShell

This project runs a local Model Context Protocol (MCP) server. Codex starts it with Node.js and calls its tools when you ask for GitHub information or an approved write.

### 1. Install and sign in

Install [Git for Windows](https://git-scm.com/install/windows), [Node.js 26 LTS with npm](https://nodejs.org/en/download), [GitHub CLI](https://cli.github.com/), and the [Codex CLI](https://learn.chatgpt.com/docs/codex/cli). If you use VS Code, install the [Codex extension](https://learn.chatgpt.com/docs/ide). Use an up-to-date **26.x LTS** release. The project's `package.json` requires `>=26 <27`. [Node.js 26 LTS release](https://nodejs.org/en/blog/release/v26.13.0)

Open PowerShell under the same Windows account you use for Codex. Verify Node's version and your GitHub CLI login. If you need to sign in, run `gh auth login --hostname github.com`, then check again. Keep `node` and the native `gh.exe` on the PATH inherited by Codex.

```powershell
node --version
gh auth status --hostname github.com
```

GitHub reads and writes use this GitHub CLI account and need network access to github.com. Local issue drafting works without a GitHub login.

### 2. Clone and build

```powershell
git clone https://github.com/maidbarion/github-devtools-mcp.git
Set-Location .\github-devtools-mcp
npm ci
npm run build
Test-Path -LiteralPath .\dist\index.js -PathType Leaf
$serverPath = (Resolve-Path -LiteralPath .\dist\index.js -ErrorAction Stop).Path
```

`Test-Path` should print `True`. Keep the clone and installed dependencies at the registered path. Codex starts the server when needed.

### 3. Register the server

Choose **CLI registration** or **manual registration**. Both configure the same `github-devtools` server. Start with read-only access unless you need to create issues or draft PRs.

**CLI registration.** For a new entry, run this in the same PowerShell window. The server defaults to disabled GitHub writes when `GITHUB_DEVTOOLS_WRITES` is unset.

```powershell
codex mcp add github-devtools -- node "$serverPath"
```

**Manual registration or updates.** Open the user-level Codex configuration file. `CODEX_HOME` specifies the directory containing `config.toml` when it is set for the Codex host. On a standard Windows setup the file is `$env:USERPROFILE\.codex\config.toml`. In VS Code you can also use the Codex sidebar gear, then **Codex Settings → Open config.toml**. If the CLI and extension use different hosts or if a project configuration overrides the server, check the settings for the session you actually use. [Codex configuration layers](https://learn.chatgpt.com/docs/config-file/config-basic) · [Codex environment variables](https://learn.chatgpt.com/docs/config-file/environment-variables) · [Codex IDE settings](https://learn.chatgpt.com/docs/ide/settings)

From PowerShell, resolve the user config path and open it in VS Code. The `code` command requires VS Code on PATH.

```powershell
$codexConfigDir = if ($env:CODEX_HOME) {
    $env:CODEX_HOME
} else {
    Join-Path $env:USERPROFILE '.codex'
}
$codexConfig = Join-Path $codexConfigDir 'config.toml'
$codexConfig
code "$codexConfig"
```

In TOML, a bracketed line starts a section, called a table. Use **one** of the configurations below. If `github-devtools` already exists, edit its existing server table and its `.env` table in place. Add either table only if it is missing. Leave unrelated settings in the file. Both configurations use the same table names, so pasting both creates duplicates.

Replace `C:/path/to/github-devtools-mcp/dist/index.js` with the actual absolute build path. Use forward slashes in the quoted TOML path even on Windows. To print the path in that form, run `$serverPath.Replace('\', '/')` after building.

#### Configuration A — Read-only

```toml
[mcp_servers.github-devtools]
command = "node"
args = ["C:/path/to/github-devtools-mcp/dist/index.js"]
startup_timeout_sec = 15
tool_timeout_sec = 60
enabled = true

[mcp_servers.github-devtools.env]
GITHUB_DEVTOOLS_WRITES = "0"
```

If switching back from write-enabled mode, set `GITHUB_DEVTOOLS_WRITES = "0"` and remove the write repository and public key entries from this server's `.env` table. Close sessions that still use the old configuration.

Write tools may still appear in the tool list in read-only mode. The server rejects their use while writes are disabled.

#### Configuration B — Write-enabled

First [generate an approval key](#enable-approved-github-writes). Replace the example repository with a test repository you control and paste the **public key** printed by the approval command.

```toml
[mcp_servers.github-devtools]
command = "node"
args = ["C:/path/to/github-devtools-mcp/dist/index.js"]
startup_timeout_sec = 15
tool_timeout_sec = 60
enabled = true

[mcp_servers.github-devtools.env]
GITHUB_DEVTOOLS_WRITES = "1"
GITHUB_DEVTOOLS_WRITE_REPOS = "your-account/your-test-repo"
GITHUB_DEVTOOLS_APPROVAL_PUBLIC_KEY = "PASTE_PUBLIC_KEY_FROM_INIT"
```

#### What the settings do

| Property                              | Required?                 | Purpose                                                                                                                                                                         |
| ------------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `command`                             | Yes                       | Tells Codex to launch `node` from PATH.                                                                                                                                         |
| `args`                                | Yes for this server       | Passes the absolute path to the built `dist/index.js` as one argument.                                                                                                          |
| `startup_timeout_sec`                 | Optional                  | Seconds Codex waits for startup. The example allows 15 seconds. Codex defaults to 10.                                                                                           |
| `tool_timeout_sec`                    | Optional                  | Seconds Codex waits for a tool call. The example uses Codex's 60-second default. The server has separate limits for individual GitHub CLI subprocesses.                         |
| `enabled`                             | Optional                  | Enables this server registration. Codex defaults to `true`. This setting leaves write policy to the server.                                                                     |
| `env`                                 | Optional for reads        | Sets environment variables for this server process. Use strings for the entries below.                                                                                          |
| `GITHUB_DEVTOOLS_WRITES`              | Required to enable writes | Set `"1"` to enable approved writes or `"0"` to disable them. Omitted means disabled.                                                                                           |
| `GITHUB_DEVTOOLS_WRITE_REPOS`         | Required for writes       | Up to 64 comma-separated `OWNER/REPO` entries, matched case-insensitively. Hosts, wildcards, and implicit current-repo selection are rejected. The allowlist applies to writes. |
| `GITHUB_DEVTOOLS_APPROVAL_PUBLIC_KEY` | Required for writes       | The public verification key printed by the approval CLI.                                                                                                                        |
| `tools.<tool>.approval_mode`          | Optional                  | Sets [Codex confirmation](#optional-codex-tool-confirmation) for one named tool.                                                                                                |

[Official Codex configuration reference](https://learn.chatgpt.com/docs/config-file/config-reference)

#### Optional Codex tool confirmation

To ask for an additional Codex confirmation before either create tool runs, add these sections to the same file, or edit them if they already exist.

```toml
[mcp_servers.github-devtools.tools.create_issue]
approval_mode = "prompt"

[mcp_servers.github-devtools.tools.create_pull_request]
approval_mode = "prompt"
```

`"prompt"` requests client-level confirmation. `"approve"` automatically approves that client-level tool permission request. The server still requires a valid, single-use local signature for each write in either mode. This setup requires no changes to global sandbox or approval policies or unrelated project trust settings. [Codex configuration reference](https://learn.chatgpt.com/docs/config-file/config-reference) · [Codex approval implementation](https://github.com/openai/codex/blob/rust-v0.172.0/codex-rs/core/src/mcp_tool_call.rs#L2784-L2796)

### 4. Verify registration and tool execution

1. Run `codex mcp list` from PowerShell. Look for `github-devtools` with the expected command and build path. This lists registrations. It does not call a tool.
2. Exit any old Codex CLI session, launch `codex`, and sign in if prompted. In that fresh interactive session, enter `/mcp` to inspect the server and its advertised tools. In VS Code, save the configuration, press **Ctrl+Shift+P**, run **Developer: Reload Window**, and start a fresh **local** Codex session. The CLI and extension share MCP configuration when they use the same Codex host. [Official Codex MCP setup](https://learn.chatgpt.com/docs/extend/mcp?surface=cli)
3. Run both smoke tests and inspect the tool call in Codex. A successful local draft checks server execution. A successful repository lookup also checks GitHub access. If Codex reports that the tool is unavailable, check [troubleshooting](#troubleshooting).

> Use the GitHub DevTools MCP tool to draft an issue for `cli/cli` titled “Clarify Windows setup.” Ask for instructions on adding GitHub CLI to PATH. Show the draft and whether it was created. If the MCP tool is unavailable, tell me without using another tool.

> Use the GitHub DevTools MCP tools to show the default branch of `cli/cli` and list three open issues. If the MCP tools are unavailable, tell me without running GitHub CLI directly or using another tool.

The draft should return Markdown with `created: false`. Neither prompt creates a GitHub resource.

## Inspect pull requests and CI

These workflows use the GitHub access of your signed-in GitHub CLI account. They work with writes disabled and require no approval setup. The server returns structured GitHub data and bounded excerpts. Codex interprets the evidence and explains it to you.

Replace the repository, PR number, and run ID with values you can access. You can get a real run ID from the workflow list or the GitHub Actions run URL.

> For pull request #123 in `your-account/your-test-repo`, summarize its review decision, mergeability, and CI checks. Link to any checks that need attention.

> Show the five latest GitHub Actions runs on `main` in `your-account/your-test-repo`, with their status, conclusion, run ID, and link.

> Investigate GitHub Actions run 123456789 in `your-account/your-test-repo`. Identify failed jobs and steps, quote the relevant log evidence, and tell me if any logs are missing. Keep this investigation read-only.

> Give me a snapshot of `your-account/your-test-repo` with recent open issues and pull requests, plus failed or pending runs in the recent Actions sample. Point out any data you could not retrieve.

PR descriptions are capped at 4,096 characters and the returned check list at 30. Log excerpts can be missing, incomplete, or truncated. An investigation does not rerun CI or apply fixes. Review remote content before acting on it, and avoid sharing logs or Codex output that may contain confidential values. The repository snapshot samples up to five items per list, so its counts describe the sample. An empty Actions result can mean there are no visible runs. A query error is reported alongside the available sections. [Security and limits](docs/security.md)

## Enable approved GitHub writes

Writes are disabled by default. To enable them, choose a test repository you control and confirm your GitHub CLI account can create issues or draft PRs there.

1. In a **separate interactive PowerShell window outside Codex**, open the built clone and run the following once to generate an approval key pair.

   ```powershell
   npm run approve -- --init
   ```

   Choose a strong, unique passphrase of 20 to 256 characters. The command prints the **public key** for Codex configuration. The server uses that key to verify approvals. The **private key** signs approvals and stays encrypted in `$env:USERPROFILE\.github-devtools-mcp`, alongside local approval records. Keep the private key, approval records, and passphrase out of the clone. Keep the passphrase out of configuration, shell arguments, and Codex prompts.

2. Update the existing server entry using [Configuration B](#configuration-b--write-enabled). Save it and follow the [verification steps](#4-verify-registration-and-tool-execution) in a fresh session.

## Everyday usage

Name the repository as `OWNER/REPO` whenever you ask Codex to read it, draft an issue locally, or prepare a write. For the examples below, replace `your-account/your-test-repo` with an allowlisted test repository.

### Create an issue

1. In Codex, ask it to prepare the issue.

   > Prepare an issue for `your-account/your-test-repo` titled “Document Windows prerequisites.” In the body, ask for instructions on installing Node.js and GitHub CLI and checking PATH. Show me the proposal ID and wait for my local approval.

2. GitHub is unchanged at this point. Use the proposal ID to [review and approve the issue in PowerShell](#approve-in-powershell).
3. Return to Codex and paste the same ID in your follow-up.

   > I approved proposal YOUR_PROPOSAL_ID in PowerShell. Create the issue from that proposal and give me the GitHub link.

4. Open the link and check the repository, title, and body. If you requested existing labels, check those too.

### Open a draft pull request

Choose two distinct branches that already exist on GitHub in the same repository. The head branch needs at least one commit ahead of the base, and the pair must have no open PR. Use plain branch names. This workflow uses the existing remote branches and always opens a draft.

1. In Codex, ask it to prepare the draft using your actual branch names.

   > Prepare a draft pull request in `your-account/your-test-repo` from `feature/windows-docs` into `main`. Title it “Document Windows prerequisites.” In the description, say that it adds setup steps for Node.js and GitHub CLI. Show me the proposal ID and wait for my local approval.

2. GitHub is unchanged at this point. Use the proposal ID to [review and approve the draft PR in PowerShell](#approve-in-powershell).
3. Return to Codex and paste the same ID in your follow-up.

   > I approved proposal YOUR_PROPOSAL_ID in PowerShell. Open the draft pull request from that proposal and give me the GitHub link.

4. Open the link and confirm the repository, title, description, base and head branches, and draft status.

### Approve in PowerShell

In the separate interactive PowerShell window, run this from the built clone, replacing `YOUR_PROPOSAL_ID` with the ID Codex returned.

```powershell
npm run approve -- YOUR_PROPOSAL_ID
```

Review the exact repository and payload shown. If they match what you intend to publish, type `APPROVE` and enter your passphrase at the hidden prompt. Then return to Codex to execute that same proposal. Approval in chat alone cannot authorize a write.

A proposal expires **10 minutes after preparation**. Each approval permits one attempt, including an attempt that fails a GitHub preflight check. Changes require a fresh proposal and approval. If a request times out or the outcome is unclear, check GitHub before preparing a replacement. The server never retries creation automatically, and repository or branch state can change between the preflight checks and creation. [Security and recovery](docs/security.md)

For manual acceptance in a test repository, confirm on GitHub that preparation alone creates nothing. Check that execution fails before signing, that each used ID is rejected on replay, and that a fresh Codex session rejects new proposals after writes are disabled. See [verification status](docs/progress.md) for completed and outstanding checks.

## Create an issue with local approval

With Milestone 02, issue creation requires writes to be enabled for the target repository and a local approval key to be configured. In Codex, start with a prompt like this.

> Prepare an issue for `your-account/your-repo` titled “Clarify Windows setup”. Include a description and acceptance criteria for documenting the required executables. Show me the proposed issue and proposal ID.

Codex uses `prepare_issue_creation` to stage the issue locally. In a separate PowerShell window, run `npm run approve -- <proposal-id>` from the project directory, replacing `<proposal-id>` with the returned ID. Review the repository, title and body before typing `APPROVE` and entering your passphrase in that window.

After signing, tell Codex “Use `create_issue` with proposal ID `<proposal-id>` and return the issue URL.” The approval is single-use and expires ten minutes after preparation. If you want to edit the issue, prepare and approve a fresh proposal.

## Troubleshooting

| Symptom                                                   | What to check                                                                                                                                                                                                                                                                        |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| PowerShell cannot find a command                          | Run `Get-Command git,node,npm,gh.exe,codex`. Install missing programs, open a fresh PowerShell window, and fully restart VS Code after changing PATH.                                                                                                                                |
| Node starts but cannot find the server script             | From the clone, run `npm ci` and `npm run build`, then check `Test-Path -LiteralPath .\dist\index.js -PathType Leaf`. Update `args` to the actual absolute path to that file. Use forward slashes in TOML.                                                                           |
| Codex reports a duplicate TOML table or key               | Edit the existing `[mcp_servers.github-devtools]`, `.env`, or named tool table in place. Keep one declaration of each table and key in the file. Choose either Configuration A or B.                                                                                                 |
| Registration is listed but the tools are missing or stale | Rebuild if needed and check `/mcp` in a fresh interactive CLI session. In VS Code, reload the window, then start a fresh local session on the same host. Check which config file the host loads and confirm `enabled = true`. Server startup and transport diagnostics go to stderr. |
| Reads fail while local drafting succeeds                  | Check `gh auth status --hostname github.com`, network access, and permissions on the named repository.                                                                                                                                                                               |
| GitHub writes are disabled                                | Set `GITHUB_DEVTOOLS_WRITES = "1"` only if you intend to enable writes. Save the file and start a fresh Codex session.                                                                                                                                                               |
| Repository is outside the allowlist                       | Set `GITHUB_DEVTOOLS_WRITE_REPOS` to the exact `OWNER/REPO` or a comma-separated list. Confirm that the proposal names one of those repositories.                                                                                                                                    |
| Public key is missing, invalid, or does not match         | Paste the public key printed by initialization for the private key used to approve. Keep the private key and passphrase in the local approval workflow. Restart Codex after updating the public key.                                                                                 |
| Approval is rejected                                      | Use the same proposal ID when signing and executing, and use the matching create action. Prepare and approve a fresh proposal if it expired after 10 minutes, was already used, or the payload changed. If creation may have been dispatched, check GitHub before retrying.          |

Keep GitHub credentials in GitHub CLI’s credential management and its configuration directory private. Review Codex CLI JSON event output before sharing it, since it can contain tool arguments and private repository data. Use a trusted GitHub CLI installation and keep local approval files and Codex configuration under your control. [Security model](docs/security.md)

## Tool Reference

For developers integrating directly with the MCP server, the examples below show the JSON arguments for each tool. The prepare tools return a proposal ID, expiry, normalized action, and status. PR preparation also returns `draft: true`. Use the returned ID for execution after signing.

| Tool                            | Example arguments                                                                                                                                                                 | Result                                                                                                            |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `get_repo_info`                 | `{"repo":"cli/cli"}`                                                                                                                                                              | Repository identity, URL, description, visibility, privacy, default branch, primary language, and archive status. |
| `list_issues`                   | `{"repo":"cli/cli","state":"open","limit":3}`                                                                                                                                     | Issue numbers, titles, states, URLs, labels, and available timestamps.                                            |
| `draft_issue`                   | `{"repo":"cli/cli","title":"Clarify Windows setup","description":"Explain how to configure PATH.","acceptanceCriteria":["List required executables"],"labels":["documentation"]}` | Local Markdown draft with `created: false`.                                                                       |
| `get_pull_request`              | `{"repo":"your-account/your-test-repo","number":123}`                                                                                                                             | PR details, mergeability, review decision, and CI checks.                                                         |
| `list_workflow_runs`            | `{"repo":"your-account/your-test-repo","branch":"main","limit":5}`                                                                                                                | Recent Actions runs with IDs, states, conclusions, and links.                                                     |
| `investigate_workflow_failure`  | `{"repo":"your-account/your-test-repo","runId":123456789}`                                                                                                                        | Run metadata, failed jobs and steps, and bounded failure excerpts when available.                                 |
| `get_repository_health`         | `{"repo":"your-account/your-test-repo"}`                                                                                                                                          | Repository metadata, recent activity samples, CI counts, and any section errors.                                  |
| `prepare_issue_creation`        | `{"repo":"your-account/your-test-repo","title":"Document Windows prerequisites","body":"List Node.js and GitHub CLI setup steps.","labels":["documentation"]}`                    | Issue proposal for local approval.                                                                                |
| `prepare_pull_request_creation` | `{"repo":"your-account/your-test-repo","title":"Document Windows prerequisites","body":"Adds Windows setup steps.","base":"main","head":"feature/windows-docs"}`                  | Draft PR proposal for local approval.                                                                             |
| `create_issue`                  | `{"proposalId":"0123456789abcdef0123456789abcdef0123456789abcdef"}`                                                                                                               | Repository, issue URL, and issue number.                                                                          |
| `create_pull_request`           | `{"proposalId":"0123456789abcdef0123456789abcdef0123456789abcdef"}`                                                                                                               | Repository, PR URL, PR number, and `draft: true`.                                                                 |

- Arguments are strict objects. Execution takes only the proposal ID and uses the repository and payload in the signed proposal.
- Issue listing defaults to 20 open issues. The supported states are `open`, `closed`, and `all`, and the limit is 1–100.
- Workflow listing defaults to 10 runs and accepts 1–20. Optional filters are a plain branch name and a GitHub CLI run status or conclusion, such as `in_progress` or `failure`. [GitHub CLI run filters](https://cli.github.com/manual/gh_run_list)
- Local drafting accepts optional `acceptanceCriteria` and `labels`. Write titles are trimmed and limited to 256 characters. Write bodies must be nonblank and are limited to 32,768 UTF-16 code units.
- Issue creation accepts up to 10 distinct existing labels of up to 50 characters each, without commas, quotes, or slashes. Draft PR creation takes case-sensitive remote branch names of up to 200 characters using letters, digits, underscores, hyphens, dots, and slashes. Full refs and fork-qualified names are rejected.

## Development

Run `npm run check` for type checking, lint, formatting verification, tests, and compilation. The test suite uses mocks for GitHub writes. See [architecture](docs/architecture.md), [security](docs/security.md), [roadmap](docs/roadmap.md), and [progress](docs/progress.md).

For live developer-workflow checks, follow the [setup verification](#4-verify-registration-and-tool-execution) and then try the [four read-only prompts](#inspect-pull-requests-and-ci). Ask Codex to use GitHub DevTools MCP and report if a tool is unavailable. Compare the results with GitHub, including a failed run with available logs and a successful, pending, or cancelled run. See the [acceptance record](docs/progress.md) for what has been verified.
