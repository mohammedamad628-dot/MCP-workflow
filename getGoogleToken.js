// One-time helper to get your Google Calendar refresh token.
// Run with: node getGoogleToken.js
// Then paste the resulting values into your .env file.

import http from "http";
import "dotenv/config";
import { exec } from "child_process";

const CLIENT_ID = process.env.GOOGLE_CLIENT_ID;
const CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET;
const REDIRECT_URI = "http://localhost:3456/callback";
const SCOPE = "https://www.googleapis.com/auth/calendar.events";

if (!CLIENT_ID || !CLIENT_SECRET) {
  console.error("Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env first.");
  process.exit(1);
}

const authUrl =
  `https://accounts.google.com/o/oauth2/v2/auth?` +
  `client_id=${CLIENT_ID}&redirect_uri=${REDIRECT_URI}&response_type=code` +
  `&scope=${encodeURIComponent(SCOPE)}&access_type=offline&prompt=consent`;

console.log("Opening browser for Google sign-in...\n", authUrl);
exec(`open "${authUrl}" || xdg-open "${authUrl}" || start "${authUrl}"`);

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, REDIRECT_URI);
  const code = url.searchParams.get("code");
  if (!code) {
    res.end("No code received.");
    return;
  }

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
      redirect_uri: REDIRECT_URI,
      grant_type: "authorization_code"
    })
  });
  const tokenData = await tokenRes.json();

  console.log("\n--- COPY THESE INTO YOUR .env FILE ---");
  console.log("GOOGLE_ACCESS_TOKEN=" + tokenData.access_token);
  console.log("GOOGLE_REFRESH_TOKEN=" + tokenData.refresh_token);
  console.log("---------------------------------------\n");

  res.end("Success! Check your terminal, then close this tab.");
  server.close();
});

server.listen(3456);
