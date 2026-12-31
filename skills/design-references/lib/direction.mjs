/* What a session comes down to: the reasons, the result on the page, and DIRECTION.md. */
import { copyFileSync, existsSync, lstatSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { plain, sessionsIn, slug, writeText } from "./common.mjs";
import { agreedReadings, chosenScreen, digest, gapAnswers, keptSets, nameOf, needStates, oneLine, ownersNow, partVotes, projectOf, prototypesAnswered, reasonsIn, stillSaid, votesIn, whysIn } from "./state.mjs";
import { CLOSER, JOINING, MORE, NO_SCREEN, WORK_IT_OUT, WRONG, againIn, answerIn, judgeLines, newFor, picturesIn } from "./steps.mjs";

const SAID = "Your words";
const PICKED = "You picked this";
const LIKED = "You liked this part";
const DISLIKED = "You disliked this part";
const AGREED = "You agreed with this";
const REMOVED = "You said not this";
const TIP = "A tip you said yes to";
const BY_STRENGTH = [SAID, PICKED, LIKED, DISLIKED, AGREED, REMOVED, TIP];

/** Everything to include and to avoid, strongest first and each thing once. */
export function reasonsOf({ session, steps, asked, dropped }) {
  const include = [];
  const avoid = [];
  const add = (list, about, words, picked) => {
    if (words) list.push({ text: oneLine(words), from: SAID, ...about });
    for (const text of reasonsIn(picked)) list.push({ text, from: PICKED, ...about });
  };
  const addReading = step => {
    if (step.kind === "reading") add(include, {}, step.choices.add);
    for (const { text, fate } of judgeLines(step)) {
      if (fate === "agreed") include.push({ text, from: AGREED });
      if (fate === "removed") avoid.push({ text, from: REMOVED });
    }
  };
  // Of a dropped step only their own words count, as far as they still hold.
  const addChoices = (steps, holds) => {
    const [kept, votes] = [keptSets(steps), votesIn(steps)];
    const counts = (words, about, id) => !holds || (words && holds[about](id, votes.get(id)?.v));
    for (const { id, name, words } of kept) if (counts(words, "set", id)) add(include, { set: name }, words);
    for (const [id, { v, pick, note, picture }] of votes) if (counts(note, "picture", id)) add(v === 1 ? include : avoid, { picture: picture.shows }, note, pick);
    if (!holds) steps.forEach(addReading);
    for (const { about, ref, kind, words, picked } of whysIn(asked, steps).values()) {
      const subject = about === "set" ? { set: kept.find(set => set.id === ref).name } : { picture: votes.get(ref).picture.shows };
      if (counts(words, about, ref)) add(kind === "like" ? include : avoid, subject, words, picked);
    }
  };
  addChoices(steps);
  const screen = chosenScreen({ session, steps });
  for (const { v, note, latest, ids } of partVotes(steps).values()) {
    // Once a screen is chosen, a part they liked on another one is no longer asked for.
    const isThere = !screen || screen.parts.some(({ id }) => ids.includes(id));
    const list = v === 1 ? include : avoid;
    if (v === -1 || isThere) list.push({ text: `${latest.name}: ${latest.does}`, from: v === 1 ? LIKED : DISLIKED });
    if (note && (v === -1 || isThere)) list.push({ text: oneLine(note), from: SAID, part: latest.name });
  }
  if (screen?.words) include.push({ text: oneLine(screen.words), from: SAID, part: `screen ${screen.number}` });
  for (const { name, words } of gapAnswers(steps).values()) add(include, { need: name }, words);
  for (const { data, choices } of steps) if (choices.tip === "yes") include.push({ text: oneLine(data.tip.take), from: TIP });
  for (const step of steps) for (const need of againIn(step)) add(avoid, { need: step.data.gaps.find(gap => gap.need === need).name }, "", step.choices.wrong[need]);
  const wrong = steps.flatMap(step => wrongWithReference(step, steps));
  for (const { text, picture } of wrong) add(avoid, { picture: picture.shows }, "", [text]);
  for (const step of dropped) addChoices([step], stillSaid({ asked, dropped, steps }, step));
  const tidy = list => {
    const sorted = list.toSorted((a, b) => BY_STRENGTH.indexOf(a.from) - BY_STRENGTH.indexOf(b.from));
    return sorted.filter(({ text }, index) => sorted.findIndex(other => plain(other.text) === plain(text)) === index);
  };
  // What they took off, or picked as wrong on the result, wins over the same words picked earlier, because it came later.
  const core = text => plain(text).split(" ").filter(word => !JOINING.has(word)).join(" ");
  const gone = new Set([...avoid.filter(({ from }) => from === REMOVED), ...wrong].map(({ text }) => core(text)));
  return { include: tidy(include).filter(({ text }) => !gone.has(core(text))), avoid: tidy(avoid) };
}

/** On the result they can ask for another picture, and pick what is wrong with the one that is there. */
function wrongWithReference({ data, choices }, steps) {
  if (data.step !== "result" || choices.moved !== "more") return [];
  const [first, ...rest] = choices.none.split("\n");
  const id = data.references.find(reference => newFor(reference.for) === first)?.picture;
  const picture = steps.flatMap(step => picturesIn(step.data)).find(picture => picture.id === id);
  return picture ? rest.filter(text => picture.dislike.includes(text)).map(text => ({ text, picture })) : [];
}

export function withSource({ text, from, set, need, picture, part }) {
  const source = [from[0].toLowerCase() + from.slice(1), set && `about ${set}`, need && `about "${need}"`, part && `about "${part}"`, picture && `about the picture "${picture}"`];
  return oneLine(`- ${text} (${source.filter(Boolean).join(", ")})`);
}

/** A need that came from a plan has nothing to ask beyond its name. */
export const withAsk = ({ name, ask }, shown) => (ask === name ? shown : `${shown} (${ask})`);
export const asLine = ({ name, ask }) => `- ${name}${ask === name ? "" : `: ${ask}`}`;

/** The tip that is still waiting for an answer. One is enough, so it never comes back once they answered it. */
const openTip = ({ session, steps }) => (session.tip && !steps.some(({ choices }) => choices.tip) ? session.tip : null);

const isUndecided = need => ["open", "left"].includes(need.state);

export function resultOf(state) {
  const needs = needStates(state);
  const { include, avoid } = reasonsOf(state);
  const owners = ownersNow(state);
  const tip = openTip(state);
  const screen = chosenScreen(state);
  const about = ({ from, set, need, picture, part }) => (part ? `${from}, about “${part}”` : set ? `${from}, about ${set}` : need ? `${from}, about "${need}"` : picture ? `${from}, about "${oneLine(picture)}"` : from);
  const forPage = list => list.map(line => ({ text: line.text, from: about(line) }));
  return {
    step: "result",
    references: needs.filter(({ id }) => owners[id]).map(({ id, name }) => ({ picture: owners[id].picture, for: name, take: owners[id].take })),
    include: forPage(include),
    avoid: forPage(avoid),
    // The chosen screen shows every decision, also the ones no reference settled.
    left: screen ? [] : [...needs.filter(isUndecided).map(({ name }) => name), ...state.session.leftover.map(({ name }) => name)].map(text => ({ text })),
    decided: screen ? needs.length : needs.filter(need => !isUndecided(need)).length,
    of: needs.length,
    ...(tip && { tip }),
    ...(screen && { screen: { id: screen.id, number: screen.number, name: screen.name, by: screen.by } }),
  };
}

/** What they kept, by name. After a choice between two readings this would also name the one they turned down. */
export const directionsKept = steps => (agreedReadings(steps).length && steps.some(({ data }) => data.readings?.length > 1) ? [] : keptSets(steps).map(({ name, about }) => `${name}: ${about}`));
export const quotes = (label, texts) => texts.filter(Boolean).map(text => `- ${label}: "${oneLine(text)}"`);
/** Everything they typed or said on the way. Answers the page offered say nothing in their own words. */
export function saidIn({ session, steps, dropped }) {
  const chosen = chosenScreen({ session, steps });
  const own = step => {
    const { data, choices } = step;
    const names = [...session.needs.map(({ name }) => name), ...(data.left ?? []).map(({ text }) => text)];
    const { words } = answerIn(choices.none, [...WRONG, ...MORE, ...NO_SCREEN, ...CLOSER, ...names, ...names.map(newFor)]);
    const picked = [WORK_IT_OUT, ...wrongWithReference(step, steps).map(({ text }) => text)];
    const all = [choices.chat, words, ...againIn(step).map(need => choices.own[need] ?? ""), ...(data.step === "prototypes" ? data.prototypes.filter(({ id }) => choices.setNote[id] && id !== chosen?.id).map(({ id, number }) => `${choices.setNote[id]} (about screen ${number})`) : [])];
    return [...new Set(all.flatMap(text => text.split("\n")))].filter(text => !picked.includes(text));
  };
  const now = steps.flatMap(own);
  const before = new Set(dropped.flatMap(step => [step.choices.brought, step.choices.add, ...Object.values(step.choices.own), ...own(step)]));
  return [...quotes("They said before they went back", [...before].filter(text => !now.includes(text))), ...quotes("They said", now)];
}

export const directionPath = dir => join(projectOf(dir).root, "DIRECTION.md");
/** Its first comment names the session and holds a checksum, so a later run can tell whether someone edited the file. */
const MARK = /^<!-- taste session (\S+), check ([0-9a-f]{16}) -->\n/m;
const readDirection = path => {
  const text = readFileSync(path, "utf8").replaceAll("\r\n", "\n");
  const [, session, check] = text.match(MARK) ?? [];
  return { session, isUntouched: digest(text.replace(MARK, "")) === check, title: oneLine(text.match(/^# (.+)$/m)?.[1] ?? "").slice(0, 80) || "an earlier direction" };
};
/** A link that leads nowhere also counts as taken, because writing to it would create a file somewhere else. */
const freePath = (folder, name) => {
  for (let n = 1; ; n++) {
    const path = join(folder, `${name}${n > 1 ? `-${n}` : ""}.md`);
    if (!lstatSync(path, { throwIfNoEntry: false })) return path;
  }
};

/**
 * Writes DIRECTION.md. One from another brief moves to a file of its own beside it, because it still holds for its part.
 * Edits by hand to this session's own file are kept in the session folder. Returns a line for the agent when either happened.
 */
export function writeDirection(state) {
  const path = directionPath(state.dir);
  const root = dirname(path);
  const name = nameOf(state);
  const old = existsSync(path) ? readDirection(path) : null;
  let note = null;
  if (old && old.session !== name) {
    const moved = freePath(root, `DIRECTION-${slug(old.title) || "earlier"}`);
    copyFileSync(path, moved);
    state.session.moved = [...(state.session.moved ?? []), basename(moved)];
    note = `DIRECTION.md was about "${old.title}". That one is in ${basename(moved)} now. Tell the person.`;
  } else if (old && !old.isUntouched) {
    const copy = freePath(state.dir, "DIRECTION.before");
    copyFileSync(path, copy);
    note = `Someone had edited DIRECTION.md, so it was copied to ${copy} first. Carry over what still holds.`;
  }
  // A copy the person made has this session's name in it too, so only a file that a script moved there may go.
  const movedThere = sessionsIn({ dir: dirname(state.dir) }).flatMap(session => session.moved ?? []);
  const earlier = readdirSync(root).filter(file => /^DIRECTION-.+\.md$/.test(file) && existsSync(join(root, file))).sort().flatMap(file => {
    const { session, isUntouched, title } = readDirection(join(root, file));
    if (session !== name) return [{ file, title }];
    if (!movedThere.includes(file)) return [];
    // This session's own older version, moved aside by a brief that came between.
    if (isUntouched) rmSync(join(root, file));
    else if (old?.session !== name) note = [note, `Someone had edited ${file}, which this file takes over from. Carry over what still holds.`].filter(Boolean).join(" ");
    return [];
  });
  const text = `${directionLines(state, earlier).join("\n")}\n`;
  writeText(path, text.replace("\n", () => `\n<!-- taste session ${name}, check ${digest(text)} -->\n`));
  return note;
}

/** The variables a builder put at the top of the chosen screen. They are its design system, so they are worth having in the file every agent reads. */
function variablesOf(path) {
  if (!existsSync(path)) return [];
  const block = readFileSync(path, "utf8").match(/:root\s*\{([^{}]*)\}/)?.[1] ?? "";
  return block.replace(/\/\*[\s\S]*?\*\//g, "").split(";").map(oneLine).filter(line => /^--[\w-]+\s*:/.test(line)).slice(0, 80);
}

function screenLines(state) {
  const screen = chosenScreen(state);
  if (!screen) return [];
  const { dir, session, pictures } = state;
  const folder = `.taste/${basename(dir)}`, variables = variablesOf(join(dir, "prototypes", String(screen.number), "index.html"));
  return [
    "## The chosen screen",
    "",
    `**${oneLine(screen.name)}.** ${screen.by === "them" ? "They chose this one" : "They left the choice to their agent, which took this one"} after ${prototypesAnswered(state.steps).reduce((total, { data }) => total + data.prototypes.filter(({ before }) => !before).length, 0)} prototypes. It is a working page. Build the real thing from it, and where it differs from a reference, the screen wins.`,
    "",
    `- Page: \`${folder}/prototypes/${screen.number}/index.html\``,
    `- Picture: \`${folder}/${pictures[screen.id].file}\``,
    `- Made for: a ${screen.size}`,
    `- You see first: ${oneLine(screen.first)}`,
    ...Object.entries(screen.weights ?? {}).map(([need, weight]) => `- ${session.needs.find(({ id }) => id === need)?.name ?? need}: ${weight}`),
    "",
    ...(variables.length ? ["Its colors, sizes and spacing. Every later screen uses these and adds none without a reason:", "", "```css", ":root {", ...variables.map(line => `  ${line};`), "}", "```", ""] : []),
  ];
}

function directionLines(state, earlier) {
  const { dir, session, steps, pictures } = state;
  const { brief, leftover } = session;
  const owners = ownersNow(state);
  const needs = needStates(state);
  const { include, avoid } = reasonsOf(state);
  const shows = new Map(steps.flatMap(({ data }) => picturesIn(data)).map(picture => [picture.id, picture.shows]));
  const list = items => (items.length ? items : ["Nothing."]);

  const references = [...new Set(Object.values(owners).map(({ picture }) => picture))].flatMap(id => {
    const { file, source, credit } = pictures[id];
    return [
      `### ${id}`,
      "",
      ...needs.filter(need => owners[need.id]?.picture === id).map(need => `- For ${withAsk(need, `**${need.name}**`)}: ${oneLine(owners[need.id].take)}`),
      shows.has(id) && `- Shows: ${oneLine(shows.get(id))}`,
      `- Picture: \`.taste/${basename(dir)}/${file}\``,
      Boolean(source || credit) && `- From: ${[source, credit].filter(Boolean).map(oneLine).join(", ")}`,
      "",
    ].filter(line => line !== false);
  });

  return [
    `# ${oneLine(brief.title)}`,
    "",
    "What to build from. Each reference has its own job, so use it for that and nothing else. Use how it works, never the picture itself.",
    ...earlier.map(({ file, title }) => `\nAn earlier direction, "${title}", is in [${file}](${file}). It still holds for what this one doesn't cover.`),
    "",
    "## What is being made",
    "",
    ...brief.words.trim().split("\n").map(line => `> ${line}`.trimEnd()),
    "",
    `- Kind of work: ${brief.work}. Subject: ${oneLine(brief.subject)}.`,
    ...quotes("They already love", [brief.loves]),
    ...quotes("They brought", steps.map(({ choices }) => choices.brought)),
    ...quotes("They kept", directionsKept(steps)),
    ...saidIn(state),
    "",
    ...screenLines(state),
    "## References",
    "",
    ...(references.length ? references : ["None yet.", ""]),
    "## Include",
    "",
    ...list(include.map(withSource)),
    "",
    "## Avoid",
    "",
    ...list(avoid.map(withSource)),
    "",
    "## Left to the agent",
    "",
    ...list([
      ...(chosenScreen(state) ? [] : needs).filter(isUndecided).map(need => `${asLine(need)}${need.state === "left" ? " (you left this to your agent)" : ""}`),
      ...leftover.map(asLine),
      ...(openTip(state) ? [`- ${oneLine(openTip(state).name)}: ${oneLine(openTip(state).why)} (your agent's tip, which you haven't answered)`] : []),
    ]),
  ];
}
