// Create a client portal: node scripts/new-portal.mjs "Company Name" [password]
// Writes portal/<slug>.auth.json (8-digit company code + scrypt password hash) and a starter
// portal/<slug>.board.json, then prints the code and password to send the client.
// Both files are git-ignored: client data never goes into the repo.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes, randomInt, scryptSync } from "node:crypto";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const dir = fileURLToPath(new URL("../portal/", import.meta.url));
const name = process.argv[2];
if (!name) { console.error('Usage: node scripts/new-portal.mjs "Company Name" [password]'); process.exit(1); }
const slug = name.toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
if (slug.length < 3) { console.error("Company name too short."); process.exit(1); }
if (existsSync(join(dir, `${slug}.auth.json`))) { console.error(`portal/${slug}.auth.json already exists.`); process.exit(1); }

const used = new Set(readdirSync(dir).filter((n) => n.endsWith(".auth.json")).map((n) => JSON.parse(readFileSync(join(dir, n), "utf8")).code));
let code;
do code = String(randomInt(10_000_000, 100_000_000)); while (used.has(code));
const password = process.argv[3] || randomBytes(9).toString("base64url");
const salt = randomBytes(16);
const key = scryptSync(password, salt, 32, { N: 16384, r: 8, p: 1 });

writeFileSync(join(dir, `${slug}.auth.json`), JSON.stringify({ code, hash: `scrypt$${salt.toString("hex")}$${key.toString("hex")}` }, null, 2) + "\n");
writeFileSync(join(dir, `${slug}.board.json`), JSON.stringify({
  client: name,
  updated: new Date().toISOString().slice(0, 10),
  scanNote: "Your first scan is under way. New matches will appear here.",
  lanes: [
    { id: "scouted", title: "New matches", hint: "Tenders that fit you. Tell us: bid or pass." },
    { id: "to-submit", title: "In progress", hint: "Bids we're writing for you." },
    { id: "review", title: "Your review", hint: "Drafts waiting for your sign-off." },
    { id: "submitted", title: "Submitted", hint: "Sent to the buyer, waiting on results." },
    { id: "results", title: "Results", hint: "Wins and losses, with debriefs." },
  ],
  cards: [],
}, null, 2) + "\n");

console.log(`Created portal for ${name}
  Board:        portal/${slug}.board.json (add cards here)
  Portal:       /portal/${slug}
  Company code: ${code.slice(0, 4)} ${code.slice(4)}
  Password:     ${password}
Restart the server so it picks up the new files.`);
