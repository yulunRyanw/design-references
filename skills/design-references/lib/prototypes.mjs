/* First screens built from the references. Each has a recipe that says what leads, and a fresh agent builds it from that alone. */
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, statSync } from "node:fs";
import { extname, join, relative, resolve, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { ID, Refusal, count, isObject, isText, listed, plain, readJson, writeJson, writeText } from "./common.mjs";
import { quotes, reasonsOf, saidIn, withSource } from "./direction.mjs";
import { readPicture } from "./pictures.mjs";
import { ServerBlocked, ensureServer } from "./server.mjs";
import { shot } from "./shot.mjs";
import { change, digest, lastAnswered, lines, needStates, oneLine, ownersNow, partVotes, prototypesAnswered, readState, saveSession, workingSession } from "./state.mjs";
import { partId, prototypeId } from "./steps.mjs";

/** How loud a decision is on one screen. Exactly one leads, because an even blend turns bland. */
const WEIGHTS = {
  lead: "This leads. It decides the character of the whole screen, and you see it first",
  strong: "Clearly there, and always second to the one that leads",
  quiet: "Held back. You find it when you look, and it never competes. If the note below asks for something big or bright, keep its character and give up its size",
};
const SIZES = ["computer", "phone"];
const MOST_CONTENT = 4000;

const folderOf = (dir, number) => join(dir, "prototypes", String(number));
const pageOf = (dir, number) => join(folderOf(dir, number), "index.html");
const markOf = path => digest(readFileSync(path, "utf8"));

/* The recipes */

/** What the recipes are checked against: the state without a page of prototypes nobody has answered, because that one is being replaced. */
function before(state) {
  const last = state.steps.at(-1);
  if (!last || last.choices.moved) return state;
  if (last.kind !== "prototypes") throw new Refusal(`They haven't answered step ${last.n} (${last.kind}) yet.`, "Run `open` without a file and wait for them.");
  return { ...state, steps: state.steps.slice(0, -1) };
}

const settledNeeds = state => needStates(state).filter(({ state }) => ["owned", "said"].includes(state));

function problemsIn(input, state) {
  if (!isObject(input) || !Array.isArray(input.recipes)) return ['The file needs "size", "content" and "recipes". See prototypes.md.'];
  const { recipes } = input, problems = [];
  const earlier = prototypesAnswered(state.steps), first = !earlier.length;
  if (!SIZES.includes(input.size)) problems.push(`size must be ${SIZES.join(" or ")}: where most people will see it.`);
  if (!isText(input.content)) problems.push("content is missing. Write every word and number the screen holds, because all prototypes show the same.");
  else if (input.content.length > MOST_CONTENT) problems.push(`content has ${input.content.length} characters. Use at most ${MOST_CONTENT}, and only what is on the first screen.`);
  if (input.few !== undefined && !isText(input.few)) problems.push("few must be the reason, as a sentence.");
  const [fewest, most] = first ? [input.few ? 2 : 3, 6] : [1, 4];
  if (recipes.length < fewest || recipes.length > most) problems.push(`recipes has ${recipes.length}, and needs ${fewest} to ${most}.${first && fewest === 3 ? ' If fewer would really look different, say why in "few".' : ""}`);

  const needs = settledNeeds(state).map(({ id }) => id);
  const known = new Set(earlier.flatMap(({ data }) => data.prototypes.flatMap(({ parts }) => parts.map(({ id }) => id))));
  const looks = new Map();
  recipes.forEach((recipe, index) => {
    const at = `recipes[${index}]`;
    if (!isObject(recipe)) return problems.push(`${at} must be an object.`);
    if (!isText(recipe.name) || recipe.name.length > 40) problems.push(`${at}.name must be a short name for the person, at most 40 characters.`);
    if (!isText(recipe.first) || recipe.first.length > 120) problems.push(`${at}.first must say what you see first on this screen, in at most 120 characters.`);
    if (recipe.familiar !== undefined && !isText(recipe.familiar)) problems.push(`${at}.familiar must say which known products it follows, and how they lay out this screen.`);
    const weights = isObject(recipe.weights) ? recipe.weights : {};
    if (needs.length) {
      for (const need of needs) if (!Object.hasOwn(WEIGHTS, weights[need] ?? "")) problems.push(`${at}.weights.${need} must be ${listed(Object.keys(WEIGHTS)).replace(" and ", " or ")}.`);
      for (const need of Object.keys(weights)) if (!needs.includes(need)) problems.push(`${at}.weights.${need} isn't something they have settled (${needs.join(", ")}).`);
      const leads = needs.filter(need => weights[need] === "lead");
      if (leads.length !== 1) problems.push(`${at}.weights has ${leads.length} that lead. Exactly one leads.`);
    }
    if (isText(recipe.first)) {
      const look = JSON.stringify([needs.map(need => weights[need]), plain(recipe.first)]);
      if (looks.has(look)) problems.push(`${at} has the same weights and the same first thing as ${looks.get(look)}, so they would look alike. Change one, or drop it.`);
      looks.set(look, at);
    }
    const parts = Array.isArray(recipe.parts) ? recipe.parts : [];
    if (parts.length < 3 || parts.length > 5) problems.push(`${at}.parts has ${parts.length}, and needs 3 to 5.`);
    const ids = new Set();
    parts.forEach((part, k) => {
      const here = `${at}.parts[${k}]`;
      if (!isObject(part)) return problems.push(`${here} must be an object.`);
      if (typeof part.id !== "string" || !ID.test(part.id) || part.id.length > 30) problems.push(`${here}.id must be 1 to 30 small letters, digits and dashes.`);
      else if (ids.has(part.id)) problems.push(`${here}.id "${part.id}" is used twice in this recipe.`);
      ids.add(part.id);
      if (!isText(part.name) || part.name.length > 40) problems.push(`${here}.name must be something they can point at, in at most 40 characters.`);
      if (!isText(part.does) || part.does.length > 120) problems.push(`${here}.does must say what is there, in one plain line of at most 120 characters.`);
      if (part.from !== undefined && !known.has(part.from)) problems.push(`${here}.from "${part.from}" isn't a part of a screen they saw.`);
    });
  });
  const objects = recipes.filter(isObject);
  if (first && objects.filter(({ familiar }) => familiar).length !== 1) problems.push('Exactly one recipe is "familiar" in the first round: it follows products people already use for this.');
  return [...problems, ...carriedProblems(objects, state)];
}

/** What they liked has to come back, and what they disliked can't. Otherwise a click on a part would mean nothing. */
function carriedProblems(recipes, state) {
  const used = new Set(recipes.flatMap(({ parts }) => (Array.isArray(parts) ? parts : []).map(part => part?.from).filter(Boolean)));
  return [...partVotes(state.steps).values()].flatMap(({ v, ids, latest }) => {
    const isUsed = ids.some(id => used.has(id));
    if (v === 1 && !isUsed) return [`They liked "${latest.name}" (${latest.id}), and no recipe uses it. Give a part "from": "${latest.id}".`];
    if (v === -1 && isUsed) return [`They disliked "${latest.name}" (${latest.id}), so no recipe can use it.`];
    return [];
  });
}

/** `prototype <recipes.json>` writes a brief for each builder. Without a file it takes a picture of each finished one. */
export async function prototype(input, { session: number } = {}) {
  const { dir } = workingSession(number);
  if (input === undefined) return takePictures(dir);
  if (isObject(input) && input.pictures && !input.recipes) return usePictures(dir, input.pictures);
  return change(dir, state => {
    const { session } = state;
    const base = before(state);
    const old = session.batch;
    const given = isObject(input) && !Array.isArray(input) ? { ...input, content: input.content ?? old?.content, size: input.size ?? old?.size } : input;
    const problems = problemsIn(given, base);
    if (problems.length) throw new Refusal(problems);

    const { size, content } = given;
    const after = lastAnswered(base.steps)?.n ?? 0;
    const isSame = old && old.after === after && old.size === size && old.content === content;
    const recipes = given.recipes.map(({ name, first, familiar, weights = {}, parts }) => ({
      name: oneLine(name), first: oneLine(first), ...(familiar && { familiar: oneLine(familiar) }), weights,
      parts: parts.map(({ id, name, does, from }) => ({ id, name: oneLine(name), does: oneLine(does), ...(from && { from }) })),
    }));
    // One that didn't change keeps its number and what was built, so a single broken one can be made again.
    const kept = new Set();
    const items = recipes.map(recipe => {
      const same = isSame && old.items.find(item => !kept.has(item.number) && isDeepStrictEqual(item.recipe, recipe));
      if (same) kept.add(same.number);
      const known = same || { number: (session.prototypes = (session.prototypes ?? 0) + 1), recipe };
      return known;
    });
    session.batch = { after, size, content, items };
    for (const item of items) {
      mkdirSync(folderOf(dir, item.number), { recursive: true });
      writeText(join(folderOf(dir, item.number), "BRIEF.md"), briefFor(base, session.batch, item));
    }
    saveSession(state);
    const open = needStates(base).filter(({ state }) => state === "open");
    return lines(
      `${count(items.length, "prototype")} to build:`,
      items.map(({ number, recipe }) => `  ${number}  ${recipe.name}  ${join(folderOf(dir, number), "BRIEF.md")}${existsSync(pageOf(dir, number)) ? "  (already built)" : ""}`),
      open.length > 0 && `Check: ${listed(open.map(({ id }) => id))} ${open.length === 1 ? "is" : "are"} still open, so each builder makes that up.`,
      `next: Start one fresh copy of yourself for each, all at once, with this and nothing else: "Read <its BRIEF.md> and do what it says." When all are built, run \`prototype\` without a file.`,
    );
  });
}

/** Everything one builder gets to know. It never hears of the others, because then it would build a variation of them. */
function briefFor(state, { size, content }, { number, recipe }) {
  const { dir, session, pictures } = state;
  const owners = ownersNow(state), names = new Map(session.needs.map(({ id, name }) => [id, name]));
  const said = new Map(needStates(state).filter(({ state }) => state === "said").map(({ id }) => [id, id]));
  const { include, avoid } = reasonsOf(state);
  const order = Object.keys(WEIGHTS);
  const jobs = Object.entries(recipe.weights).toSorted((a, b) => order.indexOf(a[1]) - order.indexOf(b[1])).flatMap(([need, weight]) => {
    const owner = owners[need];
    return [`### ${names.get(need)}: ${weight}`, "", `${WEIGHTS[weight]}.`, "",
      ...(owner ? [`- Take: ${oneLine(owner.take)}`, `- Picture, only for this: ${resolve(dir, pictures[owner.picture].file)}`] : [said.has(need) && "- They said it in their own words. It is under Include."]), ""].filter(line => line !== false);
  });
  const list = (title, items) => (items.length ? [`## ${title}`, "", ...items, ""] : []);
  return `${[
    `# Build one first screen: ${recipe.name}`,
    "",
    "You build one real, working screen from this page alone. Work only in the folder this file is in. Don't open other folders of `.taste`, except for a page this one names. Don't search the web, and start no other agents.",
    "",
    "## What it is",
    "",
    `${session.brief.title}. (${session.brief.subject}, ${session.brief.work})`,
    "",
    ...session.brief.words.trim().split("\n").map(line => `> ${line}`.trimEnd()),
    "",
    ...quotes("They already love", [session.brief.loves]),
    ...saidIn(state),
    "",
    "## The recipe",
    "",
    `**You see this first:** ${recipe.first}.`,
    "",
    "The notes under each part were written for the whole project, and this is one of several ways to weigh them. Where a note and this recipe disagree, the recipe wins.",
    "",
    ...(recipe.familiar ? [`**It feels familiar:** ${recipe.familiar}. Someone who uses those knows how this works without looking for anything.`, ""] : []),
    ...jobs,
    "These have to be there, because the person will be asked about each one:",
    "",
    ...recipe.parts.map(({ name, does, from }) => {
      // They liked it as they saw it, so it isn't drawn again from one line of words.
      const [, number] = /^prototype-(\d+)-/.exec(from ?? "") ?? [], page = number && pageOf(dir, number);
      return `- **${name}.** ${does}${page && existsSync(page) ? `. They liked this on another screen: ${resolve(page)}. Open it and keep this part as it is there, also its code and drawings. Take nothing else from it` : ""}`;
    }),
    "",
    ...list("Include", include.map(withSource)),
    ...list("Avoid", avoid.map(withSource)),
    "## What is on it",
    "",
    "Use exactly this, all of it, and add no words of your own. Only what a press changes, such as a count, may change with it.",
    "",
    content.trim(),
    "",
    "## How to build it",
    "",
    "1. Open each picture above and look at it. Use how it works for its one job, never the picture, its logo or its text.",
    `2. Write \`index.html\` in this folder. It is seen on a ${size === "phone" ? "phone, 390 by 844" : "computer, 1440 by 900"}. Design for that size only, and nothing may be cut off there.`,
    "3. Put its colors, type sizes, spacing and corners in `:root` as CSS variables, at the top of the first `<style>`, and use only those. The chosen screen becomes the design system.",
    "4. Everything goes in this folder and works without a network. The only thing from outside can be a typeface from Google Fonts. Browser storage isn't available here.",
    "5. What looks like you can press it answers when you do. Only on this screen: no other pages, no empty or loading states, no dark version.",
    "6. No placeholder boxes. If it needs a picture you don't have, draw it in SVG or CSS, or let type do the work.",
    "7. Take a screenshot at that size and look at it. Is the first thing you see the one named above? Does the one that leads really lead? Is anything there that this page doesn't ask for? Fix it, then look again. Stop after three rounds.",
    "",
    "Answer with one line: built, or what stopped you.",
  ].join("\n")}\n`;
}

/* The pictures of what was built */

/** A page that asks for things from elsewhere would show gaps in the frame, where the network is closed. */
const OUTSIDE = /(?:src\s*=\s*["']?|url\(\s*["']?|@import\s+["']|<link[^>]+href\s*=\s*["']?|from\s+["'])((?:https?:)?\/\/(?!fonts\.(?:googleapis|gstatic)\.com)[^"')\s>]+)/gi;

const batchOf = ({ session }) => {
  if (!session.batch) throw new Refusal("There are no recipes yet, or they changed an earlier answer since.", "Run `prototype` with the recipes first. See prototypes.md.");
  return session.batch;
};
function builtProblems(dir, { items }) {
  return items.flatMap(({ number }) => {
    const path = pageOf(dir, number);
    if (!existsSync(path)) return [`Prototype ${number} isn't built yet. There is no ${path}.`];
    const outside = [...new Set([...readFileSync(path, "utf8").matchAll(OUTSIDE)].map(([, address]) => address))];
    return outside.length ? [`Prototype ${number} asks for ${listed(outside.slice(0, 3))}, and nothing from outside loads. Its files go in its own folder.`] : [];
  });
}

async function takePictures(dir) {
  const state = readState(dir);
  before(state);
  const batch = batchOf(state);
  const problems = builtProblems(dir, batch);
  if (problems.length) throw new Refusal(problems, "Have the same fresh copy finish it. To leave one out, run `prototype` with the other recipes, unchanged.");
  let server;
  try {
    server = await ensureServer(dir);
  } catch (error) {
    if (!(error instanceof ServerBlocked)) throw error;
    throw new Refusal(`The local server can't start here (${error.message}), so the script can't take the pictures.`, 'Take a screenshot of each index.html yourself, then run `prototype` with { "pictures": { "1": "/path/to/1.png" } }.');
  }
  const addresses = new Map(batch.items.map(({ number }) => [number, `${server.url}prototypes/${number}/index.html`]));
  const errors = new Map();
  const { pictures, failed } = await shot([...addresses.values()], { phone: batch.size === "phone", errors });
  if (failed.length) throw new Refusal(failed.map(text => `A picture failed: ${text}`), "Try once more. If it fails again, take the screenshots yourself and pass them as pictures.");
  const files = Object.fromEntries([...addresses].map(([number, address]) => [number, pictures.find(({ source }) => source === address).file]));
  const broken = [...addresses].filter(([, address]) => errors.get(address)?.length).map(([number, address]) => `Check: prototype ${number} has an error: ${errors.get(address)[0]}`);
  return usePictures(dir, files, broken);
}

function usePictures(dir, files, notes = []) {
  if (!isObject(files)) throw new Refusal('pictures must be an object: { "1": "/path/to/1.png" }.');
  return change(dir, state => {
    before(state);
    const batch = batchOf(state);
    const problems = builtProblems(dir, batch);
    if (problems.length) throw new Refusal(problems);
    const shots = batch.items.map(({ number }) => {
      const path = files[number] && resolve(files[number]);
      const picture = path && existsSync(path) && readPicture(readFileSync(path));
      if (!picture) problems.push(`There is no picture of prototype ${number}${path ? ` at ${path}` : ""}.`);
      return { path, picture };
    });
    if (problems.length) throw new Refusal(problems);
    const registry = readJson(join(dir, "pictures.json"), {});
    batch.items.forEach((item, index) => {
      const { path, picture: { ext, w, h } } = shots[index];
      item.mark = markOf(pageOf(dir, item.number));
      // A new name each time, because the browser keeps pictures for a day.
      const file = `img/${prototypeId(item.number)}-${item.mark.slice(0, 6)}.${ext}`;
      writeText(join(dir, file), readFileSync(path));
      registry[prototypeId(item.number)] = { file, w, h, shows: item.recipe.name, title: item.recipe.name, source: "", credit: "" };
    });
    writeJson(join(dir, "pictures.json"), registry);
    saveSession(state);
    return lines(
      "Pictures of what was built:",
      batch.items.map(({ number, recipe }) => `  ${number}  ${recipe.name}  ${join(dir, registry[prototypeId(number)].file)}`),
      notes,
      "next: Open them all and compare. Have one built again if it is broken, leaves out something in its brief, or would be described in the same words as another. Then run `prototype` again. If all are fine, run `open prototypes`.",
    );
  });
}

/* The step */

/** The page of prototypes. Ones they kept in the last round come along, so a new round can never lose them. */
export function prototypeStep(state) {
  const { dir, pictures } = state;
  const batch = batchOf(state);
  const problems = batch.items.flatMap(({ number, mark }) => {
    if (!mark || !existsSync(pageOf(dir, number))) return [`Prototype ${number} has no picture yet.`];
    return markOf(pageOf(dir, number)) === mark ? [] : [`Prototype ${number} changed since its picture was taken.`];
  });
  if (problems.length) throw new Refusal(problems, "Run `prototype` without a file, and look at the pictures.");
  const last = prototypesAnswered(state.steps).at(-1);
  const earlier = last?.choices.moved === "continue" ? last.data.prototypes.filter(({ id }) => last.choices.kept.includes(id)).map(item => ({ ...item, before: true })) : [];
  const names = new Map(state.session.needs.map(({ id, name }) => [id, name]));
  return {
    step: "prototypes", size: batch.size, first: !last,
    prototypes: [
      ...batch.items.map(({ number, recipe, mark }) => ({
        id: prototypeId(number), number, name: recipe.name, first: recipe.first, mark, weights: recipe.weights,
        lead: names.get(Object.keys(recipe.weights).find(need => recipe.weights[need] === "lead")) ?? "",
        parts: recipe.parts.map(part => ({ ...part, id: partId(number, part.id) })),
      })),
      ...earlier.filter(({ id }) => Object.hasOwn(pictures, id)),
    ],
  };
}

/** `lock <number>`: only for when they left the choice to the agent. Their own choice is locked by pressing it. */
export async function lock(number, { session } = {}) {
  const { dir } = workingSession(session);
  return change(dir, state => {
    const last = state.steps.at(-1);
    if (last?.kind !== "prototypes" || last.choices.moved !== "leave") throw new Refusal("They didn't leave this choice to you, so there is nothing to lock.", "When they choose a screen themselves, it is locked already.");
    const chosen = last.data.prototypes.find(item => item.number === number);
    if (!chosen) throw new Refusal(`Give the number of one they saw: ${listed(last.data.prototypes.map(item => String(item.number)))}.`);
    state.session.locked = { step: last.n, id: chosen.id };
    saveSession(state);
    return `Prototype ${number}, "${chosen.name}", is the chosen screen.\nnext: Tell them which one and why in one line, then run \`open finish\`.`;
  });
}

/** Once the session is over, only the chosen screen stays. An old version that lies around gets copied by the next agent that finds it. */
export function clearOthers({ dir, session }, chosen) {
  if (!chosen) return;
  for (let number = 1; number <= (session.prototypes ?? 0); number++) if (number !== chosen.number) rmSync(folderOf(dir, number), { recursive: true, force: true });
}

/* Serving */

const TYPES = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".json": "application/json",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".avif": "image/avif", ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf",
};

/** One file of a prototype, or null. Nothing outside its own folder can be asked for, also not through a link. */
export function prototypeFile(dir, [number, ...path]) {
  if (!/^\d{1,4}$/.test(number ?? "") || !path.length || !path.every(name => /^[\w-][\w .-]*$/.test(name))) return null;
  const type = TYPES[extname(path.at(-1)).toLowerCase()], folder = folderOf(dir, number), file = join(folder, ...path);
  if (!type || !statSync(file, { throwIfNoEntry: false })?.isFile()) return null;
  const inside = relative(realpathSync(folder), realpathSync(file));
  return inside.startsWith(`..${sep}`) || inside === ".." ? null : { file, type };
}
/** An agent wrote these pages. They run in a frame of their own that can't reach the choices, the network or the rest of the page. */
export const PROTOTYPE_POLICY = [
  "default-src 'self' 'unsafe-inline' data: blob:", "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com", "font-src 'self' data: https://fonts.gstatic.com",
  "connect-src 'none'", "form-action 'none'", "base-uri 'none'", "frame-ancestors 'self'", "sandbox allow-scripts allow-forms",
].join("; ");
