/* One session: a brief, its steps, and what the person chose. */
import { randomInt } from "node:crypto";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { basename, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { ID, Refusal, WORKS, count, ensureProject, findProject, isObject, isText, listed, readInput, readJson, sessionsIn, setPrivate, takeRandom, tasteHome, today, withLock, writeJson, writeText } from "./common.mjs";
import { directionPath, resultOf, writeDirection } from "./direction.mjs";
import { CHECK_EVERY } from "./learn.mjs";
import { answerTaste, tasteStep, whatIsKnown } from "./memory.mjs";
import { fetchPictures, readPicture } from "./pictures.mjs";
import { clearOthers, prototypeStep } from "./prototypes.mjs";
import { ServerBlocked, ensureServer, openBrowser, ping, renderPage } from "./server.mjs";
import {
  addNeed, allSessions, aspectsGiven, bootData, change, chosenScreen, endSession, gapAnswers, isNews, isOutdated, keptBefore, keptSets, keyOf, lines, markOf, needStates, newSession, oneLine, outdateAfter,
  readChoices, readState, recordOf, roundFor, roundNow, saveChoices, saveFromChat, saveSession, shownSession, startingChoices, storedChoices, turnedDown, undoneByPage, votesIn, whysIn, withChat, workingSession,
} from "./state.mjs";
import { MAX_TEXT, NO_SCREEN, againIn, answerIn, byId, checkStep, checkTip, cleanChoices, describeChoices, flat, leftIn, partsIn, picturesIn, saidOf, shotId } from "./steps.mjs";

export { enough } from "./enough.mjs";
export { lock, prototype } from "./prototypes.mjs";

const FAR = fileURLToPath(new URL("../far.txt", import.meta.url));
const BUILT = ["finish", "taste", "prototypes"];
const VIEWS = ["taste", "compare"];

const sleep = ms => new Promise(done => setTimeout(done, ms));
const shuffled = list => {
  const rest = [...list];
  return list.map(() => takeRandom(rest));
};

/* start */

function briefProblems(brief) {
  if (!isObject(brief)) return ["The brief must be an object with words, title, work, subject and needs."];
  const problems = [];
  for (const name of ["words", "title", "subject"]) if (!isText(brief[name])) problems.push(`${name} is missing.`);
  if (isText(brief.title) && brief.title.trim().length > 60) problems.push(`title has ${brief.title.trim().length} characters. Use at most 60.`);
  if (isText(brief.title) && /\.\s*$/.test(brief.title)) problems.push("title ends with a period. Leave it out.");
  if (!WORKS.includes(brief.work)) problems.push(`work must be one of: ${WORKS.join(", ")}.`);
  if (brief.loves !== undefined && !isText(brief.loves)) problems.push("loves must be text. Leave it out if they named nothing.");
  if (brief.private !== undefined && typeof brief.private !== "boolean") problems.push("private must be true or false.");
  if (!Array.isArray(brief.needs)) return [...problems, "needs is missing. List 4 to 8 things the first prototype has to decide."];
  if (brief.needs.length < 4 || brief.needs.length > 8) problems.push(`needs has ${brief.needs.length}. List 4 to 8 things the first prototype has to decide.`);
  const ids = new Set();
  brief.needs.forEach((need, index) => {
    const at = `needs[${index}]`;
    if (!isObject(need)) return problems.push(`${at} must be an object with id, name and ask.`);
    if (typeof need.id !== "string" || !ID.test(need.id)) problems.push(`${at}.id must be 1 to 61 small letters, digits and dashes, and start with a letter or digit.`);
    else if (ids.has(need.id)) problems.push(`${at}.id "${need.id}" is used twice.`);
    ids.add(need.id);
    for (const name of ["name", "ask"]) if (!isText(need[name])) problems.push(`${at}.${name} is missing.`);
  });
  return problems;
}

export async function start(brief, { fresh = false } = {}) {
  const problems = briefProblems(brief);
  if (problems.length) throw new Refusal(problems);
  const project = ensureProject();
  const unfinished = sessionsIn(project).filter(session => !session.ended);
  const busy = unfinished.find(session => !session.view);
  const problem = brief.private ? setPrivate(project, true) : null;
  if (busy && !fresh) {
    throw new Refusal(`Session ${busy.n} is still open: "${busy.brief.title}".${brief.private ? " The project is private now." : ""}${problem ? ` ${problem}` : ""}`, `What was shown and chosen so far is in ${busy.dir}: session.json, steps/ and pictures.json. Read them first. Skip steps marked stale, because they took those answers back, and any step whose \`moved\` is null, because they haven't answered it yet. If this is the same brief, carry on with \`open\` and no file. If it is a different one, run \`start\` again with --new, which ends the old one.`);
  }
  for (const { dir } of unfinished) await endSession(dir);
  const tmp = join(project.dir, "tmp");
  mkdirSync(tmp, { recursive: true });

  const { words, title, work, subject, loves } = brief;
  const dir = newSession(project, {
    brief: { words, title: title.trim(), work, subject, ...(loves && { loves }) },
    needs: brief.needs.map(({ id, name, ask }) => ({ id, name, ask })),
  });
  return lines(
    `Started ${basename(dir)} in ${project.root}, project ${project.id}.`,
    busy && `Session ${busy.n} was ended.`,
    (brief.private || project.private) && "This project is private, so nothing from it will be saved outside it.",
    problem,
    `Screenshots can go in ${tmp}.`,
    "next: Search widely, then run `fetch` with what you found.",
  );
}

/* fetch, say and draw */

export async function fetch(input, { session: number } = {}) {
  const { dir } = workingSession(number);
  const { steps } = readState(dir);
  // Whatever is fetched after a page was shown is for the next one.
  const round = steps.length ? roundNow(steps) + 1 : 1;
  const { saved, skipped, failed, warnings } = await fetchPictures(input, { dir, round, cwd: process.cwd() });
  const text = lines(
    saved.length > 0 && `Saved ${count(saved.length, "picture")}:`,
    saved.map(({ id, path, w, h }) => `  ${id}  ${path}  ${w} x ${h}`),
    skipped.length > 0 && `Already here: ${skipped.join(", ")}`,
    failed.length > 0 && `${count(failed.length, "picture")} didn't come through:`,
    failed.map(({ id, why }) => `  ${id}: ${why}`),
    warnings.map(warning => `Check: ${warning}`),
    saved.length > 0 && "next: Open every file and look at it before you write anything about it.",
  );
  return { text, exit: failed.length && !saved.length && !skipped.length ? 1 : 0 };
}

/** How many lines about the work the page can look back on. */
const MOST_SAID = 6;

export async function say(text, { session: number } = {}) {
  if (!isText(text)) throw new Refusal('Give the line to show, in quotes: say "Looking at 26 new pictures of tide tables".');
  const line = oneLine(text);
  if (line.length > 120) throw new Refusal(`That line has ${line.length} characters. Use at most 120, and best under ten words.`);
  const { dir } = workingSession(number);
  await change(dir, state => {
    state.session.say = line;
    state.session.said = [...(state.session.said ?? []), { text: line, at: Date.now() }].slice(-MOST_SAID);
    saveSession(state);
  });
  return `The page now says "${line}" until the next step is ready.`;
}

/** Random pairs for the long shot. Now and then one of the two comes from the shelf, with its picture. */
export async function draw(pairs = 3, { session: number } = {}) {
  if (!Number.isInteger(pairs) || pairs < 1 || pairs > 20) throw new Refusal("draw takes a number of pairs from 1 to 20.");
  const { dir } = workingSession(number);
  const shelf = join(tasteHome(), "shelf");
  const drawn = await change(dir, state => {
    const { session } = state;
    const isNew = name => !session.drawn.includes(name);
    const far = readFileSync(FAR, "utf8").split("\n").map(line => line.trim()).filter(Boolean).filter(isNew);
    const finds = readJson(join(shelf, "index.json"), []).filter(({ id, file }) => isNew(id) && existsSync(join(shelf, file)));
    if (far.length < pairs * 2) throw new Refusal(`Only ${far.length} things are left that weren't drawn in this session. Ask for fewer pairs.`);
    const result = Array.from({ length: pairs }, () => {
      const pair = [{ thing: takeRandom(far) }, { thing: takeRandom(far) }];
      if (finds.length && randomInt(2)) pair[randomInt(2)] = takeRandom(finds);
      return pair;
    });
    session.drawn.push(...result.flat().map(({ id, thing }) => id ?? thing));
    saveSession(state);
    return result;
  });
  await markDrawn(shelf, drawn.flat().map(({ id }) => id).filter(Boolean));
  const asThing = ({ thing, file }) => (file ? { thing: thing || "the thing in this picture", picture: join(shelf, file) } : thing);
  return JSON.stringify({ pairs: drawn.map(pair => pair.map(asThing)) }, null, 2);
}

/** The shelf drops what was drawn or added longest ago. */
async function markDrawn(shelf, ids) {
  if (!ids.length) return;
  const index = join(shelf, "index.json");
  try {
    await withLock(tasteHome(), () => writeJson(index, readJson(index).map(item => (ids.includes(item.id) ? { ...item, used: today() } : item))));
  } catch (error) {
    // A sandbox may only allow reading here. The draw still counts, and the shelf just doesn't learn of it.
    if (!["EACCES", "EPERM", "EROFS"].includes(error.code)) throw error;
  }
}

/* open */

/**
 * Shows a step and waits until the person moves on. Without a step it waits for the one already shown.
 * `print` gets the lines that can't wait for the end, such as the address.
 */
export async function open(what, { wait = 540, check = false, file = false, fresh = false, session: number, print = console.log } = {}) {
  const asked = what === undefined ? null : BUILT.includes(what) ? { step: what } : readInput(what);
  if (check) return checkOnly(asked, number);
  const dir = VIEWS.includes(asked?.step) ? await openView(asked) : (asked ? workingSession(number) : shownSession(number)).dir;
  const told = new Map(readJson(join(dir, "session.json")).steps.map(step => [step.n, step.told]));

  if (asked && !VIEWS.includes(asked.step)) {
    const news = findNews(readState(dir), told);
    const finishesWhys = asked.step === "finish" && news?.kind === "whys";
    if (news && !finishesWhys) return report(dir, news.n, told, { held: "Nothing new was shown." });
    for (const warning of await addStep(dir, asked, fresh)) print(`Check: ${warning}`);
  }

  const last = readState(dir).steps.at(-1);
  if (!last) throw new Refusal("Nothing was shown in this session yet.", "Run `open` with a step file.");
  // The agent lost the answer, for example because its tool cut the command off. Say it again.
  if (last.choices.moved && !isNews(last, last.told)) return report(dir, last.n, told);
  if (file || (!asked && last.mode === "file")) return showFile(dir);
  try {
    return await showAndWait(dir, told, { until: Date.now() + wait * 1000, print });
  } catch (error) {
    if (!(error instanceof ServerBlocked)) throw error;
    return showFile(dir, `The local server can't start here (${error.message}), so this step is a file instead.`);
  }
}

/** The earliest step with an answer that this command hasn't passed on yet. */
const findNews = ({ steps }, told) => steps.find(step => isNews(step, told.get(step.n)));

async function showAndWait(dir, told, { until, print }) {
  let server = null;
  for (let nextLook = 0; ; await sleep(250)) {
    const state = readState(dir);
    const news = findNews(state, told);
    if (news?.kind === "whys") {
      await finishWhys(dir, news.n);
      told.set(news.n, markOf(news.choices));
      continue;
    }
    if (news) return report(dir, news.n, told);
    if (state.session.ended) return `Session ${state.session.n} was ended by another command, so nobody is choosing here anymore.`;
    const { n, kind } = state.steps.at(-1);
    if (Date.now() >= until) {
      return { text: lines(`The person is still choosing on step ${n} (${kind}). Nothing is lost.`, "next: Run `open` again without a file, and with the same options as before."), exit: 3 };
    }
    if (Date.now() >= nextLook) {
      const before = server;
      try {
        server = await keepServer(dir, server, `Step ${n} (${kind})`, print);
      } catch (error) {
        // It worked before, so the computer is only busy. A file now would leave them with a page that nobody reads.
        if (!server || !(error instanceof ServerBlocked)) throw error;
      }
      if (!before && questionsOf(state.steps.at(-1))) print(questionsOf(state.steps.at(-1)));
      nextLook = Date.now() + 2000;
    }
  }
}

/** Brings the server back if it died. A tab that is still open finds it again by itself, unless the port had to change. */
async function keepServer(dir, before, step, print) {
  const server = await ensureServer(dir);
  if (before?.port === server.port) return server;
  print(`${step} is at ${server.url}`);
  print(`${await showInBrowser(server)} Waiting for the person, which can take many minutes.`);
  return server;
}

/** The script writes the last questions, so without this the agent couldn't tell what an answer in the chat is about. */
const questionsOf = ({ kind, data }) => kind === "whys" && `It asks: ${data.questions.map(({ ref, ask }) => `"${ask}" about ${ref}`).join(", ")}. If they answer in the chat, use these ids in \`why\`.`;

async function showInBrowser(server) {
  if (server.tabs) return "The tab they have open shows it now.";
  if (process.env.TASTE_NO_BROWSER === "1") return "No browser was opened, so give them this address.";
  if (server.again && (await tabReturns(server))) return "The tab they have open shows it now.";
  return (await openBrowser(server.url)) ? "It opened in their browser." : "No browser opened, so give them this address.";
}

async function tabReturns({ url }) {
  const [, key] = new URL(url).pathname.split("/");
  for (let tries = 0; tries < 20; tries++) {
    if ((await ping({ port: new URL(url).port, key }))?.tabs) return true;
    await sleep(250);
  }
  return false;
}

/** File mode: the page is a file, and the person pastes their choices in the chat. */
async function showFile(dir, why) {
  const step = await change(dir, state => {
    const last = state.steps.at(-1);
    recordOf(state, last.n).mode = "file";
    saveSession(state);
    return last;
  });
  const path = writePageFile(dir);
  return lines(
    why,
    `Step ${step.n} (${step.kind}) is in ${path}`,
    questionsOf(step),
    step.copied && copiedNote(step.copied),
    "next: Ask them to open that file, or reload it if it is open, choose, press Copy my choices and paste the line here. Send that line, unchanged, to `choices -`.",
  );
}

function writePageFile(dir) {
  const path = join(dir, "page.html");
  writeText(path, renderPage(bootData(dir, undefined, "file"), ""));
  return path;
}

/* Adding a step */

/** The pictures where the page shows the agent's guess of their reason first. Now and then it still asks openly, to check. */
function ledIn(state, data) {
  const { guesses } = whatIsKnown(state.session.brief?.work);
  const led = picturesIn(data).filter(({ guess }) => guesses.trusted.includes(guess?.like) && randomInt(CHECK_EVERY)).map(({ id }) => [id, ["like", "dislike"]]);
  return led.length ? { led: Object.fromEntries(led) } : {};
}

/** What they clearly look for, and what they may look for. */
function looksFor(work) {
  const { leads, leans } = whatIsKnown(work);
  return { leads: leads.map(({ aspect }) => aspect), leans: leans.map(({ aspect }) => aspect) };
}

function append(state, data, extra = {}) {
  const { dir, session, steps } = state;
  const n = session.steps.length + 1;
  const file = `steps/${String(n).padStart(2, "0")}-${data.step}.json`;
  writeJson(join(dir, file), data);
  session.steps.push({ n, kind: data.step, round: roundFor(steps, data.step), file, date: today(), reported: 0, stale: false, mode: "live", ...extra });
  Object.assign(session, { say: "", said: [], since: null });
  saveSession(state);
}

function addStep(dir, asked, fresh) {
  return change(dir, state => {
    const last = state.steps.at(-1);
    const waiting = last && !last.choices.moved ? last : null;
    if (asked.step === "finish") return addFinish(state, waiting, asked.tip);
    const isBuilt = asked.step === "prototypes";
    const data = isBuilt ? prototypeStep(waiting ? { ...state, steps: state.steps.slice(0, -1) } : state) : flat(asked);
    if (waiting && isDeepStrictEqual(waiting.data, data)) return [];
    if (waiting && !fresh && markOf(waiting.choices) !== markOf(cleanChoices(waiting.data, null))) {
      throw new Refusal(`The person has already started choosing on step ${waiting.n} (${waiting.kind}).`, "Run `open` without a file and wait for them. If they told you to replace that step, run this again with --new.");
    }
    const before = waiting ? { ...state, steps: state.steps.slice(0, -1) } : state;
    const warnings = isBuilt ? [] : checkStep(asked, knownTo(before, asked.step));
    if (waiting) recordOf(state, waiting.n).stale = true;
    // What they missed on the result can be something nobody had listed.
    for (const { need, name } of asked.gaps ?? []) if (!state.session.needs.some(({ id }) => id === need)) addNeed(before, need, name, name);
    append(before, data, ledIn(state, data));
    return warnings;
  });
}

function knownTo(state, kind) {
  const { session, steps, pictures } = state;
  const needs = needStates(state);
  return {
    ...turnedDown(steps),
    round: roundFor(steps, kind),
    needs: session.needs.map(({ id }) => id),
    openNeeds: needs.filter(need => need.state === "open").map(({ id }) => id),
    // They may have named several things, and only two fit in one step.
    more: steps.findLast(step => step.kind === "result")?.choices.moved === "more",
    again: [...gapAnswers(steps)].filter(([, { times }]) => times).map(([need]) => need),
    pictures,
    judged: votesIn(steps),
    sets: steps.filter(step => step.kind === "sets").flatMap(({ data }) => data.sets.map(({ id }) => id)),
    rules: readJson(join(tasteHome(), "rules.json"), { rules: [] }).rules.map(({ id }) => id),
    ...looksFor(session.brief?.work),
    cwd: process.cwd(),
  };
}

function checkOnly(asked, number) {
  if (!asked) throw new Refusal("Give the file to check: open sets.json --check.");
  if (asked.step === "finish" && asked.tip !== undefined) {
    checkTip(asked.tip, knownForTip(readState(workingSession(number).dir)));
    return "The tip is fine.\nnext: Run `open` with it, without --check.";
  }
  if (BUILT.includes(asked.step)) return "The script builds that page itself, so there is nothing to check.";
  const known = asked.step === "compare" ? knownToCompare() : knownWhenChecking(asked.step, number);
  const warnings = checkStep(asked, known);
  return lines("The file is fine.", warnings.map(warning => `Check: ${warning}`), "next: Run `open` with it, without --check.");
}

function knownWhenChecking(kind, number) {
  const state = readState(workingSession(number).dir);
  const last = state.steps.at(-1);
  // A step of the same kind that nobody has answered is about to be replaced. Any other kind is what this one builds on.
  const replaces = last?.kind === kind && !last.choices.moved;
  return knownTo(replaces ? { ...state, steps: state.steps.slice(0, -1) } : state, kind);
}

/* The taste page and the comparison. Each gets a folder of its own, so it never gets between the steps of a session. */

async function openView(asked) {
  const { data, files } = asked.step === "taste" ? tasteView() : compareView(asked);
  const project = ensureProject();
  const showing = sessionsIn(project).filter(({ view, ended }) => view && !ended);
  const same = showing.find(({ dir, steps }) => isDeepStrictEqual(readJson(join(dir, steps[0].file)), data));
  if (same) return same.dir;
  for (const { dir } of showing) await endSession(dir);
  const dir = newSession(project, { view: true });
  writeJson(join(dir, "pictures.json"), Object.fromEntries(files.map(file => [file.id, copyPicture(dir, file)])));
  await change(dir, state => append(state, data));
  return dir;
}

function copyPicture(dir, { id, path, shows = "", source = "", credit = "" }) {
  const bytes = readFileSync(path);
  const { ext, w, h } = readPicture(bytes);
  const file = `img/${id}.${ext}`;
  writeText(join(dir, file), bytes);
  return { file, w, h, shows, source, credit, from: path };
}

function tasteView() {
  const { step, pictures } = tasteStep();
  const files = Object.entries(pictures).map(([id, path]) => ({ id, path }));
  const src = id => `img/${id}${extname(pictures[id])}`;
  const rules = step.rules.map(rule => ({ ...rule, because: rule.because.map(reason => (reason.picture ? { ...reason, picture: src(reason.picture) } : reason)) }));
  return { data: { ...step, rules }, files };
}

const knownToCompare = () => ({ pictures: referencesOf(allSessions()), cwd: process.cwd() });

/** Every picture of the project's sessions. When two sessions used the same id, the newer one counts. */
function referencesOf(sessions) {
  const found = {};
  for (const { dir, view } of sessions.toReversed()) {
    if (view) continue;
    const { steps, pictures } = readState(dir);
    const shows = new Map(steps.flatMap(({ data }) => picturesIn(data)).map(picture => [picture.id, picture.shows]));
    for (const [id, { file, source, credit }] of Object.entries(pictures)) found[id] = { id, path: join(dir, file), source, credit, shows: shows.get(id) };
  }
  return found;
}

function compareView(asked) {
  const known = knownToCompare();
  checkStep(asked, known);
  // A view has one step, so its number is always 1.
  const own = [{ id: shotId(1), path: asked.shot }, ...asked.parts.map((part, index) => ({ id: shotId(1, index), path: part.ours })).filter(({ path }) => path)];
  const theirs = [...new Set(asked.parts.map(({ picture }) => picture))].map(id => known.pictures[id]);
  return { data: asked, files: [...theirs, ...own.map(({ id, path }) => ({ id, path: resolve(path) }))] };
}

/* choices, for what comes through the chat instead of the page */

const FORMS = 'Send the line they pasted, or their own words: { "chat": "their exact words", "none": true }, or { "kept": ["a-set"], "liked": ["a-picture"], "why": { "a-picture": "their words about it" }, "chat": "the rest" }.';

export async function choices(input, { session: number } = {}) {
  const pasted = isObject(input) && input.taste === 1;
  if (!pasted && !isText(input?.chat) && !(isObject(input?.why) && Object.keys(input.why).length)) throw new Refusal(FORMS);
  const { dir } = pasted ? pastedSession(input) : shownSession(number);
  const state = readState(dir);
  const told = new Map(state.session.steps.map(step => [step.n, step.told]));
  const { step: n, ...said } = pasted ? {} : input;
  const step = pasted ? pastedStep(state, input) : n === undefined ? state.steps.at(-1) : earlierStep(state, n);
  if (!step) throw new Refusal("Nothing was shown in this session yet.", "Run `open` with a step file.");
  if (!pasted && told.get(step.n) !== undefined && isNews(step, step.told)) return report(dir, step.n, told, { held: "What they said in the chat isn't saved yet. If it is about this step, send it again. If not, save it with `note`." });
  const stored = storedChoices(dir, step);
  const latest = startingChoices(step.data, stored);
  if (pasted && isOutdated(stored, input.choices)) throw new Refusal("These choices are older than the ones already here. Ask them to press Copy my choices again.");
  const given = pasted ? withChat(step.data, stored, input.choices) : fromChat(step, latest, said, state.steps);
  const wanted = markOf(cleanChoices(step.data, given));
  if (wanted !== markOf(step.choices)) {
    if (pasted) saveChoices(dir, step.n, input.choices, { rev: Math.max(input.choices.rev, latest.rev + 1) });
    else saveFromChat(dir, step.n, given);
    if (markOf(readChoices(dir, step)) !== wanted) throw new Refusal("They were choosing on the page at the same moment, so this wasn't saved. Run it again.");
  }
  if (step.kind !== "whys") {
    if (!pasted) return report(dir, step.n, told, { undone: input.none ? "" : untickedByChat(step, latest, given) });
    const ids = undoneByPage(step.data, stored, input.choices);
    return report(dir, step.n, told, { undone: ids.length ? `Their page didn't show what they had said in the chat about ${listed(ids)}, and a click on it changed that. If the chat still holds, send it again.` : "" });
  }

  await finishWhys(dir, step.n);
  if (step.mode !== "file") return report(dir, step.n, told, { next: "The page shows the result now. Run `open` without a file to wait for their answer." });
  const { note } = readState(dir).steps.at(-1);
  return report(dir, step.n, told, { note, next: `DIRECTION.md is written. Ask them to reload ${writePageFile(dir)}, which shows the result, and to paste their answer here.` });
}

function pastedSession({ session }) {
  const project = findProject();
  const [id, key] = String(session).split("/");
  if (project?.id !== id) throw new Refusal(`These choices are from ${session}, and this project is ${project?.id ?? "not set up"}. Run this from the project they were made for.`);
  const found = allSessions().find(session => keyOf(session) === key);
  if (!found) throw new Refusal(`These choices are from ${session}, and that session isn't in ${project.root}. Run this from the copy or git worktree they were made in.`);
  return found;
}

function pastedStep({ steps }, { n, choices }) {
  const step = steps.find(step => step.n === n);
  if (!step) throw new Refusal(`These choices are for step ${n}, which was replaced. Ask them to reload the page and choose there.`);
  if (!isObject(choices) || !Number.isInteger(choices.rev)) throw new Refusal("The pasted line isn't complete. Ask them to press Copy my choices again and paste all of it.");
  if (cleanChoices(step.data, choices).moved === null) throw new Refusal("These choices were copied before they moved on. Ask them to press the button that moves on, then Copy my choices.");
  return step;
}

/** In the chat they can also change their mind about something they answered before. */
function earlierStep({ session, steps }, n) {
  const step = steps.find(step => step.n === n);
  if (!step) throw new Refusal(`There is no step ${n} that still counts. It can be ${steps.map(step => `${step.n} (${step.kind})`).join(", ") || "none yet"}.`);
  if (session.ended && step !== steps.at(-1)) throw new Refusal("This session is finished, so its steps can't change any more.", "Save their words with `note`, and change DIRECTION.md to match. If they want to choose again, start a new session.");
  return step;
}

/** The agent only knows the ticks it was told about, so it can take back others without meaning to. */
function untickedByChat({ told, choices }, latest, given) {
  const gone = name => latest[name].filter(id => !given[name].includes(id) && !(told !== undefined && choices[name].includes(id)));
  const [kept, off] = [gone("kept"), gone("off")];
  const again = name => `If they still mean that, send the same message again with everything they mean in \`${name}\`.`;
  return [
    kept.length && `On the page they had also kept ${listed(kept)}, and this took it back. ${again("kept")}`,
    off.length && `On the page they had also taken off ${listed(off)}, and this put it back. ${again("off")}`,
  ].filter(Boolean).join(" ");
}

/**
 * Turns what they said in the chat into what the page would have sent. What they did or said before stays, but `kept` and
 * `off` replace what they ticked, even with an empty list. `why` holds their words about one picture or set. Those are kept
 * only there, so they go when that choice goes. Without `chat`, it only adds to an answer they gave before.
 */
function fromChat({ n, kind, data }, choices, { chat = "", none = false, more = false, choose = false, kept, liked = [], disliked = [], off, again, leave, tip, why = {}, ...unknown }, steps) {
  const problems = Object.keys(unknown).map(name => `${name} isn't part of this. ${FORMS}`);
  const has = {
    kept: ({ step, sets, readings, parts, prototypes }) => ({ sets, reading: readings, compare: parts, prototypes })[step]?.map(({ id }) => id) ?? [],
    liked: data => [...picturesIn(data), ...partsIn(data)].map(({ id }) => id),
    off: ({ step, readings }) => (step === "reading" ? readings.flatMap(({ lines }) => lines.map(({ id }) => id)) : []),
  };
  has.disliked = has.liked;
  has.again = has.leave = ({ step, gaps }) => (step === "gaps" ? gaps.map(({ need }) => need) : []);
  // When it belongs to another step, they are changing what they answered there.
  const elsewhere = (id, ...names) => {
    const other = steps.findLast(step => step.n !== n && names.some(name => has[name](step.data).includes(id)));
    return other && ` It is in step ${other.n}. If they are changing what they answered there, send this with "step": ${other.n}. If they only add a detail and want to go on, save it with \`note\` instead.`;
  };
  const only = (name, ids = []) => {
    if (!Array.isArray(ids)) return problems.push(`${name} must be a list of ids.`);
    const allowed = has[name](data);
    ids.forEach((id, index) => allowed.includes(id) || problems.push(`${name}[${index}] ${JSON.stringify(id)} isn't in this step.${elsewhere(id, name) ?? ` It has ${allowed.join(", ") || "none"}.`}`));
  };
  const readings = kind === "reading" ? has.kept(data) : [];
  only("kept", kept);
  only("liked", liked);
  only("disliked", disliked);
  only("off", off);
  only("again", again);
  only("leave", leave);
  if (choose && kind !== "prototypes") problems.push("choose only goes with prototypes. On gaps, use `leave` or `none`.");
  if (choose && (none || more)) problems.push("choose leaves the choice to you, so it can't go with none or more.");
  if (more && !["sets", "prototypes"].includes(kind)) problems.push("more only goes with sets and prototypes. If they want new pictures for a question, name its need in `again`.");
  if (more && none) problems.push("none turns every set down, and more keeps some. Send one of them.");
  if (["sets", "prototypes"].includes(kind) && none && kept?.length) problems.push(`none turns every ${kind === "sets" ? "set" : "prototype"} down, so it can't go with kept. If they meant all but these, leave none out.`);
  if (!isObject(why)) problems.push('why must hold their words under the id they are about: { "a-picture": "their words" }.');
  if (!isText(chat) && chat !== "") problems.push("chat must be text.");
  if (kind === "taste") problems.push("Their answers on the taste page belong to single rules. Ask them to answer on the page, or save their words with `note`.");
  if (problems.length) throw new Refusal(problems);

  const said = chat.trim();
  const tooLong = (name, text, more) => text.length > MAX_TEXT && problems.push(`${name} has ${text.length.toLocaleString("en")} characters${more}. Use at most ${MAX_TEXT.toLocaleString("en")}. Send the words that answer this step, and save the rest with \`note\`.`);
  // The same message sent again is still one message.
  const join = (before, text) => (`\n${before}`.endsWith(`\n${text}`) ? before : [before, text].filter(Boolean).join("\n"));

  const v = byId([...Object.entries(choices.v), ...liked.map(id => [id, 1]), ...disliked.map(id => [id, -1])]);
  // A reason they gave for the opposite no longer holds.
  const stillHolds = reasons => byId(Object.entries(reasons).filter(([id]) => v[id] === choices.v[id]));
  const given = { ...choices, v, pick: stillHolds(choices.pick), note: stillHolds(choices.note), setNote: byId(Object.entries(choices.setNote)), why: byId(Object.entries(choices.why)) };
  given.kept = kind === "compare" ? [] : kept ?? (none ? [] : choices.kept);
  if (kind === "compare" && (kept || none)) given.fix = byId((kept ?? []).map(id => [id, true]));
  given.off = off ?? choices.off;
  given.again = (again ?? choices.again).filter(need => !leave?.includes(need));
  given.leave = leave ?? choices.leave;
  if (tip !== undefined && !(typeof tip === "boolean" && data.tip)) problems.push(data.tip ? "tip must be true if they want it, or false if they don't." : "There is no tip on this step, so leave tip out.");
  given.tip = tip === undefined ? choices.tip : tip ? "yes" : "no";
  given.own = byId(Object.entries(choices.own));
  const add = (reasons, id, text) => {
    reasons[id] = join(reasons[id] ?? "", text);
    tooLong(`why.${id}`, reasons[id], "");
  };
  for (const [id, words] of Object.entries(why)) {
    const question = kind === "whys" && data.questions.find(({ ref }) => ref === id);
    const text = isText(words) ? words.trim() : "";
    if (!text) problems.push(`why.${id} must be their exact words.`);
    else if (said.includes(text)) problems.push(`chat repeats what they said about ${id}. Send that part only in why, and leave chat out if nothing else is left.`);
    else if (question) given.why[question.id] = { pick: choices.why[question.id]?.pick ?? [], text: join(choices.why[question.id]?.text ?? "", text) };
    else if (has.again(data).includes(id)) add(given.own, id, text);
    else if (v[id]) add(given.note, id, text);
    else if (kind === "prototypes" && has.kept(data).includes(id)) add(given.setNote, id, text);
    else if (kind === "sets" && !none && given.kept.includes(id)) add(given.setNote, id, text);
    else problems.push(`why.${id} isn't about a picture they like or dislike here, or a set they keep.${elsewhere(id, "kept", "liked") ?? " Name it in liked, disliked or kept too, or save the words with `note`."}`);
  }

  // What they typed on the page when they turned it down moves here, because the field empties when that changes.
  const typed = answerIn(choices.none).words;
  const before = join(choices.chat || choices.said, typed);
  given.chat = join(before, said);
  tooLong("chat", given.chat, before && ", with what they already said on this step");
  // They can turn a step down and take that back, so `save` has to know which messages were against something.
  const canTurnDown = ["sets", "reading"].includes(kind);
  const isAgainst = none ? canTurnDown : ["sets", "gaps"].includes(kind) && (disliked.length > 0 || again?.length > 0) && !kept?.length && !liked.length;
  given.against = join(join(choices.against, canTurnDown ? typed : ""), isAgainst ? said : "");
  given.none = none || more ? said : "";
  if (problems.length) throw new Refusal(problems);

  // A reason is no answer. After "none of these", "that mural is awful" is still none of these.
  const isAnswer = said || none || more || choose || [kept, again, leave].some(list => list !== undefined);
  if (!isAnswer && choices.moved) return { ...given, moved: choices.moved, none: choices.none, chat: choices.chat, against: choices.against };
  const hasLike = Object.values(v).includes(1);
  given.choose = kept && readings.length > 1 ? kept.find(id => readings.includes(id)) : choices.choose;
  switch (kind) {
    case "sets":
      if (!none && !given.kept.length && !hasLike && !choices.brought && !keptBefore(steps, n)) throw new Refusal('Nothing was kept or liked. Add "kept" or "liked" with the ids they meant, or "none": true.');
      return { ...given, kept: none ? [] : given.kept, moved: none ? "none" : more ? "more" : "continue" };
    case "reading":
      if (!isAnswer) throw new Refusal('That says nothing about the reading itself. Add "chat" with their yes, or "none": true if it is wrong.');
      if (!none && !given.choose) throw new Refusal(`There are two readings. Put the one they meant in "kept": ${readings.join(" or ")}.`);
      return { ...given, moved: none ? "no" : "yes" };
    case "prototypes":
      if (none) return { ...given, kept: [], moved: "none" };
      if (choose) return { ...given, moved: "leave" };
      if (!given.kept.length && !hasLike) throw new Refusal('Nothing was chosen. Add "kept" with the prototypes or "liked" with the parts they meant, "choose": true if they leave it to you, or "none": true.');
      return { ...given, moved: given.kept.length === 1 && !more ? "lock" : "continue" };
    case "gaps":
      if (!none && !hasLike && ![given.again, given.leave, Object.keys(given.own)].some(({ length }) => length)) {
        throw new Refusal('Nothing was chosen. Add "liked" with the ids they meant, "again" with the needs they want new pictures for, or "leave" with the needs they hand to you ("none": true for all). What they want in their own words goes in `why`, under the need.');
      }
      return { ...given, moved: none ? "leave" : "continue" };
    case "result":
      return { ...given, moved: none ? "more" : "build" };
    case "compare":
      return { ...given, said: given.chat, moved: "continue" };
    default:
      return { ...given, moved: "continue" };
  }
}

/* Telling the agent what they chose */

/** Marks one step as passed on. Everything after it was made from an older answer, so it no longer counts. */
function settle(state, step) {
  Object.assign(recordOf(state, step.n), { told: markOf(step.choices), reported: step.choices.rev });
  // The work on this answer starts now, so the page counts from here.
  Object.assign(state.session, { say: "", said: [], since: Date.now() });
  // Leaving a need to the agent or asking for new pictures turns down the owner it had, and so does saying what they want instead of liking a picture.
  const hasLiked = need => step.data.gaps.find(gap => gap.need === need).pictures.some(({ id }) => step.choices.v[id] === 1);
  for (const need of [...leftIn(step), ...againIn(step), ...saidOf(step).map(({ need }) => need).filter(need => !hasLiked(need))]) delete state.session.owners[need];
  outdateAfter(state, step.n);
}

/** Prints what they chose. `held` says what this answer kept from happening. */
async function report(dir, n, told, { held = "", undone = "", note, next } = {}) {
  const { step, state } = await change(dir, async state => {
    const step = state.steps.find(step => step.n === n);
    const record = recordOf(state, n);
    // Two commands can wait for the same answer. Only the first one acts on it.
    if (isNews(step, record.told)) {
      if (step.kind === "taste") record.changes = await answerTaste(step.choices.answers);
      settle(state, step);
      if (state.session.view || step.choices.moved === "build") {
        state.session.ended = today();
        clearOthers(state, chosenScreen(state));
      }
      // They took back "build", so there is more to come and to save.
      else if (step.kind === "result") Object.assign(state.session, { ended: null, saved: false, saved_before: Boolean(state.session.saved || state.session.saved_before) });
      saveSession(state);
      // DIRECTION.md was written before they answered the tip that came with it.
      if (step.data.tip) record.note = [record.note, writeDirection(state)].filter(Boolean).join(" ");
      if (step.data.tip) saveSession(state);
    }
    return { step: { ...step, note: record.note || step.note, changes: record.changes }, state };
  });

  const before = told.get(n);
  const changed = before !== undefined && before !== markOf(step.choices);
  const { kind, round, choices } = step;
  return JSON.stringify({
    step: n,
    kind,
    // Prototypes have rounds of their own, after the rounds of pictures.
    round: kind === "prototypes" ? state.steps.filter(other => other.kind === kind && other.n <= n).length : round,
    moved: choices.moved,
    ...(changed && { changed: true }),
    ...describeChoices(step),
    // The questions and the result come from one `open finish`, so their answers are printed together.
    ...(kind === "result" && { reasons: [...whysIn(state.asked, state.steps).values()].map(({ about, ref, kind, picked, words }) => ({ about, ref, kind, picked, words })), direction: directionPath(dir) }),
    ...(kind === "taste" && { answers: step.changes }),
    ...((note ?? step.note) && { note: note ?? step.note }),
    next: next ?? [undone, reasonToRedo(step, { held, changed }), nextAfter(step, state.steps)].filter(Boolean).join(" "),
  }, null, 2);
}

function reasonToRedo({ n, kind }, { held, changed }) {
  if (changed && kind === "compare") return "They changed or added to their answer, so go by this one.";
  if (changed) return `${held} They went back and changed step ${n}. Drop what you prepared after it and redo it from these choices. What they said there in their own words still counts.`.trim();
  return held && `${held} They had already answered step ${n}, so start from these choices.`;
}

const LEAVE_OUT = "If they didn't say what was wrong, work it out: look at what they were shown, name what those pictures share, and leave that out. Say it in `avoided`, so they can correct you.";

function nextAfter(step, steps) {
  const { kind, data, choices } = step;
  const { moved } = choices;
  if (kind === "sets" && moved === "more") {
    return "They keep that and want to see more beside it. Make new sets where their answer points, with none of the pictures they saw. What they kept still counts, so the reading comes after that, from all of it.";
  }
  if (kind === "sets" && moved === "none") {
    const { nones, weak } = turnedDown(steps);
    if (weak) return "The ideas are right. Show the same sets with all new pictures.";
    if (choices.brought) return "They brought something of their own. Go straight to a reading built on it, as in explore.md, step 6.";
    if (nones > 1) return `That is ${nones} times in a row. Ask for one thing they love, from any field. If they have none, start again with away.md, and put both rounds in the case. ${LEAVE_OUT}`;
    return `Start again with away.md: a fresh copy of you looks for the new sets. ${LEAVE_OUT}`;
  }
  if (kind === "sets") {
    if (choices.brought) return "They brought something of their own. Go straight to a reading built on it, as in explore.md, step 6.";
    if (choices.kept.length || keptBefore(steps, step.n)) return "Write the reading, as in explore.md, step 7.";
    return "They kept no set but liked some pictures. Make new sets around those pictures, and name what they share first.";
  }
  if (kind === "prototypes") {
    const { picked, words } = answerIn(choices.none, NO_SCREEN);
    if (moved === "lock") return "That screen is chosen. What they said about it is under Include. Run `open finish`.";
    if (moved === "leave") return "They leave it to you. Go by what they kept and liked, on this page and before. Run `lock <number>` with your choice, tell them in one line which one and why, then run `open finish`.";
    if (moved === "continue") return "Write 1 to 4 new recipes from what they chose, as in prototypes.md, step 5. Every part they liked is in at least one, and no part they disliked is in any. What they kept comes along by itself, so don't build it again.";
    const nones = steps.length - 1 - steps.findLastIndex(({ kind, choices }) => !(kind === "prototypes" && choices.moved === "none"));
    if (nones > 1) return `That is ${nones} times in a row, so more screens from the same references won't help. Start again with away.md, and put the screens in the case.`;
    if (picked === "How it looks") return "The references are off. Show new ones as sets or gaps for what they turned down, then new prototypes.";
    if (picked === "What is on it") return `Change \`content\`${words ? " as they said" : ", and ask them one question first: what should be on it, and what shouldn't"}. Then write new recipes with the same references.`;
    if (picked === "Both") return "Settle what is on it first, with one question if they didn't say. Then show new references, and new prototypes after that.";
    return "Work out what is wrong: look at all of them again and name what they share. If it is how they look, show new references as sets or gaps. If it is what is on them, change `content`. Tell them in one line what you think it was.";
  }
  if (kind === "compare") {
    if (choices.said) return "Save what they said with `note` first, then do what it asks. Of your own fixes, make only the ones they ticked.";
    return data.parts.some(({ id }) => choices.fix[id]) ? "Make the fixes they ticked, and only those." : "They ticked nothing, so change nothing.";
  }
  if (kind === "gaps") {
    return [
      leftIn(step).length && "What they left is yours to decide and needs no owner.",
      saidOf(step).length && "What they said they want settles that need by itself. It needs no owner, unless a picture they liked shows the same.",
      Object.values(choices.v).includes(1) ? `Update the ${leftIn(step).length ? "others" : "owners"} with what they liked and run \`enough\`.` : "Run `enough`.",
      againIn(step).length && `They want new pictures for ${againIn(step).join(" and ")}, and \`enough\` says what to leave out.`,
    ].filter(Boolean).join(" ");
  }
  if (moved === "done" && choices.said) return "Save what they said with `note` and follow curate.md. Then tell them in one line what changed.";
  return {
    yes: "Give each need one owner, then send the owners to `enough`.",
    no: "If one line is off, write a new reading with new pictures. If the direction is off, make new sets.",
    build: "The session is finished. Follow curate.md, then build from DIRECTION.md.",
    more: "If their answer says what they like or dislike, save it with `note` first. It also says what to look for, and what to leave out if they want another picture for something that has one. Search for that and nothing else, then `open` a gaps step. If it isn't on the list of needs, give it a new id.",
    done: "Tell them in one line what changed.",
    continue: "Run `open finish`.", // Only the last questions are left here.
  }[moved];
}

/* finish: the last questions and the result */

function knownForTip(state) {
  const { work } = state.session.brief, { leads, leans } = looksFor(work);
  return { pictures: state.pictures, given: aspectsGiven(state), leads: [...leads, ...leans], declined: whatIsKnown(work).declined };
}

function addFinish(state, waiting, tip) {
  const last = state.steps.at(-1);
  if (tip !== undefined) {
    checkTip(tip, knownForTip(state));
    state.session.tip = tip;
    saveSession(state);
  }
  if (last?.kind === "whys" && (waiting || isNews(last, last.told))) return [];
  if (waiting?.kind === "result") {
    if (isDeepStrictEqual(waiting.data, resultOf(state))) return [];
    recordOf(state, waiting.n).stale = true;
    addResult({ ...state, steps: state.steps.slice(0, -1) });
    return [];
  }
  const questions = questionsFor(state);
  if (questions.length) append(state, { step: "whys", questions });
  else addResult(state);
  return [];
}

function addResult(state) {
  // They went back before the agent read the last result, so what that one had to say still has to be said.
  const unread = state.session.steps.filter(step => step.kind === "result" && step.note && step.told === undefined);
  const notes = [...unread.map(({ note }) => note), writeDirection(state)].filter(Boolean);
  for (const step of unread) delete step.note;
  append(state, resultOf(state), notes.length ? { note: notes.join(" ") } : {});
}

/** The result comes straight after the last question, whichever command notices the answer first. */
const finishWhys = (dir, n) =>
  change(dir, state => {
    const step = state.steps.at(-1);
    if (step.n !== n || !isNews(step, step.told)) return;
    settle(state, step);
    addResult(state);
    if (step.mode === "file") {
      state.session.steps.at(-1).mode = "file";
      saveSession(state);
    }
  });

/** At most three questions about choices without a reason, never the same one twice, and none where the guess is good enough by now. */
function questionsFor({ session, steps, asked: every }) {
  const { trusted } = whatIsKnown(session.brief?.work).guesses;
  const votes = votesIn(steps);
  const kept = keptSets(steps); // The same set can be there twice, once from each round.
  const unexplained = (vote, side) => [...votes.values()].filter(({ v, pick, note, picture }) => v === vote && !pick.length && !note && !trusted.includes(picture.guess?.[side]));
  const about = (kind, ask) => ({ picture }) => ({ about: "picture", ref: picture.id, kind, ask, pictures: [picture.id], reasons: picture[kind] });
  const aboutSet = set => {
    const shown = set.pictures.map(({ id }) => id);
    const fine = shown.filter(id => votes.get(id)?.v !== -1);
    return { about: "set", ref: set.id, kind: "like", ask: "What do you like most here?", pictures: (fine.length ? fine : shown).slice(0, 2), reasons: set.reasons };
  };
  const asked = every.filter(({ stale, choices }) => !stale || choices.moved).flatMap(({ data }) => data.questions);
  return [
    ...unexplained(-1, "dislike").map(about("dislike", "What put you off this one?")),
    ...kept.filter((set, index) => !set.words && !trusted.includes(set.guess) && index === kept.findLastIndex(({ id }) => id === set.id)).map(aboutSet),
    ...unexplained(1, "like").map(about("like", "What do you like about this one?")),
  ]
    .filter(question => !whysIn(every, steps).has(`${question.about}:${question.ref}`))
    .filter(question => !asked.some(old => ["about", "ref", "kind"].every(key => old[key] === question[key])))
    .slice(0, 3)
    .map((question, index) => ({ id: `q${index + 1}`, ...question, reasons: shuffled(question.reasons) }));
}
