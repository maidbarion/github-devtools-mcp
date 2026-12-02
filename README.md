# GitHub DevTools MCP

Work with GitHub from Codex using plain English. Inspect a pull request, investigate a failing GitHub Actions run, or get a snapshot of recent repository activity. You can also draft an issue locally or prepare an issue or draft pull request to publish after you approve it.

You describe the task and name the repository. Codex selects the appropriate MCP tool and constructs its parameters from your request. You can start with the examples below and leave tool names and JSON to the [Tool Reference](#tool-reference).

## Set up on Windows with PowerShell

### 1. Install and sign in

Install [Git for Windows](https://git-scm.com/install/windows), [Node.js 26 with npm](https://nodejs.org/en/download), [GitHub CLI](https://cli.github.com/), and the [Codex CLI](https://learn.chatgpt.com/docs/codex/cli). If you use VS Code, install the Codex extension as well. Keep `node` and the native `gh.exe` on the PATH inherited by Codex.

Open PowerShell under the same Windows account you use for Codex. Check your GitHub CLI login. If you need to sign in, run `gh auth login --hostname github.com`, then check again.

```powershell
gh auth status --hostname github.com
```

GitHub reads and writes use this GitHub CLI account and require network access to github.com. Local issue drafting works without a GitHub login.

### 2. Clone, build, and register

```powershell
git clone https://github.com/maidbarion/github-devtools-mcp.git
Set-Location .\github-devtools-mcp
npm ci
npm run build
$serverPath = (Resolve-Path .\dist\index.js -ErrorAction Stop).Path
codex mcp add github-devtools -- node "$serverPath"
codex mcp list
```

Look for `github-devtools` and the absolute path to `dist/index.js` in the listing. Keep the clone and its dependencies at that path. Codex starts the server when needed.

<details>
<summary>Manual registration in config.toml</summary>

Use your local `config.toml`, normally at `$env:USERPROFILE\.codex\config.toml` or in the directory set by `$env:CODEX_HOME`. Add or update the server entry using the absolute path resolved above. Use forward slashes in the TOML path.

```toml
[mcp_servers.github-devtools]
command = "node"
args = ["C:/path/to/github-devtools-mcp/dist/index.js"]
```

</details>

### 3. Open Codex and try a prompt

For the terminal, start a fresh session with `codex` and sign in if prompted. For VS Code, press **Ctrl+Shift+P**, run **Developer: Reload Window**, and start a new local Codex session. The CLI and extension share MCP configuration when they use the same Codex host. [Official Codex MCP setup](https://learn.chatgpt.com/docs/extend/mcp?surface=cli)

Try either prompt in Codex.

> What’s the default branch and primary language of `cli/cli`? Show me three open issues with their numbers and titles.

> Draft an issue for `cli/cli` titled “Clarify Windows setup.” Ask for the docs to explain how to add GitHub CLI to PATH. Include an acceptance criterion to list the required executables. Show me the draft without publishing it.

The first prompt checks GitHub connectivity. The second returns Markdown with `created: false`. If the tools are unavailable, see [troubleshooting](#troubleshooting).

## Inspect pull requests and CI

These workflows use the GitHub access of your signed-in GitHub CLI account. They work with writes disabled and require no approval setup. The server returns structured GitHub data and bounded excerpts. Codex interprets the evidence and explains it to you.

Replace the repository, PR number, and run ID with values you can access. You can get a real run ID from the workflow list or the GitHub Actions run URL.

> For pull request #123 in `your-account/your-test-repo`, summarize its review decision, mergeability, and CI checks. Link to any checks that need attention.

> Show the five latest GitHub Actions runs on `main` in `your-account/your-test-repo`, with their status, conclusion, run ID, and link.

> Investigate GitHub Actions run 123456789 in `your-account/your-test-repo`. Identify failed jobs and steps, quote the relevant log evidence, and tell me if any logs are missing. Keep this investigation read-only.

> Give me a snapshot of `your-account/your-test-repo` with recent open issues and pull requests, plus failed or pending runs in the recent Actions sample. Point out any data you could not retrieve.

PR descriptions are capped at 4,096 characters and the returned check list at 30. Log excerpts can be missing, incomplete, or truncated. An investigation does not rerun CI or apply fixes. Review remote content before acting on it, and avoid sharing logs or Codex output that may contain confidential values. The repository snapshot samples up to five items per list, so its counts describe the sample. An empty Actions result can mean there are no visible runs. A query error is reported alongside the available sections. [Security and limits](docs/security.md)

## Enable approved GitHub writes

This setup is optional and only needed once per local key and Codex configuration. Writes are disabled by default. For your first live run, choose a test repository you control and confirm your GitHub CLI account can create issues or draft PRs there.

1. In a **separate interactive PowerShell window outside Codex**, open the built clone and initialize your approval key.

   ```powershell
   npm run approve -- --init
   ```

   Choose a strong, unique passphrase of 20 to 256 characters. The command prints the **public key**. The encrypted private key and approval records stay in `$env:USERPROFILE\.github-devtools-mcp`. Keep this state out of the clone. Keep the passphrase out of configuration, shell arguments, and Codex prompts.

2. Add or update this table in your local `config.toml`, keeping the server registration. Replace the example repository and paste the public key printed by the approval command.

   ```toml
   [mcp_servers.github-devtools.env]
   GITHUB_DEVTOOLS_WRITES = "1"
   GITHUB_DEVTOOLS_WRITE_REPOS = "your-account/your-test-repo"
   GITHUB_DEVTOOLS_APPROVAL_PUBLIC_KEY = "PASTE_PUBLIC_KEY_FROM_INIT"
   ```

   Enabling writes requires both the public key and an explicit allowlist. Use up to 64 comma-separated `OWNER/REPO` entries. Matching is case-insensitive. Hosts, wildcards, and implicit current-repository access are rejected.

3. Exit and relaunch the Codex CLI, or reload the VS Code window and start a new local Codex session. To disable writes, set `GITHUB_DEVTOOLS_WRITES = "0"` and close any sessions still using the enabled configuration before starting a fresh one.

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

## Troubleshooting

| Symptom                                  | What to check                                                                                                                                                                                                                                                                                                      |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| PowerShell cannot find a command         | Run `Get-Command git,node,npm,gh.exe,codex`. Open a fresh PowerShell window and fully restart VS Code after changing PATH.                                                                                                                                                                                         |
| Codex lists the server but cannot use it | `codex mcp list` confirms registration. In a fresh interactive CLI session, use `/mcp` to inspect the connection. In VS Code, reload the window and check that it uses the same local Codex host. If the clone moved, rebuild and update the absolute script path. Startup and transport diagnostics go to stderr. |
| GitHub access fails                      | Check GitHub CLI login, network access, and permissions on the named repository. A successful local draft checks only the local server.                                                                                                                                                                            |
| Codex rejects a write                    | Check that writes are enabled in the current session, the repository is allowlisted, and the exact proposal ID is signed, unexpired, and unused.                                                                                                                                                                   |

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

To verify the developer workflows live on Windows, run the following from the clone. If the server is already registered for this clone, keep the existing registration and just rebuild. Open a fresh Codex session after the build.

```powershell
gh auth status --hostname github.com
npm ci
npm run build
$serverPath = (Resolve-Path .\dist\index.js -ErrorAction Stop).Path
codex mcp list
```

If the server is missing, run `codex mcp add github-devtools -- node "$serverPath"`. Then run `codex`, use `/mcp` in the interactive session, and try the [four read-only prompts](#inspect-pull-requests-and-ci). In VS Code, reload the window and start a fresh local Codex session. Compare the responses with GitHub, including a failed run with available logs and a successful, pending, or cancelled run. The local test results and live acceptance status are recorded in [progress](docs/progress.md).
