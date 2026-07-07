// ---------------------------------------------------------------------------
// AUTO-REFRESHING ACCESS TOKEN
// Google access tokens expire after ~1 hour. Instead of relying on a
// manually-pasted GOOGLE_ACCESS_TOKEN, we use the long-lived
// GOOGLE_REFRESH_TOKEN (which doesn't expire) to fetch a fresh access token
// on demand, cached in memory for ~50 minutes at a time.
// ---------------------------------------------------------------------------
let cachedToken: { token: string; expiresAt: number } | null = null;

async function getAccessToken(
  refreshToken: string,
  clientId: string,
  clientSecret: string
): Promise<string> {
  const now = Date.now();
  if (cachedToken && cachedToken.expiresAt > now) {
    return cachedToken.token;
  }

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token"
    })
  });

  if (!res.ok) {
    throw new Error(`Failed to refresh Google access token: ${res.status} ${await res.text()}`);
  }

  const data = await res.json();
  cachedToken = {
    token: data.access_token,
    // refresh 5 minutes early to be safe
    expiresAt: now + (data.expires_in - 300) * 1000
  };
  return cachedToken.token;
}

function headers(token: string) {
  return {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json"
  };
}

export async function createEvent(
  auth: { refreshToken: string; clientId: string; clientSecret: string },
  title: string,
  date: string,
  time?: string,
  location?: string,
  description?: string
) {
  const token = await getAccessToken(auth.refreshToken, auth.clientId, auth.clientSecret);
  const startDateTime = time ? `${date}T${time}:00` : undefined;
  const endDateTime = time ? addOneHour(date, time) : undefined;

  const body: any = {
    summary: title,
    location,
    description
  };

  if (startDateTime) {
    body.start = { dateTime: startDateTime, timeZone: "Asia/Hebron" };
    body.end = { dateTime: endDateTime, timeZone: "Asia/Hebron" };
  } else {
    body.start = { date };
    body.end = { date };
  }

  const res = await fetch(
    "https://www.googleapis.com/calendar/v3/calendars/primary/events",
    { method: "POST", headers: headers(token), body: JSON.stringify(body) }
  );
  if (!res.ok) throw new Error(`Calendar create failed: ${res.status} ${await res.text()}`);
  const data = await res.json();
  return { id: data.id, link: data.htmlLink };
}

export async function findEvent(
  auth: { refreshToken: string; clientId: string; clientSecret: string },
  query: string,
  timeMin?: string
) {
  const token = await getAccessToken(auth.refreshToken, auth.clientId, auth.clientSecret);
  const params = new URLSearchParams({
    q: query,
    timeMin: timeMin || new Date().toISOString(),
    maxResults: "5",
    singleEvents: "true",
    orderBy: "startTime"
  });
  const res = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/primary/events?${params}`,
    { headers: headers(token) }
  );
  if (!res.ok) throw new Error(`Calendar search failed: ${res.status} ${await res.text()}`);
  const data = await res.json();
  return (data.items || []).map((e: any) => ({
    id: e.id,
    title: e.summary,
    start: e.start.dateTime || e.start.date
  }));
}

export async function addReminder(
  auth: { refreshToken: string; clientId: string; clientSecret: string },
  eventId: string,
  minutesBefore: number,
  method: "popup" | "email"
) {
  const token = await getAccessToken(auth.refreshToken, auth.clientId, auth.clientSecret);
  const res = await fetch(
    `https://www.googleapis.com/calendar/v3/calendars/primary/events/${eventId}`,
    {
      method: "PATCH",
      headers: headers(token),
      body: JSON.stringify({
        reminders: {
          useDefault: false,
          overrides: [{ method, minutes: minutesBefore }]
        }
      })
    }
  );
  if (!res.ok) throw new Error(`Calendar reminder failed: ${res.status} ${await res.text()}`);
  const data = await res.json();
  return { title: data.summary };
}

function addOneHour(date: string, time: string) {
  const [hoursStr, minutesStr] = time.split(":");
  let hours = parseInt(hoursStr, 10) + 1;
  let endDate = date;

  if (hours >= 24) {
    hours -= 24;
    // roll over to the next calendar day, using UTC to avoid any local
    // timezone shifting the date backward or forward by a day
    const [y, m, d] = date.split("-").map(Number);
    const next = new Date(Date.UTC(y, m - 1, d + 1));
    endDate = next.toISOString().slice(0, 10);
  }

  const hoursPadded = String(hours).padStart(2, "0");
  return `${endDate}T${hoursPadded}:${minutesStr}:00`;
}
