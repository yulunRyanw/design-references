import { randomBytes } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { ASPECTS, Refusal, WORKS, appendLines, count, ensureProject, findProject, isObject, isText, projectId, readJson, readLines, sessionsIn, setPrivate, tasteHome, today, withLock, writeJson, writeText } from "./common.mjs";
import { learned, learnedText } from "./learn.mjs";
import { MAX, advice, applyAnswer, applyChanges, emptyState, evidence, indexLog, isAfter, place, ranked, record, strength, tastePage, undoTo, weakness } from "./rules.mjs";
import { isWhys, keyOf, readChoices, stillSaid, whysIn } from "./state.mjs";
import { CLOSER, MORE, NO_SCREEN, WRONG, answerIn, judgeLines, partsIn } from "./steps.mjs";

const VERSIONS = 20;
const SHELF = 200;
const STRONGEST = 3;
/** Many tools cut an answer that is longer than this, and then the agent never sees the rules. */
const READABLE = 30_000;

/* The files in ~/.taste */

function paths() {
  const home = tasteHome();
  const inside = name => join(home, name);
  return { home, log: inside("log.jsonl"), rules: inside("rules.json"), page: inside("TASTE.md"), history: inside("history"), pictures: inside("pictures"), shelf: inside("shelf") };
}

function load() {
  const at = paths();
  // Entries are saved before the rules that cite them, so reading in the other order never finds a rule without its entry.
  const state = readJson(at.rules, emptyState());
  const log = indexLog(readLines(at.log));
  const lost = state.rules.flatMap(rule => [...rule.for, ...rule.against]).filter(id => !log.byId.has(id));
  if (lost.length) throw new Refusal(`${at.rules} rests on ${lost[0]}, which isn't in ${at.log}. Put the log back from a backup.`);
  return { at, state, log };
}

/** Grows with every new entry as well, so an agent can't mark entries as judged that arrived after it looked. */
const readVersion = (state, log) => state.version + log.entries.filter(entry => isAfter(entry.id, state.curated)).length;

async function changeTaste(work) {
  const { home } = paths();
  try {
    return await withLock(home, work);
  } catch (error) {
    if (!["EACCES", "EPERM", "EROFS"].includes(error.code)) throw error;
    throw new Refusal(`This agent isn't allowed to write to ${home} (${error.code}). Ask the person to allow it, or leave it. Choices and notes stay in the project and can be saved later.`);
  }
}

const kept = (at, version, name) => join(at.history, `${String(version).padStart(6, "0")}-${name}`);

/** rules.json goes last. Until it is there nothing has changed, so an apply that was cut off can run again. */
function commit({ at, state: old, log }, changed) {
  const state = { ...changed, version: readVersion(old, log) + 1, previous: old.version };
  if (!existsSync(kept(at, old.version, "rules.json"))) {
    if (existsSync(at.page)) writeText(kept(at, old.version, "TASTE.md"), readFileSync(at.page, "utf8"));
    writeJson(kept(at, old.version, "rules.json"), old);
  }
  writeText(at.page, tastePage(state, log).text);
  writeJson(at.rules, state);
  const versions = readdirSync(at.history).filter(name => name.endsWith("-rules.json")).sort().map(name => name.slice(0, 6));
  for (const version of versions.slice(0, -VERSIONS)) forget(at, version);
  return state;
}
const forget = (at, version) => ["rules.json", "TASTE.md"].forEach(name => rmSync(kept(at, version, name), { force: true }));

function append({ at, log }, items) {
  const last = Number(log.last?.slice(2) ?? 0);
  const entries = items.map((item, index) => ({ id: `e_${String(last + index + 1).padStart(4, "0")}`, ...item }));
  appendLines(at.log, entries);
  return entries;
}

/* note */

const NOTE_FIELDS = ["words", "kind", "reach", "result", "work", "subject", "build", "about", "reading", "corrects", "date", "who", "picture", "set", "private"];
const isDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().startsWith(value);

/** Keeps reactions in the project, because some agents may not write anywhere else. The next save moves them. */
export async function note(input) {
  if (isDeepStrictEqual(input, { private: true })) {
    const project = ensureProject();
    return [setPrivate(project, true), `This project is private now, so nothing from it will be saved outside it.${alreadyOut(project)}`].filter(Boolean).join("\n");
  }
  const notes = Array.isArray(input) ? input : [input];
  if (!notes.length) throw new Refusal("The list is empty. Give one note, or an array of notes.");
  const brief = latestBrief(findProject());
  const known = new Set(readLines(paths().log).map(entry => entry.id));
  const problems = notes.flatMap((item, index) => noteProblems(item, brief, known).map(problem => (Array.isArray(input) ? `[${index}].${problem}` : problem)));
  if (problems.length) throw new Refusal(problems);

  const project = ensureProject();
  const warning = notes.some(item => item.private) ? setPrivate(project, true) : null;
  await withLock(project.dir, () => appendLines(join(project.dir, "notes.jsonl"), notes.map(item => noteEntry(item, project, brief))));
  const matters = notes.some(item => item.corrects || item.kind === "standing" || (item.kind === "finished" && item.about !== "execution"));
  return `${warning ? `${warning}\n` : ""}Kept ${count(notes.length, "note")} in this project.\nnext: ${matters ? "Follow curate.md now, starting with `save`." : "Carry on. The next `save` takes it."}`;
}

const latestBrief = project => (project && sessionsIn(project).find(({ brief }) => brief)?.brief) ?? {};

function noteProblems(item, brief, known) {
  if (!isObject(item)) return ["must be an object with words, kind and result."];
  const problems = Object.keys(item).filter(key => !NOTE_FIELDS.includes(key)).map(key => `${key}: isn't part of a note. It takes ${NOTE_FIELDS.join(", ")}.`);
  const need = (key, options) => {
    if (!options.includes(item[key])) problems.push(`${key}: must be one of ${options.join(", ")}.`);
  };
  need("kind", ["standing", "finished", "reason"]);
  need("result", ["like", "dislike"]);
  if (item.kind === "standing") need("reach", ["everywhere", "work", "project"]);
  if (item.about !== undefined) need("about", ["taste", "execution"]);
  if (item.work !== undefined || !brief.work) need("work", WORKS);
  if (item.private !== undefined) need("private", [true, false]);
  if (item.kind === "finished" && !isText(item.build)) problems.push("build: is missing. Name the version they reacted to, so two builds can be told apart.");
  if (!isText(item.words) && !isText(item.reading)) problems.push("words: is missing. Give what they typed, exactly. If you only have your own interpretation, put it in reading.");
  for (const key of ["words", "reading", "subject", "build", "who", "picture", "set"]) {
    if (item[key] !== undefined && !isText(item[key])) problems.push(`${key}: must be text. Leave it out if there is none.`);
  }
  if (item.date !== undefined && !isDate(item.date)) problems.push("date: must be a real day, written like 2026-12-03.");
  else if (item.date > today()) problems.push(`date: ${item.date} hasn't happened yet.`);
  if (item.corrects !== undefined && !known.has(item.corrects)) problems.push(`corrects: ${item.corrects} isn't in the log. Look its id up in ${paths().log}. If it was never saved, run \`save\` first.`);
  return problems;
}

const noteEntry = ({ words, private: _, ...item }, project, brief) => ({
  key: `${project.id}/note/${randomBytes(6).toString("hex")}`,
  date: today(), project: project.id, session: null, round: null, work: brief.work, subject: brief.subject ?? null, who: "me", type: "note", about: "taste",
  ...item,
  ...(words && { reason: { text: words, how: "own-words" } }),
});

/* save */

/**
 * Everything is written so it can be cut off anywhere and run again: pictures are copied over themselves, entries are
 * known by their key, and a session is only marked, and the notes only removed, once the entries are in the log.
 */
export async function save({ project = findProject() } = {}) {
  if (!project) throw new Refusal("There is no project here to save. Run this from inside the project you are designing.");
  if (project.private) return staysHere(project);
  return withLock(project.dir, () => changeTaste(() => {
    const store = load();
    const all = sessionsIn(project).filter(({ view }) => !view).reverse();
    const sessions = all.filter(({ ended, saved }) => ended && !saved).map(session => readSession(project, session));
    const notes = readLines(join(project.dir, "notes.jsonl"));

    for (const { pictures } of sessions) for (const [name, source] of pictures) copyInto(store.at.pictures, name, source);
    addToShelf(store.at.shelf, sessions.flatMap(session => session.shelf));
    const known = new Set(store.log.entries.map(entry => entry.key));
    const saved = append(store, [...sessions.flatMap(session => sinceLastSave(session, store.log)), ...notes.filter(({ key }) => !known.has(key))]);
    for (const { dir } of sessions) writeJson(join(dir, "session.json"), { ...readJson(join(dir, "session.json")), saved: true });
    rmSync(join(project.dir, "notes.jsonl"), { force: true });

    const mine = new Set([...sessions.flatMap(({ entries }) => entries), ...notes].map(({ key }) => key));
    return report({
      saved, sessions, notes,
      // After a save that was cut off, the log already holds some of this one.
      first: mine.size > 0 && store.log.entries.every(({ key }) => mine.has(key)) && !all.some(session => session.saved_before),
      open: all.filter(({ ended }) => !ended).map(({ n }) => n),
    });
  }));
}

/**
 * What is new since this session was saved. After "something's missing" they can go back and choose differently, so an
 * entry that changed is logged again and corrects the old one, and one they took back is corrected without a new choice.
 */
function sinceLastSave({ entries, prefix }, log) {
  const latest = new Map();
  for (const entry of log.entries) if (entry.key.startsWith(prefix)) latest.set(entry.key.replace(/@\d+$/, ""), entry);
  const again = (key, old) => ({ key: `${key}@${Number(old.key.match(/@(\d+)$/)?.[1] ?? 1) + 1}`, corrects: old.id });
  const changed = entries.flatMap(entry => {
    const old = latest.get(entry.key);
    if (!old) return [entry];
    return isDeepStrictEqual(whatTheyMeant(old), whatTheyMeant(entry)) ? [] : [{ ...entry, ...again(entry.key, old), date: today() }];
  });
  const now = new Set(entries.map(({ key }) => key));
  const gone = [...latest].filter(([key, old]) => !now.has(key) && old.reading !== TAKEN_BACK).map(([key, old]) => {
    const { project, session, round, work, subject } = old;
    return { ...again(key, old), date: today(), project, session, round, work, subject, who: "me", type: "note", kind: "reason", reading: TAKEN_BACK };
  });
  return [...changed, ...gone];
}
/** The reasons are offered in a new order each time, and the picked ones are listed in that order. */
const whatTheyMeant = ({ result, reason }) => [result, reason?.how, reason?.how === "own-words" && reason.text, (reason?.picked ?? (reason?.how === "own-words" ? [] : reason?.text.split("; ")) ?? []).toSorted()];
const TAKEN_BACK = "They went back and took this choice away";

function alreadyOut({ id }) {
  const { log } = paths();
  const before = readLines(log).filter(entry => entry.project === id).length;
  return before ? `\n${count(before, "entry", "entries")} from before it was private ${before === 1 ? "is" : "are"} still in ${log}.` : "";
}
const staysHere = project => `This project is private, so nothing was saved. Its choices and notes stay in this project.${alreadyOut(project)}`;

function report({ saved, sessions, notes, first, open }) {
  const missing = sessions.reduce((total, session) => total + session.missing, 0);
  return [
    saved.length
      ? `Saved ${count(saved.length, "entry", "entries")}, ${saved.length > 1 ? `${saved[0].id} to ` : ""}${saved.at(-1).id}, from ${count(sessions.length, "session")} and ${count(notes.length, "note")}.`
      : "There was nothing new to save.",
    ...(first ? ["This was the first save on this machine."] : []),
    ...(missing ? [`${count(missing, "picture")} couldn't be copied, because the file is gone from the session folder. The choices were saved.`] : []),
    ...open.map(n => `Session ${n} is still open, so its choices stay in the project until it ends.`),
    "next: Run `stats` and judge what is new.",
  ].join("\n");
}

function copyInto(folder, name, source) {
  mkdirSync(folder, { recursive: true });
  copyFileSync(source, join(folder, name));
}

/** Holds 200 things. What was added or drawn longest ago leaves first. */
function addToShelf(folder, items) {
  if (!items.length) return;
  const index = join(folder, "index.json");
  const old = readJson(index, []);
  const fresh = items.filter(item => !old.some(other => other.id === item.id));
  for (const { file, from } of fresh) copyInto(folder, file, from);
  const lastTouched = item => item.used ?? item.date;
  const all = [...old, ...fresh.map(({ from: _, ...item }) => item)].sort((a, b) => lastTouched(b).localeCompare(lastTouched(a))).slice(0, SHELF);
  writeJson(index, all);
  const stays = new Set(["index.json", ...all.map(item => item.file)]);
  for (const name of readdirSync(folder)) if (!stays.has(name)) rmSync(join(folder, name), { force: true });
}

/** Turns one session into log entries. A step they never finished says nothing about what they passed over. */
function readSession(project, session) {
  const { dir } = session;
  const sessionId = session.key ?? session.n;
  const mine = `${project.id}-${keyOf(session)}`;
  const registry = readJson(join(dir, "pictures.json"), {});
  const read = meta => ({ meta, kind: meta.kind, content: readJson(join(dir, meta.file)), choices: readChoices(dir, meta) });
  const all = session.steps.map(read);
  const steps = all.filter(({ meta }) => !meta.stale);
  const dropped = all.filter(({ meta }) => meta.stale);
  // Both ids come from files in the project, which may be someone else's, so neither may lead out of the folder.
  const nameOf = id => basename(`${mine}-${id}${extname(registry[id].file)}`);
  const sourceOf = id => join(dir, registry[id].file);
  const asState = ({ content, ...step }) => ({ ...step, data: content });
  const asked = all.filter(isWhys).map(asState);
  const pictures = new Map();
  const missing = new Set();
  const keepFiles = ids => ids.filter(id => {
    const there = existsSync(sourceOf(id));
    if (there) pictures.set(nameOf(id), sourceOf(id));
    else missing.add(id);
    return there;
  }).map(nameOf);

  const entriesOf = (step, whys, keepFiles) => {
    const { meta, content } = step;
    const entry = (type, item, fields) => ({
      key: `${project.id}/${sessionId}/${meta.n}/${type}:${item}`, date: meta.date, project: project.id, session: sessionId, round: meta.round,
      work: session.brief.work, subject: session.brief.subject, who: "me", type, ...fields,
    });
    const read = { sets: setEntries, reading: lineEntries }[content.step];
    return [...(read ? read(step, whys, entry, keepFiles) : []), ...pictureEntries(step, whys, entry, keepFiles), ...saidEntries(step, entry)];
  };
  // What they chose in a dropped step is gone. What they said there in their own words is still what they think.
  const states = { asked, dropped: dropped.map(asState), steps: steps.map(asState) };
  const isStillSaid = holds => ({ type, result, reason, set, picture }) => {
    if (type === "note") return reason.how !== "picked";
    if (reason?.how !== "own-words") return false;
    return type === "set" ? result === "keep" && holds.set(set) : type === "picture" && holds.picture(picture, result === "like" ? 1 : -1);
  };
  const before = dropped.flatMap((step, index) => entriesOf(step, whysIn(asked, [states.dropped[index]]), ids => ids).filter(isStillSaid(stillSaid(states, states.dropped[index]))))
    // The other sets of that round don't count any more, so this one is no test of a rule.
    .map(entry => ({ ...entry, ...(entry.files && { files: keepFiles(entry.files) }), ...(entry.type === "set" && { fits: [], breaks: [] }) }));
  const entries = [...before, ...steps.flatMap(step => entriesOf(step, whysIn(asked, states.steps), keepFiles))];
  const shelf = steps.flatMap(({ meta, content }) => (content.shelf ?? []).filter(id => existsSync(sourceOf(id))).map(id => {
    const { title, source, credit } = registry[id];
    return { id: `${mine}-${id}`, file: nameOf(id), from: sourceOf(id), thing: title, source, credit, date: meta.date };
  }));
  return { dir, entries, prefix: `${project.id}/${sessionId}/`, pictures, shelf, missing: missing.size };
}

/** What each offered reason is about, in the order they were offered. Sessions from before reasons said so have none. */
function withAspects({ reason, ...rest }, texts, aspects) {
  if (!reason || !aspects?.length) return { ...rest, ...(reason && { reason }) };
  return { ...rest, reason: { ...reason, aspects: reason.offered.map(text => aspects[texts.indexOf(text)]) } };
}

/** Their own words win over what they picked. "Not sure" is never among the offered reasons, so it drops out here. */
function reasonFrom(...answers) {
  const given = answers.filter(Boolean);
  const said = given.map(answer => answer.words).filter(Boolean).join(" ");
  const offered = [...new Set(given.flatMap(answer => answer.offered ?? []))];
  const picked = given.flatMap(answer => answer.picked ?? []).filter(reason => offered.includes(reason));
  if (!said && !picked.length) return {};
  return { reason: { text: said || picked.join("; "), how: said ? "own-words" : "picked", ...(said && picked.length && { picked }), offered } };
}

function setEntries({ content, choices }, whys, entry, keepFiles) {
  return content.sets.flatMap(set => {
    const isKept = choices.kept.includes(set.id);
    const seen = choices.seen.includes(set.id) || set.pictures.some(({ id }) => choices.v[id]);
    if (!isKept && !(seen && choices.moved)) return [];
    const about = { set: set.id, name: set.name, about_set: set.about, from: set.from, fits: set.fits ?? [], breaks: set.breaks ?? [], ...(set.new && { new: set.new.about }) };
    if (!isKept) return [entry("set", set.id, { ...about, result: "pass" })];
    const ids = set.pictures.map(({ id }) => id);
    const files = keepFiles(ids.filter(id => choices.v[id] !== -1));
    // When the same set was kept in two rounds, the last question was about one of them.
    const why = whys.get(`set:${set.id}`);
    const reason = reasonFrom({ words: choices.setNote[set.id] }, why?.pictures.every(id => ids.includes(id)) && why);
    return [entry("set", set.id, { ...about, result: "keep", ...withAspects(reason, set.reasons, set.aspects), ...(set.guess && { guess: set.guess }), files })];
  });
}

function pictureEntries({ meta, content, choices }, whys, entry, keepFiles) {
  const groups = [
    ...(content.sets ?? []).map(set => ({ pictures: set.pictures, about: { set: set.id, name: set.name, from: set.from } })),
    ...(content.readings ?? []).flatMap(reading => reading.pictures.map(picture => ({ pictures: [picture], about: { tests: reading.lines.find(line => line.id === picture.tests).text } }))),
    ...(content.gaps ?? []).map(gap => ({ pictures: gap.pictures, about: { need: gap.need } })),
  ];
  return groups.flatMap(({ pictures, about }) => pictures.filter(({ id }) => choices.v[id]).map(({ id, shows, like, dislike, aspects, guess }) => {
    const liked = choices.v[id] === 1;
    const side = liked ? "like" : "dislike";
    // The last questions never show the guess, so an answer there was open.
    const led = meta.led?.[id]?.includes(side) && Boolean(choices.pick[id] || choices.note[id]);
    const why = whys.get(`picture:${id}`);
    const reason = reasonFrom({ words: choices.note[id], picked: choices.pick[id], offered: liked ? like : dislike }, why?.kind === (liked ? "like" : "dislike") && why);
    return entry("picture", id, { ...about, picture: id, shows, result: side, ...withAspects(reason, liked ? like : dislike, aspects?.[side]), ...(guess && { guess: guess[side] }), ...(led && { led }), ...(liked && { files: keepFiles([id]) }) });
  }));
}

/** A line they agreed to while disliking every picture that tests it isn't logged. The dislikes are, each with the line it tested. */
function lineEntries({ content, choices }, _whys, entry) {
  return judgeLines({ data: content, choices }).flatMap(({ id, text, fate }) => {
    if (fate === "removed") return [entry("line", id, { result: "remove", reason: { text, how: "picked" } })];
    return fate === "agreed" ? [entry("line", id, { result: "agree", reason: { text, how: "agreed" } })] : [];
  });
}

/** What they typed that isn't about one set or picture. In the chat they can turn a step down and take that back, so each message keeps its own side. */
function saidEntries({ content, choices }, entry) {
  const say = (item, text, result, how = "own-words", picked = "") => (text || picked
    ? [entry("note", item, { result, kind: "reason", about: "taste", reason: { text: text || picked, how: text ? how : "picked", ...(picked && { ...(text && { picked: [picked] }), offered: WRONG }) } })]
    : []);
  const without = (text, said) => text.split("\n").filter(line => !said.split("\n").includes(line)).join("\n");
  // On an open question their words say what they want, or what was wrong when they ask for new pictures.
  const aboutNeeds = (choices.moved ? content.gaps ?? [] : []).flatMap(({ need, shares }) => {
    const isAgain = choices.again.includes(need);
    const given = reasonFrom({ words: choices.own[need], picked: choices.wrong[need], offered: shares });
    return given.reason ? [entry("note", `need-${need}`, { result: isAgain ? "dislike" : "like", kind: "reason", about: "taste", need, ...given })] : [];
  });
  const more = choices.moved === "more" ? answerIn(choices.none, MORE).words : "";
  const turnedDown = ["none", "no"].includes(choices.moved);
  const isScreens = content.step === "prototypes";
  // Whether the look or the content is off says nothing about what they like.
  const answer = isScreens ? { words: answerIn(choices.none, [...NO_SCREEN, ...CLOSER]).words, picked: "" } : answerIn(turnedDown ? choices.none : "");
  const { picked, words } = isScreens && !turnedDown ? { picked: "", words: "" } : answer;
  const none = without(words, choices.against);
  const votes = Object.values(choices.v);
  const onlyDislikes = !turnedDown && !choices.kept.length && votes.length > 0 && votes.every(vote => vote === -1);
  // In the chat they also say "skip those", "just build it", "you choose" and "yes, that's it". The last one is only agreeing.
  const leftAll = content.step === "gaps" && content.gaps.every(({ need }) => choices.leave?.includes(need));
  const isAboutTaste = !["whys", "result"].includes(content.step) && choices.moved !== "leave" && !leftAll;
  const chat = isAboutTaste ? without(choices.chat, `${choices.against}\n${none}\n${more}`) : "";
  const { tip } = content;
  // Prototypes hold the same content and differ only in their recipe, so a choice between their parts says a lot.
  const aboutParts = partsIn(content).filter(({ id }) => choices.v[id]).map(({ id, name, does }) => {
    const words = choices.note[id], text = `${name}: ${does}`;
    return entry("note", id, { result: choices.v[id] === 1 ? "like" : "dislike", kind: "reason", about: "taste", reason: { text: words || text, how: words ? "own-words" : "picked", ...(words && { picked: [text] }), offered: partsIn(content).map(part => `${part.name}: ${part.does}`) } });
  });
  const aboutScreens = isScreens ? choices.kept.flatMap(id => say(`screen-${id}`, choices.setNote[id], "like")) : [];
  return [
    ...(tip && choices.tip ? [entry("tip", tip.about, { aspect: tip.about, name: tip.name, result: choices.tip === "yes" ? "agree" : "pass" })] : []),
    ...say("none", none, "dislike", "own-words", picked),
    ...say("against", choices.against, "dislike"),
    ...say("brought", choices.brought, "like"),
    ...say("add", choices.add, "like"),
    ...(content.step === "sets" ? say("more", more, "like") : []),
    ...aboutNeeds,
    ...aboutParts,
    ...aboutScreens,
    ...(content.step === "reading" ? say("chat", chat, "agree", "agreed") : say("chat", chat, onlyDislikes ? "dislike" : "like")),
  ];
}

/* stats and show. They only read, so they also work where nothing may be written. */

/**
 * A statement they meant to last waits until a rule or guess rests on it, or until it has taken a rule back. Speaking against
 * a guess isn't enough, because nobody had told them that guess, so it says something of its own. Neither is correcting a
 * statement of theirs, because then this is what they meant. Everything else is new until the next apply.
 */
function waiting(state, log) {
  const tookBack = ({ status, route, for: ids, against }) => (status === "retired" && route ? against.filter(id => !ids.includes(log.byId.get(id).corrects)) : []);
  const cited = new Set([...state.rules.flatMap(rule => [...rule.for, ...tookBack(rule)]), ...state.vetoes.flatMap(veto => veto.for)]);
  return log.entries.filter(entry => {
    if (entry.answer) return false;
    const unread = isAfter(entry.id, state.curated);
    if (entry.kind !== "standing" || weakness(entry, log)) return unread;
    return !cited.has(entry.id) && isAfter(entry.id, state.seen);
  });
}

/** They took a rule back, and now correct what took it back. A rule that replaced it says so itself. */
function bringsBack({ corrects }, { rules }) {
  const rule = corrects && rules.findLast(({ id, status, route, against }) => status === "retired" && route && against.includes(corrects) && !rules.some(({ replaces }) => replaces === id));
  return rule ? { may_bring_back: `${rule.id}, "${rule.text}" It was retired because of ${corrects}, which this corrects. If it still holds, \`add\` it again, with an exception if they name one.` } : {};
}

const inFull = log => entry => {
  const why = weakness(entry, log);
  return { ...entry, strength: strength(entry, log), ...(why && { no_strength: why }) };
};

/** What it takes to weigh an entry behind a rule. A year of them in full is more than an agent can read, and `show` has the rest. */
function sideOf(ids, log) {
  const inShort = entry => {
    const { id, date, project, work, subject, result, strength, no_strength, reason, name, shows } = inFull(log)(entry);
    return { id, date, project, work, subject, result, strength, ...(no_strength && { no_strength }), ...(reason ? { text: reason.text } : { what: name ?? shows }) };
  };
  return ids.length ? { total: ids.length, strongest: ranked(ids, log).slice(0, STRONGEST).map(inShort) } : null;
}

/** Older words are worth less than the time it takes to read them all again. */
const MOST_TO_LABEL = 20;
const withoutGuess = ({ guess, led, reason, ...entry }) => {
  const { aspects, ...rest } = reason ?? {};
  return { ...entry, ...(reason && { reason: rest }) };
};

const whatIsLearned = ({ state, log }, work) => learned(log, state.labels, work);
/** What the choices so far say about them, for this kind of work. */
export const whatIsKnown = work => whatIsLearned(load(), work);

export function stats() {
  const { state, log } = load();
  const open = rule => {
    const { id, status, route, polarity, text, where, doubt_since } = rule;
    const { ready, numbers } = record(rule, log);
    return { id, status, route, polarity, text, where, doubt_since, for: sideOf(rule.for, log), against: sideOf(rule.against, log), test: numbers, ...(status === "guess" && { ready }), ...advice(rule, log, state.rules) };
  };
  const page = tastePage(state, log);
  const guesses = state.rules.filter(rule => rule.status === "guess");
  const fresh = waiting(state, log);
  const isShown = ({ id }) => fresh.some(entry => entry.id === id);
  return {
    read_version: readVersion(state, log),
    new: fresh.map(entry => ({ ...withoutGuess(inFull(log)(entry)), ...bringsBack(entry, state) })),
    rules: state.rules.filter(rule => ["rule", "doubt"].includes(rule.status)).map(open),
    guesses: guesses.map(open),
    // Read these before you label them. What you had guessed isn't shown here, because it would pull the label towards it.
    to_label: whatIsLearned({ state, log }).unread.slice(-MOST_TO_LABEL).map(entry => (isShown(entry) ? entry.id : `${entry.id}: ${entry.words}`)),
    // Only what they called wrong themselves. A change that was undone may come back with new evidence.
    taken_back: state.vetoes.filter(({ by }) => by === "answer").map(({ text, date }) => ({ text, date })),
    log_size: log.entries.length,
    limits: { open_guesses: { now: guesses.length, most: MAX.guesses }, rules_on_page: { now: page.rules, most: MAX.rules }, words_on_page: { now: page.words, most: MAX.words } },
    one_number: oneNumber(state, log),
  };
}

/** One entry, rule or guess on a line, because some tools cut long output and others cut long lines. */
export function statsText() {
  const saysNothing = (name, value) => value === null || (Array.isArray(value) && !value.length) || ["key", "files"].includes(name) || (name === "who" && value === "me");
  const short = data => JSON.stringify(data, (name, value) => (saysNothing(name, value) ? undefined : value));
  const list = items => (items.length ? `[\n${items.map(short).join(",\n")}\n]` : "[]");
  const data = stats();
  const write = () => `{\n${Object.entries(data).map(([name, value]) => `"${name}": ${Array.isArray(value) ? list(value) : short(value)}`).join(",\n")}\n}`;
  // What needs a decision keeps its entries longest. The totals stay, and `show` has the rest.
  const asks = rule => Number(rule.ready || Object.keys(rule).some(key => /^(should_|ask|waiting)/.test(key)));
  for (const rule of [...data.rules, ...data.guesses].sort((a, b) => asks(a) - asks(b))) {
    if (write().length < READABLE) break;
    for (const side of [rule.for, rule.against]) delete side?.strongest;
  }
  return write();
}

function keepRate(sets) {
  const keeps = sets.filter(set => set.result === "keep").length;
  return { shown: sets.length, kept: keeps, rate: sets.length ? Number((keeps / sets.length).toFixed(2)) : null };
}

/** Are the guesses worth anything? A retired "like" still counts, or only the lucky ones would be left to count. */
function oneNumber(state, log) {
  const sets = log.entries.filter(entry => entry.type === "set" && !weakness(entry, log));
  const likes = new Set(state.rules.filter(rule => rule.polarity === "like").map(rule => rule.id));
  const fits = set => set.fits.some(id => likes.has(id));
  const compared = sets.filter(set => set.round === 1 && set.from !== "longshot");
  const fitting = keepRate(compared.filter(fits));
  const others = keepRate(compared.filter(set => !fits(set)));
  const byFrom = group => Object.fromEntries(["search", "away", "longshot", "user"].map(from => [from, keepRate(group.filter(set => set.from === from))]));
  let value = "not enough yet";
  if (fitting.shown >= 10 && others.kept) value = Number(((fitting.kept * others.shown) / (fitting.shown * others.kept)).toFixed(2));
  else if (fitting.shown >= 10) value = "no other set was kept, so there is nothing to compare with";
  return { value, fitting, others, by_from: { first_rounds: byFrom(sets.filter(set => set.round === 1)), later_rounds: byFrom(sets.filter(set => set.round > 1)) } };
}

export function show(id) {
  const store = load();
  if (!id) return showAll(store);
  const rule = store.state.rules.find(one => one.id === id);
  if (!rule) throw new Refusal(`${id} doesn't exist. Run \`show\` without an id to see them all.`);
  return showOne(rule, store);
}

function showAll({ state, log }) {
  const here = projectId();
  const live = state.rules.filter(rule => rule.status !== "retired");
  const isElsewhere = rule => rule.status !== "guess" && rule.where.project && rule.where.project !== here;
  const mine = live.filter(rule => !isElsewhere(rule));
  const line = rule => `${rule.id} (${rule.polarity}, ${place(rule.where)}): ${rule.text}`;
  const section = (title, rules, hint = "") => [title, ...(rules.length ? [hint, ...rules.map(line)].filter(Boolean) : ["None."])].join("\n");
  const { value, fitting } = oneNumber(state, log);
  const { work } = latestBrief(findProject());
  return [
    learnedText(whatIsLearned({ state, log }, work)),
    ...(live.length ? [] : ["Nothing is known about their taste yet, so there is nothing to mark in fits and breaks."]),
    section("Rules", mine.filter(rule => rule.status === "rule" && !rule.where.project)),
    section("Rules for this project only", mine.filter(rule => rule.status === "rule" && rule.where.project)),
    section("Rules in doubt", mine.filter(rule => rule.status === "doubt"), "In the next first round, show one set that follows it and one that breaks it."),
    section("Open guesses", mine.filter(rule => rule.status === "guess"), "Not proven, so don't build from them."),
    ...(live.some(isElsewhere) ? [section("Rules for other projects only", live.filter(isElsewhere))] : []),
    typeof value === "number"
      ? `How well the guesses do: sets that fit a like were kept ${value} times as often as the others. At 1 they are worthless.`
      : `How well the guesses do: ${value} (${fitting.shown} of 10 sets that fit a like).`,
  ].join("\n\n");
}

function describe(entry, at) {
  const did = { keep: "kept", pass: "passed", like: "liked", dislike: "disliked", remove: "took off a line", agree: "agreed with a line" }[entry.result];
  const what = { set: entry.name, picture: entry.shows }[entry.type];
  const why = entry.reason && `${entry.reason.how === "own-words" ? "said" : "picked"} "${entry.reason.text}"`;
  const files = (entry.files ?? []).map(name => `\n    ${join(at.pictures, name)}`).join("");
  return `  ${entry.id}, ${entry.date}, ${entry.project ?? "a private project"}: ${[entry.type === "note" ? null : `they ${did}${what ? ` ${what}` : ""}`, why].filter(Boolean).join(", ")}${files}`;
}

function showOne(rule, { at, log }) {
  const list = (title, ids) => `${title}\n${ids.length ? ids.map(id => describe(log.byId.get(id), at) + (weakness(log.byId.get(id), log) ? " (no longer counts)" : "")).join("\n") : "  Nothing."}`;
  const test = record(rule, log).numbers;
  return [
    `${rule.id}, ${rule.status}, ${rule.polarity}, ${place(rule.where)}${rule.route ? `, by the ${rule.route} route` : ""}\n${rule.text}`,
    list("For it", rule.for),
    list("Against it", rule.against),
    test.rounds
      ? `In ${count(test.rounds, "first round")} they kept ${test.kept} of the ${test.showed_it} sets that ${rule.polarity === "like" ? "follow it" : "go against it"}. By luck it would be about ${test.expected_by_luck}.`
      : `No first round has tested it ${rule.status === "guess" ? "yet" : "since it became a rule"}.`,
    `History\n${rule.history.map(({ date, what }) => `  ${date}: ${what}`).join("\n")}`,
  ].join("\n\n");
}

/* apply and undo */

export async function apply(input) {
  if (!Number.isInteger(input?.read_version) || !Array.isArray(input.changes) || !input.changes.length) {
    throw new Refusal('This needs { "read_version": 14, "changes": [ … ] }. Take read_version from `stats`. If nothing changes, send one { "do": "seen", "why": "…" }.');
  }
  return changeTaste(() => {
    const store = load();
    const now = readVersion(store.state, store.log);
    const { state, lines, problems, hasQuotes } = applyChanges(store.state, store.log, input.changes, today());
    if (input.read_version !== now) problems.unshift(`read_version is ${input.read_version}, and it is ${now} now, because something was saved since you looked. Run \`stats\` and judge again.`);
    if (problems.length) throw new Refusal(problems, "Nothing was saved. Fix every line above, then run `apply` again.");
    commit(store, state);
    const { unread } = whatIsLearned({ state, log: store.log });
    if (unread.length) lines.push(`Still without a label: ${unread.map(({ id }) => id).join(", ")}. Nothing is learned from their own words until you \`label\` them.`);
    const next = hasQuotes
      ? "next: Tell the person in one or two lines, with the quote each new rule came from. Say undo reverses it."
      : "next: Tell the person in one line, or say nothing if they wouldn't notice a difference.";
    return [...lines, counts(state, store.log), next].join("\n");
  });
}

function counts(state, log) {
  const page = tastePage(state, log);
  const having = status => state.rules.filter(rule => rule.status === status).length;
  return `Now: ${count(having("rule"), "rule")} (${page.rules} on the page, of ${MAX.rules}), ${having("doubt")} in doubt, ${having("guess")} of ${MAX.guesses} guesses open, ${page.words} of ${MAX.words} words.`;
}

export async function undo() {
  if (load().state.previous === null) throw new Refusal("There is nothing to undo.");
  return changeTaste(() => {
    const { at, state: now, log } = load();
    const old = kept(at, now.previous, "rules.json");
    if (!existsSync(old)) throw new Refusal(`There is nothing older to go back to. Only the last ${VERSIONS} versions are kept.`);
    const { state, lines } = undoTo(readJson(old), now, today());
    state.version = readVersion(now, log) + 1;
    writeText(at.page, tastePage(state, log).text);
    writeJson(at.rules, state);
    forget(at, now.previous);
    return [...(lines.length ? lines : ["The last change is undone. No rule or guess is different, only the evidence behind them."]), counts(state, log), "next: Say in one line what came back."].join("\n");
  });
}

/* The taste page */

const nameOf = where => {
  const text = where.project ? `only ${where.project.replace(/-[0-9a-f]{4}$/, "")}` : place(where);
  return text[0].toUpperCase() + text.slice(1);
};

/** Each picture is named by its id, and `pictures` says where the file is. */
export function tasteStep() {
  const { at, state, log } = load();
  const pictures = {};
  const because = rule => evidence(rule.for, log).filter(entry => !entry.answer).reverse().flatMap(entry => {
    const files = (entry.files ?? []).filter(name => existsSync(join(at.pictures, name)));
    for (const name of files) pictures[name.slice(0, -extname(name).length)] = join(at.pictures, name);
    return [
      ...(entry.reason ? [{ quote: entry.reason.text, when: entry.date }] : []),
      ...files.map(name => ({ picture: name.slice(0, -extname(name).length), when: entry.date })),
    ];
  }).slice(0, 6);
  const order = ["rule", "doubt", "guess"];
  const rules = state.rules.filter(rule => order.includes(rule.status)).sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status))
    .map(rule => ({ id: rule.id, text: rule.text, polarity: rule.polarity, status: rule.status, where: nameOf(rule.where), because: because(rule) }));
  const { answers, leads, given, guesses } = whatIsLearned({ state, log });
  const looks = (leads.length ? leads : given.slice(0, 3)).map(({ aspect, gave, said }) => ({ text: ASPECTS[aspect], gave, said }));
  const { of, right, luck, trusted } = guesses;
  return { step: { step: "taste", rules, ...(looks.length && { looks: { answers, sure: leads.length > 0, list: looks, guesses: { of, right, luck, trusted: trusted.map(aspect => ASPECTS[aspect]) } } }) }, pictures };
}

const ANSWERS = { true: "Still true", here: "Only for this project", wrong: "Wrong" };

/** Their answer is logged first, in their own voice, and then the rule changes because of it. */
export async function answerTaste(answers) {
  const wrong = Object.entries(answers).filter(([, answer]) => !Object.hasOwn(ANSWERS, answer)).map(([id, answer]) => `${id}: "${answer}" isn't an answer. Use ${Object.keys(ANSWERS).join(", ")}.`);
  if (wrong.length) throw new Refusal(wrong);
  if (!Object.keys(answers).length) return [];
  const project = findProject();
  const here = project && !project.private ? project.id : null;
  return changeTaste(() => {
    const store = load();
    const live = id => store.state.rules.find(rule => rule.id === id && rule.status !== "retired");
    const given = Object.entries(answers).filter(([id]) => live(id));
    const gone = Object.keys(answers).filter(id => !live(id)).map(id => `${id} was already gone, so nothing changed there.`);
    if (!given.length) return gone;

    const known = new Map(store.log.entries.map(entry => [entry.key, entry.id]));
    const items = given.map(([id, answer]) => answerEntry(live(id), answer, { project, here, store }));
    for (const entry of append(store, items.filter(item => !known.has(item.key)))) known.set(entry.key, entry.id);
    const log = indexLog(readLines(store.at.log));
    const state = structuredClone(store.state);
    const lines = given.map(([id, answer], index) => applyAnswer(state, log, { id, answer, entry: known.get(items[index].key), project: here, date: today() }));
    commit({ ...store, log }, state);
    return [...lines, ...gone];
  });
}

function answerEntry(rule, answer, { project, here, store }) {
  const where = answer === "here" ? { project: here } : rule.where;
  const newest = store.log.byId.get(rule.for.at(-1));
  const { work, subject } = where.project === project?.id ? { ...newest, ...latestBrief(project) } : newest;
  const likes = (rule.polarity === "like") === (answer !== "wrong");
  return {
    key: `taste/${store.state.version}/${rule.id}`, date: today(), project: where.project ?? here, session: null, round: null,
    work: where.work && where.work !== "everywhere" ? where.work : work, subject, who: "me", type: "note", result: likes ? "like" : "dislike",
    reason: { text: `${ANSWERS[answer]}: ${rule.text}`, how: "own-words" }, kind: "standing",
    reach: where.work === "everywhere" ? "everywhere" : where.work ? "work" : "project", about: "taste", answer,
  };
}
