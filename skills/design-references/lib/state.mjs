/* Finds a session, reads it, and works out what the choices in it add up to. */
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { Refusal, findProject, plain, readJson, sessionsIn, today, withLock, writeJson } from "./common.mjs";
import { NOT_SURE, WEAK, againIn, answerIn, cleanChoices, judgeLines, joinChat, leftIn, pageStep, partsIn, picturesIn, prototypeId, saidOf } from "./steps.mjs";

const NEW_ROUND = ["sets", "gaps"];

export const oneLine = text => text.replace(/\s+/g, " ").trim();
export const digest = text => createHash("sha256").update(text).digest("hex").slice(0, 16);
/** One text from its lines. Whatever isn't text was a line that doesn't apply. */
export const lines = (...parts) => parts.flat().filter(part => typeof part === "string").join("\n");

/* Finding a session */

export function allSessions() {
  const project = findProject();
  const sessions = project ? sessionsIn(project) : [];
  if (!sessions.length) throw new Refusal("No session was started here yet.", "Run `start` with a brief first, from inside the project.");
  return sessions;
}

function named(sessions, number) {
  const session = sessions.find(({ n }) => n === number);
  if (!session) throw new Refusal(`There is no session ${number} here. There is ${sessions.map(({ n }) => n).reverse().join(", ")}.`);
  return session;
}

/** The session that a command may add to: the newest one that hasn't ended, or the one they named. */
export function workingSession(number) {
  const sessions = allSessions();
  const session = number === undefined ? sessions.find(({ ended, view }) => !ended && !view) : named(sessions, number);
  if (!session) throw new Refusal("No session is open here.", "Run `start` with a brief to begin a new one.");
  if (session.view) throw new Refusal(`Session ${session.n} only shows one page, so nothing can be added to it.`);
  if (session.ended) throw new Refusal(`Session ${session.n} ended on ${session.ended}, so nothing can be added to it.`, "Run `start` with a brief to begin a new one.");
  return session;
}

/** The session on the person's screen, which can also be a comparison or the taste page. */
export function shownSession(number) {
  const sessions = allSessions();
  if (number !== undefined) return named(sessions, number);
  const open = sessions.filter(({ ended }) => !ended);
  if (open.length > 1) throw new Refusal("More than one page is waiting for an answer here.", `Add ${open.map(session => `--session ${session.n} for ${pageOf(session)}`).join(", or ")}.`);
  return open[0] ?? sessions[0];
}

const pageOf = ({ view, steps, brief }) => (view ? { taste: "the taste page", compare: "the comparison" }[steps[0].kind] : `"${brief.title}"`);

export function newSession(project, fields) {
  const taken = readdirSync(project.dir).map(name => Number(name.match(/^session-(\d+)$/)?.[1] ?? 0));
  const n = Math.max(0, ...taken) + 1;
  const dir = join(project.dir, `session-${String(n).padStart(3, "0")}`);
  mkdirSync(join(dir, "steps"), { recursive: true });
  mkdirSync(join(dir, "img"));
  writeJson(join(dir, "session.json"), {
    format: 1, n, key: randomBytes(4).toString("hex"), created: today(), ended: null, saved: false, brief: null, needs: [], owners: {}, plans: [], leftover: [], steps: [], say: "", drawn: [], ...fields,
  });
  return dir;
}

/** They may have changed an answer just before. What came after it is out of date then, and `save` must not take it. */
export const endSession = dir =>
  change(dir, state => {
    outdateAfter(state, state.steps.at(-1)?.n);
    state.session.ended = today();
    saveSession(state);
  });

/** A plan, and a need that was added on the way, belong to the answers they were made from, so they go with them. */
export function outdateAfter({ session }, n) {
  const stands = ({ after }) => !(after >= n);
  for (const step of session.steps) if (step.n > n) step.stale = true;
  if (!session.plans.every(stands)) session.leftover = [];
  session.plans = session.plans.filter(stands);
  session.needs = session.needs.filter(stands);
  if (session.batch && !stands(session.batch)) session.batch = null;
  if (session.locked?.step >= n) session.locked = null;
  for (const need of Object.keys(session.owners)) if (!session.needs.some(({ id }) => id === need)) delete session.owners[need];
}

/* Reading a session. Everything that follows from the files is worked out here and never stored twice. */

const choicesFile = (dir, step) => join(dir, step.file.replace(/\.json$/, ".choices.json"));
export const storedChoices = (dir, step) => readJson(choicesFile(dir, step), null);

/** While they change a step they had finished, what they moved on with still stands. */
const standing = stored => (stored && !stored.moved && stored.settled ? stored.settled : stored);

export const readChoices = (dir, step) => cleanChoices(readJson(join(dir, step.file)), standing(storedChoices(dir, step)));

const isBlank = value => !value || (typeof value === "object" && !Object.keys(value).length);
/**
 * Tells two answers apart. Scrolling, counting clicks and where it was said don't make an answer different.
 * Only what they filled in counts, so a field that a newer version adds doesn't make an old answer look changed.
 */
export const markOf = ({ rev, seen, clicks, chats, ...choices }) => digest(JSON.stringify(Object.entries(choices).filter(([, value]) => !isBlank(value))));
export const isNews = (step, told) => step.choices.moved !== null && markOf(step.choices) !== told;

export function readState(dir) {
  const session = readJson(join(dir, "session.json"));
  const all = session.steps.map(step => ({ ...step, data: readJson(join(dir, step.file)), choices: readChoices(dir, step) }));
  const current = all.filter(step => !step.stale);
  // A changed answer makes every later step out of date at once, before any command has noticed it.
  const changed = current.findIndex(step => isNews(step, step.told));
  const steps = changed < 0 ? current : current.slice(0, changed + 1);
  return { dir, session, steps, dropped: all.filter(step => !steps.includes(step)), asked: all.filter(isWhys), pictures: readJson(join(dir, "pictures.json"), {}) };
}

export const isWhys = ({ kind }) => kind === "whys";
export const change = (dir, work) => withLock(dir, () => work(readState(dir)));

export function saveSession({ dir, session, steps }) {
  const left = leftNeeds(steps);
  session.needs = session.needs.map(({ left: _, ...need }) => (left.has(need.id) ? { ...need, left: true } : need));
  writeJson(join(dir, "session.json"), session);
}

export const recordOf = (state, n) => state.session.steps.find(step => step.n === n);
export const projectOf = dir => ({ ...readJson(join(dirname(dir), "project.json")), root: dirname(dirname(dir)) });
/** Two worktrees share a project id and can both have a session 1. Sessions from before there were keys only have the number. */
export const keyOf = ({ key, n }) => String(key ?? n);
export const nameOf = ({ dir, session }) => `${projectOf(dir).id}/${keyOf(session)}`;

/** Whether an agent has the answer to this step. Without that, nobody is working on the next one. */
const isHeard = step => step.choices.moved !== null && !isNews(step, step.told);

/** What the server needs to notice: the current step, whether it was answered and an agent has that answer, and what the agent says. */
export function glance(dir) {
  const { session, steps } = readState(dir);
  const step = steps.at(-1);
  return { n: step?.n ?? null, answered: step?.choices.moved ? step.choices.rev : null, heard: Boolean(step) && isHeard(step), say: session.say, said: session.said ?? [], since: session.since ?? null, ended: session.ended };
}

/**
 * What a page last held that had heard this many answers from the chat. The page can be behind: it hears nothing at all when
 * it is a plain file, and nothing while they are changing something on it.
 */
const pageBefore = (stored, chats) => stored?.bases?.[chats];

/** What choices from a page come to, with everything they said in the chat that this page hasn't heard. */
export function withChat(step, stored, sent) {
  const given = cleanChoices(step, sent);
  const base = pageBefore(stored, given.chats);
  return base ? joinChat(given, cleanChoices(step, base), cleanChoices(step, stored)) : given;
}

/** Votes from the chat that a page undid without having shown them. */
export function undoneByPage(step, stored, sent) {
  const base = pageBefore(stored, cleanChoices(step, sent).chats);
  if (!base) return [];
  const [before, latest, joined] = [cleanChoices(step, base).v, cleanChoices(step, stored).v, withChat(step, stored, sent).v];
  return Object.keys(latest).filter(id => latest[id] !== before[id] && latest[id] !== joined[id]);
}

/** A page counts its own changes, so what it sends is only out of date next to what it sent before. */
export const isOutdated = (stored, sent) => Boolean(stored) && sent.rev < (pageBefore(stored, sent.chats ?? 0) ?? stored).rev;

/**
 * Stores what the page sent and returns its rev, or null when there is no such step. A higher rev than it sent means that
 * nothing was stored, and the page sends it again with a number above that.
 */
export function saveChoices(dir, n, sent, { rev = sent.rev } = {}) {
  const meta = readJson(join(dir, "session.json")).steps.find(step => step.n === n);
  if (!meta) return null;
  const old = storedChoices(dir, meta);
  if (old && rev < old.rev) return old.rev;
  const step = readJson(join(dir, meta.file));
  const given = withChat(step, old, sent);
  // The chat or another tab can have taken the same number for something else.
  if (old && rev === old.rev) return isDeepStrictEqual({ ...given, clicks: 0 }, { ...cleanChoices(step, old), clicks: 0 }) ? rev : rev + 1;
  const bases = old?.bases ?? [];
  store(dir, meta, { ...given, rev }, pageBefore(old, sent.chats ?? 0) ? bases.with(sent.chats ?? 0, cleanChoices(step, sent)) : bases);
  return rev;
}

/** What a page shows before they touch it: a comparison starts with every fix ticked. */
export function startingChoices(step, stored) {
  const choices = cleanChoices(step, stored);
  return step.step === "compare" && !stored ? { ...choices, fix: Object.fromEntries(step.parts.map(({ id }) => [id, true])) } : choices;
}

/** A page also fills in what they said about the same pictures in other steps. */
function onPage(dir, n, step, stored) {
  const choices = startingChoices(step, stored);
  const others = votesIn(readState(dir).steps.filter(other => other.n !== n));
  for (const { id } of picturesIn(step)) {
    const before = others.get(id);
    if (!before || choices.v[id]) continue;
    choices.v[id] = before.v;
    if (before.pick.length) choices.pick[id] = before.pick;
    if (before.note) choices.note[id] = before.note;
  }
  for (const [id, { v, note }] of votesOnParts(readState(dir).steps, step, n)) {
    if (choices.v[id]) continue;
    choices.v[id] = v;
    if (note) choices.note[id] = note;
  }
  return choices;
}

/** Stores an answer from the chat, and what a page that doesn't know of it still holds. */
export function saveFromChat(dir, n, given) {
  const meta = readJson(join(dir, "session.json")).steps.find(step => step.n === n);
  const old = storedChoices(dir, meta);
  const bases = [...(old?.bases ?? []), onPage(dir, n, readJson(join(dir, meta.file)), old)];
  store(dir, meta, { ...given, rev: (old?.rev ?? 0) + 1, chats: bases.length }, bases);
}

function store(dir, meta, given, bases) {
  const { bases: _, ...before } = (given.moved ? null : standing(storedChoices(dir, meta))) ?? {};
  writeJson(choicesFile(dir, meta), { ...given, ...(before.moved && { settled: before }), ...(bases.length && { bases }) });
}

/* What the choices add up to */

export const reasonsIn = picked => (picked ?? []).filter(reason => reason !== NOT_SURE);

/* Prototypes */

export const prototypesAnswered = steps => steps.filter(({ kind, choices }) => kind === "prototypes" && choices.moved);

/**
 * What they think of each part, by the part it started as. The same idea comes back in later rounds under a new id, with `from`
 * naming the old one, and what they said about it last is what counts.
 */
export function partVotes(steps) {
  const from = new Map(), votes = new Map();
  const root = id => (from.get(id) ? root(from.get(id)) : id);
  for (const { data, choices } of prototypesAnswered(steps)) {
    for (const part of partsIn(data)) {
      // Only an earlier part can be named, so this never runs in a circle.
      if (part.from && part.from !== part.id) from.set(part.id, part.from);
      const key = root(part.id), old = votes.get(key), v = choices.v[part.id];
      const ids = [...new Set([...(old?.ids ?? [key]), part.id])];
      if (v) votes.set(key, { v, note: choices.note[part.id] ?? "", latest: part, ids });
      else if (old) votes.set(key, { ...old, ids });
    }
  }
  return votes;
}

/** Votes on parts of this step that they gave in another one, because a screen they kept is shown again. */
function votesOnParts(steps, step, n) {
  const shown = partsIn(step).map(({ id }) => id);
  const found = new Map();
  for (const other of prototypesAnswered(steps)) {
    if (other.n === n) continue;
    for (const id of shown) if (other.choices.v[id]) found.set(id, { v: other.choices.v[id], pick: [], note: other.choices.note[id] ?? "" });
  }
  return found;
}

/** The screen everything else follows: the one they chose last, or the one the agent chose when they left it to it. */
export function chosenScreen({ session, steps }) {
  const last = prototypesAnswered(steps).at(-1);
  if (!last) return null;
  const { moved, kept, setNote } = last.choices;
  const id = moved === "lock" ? kept[0] : moved === "leave" && session.locked?.step === last.n ? session.locked.id : null;
  const screen = last.data.prototypes.find(item => item.id === id);
  return screen ? { ...screen, size: last.data.size, words: setNote[id] ?? "", by: moved === "lock" ? "them" : "agent" } : null;
}

/** Every picture they judged, with their reasons. */
export function votesIn(steps) {
  const votes = new Map();
  for (const { data, choices } of steps) {
    for (const picture of picturesIn(data)) {
      const { id } = picture;
      if (choices.v[id]) votes.set(id, { v: choices.v[id], pick: choices.pick[id] ?? [], note: choices.note[id] ?? "", picture });
    }
  }
  return votes;
}

export const keptSets = steps => steps.filter(({ kind }) => kind === "sets").flatMap(({ data, choices }) => data.sets.filter(({ id }) => choices.kept.includes(id)).map(set => ({ ...set, words: choices.setNote[set.id] ?? "" })));
export const agreedReadings = steps => steps.filter(({ kind, choices }) => kind === "reading" && choices.moved === "yes").flatMap(({ data, choices }) => data.readings.filter(({ id }) => id === choices.choose));

/**
 * What they answered at the end, by what it is about. `asked` holds every step with last questions, also those from before
 * they went back. An answer holds for as long as the choice it explains, whatever else they changed.
 */
export function whysIn(asked, steps) {
  const votes = votesIn(steps);
  const kept = keptSets(steps);
  const isSame = ({ pictures }) => set => pictures.every(id => set.pictures.some(picture => picture.id === id));
  // The questions are only about choices without a reason, so a reason on the choice itself came later.
  const holds = question => {
    if (question.about === "set") return kept.filter(({ id, words }) => id === question.ref && !words).some(isSame(question));
    const vote = votes.get(question.ref);
    return vote?.v === (question.kind === "like" ? 1 : -1) && !vote.note && !reasonsIn(vote.pick).length;
  };
  const answers = new Map();
  for (const { data, choices } of asked) {
    for (const question of data.questions) {
      const answer = choices.why[question.id];
      const key = `${question.about}:${question.ref}`;
      if (!answer || !holds(question)) continue;
      // Skipping a question doesn't take back what they said before.
      if (answer.text || answer.pick.length || !answers.has(key)) answers.set(key, { ...question, picked: answer.pick, words: answer.text, offered: question.reasons });
    }
  }
  return answers;
}

/**
 * When they change an earlier answer, the steps after it are dropped, and with them what they chose there. What they said there
 * in their own words is still what they think, unless they judged the same thing again since. This tells which words of a dropped
 * step hold.
 */
export function stillSaid({ asked, dropped, steps }, step) {
  const later = [...dropped.slice(dropped.indexOf(step) + 1), ...steps];
  const votes = votesIn(later);
  const whys = whysIn(asked, later);
  return {
    picture(id, v) {
      const now = votes.get(id);
      return !now || (now.v === v && !now.note && !whys.get(`picture:${id}`)?.words);
    },
    // A set can come back with all new pictures, and then it's another one to judge.
    set(id) {
      const shown = step.data.sets.find(set => set.id === id).pictures;
      const isSame = set => set.id === id && set.pictures.some(picture => shown.some(old => old.id === picture.id));
      const now = later.findLast(({ data }) => data.sets?.some(isSame))?.choices;
      return !now || (now.kept.includes(id) && !now.setNote[id] && !whys.get(`set:${id}`)?.words);
    },
  };
}

/**
 * The newest answer about each need they were asked about: whether they left it to the agent, what they said they want, and
 * how many times in a row they asked for new pictures, with what was wrong the last time.
 */
export function gapAnswers(steps) {
  const answers = new Map();
  for (const step of steps) {
    if (step.kind !== "gaps" || !step.choices.moved) continue;
    const [left, again, said] = [leftIn(step), againIn(step), new Map(saidOf(step).map(({ need, words }) => [need, words]))];
    for (const { need, name, pictures } of step.data.gaps) {
      const isAgain = again.includes(need);
      answers.set(need, {
        name, left: left.includes(need), words: said.get(need) ?? "", times: isAgain ? (answers.get(need)?.times ?? 0) + 1 : 0,
        wrong: isAgain ? { picked: step.choices.wrong[need] ?? [], words: step.choices.own[need] ?? "", shown: pictures.map(({ id }) => id) } : null,
      });
    }
  }
  return answers;
}
export const leftNeeds = steps => new Set([...gapAnswers(steps)].filter(([, { left }]) => left).map(([need]) => need));

/** Why a picture can't own a need, or null when it can. */
export function ownerProblem({ steps, pictures }, need, picture) {
  if (!Object.hasOwn(pictures, picture)) return "was never fetched";
  if (gapAnswers(steps).get(need)?.times) return "can't settle it yet. They asked for new pictures there";
  const has = group => group.pictures.some(({ id }) => id === picture);
  const vote = votesIn(steps).get(picture)?.v;
  if (vote === -1) return "was disliked";
  const all = steps.flatMap(judgeLines);
  const lines = all.filter(line => line.settles === need && (line.picture === picture || line.tests.includes(picture)));
  const gone = lines.some(({ fate }) => fate === "agreed") ? null : lines.find(({ fate }) => fate === "removed");
  // They can still pick it for this need later on.
  const isPicked = steps.some(({ kind, data, choices }) => kind === "gaps" && choices.v[picture] === 1 && data.gaps.some(gap => gap.need === need && has(gap)));
  if (gone && !isPicked) return `${gone.picture === picture ? "shows" : "tests"} a line they took off: "${gone.text}"`;
  const chosen = vote === 1 || keptSets(steps).some(has) || agreedReadings(steps).some(has) || all.some(line => line.fate === "agreed" && line.picture === picture);
  return chosen ? null : "wasn't chosen. An owner is a picture they liked, or one from a set they kept or a reading they said yes to";
}

/** The owners that still hold. One stops holding when they change their mind about its picture. */
export const ownersNow = state => Object.fromEntries(Object.entries(state.session.owners).filter(([need, { picture }]) => !ownerProblem(state, need, picture)));

export function needStates(state) {
  const owners = ownersNow(state);
  const answers = gapAnswers(state.steps);
  // Their own words settle a need too, without a picture.
  const stateOf = id => (owners[id] ? "owned" : answers.get(id)?.left ? "left" : answers.get(id)?.words ? "said" : "open");
  return state.session.needs.map(({ id, name, ask }) => ({ id, name, ask, state: stateOf(id) }));
}

/** How many rounds in a row turned every set down, and whether the last answer blamed only the pictures. */
export function turnedDown(steps) {
  const others = steps.findLastIndex(({ kind, choices }) => !(kind === "sets" && choices.moved === "none"));
  const nones = steps.slice(others + 1);
  return { nones: nones.length, weak: nones.length > 0 && plain(answerIn(nones.at(-1).choices.none).picked || nones.at(-1).choices.none) === plain(WEAK) };
}

/** How many sets they kept in the rounds just before step `n`, when they asked for more or for new ones instead of going on. */
export function keptBefore(steps, n) {
  const before = steps.filter(step => step.n < n);
  return keptSets(before.slice(before.findLastIndex(({ kind, choices }) => kind !== "sets" || !["more", "none"].includes(choices.moved)) + 1)).length;
}

export const lastAnswered = steps => steps.findLast(({ choices }) => choices.moved);
export const roundNow = steps => steps.at(-1)?.round ?? 1;
export const roundFor = (steps, kind) => (NEW_ROUND.includes(kind) && steps.some(step => NEW_ROUND.includes(step.kind)) ? roundNow(steps) + 1 : roundNow(steps));

export function addNeed({ session, steps }, id, name, ask) {
  const need = { id, name: oneLine(name), ask: oneLine(ask), added: true, after: lastAnswered(steps)?.n ?? 0 };
  session.needs.push(need);
  return need;
}

/* What the page gets */

const picturesShown = {
  sets: picturesIn,
  gaps: picturesIn,
  reading: data => [...picturesIn(data), ...data.readings.flatMap(({ lines }) => lines.map(({ picture }) => ({ id: picture })))],
  prototypes: data => data.prototypes.map(({ number }) => ({ id: prototypeId(number) })),
  whys: data => data.questions.flatMap(({ pictures }) => pictures.map(id => ({ id }))),
  result: data => [...(data.screen ? [data.screen.id] : []), ...data.references.map(({ picture }) => picture), ...(data.tip ? [data.tip.without, data.tip.with] : [])].map(id => ({ id })),
  compare: (data, n) => {
    const { shot, parts } = pageStep(data, n);
    return [shot, ...parts.flatMap(({ theirs, ours }) => [theirs, ours])].map(id => ({ id }));
  },
  taste: () => [],
};

/** The reason the agent expects, whichever way they vote. The page only gets it once such guesses are good enough to save them time. */
const guessed = (picture, sides) => Object.fromEntries(sides.map(side => [side, picture[side][picture.aspects[side].indexOf(picture.guess[side])]]));

/** What the reasons they gave so far are about. Words of their own aren't in it, because nobody has read them yet. */
export function aspectsGiven({ steps, asked }) {
  const about = (picture, side, picked) => reasonsIn(picked).map(text => picture.aspects?.[side]?.[picture[side].indexOf(text)]);
  const votes = votesIn(steps);
  const kept = new Map(keptSets(steps).map(set => [set.id, set]));
  return [...new Set([
    ...[...votes.values()].flatMap(({ v, pick, picture }) => about(picture, v === 1 ? "like" : "dislike", pick)),
    ...[...whysIn(asked, steps).values()].flatMap(({ about: what, ref, kind, picked }) => {
      if (what === "picture") return about(votes.get(ref).picture, kind, picked);
      const set = kept.get(ref);
      return picked.map(text => set.aspects?.[set.reasons.indexOf(text)]);
    }),
  ])].filter(Boolean);
}

/** Everything the page needs for one step, or null when there is no such step. */
export function bootData(dir, n, mode = "live") {
  const state = readState(dir);
  const { session, steps, pictures } = state;
  const index = n === undefined ? steps.length - 1 : steps.findIndex(step => step.n === n);
  if (index < 0) return null;
  const { data, kind, round, n: number, led = {} } = steps[index];
  const stored = storedChoices(dir, steps[index]);
  const chosen = stored && cleanChoices(data, stored);
  const { nones, weak } = turnedDown(steps.slice(0, index));
  const described = new Map(steps.flatMap(step => picturesIn(step.data)).map(picture => [picture.id, picture]));
  const others = votesIn(steps.filter(step => step.n !== number));
  const ids = [...new Set(picturesShown[kind](data, number).map(({ id }) => id))];
  return {
    mode,
    session: nameOf(state),
    n: number,
    kind,
    round,
    first: round === 1,
    title: session.brief?.title ?? "",
    back: steps[index - 1]?.n ?? null,
    waiting: index === steps.length - 1 && chosen?.moved != null,
    heard: isHeard(steps[index]),
    say: session.say,
    said: session.said ?? [],
    since: session.since ?? null,
    after: kind === "sets" ? (nones ? (weak ? "weak" : "away") : keptBefore(steps, number) ? "more" : null) : null,
    before: kind === "sets" ? keptBefore(steps, number) : 0,
    needs: needStates(state).map(({ id, name, ask, state }) => ({ id, name, ask, state })),
    pictures: Object.fromEntries(ids.map(id => {
      const { file, w, h, credit = "", source = "", shows = "" } = pictures[id];
      const said = described.get(id);
      return [id, { src: file, w, h, shows: said?.shows ?? shows, credit, source, like: said?.like ?? [], dislike: said?.dislike ?? [], ...(led[id] && { first: guessed(said, led[id]) }), ...(said?.tests && { tests: said.tests }) }];
    })),
    votes: Object.fromEntries([...others, ...votesOnParts(steps, data, number)].map(([id, { v, pick, note }]) => [id, { v, pick, note }])),
    step: pageStep(data, number),
    choices: chosen,
  };
}
