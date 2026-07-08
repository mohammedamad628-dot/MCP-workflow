# workflow-mcp

One MCP server that connects **Notion**, **GitHub**, and **Google Calendar** into a single
automated workflow, deployable through **Smithery** so anyone (including you, from
Claude/Copilot/Cursor) can install and use it with their own tokens.

## What it can do

| You say... | What happens |
|---|---|
| "Save this note: I love AI" | Creates a new Notion page |
| "Push this to my repo" | Commits/uploads a file to GitHub |
| "I have a meeting Friday at 3pm" | Creates a Google Calendar event |
| "Add a reminder to my dentist appointment" | Finds the event, then patches in a notification |
| "Dinner at Sultan's Saturday 7pm, great vibe" | Creates a Calendar event **and** a Notion note in one step |

## Project structure

```
mcp-workflow-server/
├── package.json
├── tsconfig.json
├── smithery.yaml        # tells Smithery this is a TypeScript-runtime server
├── .env.example          # for LOCAL testing only — copy to .env
├── getGoogleToken.js     # one-time helper to get Google OAuth tokens
├── src/
│   ├── index.ts          # exports configSchema + createServer(), the Smithery contract
│   └── services/
│       ├── notion.ts
│       ├── github.ts
│       └── calendar.ts
└── README.md
```

**Important change from a normal Node project:** your API tokens are **not** baked into
the server at all anymore. `src/index.ts` exports a `configSchema` (which tokens it
needs) and a `createServer({ config })` function. Smithery reads that schema, shows a
config form on your server's Smithery page, and passes in whatever the *user* typed —
so each person who installs your server uses their own Notion/GitHub/Google accounts,
never yours. That's the "respect auth/identity per user" part of the assignment, solved
by the platform instead of by you writing OAuth flows by hand.

You only need a `.env` file for **local testing before you deploy** (Step 6 below).

---

## PART 1 — Build and test locally in VS Code

### 1. Requirements
- Node.js 18+ (`node -v` to check)
- VS Code (recommended over PyCharm — better native TS/Node tooling)

### 2. Open the project in VS Code
1. `File > Open Folder` → select `mcp-workflow-server`.
2. Open a terminal: `Terminal > New Terminal`.
3. Accept any prompt to install recommended TS/ESLint extensions.

*(PyCharm alternative: `File > Open` the folder, install the Node.js plugin under
Settings → Plugins, use the terminal at `Alt+F12`.)*

### 3. Install dependencies
```bash
npm install
```
Installs: `@modelcontextprotocol/sdk` (MCP framework), `zod` (validates every tool's
inputs — also doubles as the config schema Smithery reads), `dotenv` (loads `.env`
locally), and `@smithery/cli` as a dev dependency (used in Part 2 for deploying).

### 4. Get your three access tokens

You need these regardless of whether you test locally or go straight to Smithery —
Smithery just changes *where* you type them in (its web form, not a `.env` file).

**Notion:**
1. https://www.notion.so/my-integrations → **New integration** → name it → copy the
   **Internal Integration Token** (starts with `secret_`).
2. Open the Notion database you want notes saved into → `•••` menu (top right) →
   **Connections** → connect your new integration. Skipping this causes 403 errors.
3. Copy the database ID from its URL: `notion.so/yourworkspace/<DB_ID>?v=...`.

**GitHub:**
1. https://github.com/settings/tokens?type=beta → **Generate new token**.
2. Repository access → "Only select repositories" → pick just the one repo you're
   automating.
3. Permissions → grant only `Contents: Read and write` and `Issues: Read and write`.
4. Copy the token.

**Google Calendar** (the fussiest one):
1. https://console.cloud.google.com/ → create/select a project.
2. **APIs & Services → Library** → enable "Google Calendar API".
3. **APIs & Services → Credentials → Create Credentials → OAuth client ID**. Use type
   "Web application" (not "Desktop app" — Desktop clients can reject the localhost
   redirect on some setups) and add `http://localhost:3456/callback` under Authorized
   redirect URIs.
4. Copy the **Client ID** and **Client Secret**.
5. If you haven't already, on the **OAuth consent screen** page add your own Google
   account under **Test users** — otherwise Google blocks sign-in with a 403 until you do.
6. In your terminal:
   ```bash
   cp .env.example .env
   ```
   Paste the Client ID/Secret into `.env` as `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`,
   then run:
   ```bash
   node getGoogleToken.js
   ```
   Copy the printed URL from the terminal and paste it into your browser manually if it
   doesn't open automatically. Approve access (click through the "unverified app"
   warnings — expected for a personal OAuth client). It prints a refresh token to paste
   into `.env` as `GOOGLE_REFRESH_TOKEN`.
7. That's it — you never need to touch a Google token again. The server exchanges your
   `GOOGLE_REFRESH_TOKEN` (which doesn't expire) for a fresh short-lived access token
   automatically on every calendar call, cached in memory for ~50 minutes at a time.
   There is no `GOOGLE_ACCESS_TOKEN` variable anymore.

**GitHub default repo (optional):** if you mostly work with one repo, set
`DEFAULT_GITHUB_REPO=yourname/yourrepo` in `.env` too — then you can say "push this" or
"comment on that issue" without naming the repo every time. The tools still accept an
explicit repo if you mention one.

Now finish filling in `.env` with your Notion token/DB ID and GitHub token too.
**Never commit `.env`** — it's already in `.gitignore`.

### 5. Build and sanity-check the TypeScript
```bash
npm run build:local
```
Compiles `src/*.ts` → `build/*.js`. Fix any red errors VS Code shows before moving on.

### 6. Test every tool with MCP Inspector
```bash
npm run inspect
```
Opens a browser UI listing every tool (`notion_create_note`, `calendar_add_reminder`,
etc.). Manually fill in test inputs for each and confirm real notes/events/commits
actually appear in your Notion/GitHub/Calendar. Fix credential issues here — it's much
faster to debug in Inspector than through a chat assistant.

### 7. (Optional) Try it locally in Claude Desktop first
Add to `claude_desktop_config.json` (Settings → Developer):
```json
{
  "mcpServers": {
    "workflow-mcp": {
      "command": "node",
      "args": ["/absolute/path/to/mcp-workflow-server/build/index.js"]
    }
  }
}
```
Restart Claude Desktop, then just type naturally: *"save this note: I love AI"*.

---

## PART 3 — Using it from a chat assistant in VS Code (tested with Codex)

Instead of (or in addition to) Smithery, the server can run directly on your own
machine and connect to a chat assistant's "Agent mode" inside VS Code, so you can just
type naturally and it decides which tool to call.

### Codex setup
Create `.codex/config.toml` in the project root (add it to `.gitignore` — it contains
your real tokens, unlike `.env.example`):
```toml
[mcp_servers.workflow_mcp]
command = "node"
args = ["/absolute/path/to/mcp-workflow-server/build/index.js"]
env = { NOTION_TOKEN = "...", NOTION_DB_ID = "...", GITHUB_TOKEN = "...", DEFAULT_GITHUB_REPO = "yourname/yourrepo", GOOGLE_REFRESH_TOKEN = "...", GOOGLE_CLIENT_ID = "...", GOOGLE_CLIENT_SECRET = "..." }
```
Run `npm run build:local` first so `build/index.js` exists, then either:
- run `codex` in the terminal and type `/mcp` to confirm the server loaded, or
- use the Codex sidebar extension in VS Code (Agent mode) — note there is a known,
  currently open bug in some versions of the extension where it fails to detect MCP
  servers even with a valid config; the terminal `codex` CLI is the reliable fallback.

Then just type naturally, e.g. *"write a note that I love AI"* or *"I have a meeting
next Friday at 3pm"* — approve the tool-call prompt it shows, and check the real
Notion/GitHub/Calendar app to confirm.

### Why tool selection works without naming the tool
`src/index.ts` passes an `instructions` string to the MCP server constructor
describing when to use each tool and instructing the assistant to convert any natural
date/time phrasing (`"next Friday"`, `"3pm"`) into the exact format each tool expects,
instead of requiring the user to type ISO dates. This is standard MCP protocol
behavior, read by any compliant client (Codex, Claude Desktop, Copilot Agent mode).

---

## PART 2 — Deploy through Smithery

This is what makes your server installable by anyone (including your grader) without
them touching your code or your `.env` file.

### 1. Push your code to GitHub
```bash
git init
git add .
git commit -m "Initial MCP workflow server"
git branch -M main
git remote add origin https://github.com/<your-username>/<your-repo>.git
git push -u origin main
```
Confirm `smithery.yaml`, `package.json`, `tsconfig.json`, and `src/` are all in the repo
— and that `.env` is **not** (check with `git status` before committing; `.gitignore`
already excludes it).

### 2. Connect the repo to Smithery
1. Go to **https://smithery.ai/new**.
2. Sign in (GitHub login is easiest).
3. Choose "Connect a GitHub repository" and select your `mcp-workflow-server` repo.
4. Smithery detects `runtime: "typescript"` in `smithery.yaml` and reads your exported
   `configSchema` from `src/index.ts` automatically — you don't write any deployment
   config by hand.

### 3. Deploy
1. On your new server's page, open the **Deployments** tab.
2. Click **Deploy**. Smithery builds and containerizes your server, then hosts it at
   `https://server.smithery.ai/<your-server-name>`.
3. Wait for the build log to show success. If it fails, it's almost always a TypeScript
   compile error — check the log, fix locally, `git push`, redeploy.

### 4. Test it from the Smithery Playground
1. On your server's page, open **Playground** (or "Try it").
2. It shows the config form generated from your `configSchema` — six fields:
   `notionToken`, `notionDbId`, `githubToken`, `defaultGithubRepo` (optional),
   `googleRefreshToken`, `googleClientId`, `googleClientSecret`.
3. Paste in your own tokens here (this is the per-user config — nothing is hardcoded).
4. Type a test prompt like *"save this note: I love AI"* and confirm it actually creates
   the Notion page.

### 5. Connect your deployed Smithery server to Claude Desktop / Copilot / Cursor
Your server's Smithery page has a "Connect" or "Install" button that gives you a ready
JSON snippet — it looks like:
```json
{
  "mcpServers": {
    "workflow-mcp": {
      "url": "https://server.smithery.ai/<your-server-name>",
      "config": {
        "notionToken": "secret_xxx",
        "notionDbId": "xxx",
        "githubToken": "github_pat_xxx",
        "defaultGithubRepo": "yourname/yourrepo",
        "googleRefreshToken": "1//xxx",
        "googleClientId": "xxx.apps.googleusercontent.com",
        "googleClientSecret": "GOCSPX-xxx"
      }
    }
  }
}
```
Paste that into whichever AI tool's MCP settings, restart it, and talk to it naturally —
same behavior as local testing, but now running on Smithery's infrastructure instead of
your machine.

---

## Notes on auth/permission design (for your write-up)

- Tokens are never hardcoded: they live in Smithery's per-user config (deployed) or your
  personal `.env` (local testing only), and are passed into each API call as a function
  parameter — never a global variable.
- Each token is scoped to the minimum needed: Notion integration shared with one
  database, GitHub PAT limited to one repo with two permissions, Google token limited to
  `calendar.events` only.
- "Find" tools (`notion_find_page`, `github_find_issue`, `calendar_find_event`) only ever
  return what that specific token already has access to — enforced by the underlying API,
  not by this code.
- Every tool wraps its API call in try/catch and returns a readable error instead of
  crashing, so permission failures (403s) surface clearly.
