function headers(token: string) {
  return {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "Content-Type": "application/json"
  };
}

export async function pushFile(
  token: string,
  repo: string,
  path: string,
  content: string,
  message: string
) {
  const [owner, name] = repo.split("/");

  // Look up existing file sha (required by GitHub API to update vs create)
  let sha: string | undefined;
  const existing = await fetch(
    `https://api.github.com/repos/${owner}/${name}/contents/${path}`,
    { headers: headers(token) }
  );
  if (existing.ok) {
    const existingData = await existing.json();
    sha = existingData.sha;
  }

  const res = await fetch(
    `https://api.github.com/repos/${owner}/${name}/contents/${path}`,
    {
      method: "PUT",
      headers: headers(token),
      body: JSON.stringify({
        message,
        content: Buffer.from(content, "utf-8").toString("base64"),
        ...(sha && { sha })
      })
    }
  );
  if (!res.ok) throw new Error(`GitHub push failed: ${res.status} ${await res.text()}`);
  const data = await res.json();
  return { url: data.content?.html_url, commitUrl: data.commit?.html_url };
}

export async function findIssue(token: string, repo: string, query: string) {
  const res = await fetch(
    `https://api.github.com/search/issues?q=${encodeURIComponent(query)}+repo:${repo}`,
    { headers: headers(token) }
  );
  if (!res.ok) throw new Error(`GitHub search failed: ${res.status} ${await res.text()}`);
  const data = await res.json();
  return data.items.map((i: any) => ({ number: i.number, title: i.title, url: i.html_url }));
}

export async function commentOnIssue(
  token: string,
  repo: string,
  issueNumber: number,
  body: string
) {
  const res = await fetch(
    `https://api.github.com/repos/${repo}/issues/${issueNumber}/comments`,
    { method: "POST", headers: headers(token), body: JSON.stringify({ body }) }
  );
  if (!res.ok) throw new Error(`GitHub comment failed: ${res.status} ${await res.text()}`);
  const data = await res.json();
  return { url: data.html_url };
}
