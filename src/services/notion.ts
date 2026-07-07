const NOTION_VERSION = "2022-06-28";

function headers(token: string) {
  return {
    Authorization: `Bearer ${token}`,
    "Notion-Version": NOTION_VERSION,
    "Content-Type": "application/json"
  };
}

export async function createNote(
  token: string,
  dbId: string,
  title: string,
  content: string
) {
  const res = await fetch("https://api.notion.com/v1/pages", {
    method: "POST",
    headers: headers(token),
    body: JSON.stringify({
      parent: { database_id: dbId },
      properties: {
        Name: { title: [{ text: { content: title } }] }
      },
      children: [
        {
          object: "block",
          type: "paragraph",
          paragraph: { rich_text: [{ type: "text", text: { content } }] }
        }
      ]
    })
  });
  if (!res.ok) throw new Error(`Notion create failed: ${res.status} ${await res.text()}`);
  const data = await res.json();
  return { id: data.id, url: data.url };
}

export async function findPage(token: string, query: string) {
  const res = await fetch("https://api.notion.com/v1/search", {
    method: "POST",
    headers: headers(token),
    body: JSON.stringify({ query, filter: { property: "object", value: "page" } })
  });
  if (!res.ok) throw new Error(`Notion search failed: ${res.status} ${await res.text()}`);
  const data = await res.json();
  return data.results.map((p: any) => ({
    id: p.id,
    title: p.properties?.Name?.title?.[0]?.plain_text ?? "Untitled",
    url: p.url
  }));
}

export async function appendToPage(token: string, pageId: string, text: string) {
  const res = await fetch(`https://api.notion.com/v1/blocks/${pageId}/children`, {
    method: "PATCH",
    headers: headers(token),
    body: JSON.stringify({
      children: [
        {
          object: "block",
          type: "paragraph",
          paragraph: { rich_text: [{ type: "text", text: { content: text } }] }
        }
      ]
    })
  });
  if (!res.ok) throw new Error(`Notion append failed: ${res.status} ${await res.text()}`);
  return { success: true };
}
