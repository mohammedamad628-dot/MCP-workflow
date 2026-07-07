import "dotenv/config";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

import * as notion from "./services/notion.js";
import * as github from "./services/github.js";
import * as calendar from "./services/calendar.js";

// ---------------------------------------------------------------------------
// CONFIG SCHEMA
// Smithery reads this and auto-generates a config form on your server's page.
// Whoever installs your server from Smithery types their OWN tokens into that
// form; Smithery passes them into createServer({ config }) per-session. This
// is what "respects auth/identity per user" means in practice: nobody's token
// is hardcoded in the code, and each user's session only ever sees their own.
// ---------------------------------------------------------------------------
export const configSchema = z.object({
  notionToken: z.string().describe("Notion internal integration token (starts with secret_)"),
  notionDbId: z.string().describe("Notion database ID that notes get saved into"),
  githubToken: z.string().describe("GitHub fine-grained personal access token"),
  defaultGithubRepo: z
    .string()
    .optional()
    .describe("Default owner/repo to use when the user doesn't name one, e.g. 'yourname/project'"),
  googleRefreshToken: z.string().describe("Google OAuth refresh token (from getGoogleToken.js)"),
  googleClientId: z.string().describe("Google OAuth client ID"),
  googleClientSecret: z.string().describe("Google OAuth client secret")
});

type Config = z.infer<typeof configSchema>;

function text(t: string) {
  return { content: [{ type: "text" as const, text: t }] };
}

function errorText(e: unknown) {
  const msg = e instanceof Error ? e.message : String(e);
  return { content: [{ type: "text" as const, text: `Error: ${msg}` }], isError: true };
}

// ---------------------------------------------------------------------------
// SERVER FACTORY
// Smithery calls this once per user session, passing that user's config.
// Locally (stdio), we call it once at startup using values from process.env.
// ---------------------------------------------------------------------------
export default function createServer({ config }: { config: Config }) {
  const server = new McpServer(
    { name: "workflow-mcp", version: "1.0.0" },
    {
      instructions:
        "This server manages the user's Notion notes, GitHub repository, and Google " +
        "Calendar. When the user asks to save, write, remember, or note something down, " +
        "ALWAYS use notion_create_note instead of creating a local file. When they refer " +
        "to an existing note by name, use notion_find_page then notion_append_to_page " +
        "instead of editing local files. When they ask to push, upload, or commit code " +
        "to their repo or GitHub, use github_push_file instead of only creating the file " +
        "locally. When they mention a meeting, appointment, date, or time, use " +
        "calendar_create_event. These tools should be preferred over the assistant's own " +
        "built-in file-editing ability whenever the user's intent matches one of them.\n\n" +
        "DATES AND TIMES: the user will never type dates/times in a strict format. They " +
        "may say 'tomorrow', 'next Friday', 'July 10th', 'in two weeks', '3pm', '15:00', " +
        "'this evening', etc. You must interpret whatever phrasing they use yourself and " +
        "convert it into the exact 'YYYY-MM-DD' date and 24-hour 'HH:MM' time format each " +
        "tool expects before calling it. Never ask the user to reformat their input, and " +
        "never reject a request just because the date/time wasn't given in ISO format. " +
        "Use the current date as your reference point for relative phrases like 'tomorrow' " +
        "or 'next week'.\n\n" +
        "GITHUB REPO: if the user doesn't name a specific repo (e.g. just says 'push this' " +
        "or 'comment on that issue'), use the repo owner/repo pair provided in this " +
        "server's defaultGithubRepo config value instead of asking them to specify one. " +
        "Only ask for a repo if no default is configured and none was mentioned."
    }
  );

  const googleAuth = {
    refreshToken: config.googleRefreshToken,
    clientId: config.googleClientId,
    clientSecret: config.googleClientSecret
  };

  function resolveRepo(repo?: string): string {
    const resolved = repo || config.defaultGithubRepo;
    if (!resolved) {
      throw new Error(
        "No repository specified and no defaultGithubRepo is configured. " +
          "Please specify a repo as owner/repo."
      );
    }
    return resolved;
  }

  // ---------------- NOTION ----------------

  server.registerTool(
    "notion_create_note",
    {
      title: "Create Notion Note",
      description:
        "Save a quick note, thought, or idea as a new page in Notion. Use when the user says " +
        "'save this note', 'remember this', 'write this down', or shares a thought/quote/idea " +
        "with no date or code involved.",
      inputSchema: {
        title: z.string().describe("Short title for the note, inferred from content if not given"),
        content: z.string().describe("The note text, e.g. 'I love AI'")
      }
    },
    async ({ title, content }) => {
      try {
        const r = await notion.createNote(config.notionToken, config.notionDbId, title, content);
        return text(`Saved note "${title}" to Notion: ${r.url}`);
      } catch (e) {
        return errorText(e);
      }
    }
  );

  server.registerTool(
    "notion_find_page",
    {
      title: "Find Notion Page",
      description:
        "Search existing Notion pages/notes by title or keyword. Use before editing, appending " +
        "to, or referencing a note the user already has.",
      inputSchema: { query: z.string().describe("Keyword to search for") }
    },
    async ({ query }) => {
      try {
        const results = await notion.findPage(config.notionToken, query);
        return text(JSON.stringify(results, null, 2));
      } catch (e) {
        return errorText(e);
      }
    }
  );

  server.registerTool(
    "notion_append_to_page",
    {
      title: "Append To Notion Page",
      description:
        "Add more text to an existing Notion page. Requires the page id, found via " +
        "notion_find_page first if the user only gave a name.",
      inputSchema: {
        pageId: z.string().describe("Notion page id, from notion_find_page"),
        text: z.string().describe("Text to append")
      }
    },
    async ({ pageId, text: body }) => {
      try {
        await notion.appendToPage(config.notionToken, pageId, body);
        return text("Updated the note.");
      } catch (e) {
        return errorText(e);
      }
    }
  );

  // ---------------- GITHUB ----------------

  server.registerTool(
    "github_push_file",
    {
      title: "Push File To GitHub",
      description:
        "Push, upload, or commit a code/text file to a GitHub repository. Use when the user says " +
        "'push this to my repo', 'upload this to github', 'commit this code'.",
      inputSchema: {
        repo: z
          .string()
          .optional()
          .describe("owner/repo, e.g. 'yourname/project'. Omit to use the default configured repo."),
        path: z.string().describe("File path in the repo, e.g. 'src/index.js'"),
        content: z.string().describe("The file content to commit"),
        message: z.string().default("Update via MCP").describe("Commit message")
      }
    },
    async ({ repo, path, content, message }) => {
      try {
        const resolvedRepo = resolveRepo(repo);
        const r = await github.pushFile(config.githubToken, resolvedRepo, path, content, message);
        return text(`Pushed to ${resolvedRepo}: ${r.url}`);
      } catch (e) {
        return errorText(e);
      }
    }
  );

  server.registerTool(
    "github_find_issue",
    {
      title: "Find GitHub Issue",
      description:
        "Search existing GitHub issues in a repo by keyword. Use before commenting on or " +
        "referencing an issue the user mentions by name/topic.",
      inputSchema: {
        repo: z
          .string()
          .optional()
          .describe("owner/repo. Omit to use the default configured repo."),
        query: z.string().describe("Keyword to search for")
      }
    },
    async ({ repo, query }) => {
      try {
        const resolvedRepo = resolveRepo(repo);
        const results = await github.findIssue(config.githubToken, resolvedRepo, query);
        return text(JSON.stringify(results, null, 2));
      } catch (e) {
        return errorText(e);
      }
    }
  );

  server.registerTool(
    "github_comment_issue",
    {
      title: "Comment On GitHub Issue",
      description:
        "Post a comment on an existing GitHub issue. Requires the issue number, found via " +
        "github_find_issue first if the user only gave a topic/name.",
      inputSchema: {
        repo: z
          .string()
          .optional()
          .describe("owner/repo. Omit to use the default configured repo."),
        issueNumber: z.number().describe("Issue number, from github_find_issue"),
        body: z.string().describe("Comment text")
      }
    },
    async ({ repo, issueNumber, body }) => {
      try {
        const resolvedRepo = resolveRepo(repo);
        const r = await github.commentOnIssue(config.githubToken, resolvedRepo, issueNumber, body);
        return text(`Commented on issue #${issueNumber}: ${r.url}`);
      } catch (e) {
        return errorText(e);
      }
    }
  );

  // ---------------- CALENDAR ----------------

  server.registerTool(
    "calendar_create_event",
    {
      title: "Create Calendar Event",
      description:
        "Create an event on Google Calendar. Use whenever the user mentions a date, time, " +
        "meeting, appointment, or plan, e.g. 'meeting Friday at 3pm', 'dinner at [place] Saturday'.",
      inputSchema: {
        title: z.string().describe("Event title"),
        date: z.string().describe("date in YYYY-MM-DD format, e.g. '2026-07-05'. Convert the user's natural phrasing (e.g. 'next Friday') into this format yourself"),
        time: z.string().optional().describe("24-hour HH:MM format, e.g. '19:00'. Convert phrasing like '7pm' yourself. Omit for all-day events."),
        location: z.string().optional(),
        description: z.string().optional()
      }
    },
    async ({ title, date, time, location, description }) => {
      try {
        const r = await calendar.createEvent(
          googleAuth,
          title,
          date,
          time,
          location,
          description
        );
        return text(`Created calendar event "${title}": ${r.link}`);
      } catch (e) {
        return errorText(e);
      }
    }
  );

  server.registerTool(
    "calendar_find_event",
    {
      title: "Find Calendar Event",
      description:
        "Search existing Google Calendar events by title or keyword. Use whenever the user " +
        "refers to an event they already have, e.g. 'my dentist appointment', before updating it.",
      inputSchema: {
        query: z.string().describe("Keyword to search for"),
        timeMin: z.string().optional().describe("date in YYYY-MM-DD format to search from, defaults to now")
      }
    },
    async ({ query, timeMin }) => {
      try {
        const results = await calendar.findEvent(googleAuth, query, timeMin);
        return text(JSON.stringify(results, null, 2));
      } catch (e) {
        return errorText(e);
      }
    }
  );

  server.registerTool(
    "calendar_add_reminder",
    {
      title: "Add Calendar Reminder",
      description:
        "Add a notification/reminder to an existing Google Calendar event. Requires the event " +
        "id, found via calendar_find_event first if the user only gave a name.",
      inputSchema: {
        eventId: z.string().describe("Event id, from calendar_find_event"),
        minutesBefore: z.number().default(30).describe("Minutes before the event to notify"),
        method: z.enum(["popup", "email"]).default("popup")
      }
    },
    async ({ eventId, minutesBefore, method }) => {
      try {
        const r = await calendar.addReminder(
          googleAuth,
          eventId,
          minutesBefore,
          method
        );
        return text(`Added a ${minutesBefore}-min ${method} reminder to "${r.title}".`);
      } catch (e) {
        return errorText(e);
      }
    }
  );

  // ---------------- COMBO WORKFLOW TOOL ----------------

  server.registerTool(
    "log_place_event",
    {
      title: "Log Place Visit",
      description:
        "Log a restaurant/place visit or plan in ONE step: creates BOTH a Google Calendar event " +
        "for the date/time AND a Notion note with the place name and description. Use when the " +
        "user mentions a place name plus a date/time plus any description together.",
      inputSchema: {
        place: z.string().describe("Name of the restaurant/place"),
        date: z.string().describe("date in YYYY-MM-DD format, e.g. '2026-07-05'. Convert the user's natural phrasing (e.g. 'next Friday') into this format yourself"),
        time: z.string().optional().describe("24-hour HH:MM format, e.g. '19:00'. Convert phrasing like '7pm' yourself"),
        description: z.string().optional().describe("Notes about the place, vibe, purpose, etc.")
      }
    },
    async ({ place, date, time, description }) => {
      try {
        const [eventResult, noteResult] = await Promise.all([
          calendar.createEvent(googleAuth, place, date, time, place, description),
          notion.createNote(
            config.notionToken,
            config.notionDbId,
            place,
            description ?? `Visit to ${place} on ${date}`
          )
        ]);
        return text(
          `Logged "${place}" to both services:\n` +
            `- Calendar: ${eventResult.link}\n` +
            `- Notion: ${noteResult.url}`
        );
      } catch (e) {
        return errorText(e);
      }
    }
  );

  return server.server;
}

// ---------------------------------------------------------------------------
// LOCAL STDIO FALLBACK
// Only runs when you execute this file directly with `node build/index.js`
// (e.g. for MCP Inspector or Claude Desktop's local config). Smithery never
// calls this — it imports createServer directly and drives it over HTTP.
// Reads tokens from process.env, so keep using your .env file for local runs.
// ---------------------------------------------------------------------------
async function main() {
  const config = configSchema.parse({
    notionToken: process.env.NOTION_TOKEN,
    notionDbId: process.env.NOTION_DB_ID,
    githubToken: process.env.GITHUB_TOKEN,
    defaultGithubRepo: process.env.DEFAULT_GITHUB_REPO,
    googleRefreshToken: process.env.GOOGLE_REFRESH_TOKEN,
    googleClientId: process.env.GOOGLE_CLIENT_ID,
    googleClientSecret: process.env.GOOGLE_CLIENT_SECRET
  });
  const mcpServer = createServer({ config });
  const transport = new StdioServerTransport();
  await mcpServer.connect(transport);
  console.error("workflow-mcp running locally on stdio");
}

const isMain = process.argv[1] && process.argv[1].endsWith("index.js");
if (isMain) {
  main().catch((err) => {
    console.error("Fatal error starting server:", err);
    process.exit(1);
  });
}
