// Fills a running Tessera with demo users and posts, through the public API
// exactly like the web app does (register, presigned upload, post, follow...).
//   pnpm --filter @tessera/api seed [baseUrl]
import sharp from "sharp";

const BASE = process.argv[2] ?? "http://localhost:3000";
const PASSWORD = "tessera-demo";

class Session {
  cookie = "";
  async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await fetch(`${BASE}/api${path}`, {
      method,
      headers: { cookie: this.cookie, ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get("set-cookie");
    if (set) this.cookie = set.split(";")[0]!;
    if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`);
    return (res.status === 204 ? undefined : await res.json()) as T;
  }
}

const palettes = [
  ["#f97316", "#e11d48", "#7c3aed"],
  ["#06b6d4", "#3b82f6", "#1e1b4b"],
  ["#84cc16", "#10b981", "#064e3b"],
  ["#fde68a", "#f59e0b", "#b45309"],
  ["#f9a8d4", "#c084fc", "#4c1d95"],
  ["#a5f3fc", "#0ea5e9", "#0c4a6e"],
];

/** Abstract "photo": layered gradient circles, a horizon and a sun. */
async function art(seed: number, w = 1080, h = 1350): Promise<Buffer> {
  const rnd = (n: number) => (Math.sin(seed * 9301 + n * 49297) + 1) / 2;
  const [a, b, c] = palettes[seed % palettes.length]!;
  const circles = Array.from(
    { length: 6 },
    (_, i) =>
      `<circle cx="${rnd(i) * w}" cy="${rnd(i + 10) * h * 0.7}" r="${80 + rnd(i + 20) * 260}" fill="${[a, b, c][i % 3]}" opacity="${0.25 + rnd(i + 30) * 0.4}"/>`,
  ).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
    <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${c}"/></linearGradient>
    <filter id="blur"><feGaussianBlur stdDeviation="40"/></filter></defs>
    <rect width="100%" height="100%" fill="url(#g)"/><g filter="url(#blur)">${circles}</g>
    <circle cx="${w * (0.3 + rnd(40) * 0.4)}" cy="${h * 0.62}" r="${90 + rnd(41) * 60}" fill="#fff7ed" opacity=".85"/>
    <path d="M0 ${h * 0.7} Q ${w * 0.25} ${h * (0.62 + rnd(50) * 0.08)} ${w * 0.5} ${h * 0.7} T ${w} ${h * 0.68} V ${h} H 0 Z" fill="${c}" opacity=".9"/>
  </svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 88 }).toBuffer();
}

async function upload(s: Session, data: Buffer): Promise<string> {
  const p = await s.call<{ mediaId: string; uploadUrl: string; headers: Record<string, string> }>(
    "POST",
    "/uploads",
    {
      contentType: "image/jpeg",
      size: data.length,
    },
  );
  const put = await fetch(p.uploadUrl, {
    method: "PUT",
    body: new Uint8Array(data),
    headers: p.headers,
  });
  if (!put.ok) throw new Error(`upload failed: ${put.status}`);
  await s.call("POST", `/uploads/${p.mediaId}/complete`);
  return p.mediaId;
}

const people = [
  { username: "maya.lens", displayName: "Maya Chen", bio: "Chasing light 📷 · Bay Area" },
  { username: "jonas_walks", displayName: "Jonas Berg", bio: "Long walks, short captions." },
  { username: "ana.cooks", displayName: "Ana Ruiz", bio: "Home cook. Market Saturdays. 🍋" },
  { username: "theo.climbs", displayName: "Theo Park", bio: "Granite & good coffee ⛰️" },
];
const captions = [
  "Golden hour never gets old #sunset #goldenhour",
  "Sunday market haul 🍋 #food #market",
  "Found this view on the way down #hiking #mountains",
  "Colors of the coast #ocean #travel",
  "Quiet morning, loud sky. #sunrise",
  "Weekend mood @maya.lens #weekend",
  "Back at it #climbing #outdoors",
  "Tried the new spot downtown, recommend #coffee",
];

const sessions: Session[] = [];
for (const p of people) {
  const s = new Session();
  try {
    await s.call("POST", "/auth/register", {
      ...p,
      email: `${p.username}@example.com`,
      password: PASSWORD,
    });
  } catch {
    await s.call("POST", "/auth/login", { login: p.username, password: PASSWORD });
  }
  await s.call("PATCH", "/me", { bio: p.bio, displayName: p.displayName });
  const avatar = await upload(s, await art(people.indexOf(p) * 7 + 3, 400, 400));
  sessions.push(s);
  // Avatar must finish processing before it can be set.
  for (let i = 0; i < 40; i++) {
    const m = await s.call<{ status: string }>("GET", `/media/${avatar}`);
    if (m.status === "ready") break;
    await new Promise((r) => setTimeout(r, 250));
  }
  await s.call("PATCH", "/me", { avatarMediaId: avatar });
}

let n = 0;
const posts: string[] = [];
for (let round = 0; round < 3; round++) {
  for (const [i, s] of sessions.entries()) {
    const count = (round + i) % 3 === 0 ? 3 : 1; // some carousels
    const ids = [];
    for (let k = 0; k < count; k++)
      ids.push(await upload(s, await art(++n, 1080, k % 2 ? 1080 : 1350)));
    const post = await s.call<{ id: string }>("POST", "/posts", {
      caption: captions[n % captions.length],
      mediaIds: ids,
    });
    posts.push(post.id);
  }
}

for (const [i, s] of sessions.entries()) {
  for (const [j, p] of people.entries())
    if (i !== j) await s.call("PUT", `/users/${p.username}/follow`);
  for (const [k, id] of posts.entries()) {
    if ((k + i) % 2 === 0) await s.call("PUT", `/posts/${id}/like`);
    if ((k + i) % 5 === 0)
      await s.call("POST", `/posts/${id}/comments`, {
        body: ["Stunning!", "Love the colors 😍", "Where is this?", "🔥🔥"][k % 4],
      });
  }
}
console.log(
  `Seeded ${people.length} users and ${posts.length} posts. Log in as any of them with password "${PASSWORD}".`,
);
