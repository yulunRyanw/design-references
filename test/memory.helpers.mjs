import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/* Made-up projects, sessions and log entries, written the way the script leaves them. */

const json = (path, data) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(data, null, 2) + "\n");
};
export const readJson = path => JSON.parse(readFileSync(path, "utf8"));
const start = dirname(fileURLToPath(import.meta.url));

const made = [];
process.on("exit", () => {
  // Windows can't remove the folder a process is in.
  process.chdir(start);
  for (const folder of made) rmSync(folder, { recursive: true, force: true });
});

/** A new, empty ~/.taste that doesn't exist yet. */
export function newHome() {
  process.chdir(start);
  const base = realpathSync(mkdtempSync(join(tmpdir(), "taste-memory-")));
  made.push(base);
  process.env.TASTE_HOME = join(base, "home");
  return { base, home: process.env.TASTE_HOME, log: () => readFileSync(join(base, "home", "log.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line)) };
}

/** Makes a project and goes there, because every command works on the project it is run from. */
export function enterProject(base, id, { isPrivate = false } = {}) {
  const root = join(base, id);
  const info = join(root, ".taste", "project.json");
  json(info, { id, name: id.replace(/-[0-9a-f]{4}$/, ""), private: isPrivate });
  process.chdir(root);
  return { root, dir: join(root, ".taste"), ...readJson(info) };
}

/** Runs git with a made-up name, whatever is set up on this computer. */
export const git = (cwd, ...args) => execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.org", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
/** A repository with one commit, which holds these files. */
export function makeRepo(root, files = {}) {
  mkdirSync(root, { recursive: true });
  git(root, "init", "-q");
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  if (Object.keys(files).length) git(root, "add", "-f", ...Object.keys(files));
  git(root, "commit", "-q", "--allow-empty", "-m", "First");
  return root;
}

export const picture = (id, more = {}) => ({
  id, shows: `What ${id} shows`, like: [`${id} like one`, `${id} like two`, `${id} like three`], dislike: [`${id} bad one`, `${id} bad two`, `${id} bad three`], ...more,
});
export const aSet = (id, more = {}) => ({
  id, name: `The ${id}`, about: `About ${id}`, from: "search", settles: [], fits: [], breaks: [],
  reasons: [`${id} set one`, `${id} set two`, `${id} set three`, `${id} set four`], pictures: [picture(`${id}-a`), picture(`${id}-b`)], ...more,
});

const picturesOf = content => [...(content.sets ?? []), ...(content.readings ?? []), ...(content.gaps ?? [])].flatMap(group => group.pictures.map(({ id }) => id)).concat(content.shelf ?? []);

/** steps: [{ content, choices, round, stale }], as the page and the agent would have left them. */
export function writeSession(project, n, { brief, date = "2026-03-01", steps, ...more }) {
  const dir = join(project.dir, `session-${String(n).padStart(3, "0")}`);
  const list = steps.map(({ content, round = 1, stale = false }, index) => ({
    n: index + 1, kind: content.step, round, file: `steps/${String(index + 1).padStart(2, "0")}-${content.step}.json`, date, reported: 0, stale,
  }));
  steps.forEach(({ content, choices }, index) => {
    json(join(dir, list[index].file), content);
    if (choices) json(join(dir, list[index].file.replace(/\.json$/, ".choices.json")), { rev: 1, moved: "continue", ...choices });
  });
  const ids = [...new Set(steps.flatMap(({ content }) => picturesOf(content)))];
  json(join(dir, "pictures.json"), Object.fromEntries(ids.map(id => [id, { file: `img/${id}.png`, w: 900, h: 600, title: `Title of ${id}`, source: `https://example.org/${id}`, credit: "Example Archive", hash: id, round: 1 }])));
  mkdirSync(join(dir, "img"), { recursive: true });
  for (const id of ids) writeFileSync(join(dir, "img", `${id}.png`), `pixels of ${id}`);
  json(join(dir, "session.json"), {
    format: 1, n, created: date, ended: date, saved: false, brief: { words: "a brief", title: "A brief", work: "marketing-site", subject: "bakery site", ...brief },
    needs: [], owners: {}, plans: [], leftover: [], steps: list, say: "", drawn: [], ...more,
  });
  return dir;
}

/** Adds entries to the log in the order given, and hands back their ids. */
export function addToLog(home, ...entries) {
  const path = join(home, "log.jsonl");
  mkdirSync(home, { recursive: true });
  const last = existsSync(path) ? readFileSync(path, "utf8").trim().split("\n").length : 0;
  const lines = entries.flat().map((entry, index) => ({ id: `e_${String(last + index + 1).padStart(4, "0")}`, key: `made/${last + index}`, ...entry }));
  appendFileSync(path, lines.map(line => JSON.stringify(line) + "\n").join(""));
  return lines.map(({ id }) => id);
}

const base = { date: "2026-03-01", project: "bakery-0001", session: 1, round: 1, work: "marketing-site", subject: "bakery site", who: "me" };
export const entry = {
  set: (name, result, more = {}) => ({ ...base, type: "set", set: name, name, about_set: "", from: "search", fits: [], breaks: [], result, ...more }),
  liked: (id, more = {}) => ({ ...base, type: "picture", picture: id, shows: id, result: "like", ...more }),
  picked: (text, more = {}) => ({ ...base, type: "picture", picture: "p", shows: "p", result: "like", reason: { text, how: "picked", offered: [text] }, ...more }),
  words: (text, more = {}) => ({ ...base, type: "note", session: null, round: null, kind: "reason", about: "taste", result: "like", reason: { text, how: "own-words" }, ...more }),
  standing: (text, more = {}) => entry.words(text, { kind: "standing", reach: "everywhere", ...more }),
  finished: (text, build, more = {}) => entry.words(text, { kind: "finished", build, ...more }),
  line: (text, result, more = {}) => ({ ...base, type: "line", result, reason: { text, how: result === "agree" ? "agreed" : "picked" }, ...more }),
  /** One first round: a letter for each set. F fits and was kept, f fits and was passed, B and b break it, K and k do neither. */
  round: (id, letters, more = {}) => [...letters].map((letter, index) => entry.set(`s${index}`, letter === letter.toUpperCase() ? "keep" : "pass", {
    fits: letter.toLowerCase() === "f" ? [id] : [], breaks: letter.toLowerCase() === "b" ? [id] : [], ...more,
  })),
};
