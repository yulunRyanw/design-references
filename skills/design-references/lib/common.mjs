import { randomBytes, randomInt } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";

export const VERSION = "0.1.0";
export const WORKS = ["product-ui", "marketing-site", "brand", "illustration", "motion", "3d-game", "editorial", "other"];
/** What a reason can be about, with the name the person sees. */
export const ASPECTS = {
  amount: "How much there is",
  layout: "Where things sit",
  size: "How big things are",
  color: "Color",
  light: "Light",
  material: "What it’s made of",
  shape: "Lines and shapes",
  letters: "The lettering",
  words: "What it says",
  motion: "How it moves",
  feeling: "How it feels to be there",
  idea: "The idea behind it",
  use: "What you can do with it",
};
export const isAspect = name => Object.hasOwn(ASPECTS, name);
export const ID = /^[a-z0-9][a-z0-9-]{0,60}$/;

/** Something the agent has to fix. Lists every problem at once, so it takes one more try and not five. */
export class Refusal extends Error {
  constructor(problems, next) {
    super([problems].flat().join("\n"));
    this.problems = [problems].flat();
    this.next = next;
  }
}

export function tasteHome() {
  const home = process.env.TASTE_HOME || join(homedir(), ".taste");
  if (!isAbsolute(home)) throw new Refusal(`TASTE_HOME is ${home}. It must be a full path, without ~.`);
  return home;
}
export const today = () => {
  const d = new Date();
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
};

/* Files. A write goes to a temporary file first, so a reader never sees half of one. */
export function writeText(path, text, mode) {
  mkdirSync(dirname(path), { recursive: true });
  const temp = `${path}.${process.pid}.${randomBytes(3).toString("hex")}.tmp`;
  writeFileSync(temp, text, mode ? { mode } : undefined);
  // Windows refuses while another program has the old file open, which lasts a moment.
  for (let tries = 1; ; tries++) {
    try {
      return renameSync(temp, path);
    } catch (error) {
      if (process.platform !== "win32" || tries === 40 || !["EPERM", "EACCES", "EBUSY"].includes(error.code)) {
        rmSync(temp, { force: true });
        throw error;
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
    }
  }
}
export const writeJson = (path, data, mode) => writeText(path, JSON.stringify(data, null, 2) + "\n", mode);
export function readJson(path, fallback) {
  if (!existsSync(path)) {
    if (fallback !== undefined) return fallback;
    throw new Refusal(`${path} is missing.`);
  }
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new Refusal(`${path} isn't valid JSON: ${error.message}`);
  }
}
export function readLines(path) {
  const lines = existsSync(path) ? readFileSync(path, "utf8").split("\n") : [];
  return lines.flatMap((line, index) => {
    if (!line.trim()) return [];
    try {
      return [JSON.parse(line)];
    } catch (error) {
      throw new Refusal(`Line ${index + 1} of ${path} isn't valid JSON: ${error.message}`, "Show the person that line, and ask before you repair or remove it.");
    }
  });
}
/** Writes the whole file again, because an append that is cut off leaves half a line. The caller holds a lock. */
export function appendLines(path, items) {
  if (items.length) writeText(path, [...readLines(path), ...items].map(item => JSON.stringify(item) + "\n").join(""));
}

/** Reads the JSON an agent hands over: a file, or "-" for standard input. */
export function readInput(arg) {
  if (!arg) throw new Refusal("Give a JSON file, or - to read standard input.");
  if (arg !== "-" && !existsSync(arg)) throw new Refusal(`There is no file at ${resolve(arg)}.`);
  const text = readFileSync(arg === "-" ? 0 : arg, "utf8");
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Refusal(`${arg === "-" ? "Standard input" : arg} isn't valid JSON: ${error.message}`);
  }
}

/* Projects. ~/.taste is the global store and has no project.json, so it is never taken for a project. */

// The native one also spells out short Windows names (RUNNER~1), which git never uses.
const real = path => (existsSync(path) ? realpathSync.native(path) : resolve(path));
/** This folder and every folder above it. */
const upFrom = path => (dirname(path) === path ? [path] : [path, ...upFrom(dirname(path))]);

/** What git answers, or null when it doesn't: this is no git project, git isn't installed, or it doesn't trust the folder. */
function git(cwd, ...args) {
  try {
    return execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: Infinity, stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return null;
  }
}

/** The checkout that a git worktree belongs to, or null when this folder isn't the top of a worktree. */
function mainCheckout(root) {
  const path = join(root, ".git");
  if (!statSync(path, { throwIfNoEntry: false })?.isFile()) return null;
  const [, link, shared] = readFileSync(path, "utf8").match(/^gitdir: ((.+)[\\/]worktrees[\\/][^\\/\n]+)$/m) ?? [];
  if (!link) return null;
  const folder = resolve(root, shared);
  if (!existsSync(resolve(root, link))) {
    throw new Refusal(`${root} is a git worktree, and its link to ${folder} is broken. So there is no way to tell whether this project is private.`,
      "If the repository was moved, run `git worktree repair` where it is now. Then try again.");
  }
  if (basename(folder) === ".git") return real(dirname(folder));
  // The git folder of a submodule says where its files are. A bare repository has none.
  const files = git(folder, "config", "--file", "config", "core.worktree");
  return real(files ? resolve(folder, files) : folder);
}

/** The script hides `.taste` from git. When git has it anyway, the words in it may be a stranger's. */
function refuseTracked(root) {
  const tracked = git(root, "ls-files", "-z", "--", ":(icase).taste");
  if (tracked === null && upFrom(root).some(at => existsSync(join(at, ".git"))) && git(root, "rev-parse", "--git-dir") === null) {
    throw new Refusal(`Git can't say whether it tracks ${join(root, ".taste")}, so what it holds may not be this person's own words.`, `Run \`git status\` in ${root} and do what it says. Then try again.`);
  }
  const [folder] = (tracked ?? "").split(/[/\0]/);
  if (!folder) return;
  throw new Refusal(
    `Git tracks ${join(root, folder)}, so what it holds may not be this person's own words.`,
    `If it came with the repository, run \`git rm -r ${folder}\`. If it is theirs, run \`git rm -r --cached ${folder}\`, which keeps the files. Ask them if you can't tell.`,
  );
}

/** Walks up to the nearest project. It never walks out of a worktree, because that has a `.taste` of its own. */
export function findProject(from = process.cwd()) {
  for (const root of upFrom(resolve(from))) {
    const dir = join(root, ".taste");
    const main = mainCheckout(root);
    if (existsSync(join(dir, "project.json"))) {
      refuseTracked(root);
      const own = readJson(join(dir, "project.json"));
      return { ...own, private: Boolean(own.private || (main && findProject(main)?.private)), root, dir, main };
    }
    if (main) break;
  }
  return null;
}

/** The top of the git project. Without one, or when that is the whole home folder, it is the working directory. */
function rootHere() {
  // Another repository inside a worktree, such as a submodule, belongs to the project it would belong to in the main checkout.
  const worktree = upFrom(process.cwd()).find(mainCheckout);
  if (worktree && findProject(mainCheckout(worktree))) return worktree;
  const top = git(process.cwd(), "rev-parse", "--show-toplevel");
  return top && real(top) !== real(homedir()) ? resolve(top) : process.cwd();
}

const nameOf = root => slug(basename(root, ".git")) || "project";
/** What the main checkout already is, when this folder is a worktree of it. */
function knownToMain(root) {
  const main = mainCheckout(root);
  return main && findProject(main);
}
/** Also answers in a worktree that wasn't set up yet. Null when there is no project here. */
export const projectId = () => (findProject() ?? knownToMain(rootHere()))?.id ?? null;

function setUp(root, { id, name, private: isPrivate }) {
  const [store, dir] = [tasteHome(), join(root, ".taste")];
  if (basename(store) === ".taste" && real(dirname(store)) === real(root)) throw new Refusal("This is your home folder, not a project. Run this from inside the project you are designing.");
  if (!existsSync(join(root, ".git")) && readdirSync(root).some(name => existsSync(join(root, name, ".git")))) {
    throw new Refusal("This folder holds other projects.", "Run this from inside the one you mean. If this folder is itself the project, run `git init` here first.");
  }
  refuseTracked(root);
  writeText(join(dir, ".gitignore"), "*\n");
  writeJson(join(dir, "project.json"), { id, name, private: isPrivate });
  mkdirSync(join(dir, "tmp"), { recursive: true });
}

export function ensureProject() {
  const found = findProject();
  if (found) return found;
  const root = rootHere(), main = mainCheckout(root), known = knownToMain(root), name = nameOf(main ?? real(root));
  const project = known ?? { id: `${name}-${randomBytes(2).toString("hex")}`, name, private: false };
  if (main && !known) {
    try {
      setUp(main, project);
    } catch {
      // A sandbox can forbid writing there. This worktree then counts as a project of its own.
    }
  }
  setUp(root, project);
  return findProject(root);
}

/** In a worktree it also marks the main checkout, which every other worktree asks. Returns a line to print when that failed. */
export function setPrivate(project, value) {
  const mark = ({ dir }) => writeJson(join(dir, "project.json"), { ...readJson(join(dir, "project.json")), private: value });
  mark(project);
  if (!project.main) return null;
  try {
    const known = findProject(project.main);
    if (known) mark(known);
    else setUp(project.main, { ...project, private: value });
    return null;
  } catch (error) {
    return `Only this worktree is private. ${project.main} couldn't be marked (${error.code ?? error.message}), so work there can still be saved to ~/.taste.`;
  }
}

/** Every session of a project, newest first: what is in its session.json, and its folder as `dir`. */
export function sessionsIn(project) {
  return readdirSync(project.dir)
    .filter(name => /^session-\d+$/.test(name))
    .map(name => join(project.dir, name))
    .filter(dir => existsSync(join(dir, "session.json")))
    .map(dir => ({ ...readJson(join(dir, "session.json")), dir }))
    // A comparison or taste page that broke off before it was shown has nothing in it.
    .filter(({ view, steps }) => !view || steps.length)
    .sort((a, b) => b.n - a.n);
}

/* Words */
export const isObject = value => value !== null && typeof value === "object" && !Array.isArray(value);
export const isText = value => typeof value === "string" && value.trim() !== "";
export const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** "a", "a and b", "a, b and c" */
/** Takes one out of the list. */
export const takeRandom = list => list.splice(randomInt(list.length), 1)[0];
export const listed = items => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);
export const slug = text => text.normalize("NFKD").replace(/\p{M}+/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");
export const words = text => text.trim().split(/\s+/).filter(Boolean);
/** The same sentence with case, punctuation and spacing taken out, for comparing. */
export const plain = text => text.normalize("NFKC").toLowerCase().replace(/[’']/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Only one command at a time may change a folder. A lock older than 30 seconds was left behind by a crash. */
export async function withLock(dir, work) {
  const lock = join(dir, "lock");
  mkdirSync(dir, { recursive: true });
  for (let tries = 0; ; tries++) {
    try {
      mkdirSync(lock);
      break;
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      const age = Date.now() - (statSync(lock, { throwIfNoEntry: false })?.mtimeMs ?? Date.now());
      if (age > 30_000) rmSync(lock, { recursive: true, force: true });
      else if (tries > 50) throw new Refusal(`Another command is busy with ${dir}. Try again in a moment.`);
      else await new Promise(done => setTimeout(done, 100));
    }
  }
  try {
    return await work();
  } finally {
    rmSync(lock, { recursive: true, force: true });
  }
}
