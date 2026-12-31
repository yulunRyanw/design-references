/* Whether there is enough to build from: owners, a fresh agent's plan, and the four answers. */
import { isDeepStrictEqual } from "node:util";
import { resolve } from "node:path";
import { Refusal, count, isObject, isText, plain, slug, today } from "./common.mjs";
import { asLine, directionsKept, quotes, reasonsOf, saidIn, withAsk, withSource } from "./direction.mjs";
import { addNeed, change, gapAnswers, lastAnswered, lines, needStates, oneLine, ownerProblem, ownersNow, reasonsIn, roundNow, saveSession, workingSession } from "./state.mjs";
import { JOINING } from "./steps.mjs";

const MOST_CLASHES = 3;
const MOST_PLANS = 2;
/** Work where prototypes come next. Building the screens shows what is missing for real, so nobody has to imagine one first. */
const HAS_PROTOTYPES = ["product-ui", "marketing-site"];

function ownerProblems(state, owners) {
  if (owners === undefined) return [];
  if (!isObject(owners)) return ['owners must be an object: { "light": { "picture": "an-id", "take": "What to use from it" } }.'];
  const needs = state.session.needs.map(({ id }) => id);
  return Object.entries(owners).flatMap(([need, owner]) => {
    const at = `owners.${need}`;
    if (!needs.includes(need)) return [`${at} isn't on the list of needs (${needs.join(", ")}).`];
    if (owner === null) return [];
    if (!isObject(owner)) return [`${at} must be an object with picture and take, or null to take the owner back.`];
    const problem = isText(owner.picture) ? ownerProblem(state, need, owner.picture) : null;
    return [
      !isText(owner.picture) && `${at}.picture is missing.`,
      problem && `${at}.picture "${owner.picture}" ${problem}.`,
      !isText(owner.take) && `${at}.take is missing. Say what to use from the picture, so someone who can't see it could build it.`,
    ].filter(Boolean);
  });
}

function planProblems(plan) {
  if (plan === null) return [];
  if (!isObject(plan)) return ['plan must be the fresh agent\'s answer: { "settled": [], "madeUp": [], "clashes": [] }.'];
  const problems = Array.isArray(plan.madeUp) ? [] : ["plan.madeUp is missing. It must be a list, and it can be empty."];
  for (const name of ["settled", "madeUp", "clashes"]) {
    if (plan[name] !== undefined && !Array.isArray(plan[name])) problems.push(`plan.${name} must be a list.`);
    else (plan[name] ?? []).forEach((item, index) => isText(item?.what) || problems.push(`plan.${name}[${index}].what is missing.`));
  }
  if (Array.isArray(plan.madeUp)) {
    plan.madeUp.forEach((item, index) => {
      for (const name of ["noticed", "picture"]) if (typeof item?.[name] !== "boolean") problems.push(`plan.madeUp[${index}].${name} must be true or false.`);
    });
  }
  return problems;
}

/** Records owners and a fresh plan, then says whether there is enough to build from. The agent never decides that itself. */
export async function enough(input = {}, { session: number } = {}) {
  const { dir } = workingSession(number);
  return change(dir, state => {
    const { session } = state;
    if (!isObject(input)) throw new Refusal('The file needs "owners", "plan" or both.');
    const plan = input.plan ?? (["settled", "madeUp", "clashes"].some(name => name in input) ? input : null);
    const problems = [...ownerProblems(state, input.owners), ...planProblems(plan)];
    if (plan === null && input.owners === undefined && Object.keys(input).length) problems.push('The file needs "owners", "plan" or both.');
    // The same answer sent twice is still one plan, unless it is about other owners.
    const last = session.plans.at(-1);
    const isRepeated = plan && last && !problems.length && isDeepStrictEqual(planOf(last), planOf(plan)) && isAboutOwners(last, session.owners);
    if (plan && !isRepeated && needStates(state).some(need => need.state === "open")) {
      problems.push("There is a plan, and some needs were still open when it was made. Send the owners first, then give a fresh agent the brief that TEST prints.");
    }
    if (problems.length) throw new Refusal(problems);

    const lost = dropLostOwners(state);
    // The plan is about the owners from the brief, so it goes in before any new ones.
    const found = plan && !isRepeated ? addPlan(state, plan) : [];
    setOwners(state, input.owners ?? {});
    const [answer, ...rest] = judge(state, plan, found);
    saveSession(state);
    return lines(answer, lost, rest);
  });
}

function dropLostOwners(state) {
  const { session } = state;
  const lost = Object.entries(session.owners).flatMap(([need, { picture }]) => {
    const problem = ownerProblem(state, need, picture);
    return problem ? [`${need} lost its owner, because ${picture} ${problem}.`] : [];
  });
  session.owners = ownersNow(state);
  return lost;
}

function setOwners({ session, steps }, owners) {
  for (const [need, owner] of Object.entries(owners)) {
    if (!owner) {
      delete session.owners[need];
      continue;
    }
    const { picture, take } = owner;
    const old = session.owners[need];
    session.owners[need] = { picture, take, round: old?.picture === picture ? old.round : roundNow(steps) };
  }
}

const planOf = plan => plan && { settled: plan.settled ?? [], madeUp: plan.madeUp, clashes: plan.clashes ?? [] };
const picturesOf = owners => Object.fromEntries(Object.entries(owners).map(([need, { picture }]) => [need, picture]));
const takesOf = owners => Object.fromEntries(Object.entries(owners).map(([need, { take }]) => [need, oneLine(take)]));

const isAboutOwners = (plan, owners) => isDeepStrictEqual(plan.owners, picturesOf(owners)) && isDeepStrictEqual(plan.takes, takesOf(owners));

/** Stores the plan and turns what it had to make up into needs, two at most. Returns the new needs. */
function addPlan(state, plan) {
  const { session, steps } = state;
  session.plans.push({ date: today(), round: roundNow(steps), after: lastAnswered(steps)?.n ?? 0, owners: picturesOf(session.owners), takes: takesOf(session.owners), ...planOf(plan) });
  if (session.plans.length >= MOST_PLANS) return [];
  return stillMadeUp(state)
    .filter(({ noticed, picture }) => noticed && picture)
    .slice(0, 2)
    .map(({ name, what }) => addNeed(state, newNeedId(session.needs, name || what), name || what, what));
}

function newNeedId(needs, what) {
  const base = slug(what) || "need";
  const taken = id => needs.some(need => need.id === id);
  let id = base;
  for (let n = 2; taken(id); n++) id = `${base}-${n}`;
  return id;
}

/** What the last plan made up, without what became a need and what they left to the agent anyway. */
function stillMadeUp({ session, steps }) {
  const answers = gapAnswers(steps);
  const given = session.needs.filter(({ id }) => answers.get(id)?.left || answers.get(id)?.words);
  const asked = session.needs.flatMap(({ name, ask }) => [plain(name), plain(ask)]);
  // What they asked for by the name it had on the result is a need now, under that name or one the agent gave it.
  const wanted = steps.filter(({ n, choices }) => choices.moved === "more" && session.needs.some(({ after }) => after >= n));
  const named = [...session.needs.filter(({ name, ask }) => name === ask).map(({ name }) => name), ...wanted.map(({ choices }) => choices.none)].map(plain);
  return session.plans.at(-1).madeUp.filter(({ name, what }) => !asked.includes(plain(what)) && !named.includes(plain(name || what)) && !given.some(need => isAbout(what, need)));
}

const EMPTY_WORDS = new Set([...JOINING, "how", "what", "where", "which", "who", "when", "whether", "look", "looks", "comes", "first"]);
const mainWords = text => plain(text).split(" ").filter(word => !EMPTY_WORDS.has(word));
/**
 * Whether something made up is what they already decided. What this drops is never shown to anyone, so when in doubt it says no:
 * "How time shows" isn't "What changes when the time is up".
 */
const isAbout = (what, need) => {
  const about = mainWords(need.name), said = mainWords(what);
  // "What comes first" has no word that means anything alone, so all of it has to be there.
  return about.length ? about.every(word => said.includes(word)) : ` ${plain(what)} `.includes(` ${plain(need.name)} `);
};

/** The four answers, always in this order: STUCK, MISSING, TEST, ENOUGH. */
function judge(state, plan, found) {
  const { session } = state;
  const last = session.plans.at(-1);
  // After a clash a new take has to be tested too, because it's one way to fix it.
  const isTested = last !== undefined && (last.clashes.length ? isAboutOwners(last, session.owners) : isDeepStrictEqual(last.owners, picturesOf(session.owners)));
  const clashing = isTested ? last.clashes.slice(0, MOST_CLASHES).map(({ what }) => `Clash: ${oneLine(what)}`) : [];
  session.leftover = last ? [...stillMadeUp(state).map(({ name, what }) => ({ name: oneLine(name || what), ask: oneLine(what) })), ...clashing.map(text => ({ name: text, ask: text }))] : [];

  const answers = gapAnswers(state.steps);
  const timesOf = ({ id }) => answers.get(id)?.times ?? 0;
  // What they want new pictures for comes first, because they are waiting for it.
  const unsettled = needStates(state).filter(need => need.state === "open").toSorted((a, b) => timesOf(b) - timesOf(a));
  const again = unsettled.filter(timesOf);
  const tired = again.filter(need => timesOf(need) > 1);
  if (tired.length || (unsettled.length && isStuck(state))) {
    const names = list => `${list.map(({ id }) => id).join(", ")}`;
    return ["STUCK", tired.length ? `They asked for new pictures for ${names(tired)} ${timesOf(tired[0])} times in a row.` : `The last two rounds changed nothing, and ${names(unsettled)} ${unsettled.length === 1 ? "is" : "are"} still open.`,
      ...again.flatMap(({ id }) => [`- ${id}:`, ...whatWasWrong(answers.get(id))]),
      "next: Don't search for more of the same. Start again with away.md if you haven't yet this session. If you have, ask for one thing they love, from any field. If that brings nothing, run `open finish`, which leaves the rest to you."];
  }
  const clashes = session.plans.length < MOST_PLANS ? clashing : [];
  if (unsettled.length) {
    const named = (found.length ? unsettled.filter(({ id }) => found.some(need => need.id === id)) : unsettled).slice(0, 2);
    const more = unsettled.length - named.length;
    return ["MISSING", found.length ? "The fresh plan had to make these up, and a person would notice:" : "Nothing they chose settles these yet:",
      ...named.flatMap(({ id, name, ask }) => [`- ${id}: ${name === ask ? name : `${name}. ${ask}`}`, ...(answers.get(id)?.times ? whatWasWrong(answers.get(id)) : [])]),
      more > 0 && `${count(more, "more need")} ${more === 1 ? "is" : "are"} open after these.`,
      ...clashes,
      `next: ${clashes.length ? "For each clash, change an owner or its `take`. " : ""}Search for these and nothing else, then \`open\` a gaps step with 3 to 6 pictures for each. ${again.length ? "Show no picture again, and say in `avoided` what you left out this time." : "If something they already chose settles one, send it as the owner instead."}`];
  }
  if (clashes.length) {
    return ["MISSING", "Every need has an answer, but some contradict each other.", ...clashes,
      "next: For each clash, change an owner or its `take`, and run `enough` again. If you can't tell which one should give way, show it as a gap."];
  }
  if (HAS_PROTOTYPES.includes(session.brief.work)) return ["ENOUGH", "next: Build prototypes, as in prototypes.md. If they said to just build it, run `open finish` instead."];
  if (!isTested && session.plans.length < MOST_PLANS) return testBrief(state);
  return ["ENOUGH", ...(session.leftover.length ? ["Left to you:", ...session.leftover.map(asLine)] : []), "next: Run `open finish`."];
}

/** Why they want new pictures, or where the agent can find out when they didn't say. */
const whatWasWrong = ({ wrong: { picked, words, shown } }) => [
  "  They asked for new pictures here.",
  ...picked.map(text => `  Leave out: ${oneLine(text)}`),
  ...(words ? [`  Their words: "${oneLine(words)}"`] : []),
  ...(picked.length || words ? [] : [`  They didn't say why, so work it out. Open ${shown.join(", ")} again, name what they share, and leave that out.`]),
];

/** A round changes something when they chose something in it, or when it gave a need another owner. */
function isStuck({ session, steps }) {
  const now = roundNow(steps);
  if (now < 2 || !steps.at(-1).choices.moved) return false;
  const changed = round =>
    Object.values(session.owners).some(owner => owner.round === round) ||
    session.plans.some(plan => plan.round === round) ||
    steps.filter(step => step.round === round).some(({ kind, choices }) =>
      choices.kept.length || choices.brought || ["leave", "more"].includes(choices.moved) || choices.leave?.length || Object.keys({ ...choices.own, ...choices.wrong }).length || (kind === "reading" && choices.moved === "yes") ||
      Object.keys(choices.v).some(id => reasonsIn(choices.pick[id]).length || choices.note[id]) ||
      Object.values(choices.why).some(({ pick, text }) => reasonsIn(pick).length || text));
  return !changed(now) && !changed(now - 1);
}

function testBrief(state) {
  const { dir, session, pictures } = state;
  const { brief, needs, owners } = session;
  const left = needStates(state).filter(need => need.state === "left");
  const { include, avoid } = reasonsOf(state);
  const needOf = id => needs.find(need => need.id === id);
  const jobs = Object.entries(owners).map(([id, { picture, take }], index) => [
    `${index + 1}. ${resolve(dir, pictures[picture].file)}`,
    `   Its job: ${withAsk(needOf(id), needOf(id).name)}`,
    `   Take: ${oneLine(take)}`,
  ]);
  const list = (title, items) => items.length > 0 && [title, ...items, ""];
  return ["TEST",
    "Start a fresh copy of yourself with no memory of this conversation. Give it everything between the two lines, word for word, and nothing else.",
    "----------",
    "You will plan the first screen of something. These notes are all there is. Don't search the web, and open no files except the pictures named below.",
    "",
    `What it is: ${brief.title}. (${brief.subject}, ${brief.work})`,
    `In the person's words: "${oneLine(brief.words)}"`,
    ...quotes("They kept", directionsKept(state.steps)),
    ...saidIn(state),
    "",
    jobs.length > 0 && ["The references. Open each picture and look at it. Use it only for its job.", ...jobs.flat(), ""],
    (include.length > 0 || avoid.length > 0) && ['In the brackets below is where each line comes from. "You" is the person.', ""],
    list("Include:", include.map(withSource)),
    list("Avoid:", avoid.map(withSource)),
    list("The builder decides these. Don't report them.", left.map(({ name }) => `- ${name}`)),
    "Do this:",
    "1. Picture the first screen in full, the way you would build it.",
    "2. List the visual decisions these notes settle, and quote the words that settle each one.",
    "3. List the ones you had to make up, because nothing above decides them. Put the one that would change the screen most first, and stop at eight. Leave out what a builder can adjust in a minute, such as an exact size, position or shade. For each one, give:",
    '   - "name": one to four words, and "what": what has to be decided.',
    '   - "noticed": true only if choosing differently would make a person say "that\'s a different screen".',
    '   - "picture": true if seeing a picture could settle it.',
    "4. List the clashes: two notes that can't both be followed on one screen, such as one reference seen from above and another from the side. Judge each picture only by its job. Anything else it shows is not a clash, and neither are two notes you found a way to follow. Put the worst first, and stop at three.",
    "",
    "Return only this JSON:",
    '{ "settled": [ { "what": "the decision", "by": "the words that settle it" } ],',
    '  "madeUp": [ { "name": "short name", "what": "the decision", "noticed": true, "picture": true } ],',
    '  "clashes": [ { "what": "what contradicts what" } ] }',
    "----------",
    'next: Send its answer to `enough`, unedited, as the value of "plan".',
  ].flat();
}
