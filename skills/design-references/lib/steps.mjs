/* What a step file may hold, what the page gets to see of it, and what may come back from the page. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { ASPECTS, ID, Refusal, isAspect, isObject, isText, listed, plain, words } from "./common.mjs";
import { readPicture } from "./pictures.mjs";

export const NOT_SURE = "Not sure";
export const WEAK = "Right idea, weak pictures";
/** They turned pictures down without knowing why, so the agent looks for what those share. */
export const WORK_IT_OUT = "Not sure, work it out";
/** What the page offers after "Find new ones" and "Not quite". Anything else is in their own words. */
export const WRONG = ["Too ordinary", "Wrong feeling", WEAK, WORK_IT_OUT];
/** What it offers after "Find more", when they keep something and want to see more beside it. */
export const MORE = ["More like what I kept", "Something very different", "Not sure, you decide"];
/** What the page asks when no prototype is right. The answer decides whether the references or the content has to change. */
export const NO_SCREEN = ["How it looks", "What is on it", "Both", WORK_IT_OUT];
/** One screen is nearly right, and they want to see others close to it. */
export const CLOSER = ["Just more like this one", "Not sure, you decide"];
/** On the result they can ask for another picture for something that is already decided. */
export const newFor = name => `New pictures for: ${name}`;
const FROM = ["search", "away", "longshot", "user"];
const MOVES = {
  sets: ["continue", "none", "more"],
  reading: ["yes", "no"],
  gaps: ["continue", "leave"],
  prototypes: ["lock", "continue", "none", "leave"],
  whys: ["continue"],
  result: ["build", "more"],
  compare: ["continue"],
  taste: ["done"],
};
export const MAX_TEXT = 2000;

export const JOINING = new Set("a an the and or but of in on at to with is are it its this that for so as by".split(" "));
const GENERIC = new Set([
  ...JOINING,
  ..."layout color colors colour colours mood light lighting composition style vibe feel feeling look busy cluttered clean simple minimal modern nice beautiful pretty cool boring plain bland dark bright too very not enough more less overall design image picture photo".split(" "),
]);
const PRAISE = /\b(beautiful|stunning|gorgeous|amazing|nice|lovely|perfect|elegant|sleek)\b/i;

const objects = value => (Array.isArray(value) ? value.filter(isObject) : []);

// Chinese, Japanese and Thai have no spaces between words, so counting spaces would refuse every reason in them.
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;
const segmenter = new Intl.Segmenter(undefined, { granularity: "word" });
const countWords = text => (UNSPACED.test(text) ? [...segmenter.segment(text)].filter(part => part.isWordLike).length : words(text).length);

/* Checking what the agent sent. Every problem is collected first, so one refusal lists them all. */

/**
 * Refuses a step with every problem in it, or returns warnings.
 * `known` is what the session knows: { round, nones, weak, needs, openNeeds, more, again, pictures, judged, sets, rules, leads, leans, cwd }.
 */
export function checkStep(step, known) {
  const check = isObject(step) && Object.hasOwn(CHECKS, step.step) ? CHECKS[step.step] : null;
  if (!check) {
    throw new Refusal('step must be "sets", "reading", "gaps" or "compare". The finish and taste pages are built by the script, so run `open finish` or `open taste` without a file. For prototypes run `open prototypes`.');
  }
  const report = { known, problems: [], warnings: [], reasons: new Map(), shown: new Map() };
  check(step, report);
  if (report.problems.length) throw new Refusal(report.problems);
  return report.warnings;
}

/** What a picture or a set offers as reasons: three things that are there to see. */
const REASONS = 3;

/**
 * The step as it is stored. The agent writes reasons by what they are about, { "amount": "…" }. Everything after that works with
 * plain lists, and `aspects` holds what each one is about, in the same order. A picture's reasons are the same whether they like
 * it or not, but they are stored for each vote, because older sessions had a list for each.
 */
export function flat(step) {
  const texts = reasons => (isObject(reasons) ? Object.values(reasons) : reasons);
  const about = reasons => (isObject(reasons) ? Object.keys(reasons) : []);
  const forBoth = value => ({ like: value, dislike: value });
  const picture = item => {
    if (!isObject(item)) return item;
    const { reasons, guess, ...rest } = item;
    return { ...rest, ...forBoth(texts(reasons)), aspects: forBoth(about(reasons)), guess: forBoth(guess) };
  };
  const pictures = group => (isObject(group) && Array.isArray(group.pictures) ? { ...group, pictures: group.pictures.map(picture) } : group);
  const set = item => (isObject(item) ? { ...item, reasons: texts(item.reasons), aspects: about(item.reasons) } : item);
  return {
    ...step,
    ...(Array.isArray(step.sets) && { sets: step.sets.map(pictures).map(set) }),
    ...(Array.isArray(step.readings) && { readings: step.readings.map(pictures) }),
    ...(Array.isArray(step.gaps) && { gaps: step.gaps.map(pictures) }),
  };
}

const CHECKS = { sets: checkSets, reading: checkReading, gaps: checkGaps, compare: checkCompare };

function checkSets(step, report) {
  const { round, needs, openNeeds, rules, pictures, leads = [], leans = [] } = report.known;
  const first = round === 1;
  const fewest = first && !isText(step.few) ? 3 : 1;
  checkCount(report, step.sets, "sets", fewest, 8, first && fewest === 3 ? 'If the search really brought fewer, say why in "few".' : "");
  for (const name of ["few", "no_longshot", "no_away"]) {
    if (step[name] !== undefined && !isText(step[name])) report.problems.push(`${name} must be the reason, as a sentence.`);
  }
  if (step.avoided !== undefined) checkLine(report, step.avoided, "avoided");
  else if (report.known.nones && !report.known.weak) report.warnings.push('Say in "avoided" what you left out this time, so they can correct you if you guessed wrong.');
  checkIds(report, step.shelf, "shelf", id => Object.hasOwn(pictures, id), "was never fetched");

  const ids = new Map();
  each(report, step.sets, "sets", (set, at) => {
    checkId(report, set.id, `${at}.id`, ids);
    checkText(report, set.name, `${at}.name`);
    checkText(report, set.about, `${at}.about`);
    if (!FROM.includes(set.from)) report.problems.push(`${at}.from must be one of: ${FROM.join(", ")}.`);
    checkIds(report, set.settles, `${at}.settles`, id => needs.includes(id), `isn't on the list of needs (${needs.join(", ")})`);
    for (const name of ["fits", "breaks"]) checkIds(report, set[name], `${at}.${name}`, id => rules.includes(id), "isn't a guess or a rule. Run `show` for the ids");
    for (const id of asList(set.fits)) {
      if (asList(set.breaks).includes(id)) report.problems.push(`${at} has "${id}" in both fits and breaks. Keep one, or neither.`);
    }
    checkByAspect(report, set.reasons, `${at}.reasons`);
    checkGuess(report, set.guess, set.reasons, `${at}.guess`);
    checkNew(report, set, at);
    checkPictures(report, set.pictures, `${at}.pictures`, 2, 6);
  });

  const sets = objects(step.sets);
  const longshots = sets.filter(set => set.from === "longshot").length;
  if (first && longshots > 1) report.problems.push(`sets has ${longshots} sets from "longshot". The first round has exactly one.`);
  if (first && !longshots && step.no_longshot === undefined) {
    report.problems.push('sets has no set from "longshot". Add one (see away.md), or say why you can\'t in "no_longshot".');
  }
  checkAway(step, sets, report);
  const looks = [...leads, ...leans];
  if (first && looks.length && longshots && !sets.some(set => set.new)) report.warnings.push(`They seem to look for ${listed(looks)}. Pick a long shot that shares one of those, and say so in its "new" (see away.md).`);
  const covered = new Set(sets.flatMap(set => asList(set.settles)));
  for (const need of openNeeds.filter(id => !covered.has(id))) report.warnings.push(`No set settles "${need}". Search for it, unless you already did and found nothing good.`);
}

/** What makes a long shot worth a look for this person, in one line on the page. */
function checkNew(report, set, at) {
  if (set.new === undefined) return;
  const looks = [...(report.known.leads ?? []), ...(report.known.leans ?? [])];
  if (set.from !== "longshot") report.problems.push(`${at}.new is only for the set from "longshot".`);
  if (!isObject(set.new) || !looks.includes(set.new.about)) {
    report.problems.push(`${at}.new.about must be something they look for${looks.length ? ` (${looks.join(", ")})` : ", and nothing stands out yet, so leave \"new\" out"}.`);
  }
  if (isObject(set.new)) checkLine(report, set.new.why, `${at}.new.why`);
}

function checkAway(step, sets, report) {
  const { nones, weak } = report.known;
  if (!nones || weak || step.no_away !== undefined) return;
  const own = sets.filter(set => set.from !== "user");
  if (!own.length || own.some(set => set.from === "away")) return;
  const why = nones > 1 ? `They turned every set down ${nones} times in a row. Ask for one thing they love first. If they have none,` : "They turned every set down, so";
  report.problems.push(`${why} one new set is from "away". Follow away.md, or say why you can't in "no_away".`);
}

function checkReading(step, report) {
  const { needs, pictures, sets } = report.known;
  checkCount(report, step.readings, "readings", 1, 2);
  const two = asList(step.readings).length === 2;
  const readingIds = new Map();
  const lineIds = new Map();
  each(report, step.readings, "readings", (reading, at) => {
    checkId(report, reading.id, `${at}.id`, readingIds);
    if (two) checkText(report, reading.name, `${at}.name`, "is missing. Two readings each need a name, so the person can tell them apart.");
    checkCount(report, reading.lines, `${at}.lines`, 2, 5);
    each(report, reading.lines, `${at}.lines`, (line, here) => {
      checkId(report, line.id, `${here}.id`, lineIds);
      if (checkText(report, line.text, `${here}.text`) && countWords(line.text) > 14) report.problems.push(`${here}.text has ${countWords(line.text)} words. Use at most 14.`);
      if (!sets.includes(line.from) && !Object.hasOwn(pictures, line.from)) report.problems.push(`${here}.from must be the id of a set you showed or a picture you fetched.`);
      if (!Object.hasOwn(pictures, line.picture)) report.problems.push(`${here}.picture must be the id of a picture you fetched. It is shown beside the line.`);
      if (line.settles !== undefined && !needs.includes(line.settles)) report.problems.push(`${here}.settles "${line.settles}" isn't on the list of needs (${needs.join(", ")}).`);
    });
    checkPictures(report, reading.pictures, `${at}.pictures`, two ? 2 : 4, two ? 4 : 8);

    const lines = objects(reading.lines).map(line => line.id);
    const tested = new Set();
    each(report, reading.pictures, `${at}.pictures`, (picture, here) => {
      tested.add(picture.tests);
      if (!lines.includes(picture.tests)) report.problems.push(`${here}.tests must be the id of a line in the same reading (${lines.join(", ")}).`);
    });
    each(report, reading.lines, `${at}.lines`, (line, here) => {
      if (!tested.has(line.id)) report.problems.push(`${here} "${line.id}" has no picture that tests it. Add one with "tests": "${line.id}", or drop the line.`);
    });
  });
}

/** The longest line for the person above some pictures. */
const MAX_LINE = 100;

function checkGaps(step, report) {
  const { needs, more, again = [] } = report.known;
  checkCount(report, step.gaps, "gaps", 1, 2);
  const asked = new Map();
  each(report, step.gaps, "gaps", (gap, at) => {
    // After "Something's missing" a gap may be about something new.
    if (more && !needs.includes(gap.need)) checkId(report, gap.need, `${at}.need`, asked);
    else if (!needs.includes(gap.need)) report.problems.push(`${at}.need must be on the list of needs (${needs.join(", ")}).`);
    else if (asked.has(gap.need)) report.problems.push(`${at}.need "${gap.need}" is already in ${asked.get(gap.need)}. Put its pictures in one gap.`);
    else asked.set(gap.need, at);
    checkText(report, gap.name, `${at}.name`);
    // The need's own words were written for an agent, so a gap can ask in words for the person.
    if (gap.ask !== undefined) checkLine(report, gap.ask, `${at}.ask`);
    checkReasons(report, gap.shares, `${at}.shares`, 2, 4);
    const isAgain = again.includes(gap.need);
    if (isAgain || gap.avoided !== undefined) checkLine(report, gap.avoided, `${at}.avoided`, isAgain ? "is missing. They asked for new pictures here, so say in one line what you left out this time." : undefined);
    checkPictures(report, gap.pictures, `${at}.pictures`, 3, 6);
  });
}

function checkCompare(step, report) {
  const { pictures, cwd } = report.known;
  checkPictureFile(report, step.shot, "shot", cwd);
  checkCount(report, step.parts, "parts", 1, 8);
  const ids = new Map();
  each(report, step.parts, "parts", (part, at) => {
    checkId(report, part.id, `${at}.id`, ids);
    for (const name of ["name", "gap", "fix"]) checkText(report, part[name], `${at}.${name}`);
    if (!Object.hasOwn(pictures, part.picture)) report.problems.push(`${at}.picture must be the id of a reference from this project's sessions.`);
    if (part.ours !== undefined) checkPictureFile(report, part.ours, `${at}.ours`, cwd);
  });
}

/** A tip has to be about something they haven't noticed, and it is shown with two pictures, so nobody has to take the agent's word. */
export function checkTip(tip, { pictures, given, leads, declined }) {
  const report = { problems: [] };
  if (!isObject(tip)) throw new Refusal('tip must be an object: { "about": "…", "name": "…", "why": "…", "take": "…", "without": "a-picture", "with": "a-picture" }.');
  const extra = Object.keys(tip).filter(name => !["about", "name", "why", "take", "term", "without", "with"].includes(name));
  if (extra.length) report.problems.push(`tip.${extra[0]} isn't part of a tip.`);
  if (!isAspect(tip.about)) report.problems.push(`tip.about must be one of: ${listed(Object.keys(ASPECTS))}.`);
  else if (given.includes(tip.about)) report.problems.push(`tip.about is "${tip.about}", and they gave a reason about that in this session. A tip is for something they haven't mentioned. Pick another, or leave the tip out.`);
  else if (leads.includes(tip.about)) report.problems.push(`tip.about is "${tip.about}", which they look for already. A tip is for something they haven't noticed. Pick another, or leave the tip out.`);
  else if (declined.includes(tip.about)) report.problems.push(`They turned down a tip about "${tip.about}" for this kind of work. Pick another, or leave the tip out.`);
  checkLine(report, tip.name, "tip.name");
  if (checkText(report, tip.why, "tip.why") && tip.why.length > MAX_WHY) report.problems.push(`tip.why has ${tip.why.length} characters. Use at most ${MAX_WHY}, so it stays two short lines.`);
  checkText(report, tip.take, "tip.take", "is missing. Say what to build if they want it.");
  if (tip.term !== undefined && checkText(report, tip.term, "tip.term") && countWords(tip.term) > 5) report.problems.push("tip.term is the name to look this up by, so use at most 5 words.");
  for (const side of ["without", "with"]) if (typeof tip[side] !== "string" || !Object.hasOwn(pictures, tip[side])) report.problems.push(`tip.${side} must be the id of a picture you fetched.`);
  if (tip.without !== undefined && tip.without === tip.with) report.problems.push("tip.without and tip.with are the same picture. Only that one detail should differ.");
  if (report.problems.length) throw new Refusal(report.problems, "Nothing was shown. Fix the tip, or run `open finish` without one.");
}
const MAX_WHY = 180;

/* The parts that more than one kind of step has */

const asList = value => (Array.isArray(value) ? value : []);

function each(report, list, path, visit) {
  asList(list).forEach((item, index) => {
    if (isObject(item)) visit(item, `${path}[${index}]`);
  });
}

function checkCount(report, list, path, fewest, most, hint = "") {
  if (!Array.isArray(list)) {
    report.problems.push(`${path} is missing. It must be a list.`);
    return;
  }
  list.forEach((item, index) => {
    if (!isObject(item)) report.problems.push(`${path}[${index}] must be an object.`);
  });
  if (list.length >= fewest && list.length <= most) return;
  const range = fewest === most ? `${fewest}` : `${fewest} to ${most}`;
  report.problems.push([`${path} has ${list.length}, and needs ${range}.`, hint].filter(Boolean).join(" "));
}

function checkId(report, id, path, taken) {
  if (typeof id !== "string" || !ID.test(id)) report.problems.push(`${path} must be 1 to 61 small letters, digits and dashes, and start with a letter or digit.`);
  else if (taken.has(id)) report.problems.push(`${path} "${id}" is already used by ${taken.get(id)}. Give it another id.`);
  else taken.set(id, path);
}

function checkIds(report, list, path, exists, problem) {
  if (list === undefined) return;
  if (!Array.isArray(list)) report.problems.push(`${path} must be a list of ids.`);
  asList(list).forEach((id, index) => {
    if (!exists(id)) report.problems.push(`${path}[${index}] ${JSON.stringify(id)} ${problem}.`);
  });
}

function checkText(report, value, path, problem = "is missing.") {
  if (isText(value)) return true;
  report.problems.push(`${path} ${problem}`);
  return false;
}

function checkLine(report, value, path, missing) {
  if (checkText(report, value, path, missing) && value.length > MAX_LINE) report.problems.push(`${path} has ${value.length} characters. Say it in one plain line of at most ${MAX_LINE}.`);
}

function checkPictures(report, list, path, fewest, most) {
  checkCount(report, list, path, fewest, most);
  each(report, list, path, (picture, at) => {
    checkNewPicture(report, picture.id, `${at}.id`);
    checkText(report, picture.shows, `${at}.shows`, "is missing. Say what the picture shows.");
    checkByAspect(report, picture.reasons, `${at}.reasons`);
    checkGuess(report, picture.guess, picture.reasons, `${at}.guess`);
  });
  const looks = [...(report.known.leads ?? []), ...(report.known.leans ?? [])];
  const without = objects(list).filter(({ reasons }) => looks.length && isObject(reasons) && !looks.some(aspect => Object.hasOwn(reasons, aspect)));
  if (without.length * 2 > objects(list).length) report.warnings.push(`${path}: ${listed(without.map(({ id }) => id))} ${without.length === 1 ? "offers" : "offer"} no reason about ${listed(looks)}, which they give most. Add one where it is true, and leave it where it isn't.`);
}

const GUESS = "Write down what you expect their reason to be about, as";

/** Reasons that say what they are about. Two about one thing would teach nothing about which thing it was. */
function checkByAspect(report, reasons, path) {
  if (!isObject(reasons)) {
    report.problems.push(`${path} must say what each reason is about: { "amount": "…", "light": "…" }. It can be ${listed(Object.keys(ASPECTS))}.`);
    return;
  }
  for (const aspect of Object.keys(reasons)) if (!isAspect(aspect)) report.problems.push(`${path}.${aspect} isn't something a reason can be about. Use ${listed(Object.keys(ASPECTS))}.`);
  const texts = Object.entries(reasons);
  if (texts.length !== REASONS) report.problems.push(`${path} has ${texts.length} reasons, and needs exactly ${REASONS}, each about something else.`);
  for (const [aspect, text] of texts) checkReason(report, text, `${path}.${aspect}`);
}

function checkGuess(report, guess, reasons, path) {
  if (isObject(reasons) && (typeof guess !== "string" || !Object.hasOwn(reasons, guess))) report.problems.push(`${path} must be one of the reasons beside it: ${listed(Object.keys(reasons))}. ${GUESS} one of those words.`);
}

function checkNewPicture(report, id, path) {
  const { pictures, judged } = report.known;
  if (typeof id !== "string" || !Object.hasOwn(pictures, id)) report.problems.push(`${path} ${JSON.stringify(id) ?? "is missing and"} was never fetched. Run \`fetch\` for it first.`);
  else if (judged.has(id)) report.problems.push(`${path} "${id}" was already liked or disliked. Show a new picture instead.`);
  else if (report.shown.has(id)) report.problems.push(`${path} "${id}" is already in ${report.shown.get(id)}. Show each picture once.`);
  else report.shown.set(id, path);
}

function checkReasons(report, list, path, fewest, most = fewest) {
  if (isObject(list)) return report.problems.push(`${path} must be a plain list of sentences, without the words for what they are about.`);
  const n = asList(list).length;
  if (n < fewest || n > most) report.problems.push(`${path} has ${n} reasons, and needs ${fewest === most ? `exactly ${fewest}` : `${fewest} to ${most}`}.`);
  asList(list).forEach((reason, index) => checkReason(report, reason, `${path}[${index}]`));
}

function checkReason(report, reason, path) {
  const problem = isText(reason) ? reasonProblem(report, reason, path) : "must be a sentence.";
  if (problem) report.problems.push(`${path} ${problem}`);
}

function reasonProblem(report, reason, path) {
  const count = countWords(reason);
  const key = plain(reason);
  const twin = report.reasons.get(key);
  if (!twin) report.reasons.set(key, path);

  const praise = reason.match(PRAISE);
  if (praise) return `"${reason}" uses the praise word "${praise[0]}". Say what is there instead.`;
  if (count <= 4 && key.split(" ").every(word => GENERIC.has(word))) return `"${reason}" would fit any picture. Open this one and name something in it.`;
  if (count < 3 || count > 12) return `"${reason}" has ${count} ${count === 1 ? "word" : "words"}. Use 3 to 12.`;
  if (twin) return `"${reason}" is the same as ${twin}. Each reason must fit only one picture.`;
  return null;
}

function checkPictureFile(report, file, path, cwd) {
  if (!isText(file)) {
    report.problems.push(`${path} must be the path of a screenshot.`);
    return;
  }
  const full = resolve(cwd, file);
  try {
    if (!readPicture(readFileSync(full))) report.problems.push(`${path} ${full} isn't a JPEG, PNG, WebP, GIF or AVIF.`);
  } catch (error) {
    if (!error.syscall) throw error;
    report.problems.push(`${path} ${full} can't be read (${error.code}). Check the path.`);
  }
}

/* What a step holds */

/** Every picture the person can judge in a step, as the agent described it. */
export function picturesIn(step) {
  if (step.step === "sets") return step.sets.flatMap(set => set.pictures);
  if (step.step === "reading") return step.readings.flatMap(reading => reading.pictures);
  if (step.step === "gaps") return step.gaps.flatMap(gap => gap.pictures);
  return [];
}

export const prototypeId = number => `prototype-${number}`;
export const partId = (number, part) => `${prototypeId(number)}-${part}`;
/** The parts of prototypes they can like or dislike one by one. */
export const partsIn = step => (step.step === "prototypes" ? step.prototypes.flatMap(({ parts }) => parts) : []);

/** The ids that a comparison's own screenshots get in pictures.json: the whole screen, and each crop. */
export const shotId = (n, part) => (part === undefined ? `compare-${n}` : `compare-${n}-${part + 1}`);

/** The step as the page gets it. Each field is named here, so a secret one can't slip through. */
export function pageStep(step, n) {
  const ids = pictures => pictures.map(picture => picture.id);
  switch (step.step) {
    case "sets":
      return { avoided: step.avoided ?? "", sets: step.sets.map(({ id, name, about, settles = [], reasons, pictures, new: fresh }) => ({ id, name, about, settles, reasons, fresh: fresh?.why ?? "", pictures: ids(pictures) })) };
    case "reading":
      return {
        readings: step.readings.map(({ id, name = "", lines, pictures }) => ({
          id,
          name,
          lines: lines.map(({ id, text, picture, settles = null }) => ({ id, text, picture, settles })),
          pictures: ids(pictures),
        })),
      };
    case "gaps":
      return { gaps: step.gaps.map(({ need, name, ask = "", shares = [], avoided = "", pictures }) => ({ need, name, ask, shares, avoided, pictures: ids(pictures) })) };
    case "compare":
      return {
        shot: shotId(n),
        parts: step.parts.map(({ id, name, picture, ours, gap, fix }, index) => ({ id, name, theirs: picture, ours: ours === undefined ? shotId(n) : shotId(n, index), gap, fix })),
      };
    case "prototypes":
      return {
        size: step.size, first: step.first,
        prototypes: step.prototypes.map(({ id, number, name, first, lead, mark, before = false, parts }) => ({
          id, number, name, first, lead, before, src: `prototypes/${number}/index.html?${mark}`, parts: parts.map(({ id, name, does }) => ({ id, name, does })),
        })),
      };
    case "result": {
      const { step: _, tip, ...rest } = step;
      if (!tip) return rest;
      const { name, why, term = "" } = tip;
      return { ...rest, tip: { name, why, term, without: tip.without, with: tip.with } };
    }
    default: {
      // The script built the whys, the result and the taste page itself, so they hold no secrets.
      const { step: _, ...rest } = step;
      return rest;
    }
  }
}

/* What comes back from the page. Anything it shouldn't hold is dropped. */

/** Values by id. It has no prototype, because "constructor" is a valid id and must not find anything here. */
export const byId = entries => Object.assign(Object.create(null), Object.fromEntries(entries));
const pickFrom = (allowed, given) => allowed.filter(id => asList(given).includes(id));
function mapOf(allowed, given, read) {
  const entries = allowed.map(id => [id, isObject(given) && Object.hasOwn(given, id) ? read(given[id], id) : null]);
  return byId(entries.filter(([, value]) => value !== null));
}
const cleanText = value => (typeof value === "string" && value.length <= MAX_TEXT ? value.trim() : "");
const textOrNull = value => cleanText(value) || null;

export function cleanChoices(step, raw) {
  const given = isObject(raw) ? raw : {};
  const kind = step.step;
  // A prototype is kept, commented on and passed by the way a set is.
  const sets = kind === "sets" ? step.sets.map(set => set.id) : kind === "prototypes" ? step.prototypes.map(({ id }) => id) : [];
  const readings = kind === "reading" ? step.readings : [];
  const lines = readings.flatMap(reading => reading.lines.map(line => line.id));
  const questions = kind === "whys" ? step.questions : [];
  const needs = kind === "gaps" ? step.gaps.map(gap => gap.need) : [];
  const again = pickFrom(needs, given.again);
  const parts = kind === "compare" ? step.parts.map(part => part.id) : [];
  const rules = kind === "taste" ? step.rules.map(rule => rule.id) : [];
  const shown = new Map([...picturesIn(step), ...partsIn(step).map(part => ({ ...part, like: [], dislike: [] }))].map(item => [item.id, item]));

  const moved = MOVES[kind].includes(given.moved) ? given.moved : null;
  const v = mapOf([...shown.keys()], given.v, vote => (vote === 1 || vote === -1 ? vote : null));
  const offered = id => [...(v[id] === 1 ? shown.get(id).like : shown.get(id).dislike), NOT_SURE];
  const listOrNull = list => (list.length ? list : null);
  return {
    rev: Number.isInteger(given.rev) ? given.rev : 0,
    moved,
    kept: moved === "none" ? [] : pickFrom(sets, given.kept),
    setNote: mapOf(sets, given.setNote, textOrNull),
    v,
    pick: mapOf(Object.keys(v), given.pick, (picked, id) => listOrNull(pickFrom(offered(id), picked))),
    note: mapOf(Object.keys(v), given.note, textOrNull),
    seen: pickFrom(sets, given.seen),
    none: cleanText(given.none),
    brought: cleanText(given.brought),
    choose: readings.length === 1 ? readings[0].id : (readings.find(reading => reading.id === given.choose)?.id ?? ""),
    off: pickFrom(lines, given.off),
    leave: pickFrom(needs, given.leave).filter(need => !again.includes(need)), // The needs they handed to the agent one by one.
    again, // The needs they want new pictures for.
    wrong: mapOf(again, given.wrong, (picked, need) => listOrNull(pickFrom(step.gaps.find(gap => gap.need === need).shares ?? [], picked))),
    own: mapOf(needs, given.own, textOrNull), // Their own words about a need: what they want, or what was wrong when they want new pictures.
    add: cleanText(given.add),
    why: mapOf(questions.map(question => question.id), given.why, (answer, id) => {
      const { reasons } = questions.find(question => question.id === id);
      return isObject(answer) ? { pick: pickFrom([...reasons, NOT_SURE], answer.pick), text: cleanText(answer.text) } : null;
    }),
    fix: mapOf(parts, given.fix, ticked => (ticked === true ? true : null)),
    answers: mapOf(rules, given.answers, answer => (["true", "here", "wrong"].includes(answer) ? answer : null)),
    said: cleanText(given.said),
    tip: step.tip && ["yes", "no"].includes(given.tip) ? given.tip : null, // What they said to the tip on the result.
    chat: cleanText(given.chat),
    against: cleanText(given.against), // The part of `chat` that was against something.
    chats: Number.isInteger(given.chats) ? given.chats : 0, // How many answers through the chat this already holds.
    clicks: Number.isInteger(given.clicks) ? given.clicks : 0,
  };
}

/**
 * Joins a page with what they said in the chat, when that page hasn't heard it yet. `base` is what the page held before the
 * chat. What they changed on the page since then is newer, so it wins. Everything else they left alone, so there the chat
 * counts. All three come from cleanChoices.
 */
export function joinChat(given, base, saved) {
  // The same page again says nothing new. After a pause it can send its last answer once more, under a higher number.
  const content = choices => ({ ...choices, rev: 0, seen: [] });
  if (given.rev <= base.rev || isDeepStrictEqual(content(given), content(base))) return saved;
  const pickOne = (mine, before, theirs) => (isDeepStrictEqual(mine, before) ? theirs : mine);
  const joinText = (mine, before, theirs) => {
    if (!mine || !theirs || mine === before || theirs === before) return pickOne(mine, before, theirs);
    const known = `${before ?? ""}\n${mine}`.split("\n");
    return [...theirs.split("\n").filter(line => !known.includes(line)), mine].join("\n");
  };
  const each = (name, join) => {
    const all = [given, base, saved].map(choices => choices[name]);
    const joined = [...new Set(all.flatMap(values => Object.keys(values)))].map(id => [id, join(...all.map(values => values[id]), id)]);
    return byId(joined.filter(([, value]) => value !== undefined));
  };
  const list = name => [...new Set([...given[name], ...saved[name]])].filter(id => pickOne(...[given, base, saved].map(choices => choices[name].includes(id))));

  const v = each("v", pickOne);
  // A reason goes with the vote it explains.
  const ofVote = join => (mine, before, theirs, id) => {
    if (given.v[id] === saved.v[id]) return join(mine, base.v[id] === given.v[id] ? before : undefined, theirs);
    return v[id] === given.v[id] ? mine : theirs;
  };
  // The page makes an empty answer for every question it shows, and that says nothing.
  const joinAnswer = (...all) => {
    const [mine, before, theirs] = all.map(answer => answer ?? { pick: [], text: "" });
    return { pick: pickOne(mine.pick, before.pick, theirs.pick), text: joinText(mine.text, before.text, theirs.text) };
  };
  // While they have pressed nothing that moves on, the answer from the chat stands, unless their clicks took away what it rests on.
  const hasPressed = Boolean(given.moved || base.moved);
  // Turning everything down empties the sets, so then the page's own list says more than the difference.
  const isAllOrNothing = hasPressed && [given, saved].some(({ moved }) => moved === "none");
  const kept = isAllOrNothing ? given.kept : list("kept");
  const again = list("again");
  const hasChosen = choices => choices.kept.length > 0 || Object.values(choices.v).includes(1);
  const stands = !hasPressed && (saved.moved === "none" ? !kept.length : hasChosen({ kept, v }) || !hasChosen(saved));
  return {
    ...given,
    ...(stands && { moved: saved.moved, none: saved.none }),
    v, pick: each("pick", ofVote(pickOne)), note: each("note", ofVote(joinText)),
    kept, off: list("off"), again, leave: list("leave").filter(need => !again.includes(need)), seen: list("seen"),
    wrong: each("wrong", pickOne), own: each("own", joinText), setNote: each("setNote", joinText), why: each("why", joinAnswer), fix: each("fix", pickOne),
    ...Object.fromEntries(["brought", "add", "said"].map(name => [name, joinText(given[name], base[name], saved[name])])),
    choose: pickOne(given.choose, base.choose, saved.choose), tip: pickOne(given.tip, base.tip, saved.tip),
    chat: saved.chat, against: saved.against, chats: saved.chats, clicks: Math.max(given.clicks, saved.clicks),
  };
}

/* What the person's choices say */

/** When they turn something down, they can press a ready-made answer, type their own, or both. Then the pressed one is the first line. */
export function answerIn(none, offered = WRONG) {
  const [first, ...rest] = (none ?? "").split("\n");
  return offered.includes(first) ? { picked: first, words: rest.join("\n") } : { picked: "", words: none ?? "" };
}

/**
 * Every line of a reading with what became of it: "agreed", "removed", "disproved" or null.
 * A line is disproved when they disliked every picture that tests it, whatever they said about the sentence.
 */
export function judgeLines({ data, choices }) {
  if (data.step !== "reading") return [];
  return data.readings.flatMap(reading =>
    reading.lines.map(line => {
      const tests = reading.pictures.filter(picture => picture.tests === line.id).map(picture => picture.id);
      const agreed = choices.moved === "yes" && choices.choose === reading.id;
      let fate = agreed ? "agreed" : null;
      if (tests.every(id => choices.v[id] === -1)) fate = "disproved";
      if (choices.off.includes(line.id)) fate = "removed";
      return { ...line, tests, fate };
    }),
  );
}

/** One step's choices in the words the agent works with. */
export function describeChoices(step) {
  const { data, choices } = step;
  const chat = choices.chat ? { chat: choices.chat } : {};
  return { ...DESCRIBE[data.step](step), ...chat };
}

const judged = ({ data, choices }, vote) =>
  picturesIn(data)
    .filter(({ id }) => choices.v[id] === vote)
    .map(({ id }) => ({ picture: id, picked: choices.pick[id] ?? [], words: choices.note[id] ?? "" }));
const votes = step => ({ liked: judged(step, 1), disliked: judged(step, -1) });

const DESCRIBE = {
  sets(step) {
    const { data, choices } = step;
    const passed = data.sets.map(set => set.id).filter(id => !choices.kept.includes(id));
    return {
      kept: choices.kept.map(id => ({ set: id, words: choices.setNote[id] ?? "" })),
      passed: passed.filter(id => choices.seen.includes(id)),
      unseen: passed.filter(id => !choices.seen.includes(id)),
      ...votes(step),
      brought: choices.brought || null,
      ...(choices.moved === "more" ? { more: choices.none } : { none: choices.none || null }),
    };
  },
  reading(step) {
    const { choices } = step;
    const lines = judgeLines(step);
    const became = fate => lines.filter(line => line.fate === fate).map(({ id, text, tests }) => ({ id, text, tests }));
    return {
      reading: choices.moved === "yes" ? choices.choose : null,
      agreed: became("agreed"),
      removed: became("removed"),
      disproved: became("disproved"),
      added: choices.add || null,
      ...votes(step),
      answer: choices.moved === "no" ? choices.none : null,
    };
  },
  gaps(step) {
    const { wrong, own } = step.choices;
    return {
      left: leftIn(step),
      again: againIn(step).map(need => ({ need, picked: wrong[need] ?? [], words: own[need] ?? "" })),
      said: saidOf(step),
      ...votes(step),
    };
  },
  prototypes({ data, choices }) {
    const about = vote => partsIn(data).filter(({ id }) => choices.v[id] === vote).map(({ id, name, does }) => ({ part: id, name, does, words: choices.note[id] ?? "" }));
    const others = data.prototypes.filter(({ id }) => !choices.kept.includes(id));
    return {
      ...(choices.moved === "lock" ? { chosen: choices.kept[0] } : {}),
      kept: choices.kept.map(id => ({ prototype: id, words: choices.setNote[id] ?? "" })),
      others: others.map(({ id }) => ({ prototype: id, words: choices.setNote[id] ?? "" })),
      liked: about(1), disliked: about(-1), answer: choices.none || null,
    };
  },
  whys({ data, choices }) {
    const answered = data.questions.map(({ id, about, ref, kind }) => ({ about, ref, kind, picked: choices.why[id]?.pick ?? [], words: choices.why[id]?.text ?? "" }));
    return { reasons: answered.filter(({ picked, words }) => picked.length || words) };
  },
  result({ data, choices }) {
    return { answer: choices.moved === "more" ? choices.none : null, ...(data.tip && { tip: { about: data.tip.about, answer: choices.tip ?? "none" } }) };
  },
  compare({ data, choices }) {
    const parts = data.parts.map(({ id, name, fix }) => ({ id, name, fix }));
    return { fix: parts.filter(({ id }) => choices.fix[id]), skip: parts.filter(({ id }) => !choices.fix[id]), said: choices.said || null };
  },
  taste: ({ choices }) => (choices.said ? { said: choices.said } : {}),
};

/* What became of each open question. An answer that isn't finished says nothing yet. */
const answeredGaps = ({ data, choices }) => (data.step === "gaps" && choices.moved ? data.gaps : []);

/** The needs they want new pictures for. */
export const againIn = step => answeredGaps(step).map(({ need }) => need).filter(need => step.choices.again?.includes(need));

/** What they said they want in their own words, by need. */
export const saidOf = step =>
  answeredGaps(step).filter(({ need }) => step.choices.own?.[need] && !step.choices.again?.includes(need)).map(({ need }) => ({ need, words: step.choices.own[need] }));

/** The needs they left to the agent: "Let my agent choose" on one need, or on all of them, and then only where they chose nothing. */
export function leftIn(step) {
  const { choices } = step;
  const hasChosen = ({ need, pictures }) => choices.again?.includes(need) || choices.own?.[need] || pictures.some(({ id }) => choices.v[id] === 1);
  return answeredGaps(step).filter(gap => choices.leave?.includes(gap.need) || (choices.moved === "leave" && !hasChosen(gap))).map(({ need }) => need);
}
