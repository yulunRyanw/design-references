import { ASPECTS, WORKS, count, isAspect, isText, listed, plain, words } from "./common.mjs";

/* What counts as evidence, when a guess has proved itself, and which changes are allowed.
   Nothing in this file reads or writes files, so every rule can be tested by itself. */

export const MAX = { guesses: 8, rules: 25, words: 800, text: 25 };
const ROUTES = ["standing", "finished", "twice", "sets"];
const STATUS = { guess: "a guess", rule: "a rule", doubt: "a rule in doubt", retired: "retired" };
const KINDS = {
  "product-ui": "product UI", "marketing-site": "marketing sites", brand: "brands", illustration: "illustrations",
  motion: "motion", "3d-game": "3D games", editorial: "editorial", other: "other work",
};

export const emptyState = () => ({ format: 1, version: 0, previous: null, curated: null, seen: null, last_id: 0, rules: [], vetoes: [] });

/** The place by itself, and the place after "applies". */
export const place = where => (where.project ? `only in ${where.project}` : where.work === "everywhere" ? "everywhere" : KINDS[where.work]);
const EVERYWHERE = { work: "everywhere" };
const applies = where => (where.project || where.work === "everywhere" ? place(where) : `to ${place(where)}`);
const sum = numbers => numbers.reduce((total, number) => total + number, 0);

/* Evidence */

export function indexLog(entries) {
  return {
    entries,
    byId: new Map(entries.map(entry => [entry.id, entry])),
    corrected: new Set(entries.map(entry => entry.corrects).filter(Boolean)),
    last: entries.at(-1)?.id ?? null,
  };
}

const position = id => (id ? Number(id.slice(2)) : 0);
export const isAfter = (id, mark) => position(id) > position(mark);
const isNewer = (a, b) => a.date > b.date || (a.date === b.date && isAfter(a.id, b.id));

/** Why an entry can't be evidence, or null when it can. */
export function weakness(entry, log) {
  if (log.corrected.has(entry.id)) return "a later entry corrected it";
  if (entry.who !== "me") return `it came from ${entry.who}, not from the person this taste belongs to`;
  if (entry.about === "execution") return "it is about how something was made, not about taste";
  if (entry.result === "agree" || entry.reason?.how === "agreed") return "they only agreed with a line you wrote";
  if (entry.type === "tip") return "it only says whether a tip was welcome";
  if (entry.type === "note" && !entry.reason) return "it is only a reading, without their own words";
  return null;
}

/** They were shown your guess of their reason first, and pressed just that. People tend to say yes, so it adds nothing to the choice itself. */
export const isAgreeing = ({ led, guess, reason }) => Boolean(led && reason?.how === "picked" && reason.offered.indexOf(reason.text) >= 0 && reason.aspects?.[reason.offered.indexOf(reason.text)] === guess);

/** 1 is the strongest and 5 the weakest. null can never be evidence. */
export function strength(entry, log) {
  if (weakness(entry, log)) return null;
  if (entry.kind === "standing") return 1;
  if (entry.kind === "finished") return 2;
  if (entry.type === "line") return 4;
  if (!entry.reason || isAgreeing(entry) || (entry.reason.how === "picked" && entry.reason.text.startsWith("Not sure"))) return 5;
  return entry.reason.how === "own-words" ? 3 : 4;
}

/** The entries behind a rule that still count. One can lose its strength later, when it is corrected. */
export const evidence = (ids, log) => ids.map(id => log.byId.get(id)).filter(entry => !weakness(entry, log));
const statements = (rule, log) => evidence(rule.for, log).filter(entry => strength(entry, log) === 1);

/** Stronger evidence wins. Between equals, the newer one does. */
function beats(a, b, log) {
  const difference = strength(a, log) - strength(b, log);
  return difference < 0 || (difference === 0 && isNewer(a, b));
}
/** Strongest first, and the newer one of two that are as strong. What no longer counts goes last. */
export function ranked(ids, log) {
  const rank = entry => strength(entry, log) ?? 6;
  return ids.map(id => log.byId.get(id)).sort((a, b) => rank(a) - rank(b) || (isNewer(a, b) ? -1 : 1));
}
const unbeaten = (challengers, defenders, log) => challengers.filter(entry => !defenders.some(other => beats(other, entry, log)));

/* The test on sets */

function choose(n, k) {
  if (k > n) return 0n;
  let ways = 1n;
  for (let i = 1; i <= k; i++) ways = (ways * BigInt(n - k + i)) / BigInt(i);
  return ways;
}

/** Of all the ways to keep K of N sets, how many put 0, 1, 2… of the kept ones among the n that show it. */
export const waysToHit = ({ N, K, n }) => Array.from({ length: Math.min(K, n) + 1 }, (_, k) => choose(K, k) * choose(N - K, n - k));

function convolve(a, b) {
  const both = Array(a.length + b.length - 1).fill(0n);
  a.forEach((x, i) => b.forEach((y, j) => (both[i + j] += x * y)));
  return both;
}

/** The exact hypergeometric test, added up across rounds. Whole numbers, so 5% is exactly 5%. */
export function luck(rounds, polarity) {
  const ways = rounds.map(waysToHit).reduce(convolve, [1n]);
  const hits = sum(rounds.map(round => round.k));
  const tail = polarity === "like" ? ways.slice(hits) : ways.slice(0, hits + 1);
  const add = parts => parts.reduce((total, part) => total + part, 0n);
  const [lucky, all] = [add(tail), add(ways)];
  return { p: Number((lucky * 1_000_000n) / all) / 1_000_000, unlikely: lucky * 20n < all };
}

const covers = (where, entry) => (where.project ? entry.project === where.project : where.work === "everywhere" || entry.work === where.work);

/** A choice that was saved again after they changed it still belongs to the round it came from. */
function firstSaved(entry, log) {
  while (/@\d+$/.test(entry.key) && log.byId.has(entry.corrects)) entry = log.byId.get(entry.corrects);
  return entry.id;
}

function firstRounds(log, since, where) {
  const rounds = new Map();
  for (const entry of log.entries) {
    if (entry.type !== "set" || entry.round !== 1 || !isAfter(firstSaved(entry, log), since) || weakness(entry, log) || !covers(where, entry)) continue;
    const key = `${entry.project}/${entry.session}`;
    rounds.set(key, [...(rounds.get(key) ?? []), entry]);
  }
  return [...rounds.values()];
}

function test(rule, firsts) {
  const mark = rule.polarity === "like" ? "fits" : "breaks";
  const rounds = firsts
    .map(sets => {
      const showing = sets.filter(set => set[mark].includes(rule.id));
      const kept = group => group.filter(set => set.result === "keep").length;
      return { N: sets.length, K: kept(sets), n: showing.length, k: kept(showing), project: sets[0].project, work: sets[0].work };
    })
    .filter(({ N, K, n }) => K > 0 && K < N && n > 0 && n < N);
  const { p, unlikely } = luck(rounds, rule.polarity);
  const expectedIn = group => sum(group.map(({ N, K, n }) => (n * K) / N));
  const showed = group => ({ showed_it: sum(group.map(round => round.n)), kept: sum(group.map(round => round.k)) });
  const { showed_it, kept } = showed(rounds);
  const by_work = Object.fromEntries([...new Set(rounds.map(({ work }) => work))].map(work => [work, showed(rounds.filter(round => round.work === work))]));
  const expected = expectedIn(rounds);
  const isNoBetter = (group, { kept } = showed(group)) => (rule.polarity === "like" ? kept <= expectedIn(group) + 1e-9 : kept >= expectedIn(group) - 1e-9);
  return {
    numbers: rounds.length ? { rounds: rounds.length, sets: sum(rounds.map(round => round.N)), showed_it, kept, expected_by_luck: Number(expected.toFixed(2)), p, by_work } : { rounds: 0, p },
    ready: rounds.length >= 2 && unlikely,
    isNoBetter: isNoBetter(rounds),
    fails: Object.keys(by_work).filter(work => isNoBetter(rounds.filter(round => round.work === work))),
    places: rounds.map(({ project, work }) => ({ project, work })),
  };
}

/** The project a guess came from may never have another first round, so every project tests it. */
const testAsGuess = (rule, log) => test(rule, firstRounds(log, rule.tests_from, rule.where.project ? EVERYWHERE : rule.where));

/** What stats shows. A rule starts a new count when it is made, and again each time they say it still holds or name an exception. */
export function record(rule, log) {
  if (rule.status === "guess") return testAsGuess(rule, log);
  const spokenOf = [...statements(rule, log), ...evidence(rule.against, log).filter(isException(rule, log))];
  const since = [rule.rule_since, ...spokenOf.map(entry => entry.id)].sort((a, b) => position(a) - position(b)).at(-1);
  return test(rule, roundsUnder(rule, log, since));
}

/* Doubt */

/** Whether a project is this kind of work. "Not in my logos", said about a site, doesn't make the site a logo, so it only counts when nothing else is known. */
function isWork(project, work, log) {
  const known = log.entries.filter(entry => entry.project === project);
  const own = known.filter(({ reach }) => reach !== "work");
  return (own.length ? own : known).some(entry => entry.work === work);
}
/** Whether one place lies inside another. */
const isInside = (inner, outer, log) =>
  outer.work === "everywhere" || (inner.project ?? inner.work) === (outer.project ?? outer.work) || Boolean(inner.project && outer.work) && isWork(inner.project, outer.work, log);
const reachOf = ({ reach, work, project }) => (reach === "everywhere" ? EVERYWHERE : reach === "work" ? { work } : { project });

/** A statement against a rule that reaches less far is an exception, and the narrower rule wins there. */
const isException = (rule, log) => entry => entry.kind === "standing" && !isInside(rule.where, reachOf(entry), log);
/** What speaks against a rule where it applies. */
const contrary = (rule, log) => ranked(rule.against, log).filter(entry => !weakness(entry, log) && (entry.kind === "standing" ? !isException(rule, log)(entry) : covers(rule.where, entry)));
/** The first rounds that say something about a rule. Where they made an exception it isn't tested. */
function roundsUnder(rule, log, since) {
  const exceptions = evidence(rule.against, log).filter(isException(rule, log)).map(reachOf);
  return firstRounds(log, since, rule.where).filter(([set]) => !exceptions.some(where => covers(where, set)));
}
const openAgainst = (rule, log) => contrary(rule, log).filter(entry => isAfter(entry.id, rule.settled));

/** Whether what is behind a rule proves it in this place. Evidence against it isn't counted here, because that makes a doubt. */
function isProven(rule, where, log) {
  if (statements(rule, log).some(entry => isInside(where, reachOf(entry), log))) return true;
  return ["finished", "twice"].some(route => {
    const there = { ...rule, where, route, against: [] };
    return !routes[route](there, log) && !reachProblem(there, log);
  });
}

/** What proved a rule can be corrected later. Then it keeps the widest place that the rest still proves, or none. */
function lostGround(rule, log, rules) {
  if (!rule.route) return evidence(rule.for, log).length ? null : { should_retire: "Nothing behind it counts any more." };
  if (rule.route === "sets" || !rule.for.some(id => log.corrected.has(id)) || isProven(rule, rule.where, log)) return null;
  const places = evidence(rule.for, log).flatMap(entry => [...(entry.kind === "standing" ? [reachOf(entry)] : []), { work: entry.work }, { project: entry.project }]);
  const left = places
    .filter(where => (where.project || where.work) && width(where) < width(rule.where) && isInside(where, rule.where, log))
    .sort((a, b) => width(b) - width(a))
    .find(where => isProven(rule, where, log));
  const old = rules.find(({ id, status }) => id === rule.replaces && status === "retired");
  const before = old ? ` It had replaced ${old.id}, "${old.text}" If that still holds where this one doesn't, \`add\` it again.` : "";
  if (!left) return { should_retire: `An entry behind it was corrected, and the rest doesn't prove it anywhere it applies.${before}` };
  // A place they never proved it for came from how the sets went, and a correction doesn't change that.
  const asBefore = { ...log, corrected: new Set([...log.corrected].filter(id => !rule.for.includes(id))) };
  if (!isProven(rule, rule.where, asBefore)) return null;
  return { should_narrow: `An entry behind it was corrected, and the rest proves it only ${left.project ? `in ${left.project}` : `for ${place(left)}`}. \`narrow\` it to ${JSON.stringify(left)}, or \`retire\` it if another rule already says so there.${before}` };
}

/** Once they have said a proven rule themselves, sets alone can't put it in doubt any more. */
const isSaid = (rule, log) => statements(rule, log).some(entry => isInside(rule.where, reachOf(entry), log));

const speaksAgainst = (rule, log) => unbeaten(openAgainst(rule, log), evidence(rule.for, log), log);

/** A rule for everywhere can fail in one kind of work and still hold in the others. Then doubting all of it says too much. */
function exceptThere(rule, fails, log) {
  const proven = rule.route === "sets" ? testAsGuess(rule, log).places : evidence(rule.for, log);
  const holds = [...new Set(proven.map(({ work }) => work))].filter(work => work && !fails.includes(work));
  if (rule.where.work !== "everywhere" || !fails.length || !holds.length) return "";
  const names = works => listed(works.map(work => place({ work })));
  const instead = holds.length === 1
    ? `\`narrow\` it to ${JSON.stringify({ work: holds[0] })}`
    : `\`add\` it again with "except in ${names(fails)}" in its text, all of ${listed(evidence(rule.for, log).map(({ id }) => id))} in \`for\`, and \`replaces\``;
  return ` That was in ${names(fails)}, and what proved it came from ${names(holds)}. So don't doubt all of it: ${instead}.`;
}

/** What stats tells the agent to do about a rule: should_doubt, ask, should_narrow, should_settle or should_retire. */
export function advice(rule, log, rules = []) {
  const lost = lostGround(rule, log, rules);
  if (lost) return lost;
  if (rule.status === "doubt") return doubtAdvice(rule, log);
  const [against] = speaksAgainst(rule, log);
  const why = against && `${against.id} is against it, and nothing behind it is stronger, or as strong and newer.`;
  if (against) return rule.status === "guess" ? { should_retire: why } : { should_doubt: why };
  const { numbers, isNoBetter, fails } = record(rule, log);
  if (numbers.rounds < (rule.status === "guess" ? 5 : 3) || !isNoBetter) return {};
  const result = `kept ${numbers.kept} of the ${numbers.showed_it} sets that ${rule.polarity === "like" ? "follow it" : "go against it"}`;
  if (rule.status === "guess") return { should_retire: `In ${numbers.rounds} first rounds they ${result}, no better than luck.` };
  if (!isSaid(rule, log)) return { should_doubt: `In ${numbers.rounds} first rounds since it became a rule they ${result}, no better than luck.${exceptThere(rule, fails, log)}` };
  return { ask: `You said "${statements(rule, log).at(-1).reason.text}", and since then you ${result}. Is it still true?` };
}

/** In a first round that shows both, keeping only one side answers the doubt. */
function doubtRounds(rule, log) {
  const kept = (sets, mark) => sets.filter(set => set[mark].includes(rule.id) && set.result === "keep").map(set => set.id);
  return roundsUnder(rule, log, rule.doubt_since)
    .filter(sets => ["fits", "breaks"].every(mark => sets.some(set => set[mark].includes(rule.id))))
    .map(sets => ({ follows: kept(sets, "fits"), breaks: kept(sets, "breaks") }));
}

/** What put a rule in doubt can be corrected later, or outweighed by something newer that speaks for it. */
function isCleared(rule, log) {
  const then = indexLog(log.entries.filter(({ id }) => !isAfter(id, rule.doubt_since)));
  const [before, against] = [rule.for, rule.against].map(ids => ids.filter(id => then.byId.has(id)));
  return speaksAgainst({ ...rule, for: before, against }, then).length > 0 && !speaksAgainst(rule, log).length;
}

function doubtAdvice(rule, log) {
  const rounds = doubtRounds(rule, log);
  const answer = rounds.find(({ follows, breaks }) => Boolean(follows.length) !== Boolean(breaks.length));
  if (answer?.follows.length) return { should_settle: `They kept only what follows it: ${listed(answer.follows)}.` };
  if (answer) return { should_retire: `They kept only what breaks it: ${listed(answer.breaks)}.` };
  const [first, second] = ranked(rule.for, log).filter(entry => !weakness(entry, log));
  if (first && isCleared(rule, log)) return { should_settle: `What was against it was corrected, or something newer outweighs it. \`settle\` it with ${listed([first, second].filter(Boolean).map(({ id }) => id))}.` };
  if (rounds.length >= 2) return { should_retire: "Two rounds showed both sides and gave no answer, so it doesn't matter enough." };
  return { waiting: "The next first round has to show one set that follows it and one that breaks it." };
}

/* Routes and reach. Each answers with what is missing, or null. */

const routes = {
  standing: (rule, log) => (statements(rule, log).length ? null : "the standing route needs a statement they meant to last. None of these is one, so add it as a guess."),
  finished(rule, log) {
    const builds = result => new Set(evidence(rule.for, log).filter(entry => strength(entry, log) === 2 && entry.result === result).map(entry => `${entry.project}/${entry.build}`)).size;
    const most = Math.max(builds("like"), builds("dislike"));
    return most >= 2 ? null : `the finished route needs two reactions that agree, about two different builds, and this has ${most}. Leave it a guess.`;
  },
  twice(rule, log) {
    const best = new Map();
    for (const entry of evidence(rule.for, log)) {
      const strong = strength(entry, log);
      if (entry.project && entry.reason && strong < 5) best.set(entry.project, Math.min(strong, best.get(entry.project) ?? 5));
    }
    if (best.size < 2) return `the twice route needs the same reason, in their words or picked, from two projects, and this has ${best.size}. Leave it a guess.`;
    // It takes both projects to hold, so it is only as strong as the weaker one.
    const holds = [...best.values()].sort((a, b) => a - b)[1];
    const against = contrary(rule, log).find(entry => strength(entry, log) <= holds);
    return against ? `${against.id} is against it and at least as strong, so the twice route doesn't hold. Narrow it to where it is true, or leave it a guess.` : null;
  },
  sets(rule, log) {
    const { ready, numbers: { rounds, p } } = testAsGuess(rule, log);
    return ready ? null : `the sets route needs at least 2 first rounds after the guess was made and under 5% luck. This has ${count(rounds, "round")} and ${(p * 100).toFixed(1)}%, so leave it as it is.`;
  },
};

function reachProblem(rule, log) {
  const { where } = rule;
  if (where.project || statements(rule, log).some(entry => entry.reach === "everywhere" || (entry.reach === "work" && entry.work === where.work))) return null;
  const places = (rule.route === "sets" ? testAsGuess(rule, log).places : evidence(rule.for, log)).filter(({ project }) => project);
  const holdsEverywhere = places.some(a => places.some(b => a.project !== b.project && a.work !== b.work));
  if (where.work === "everywhere") {
    return holdsEverywhere ? null : "a rule for everywhere needs evidence from two kinds of work in two projects, or a statement that reaches everywhere. Narrow it first.";
  }
  const projects = new Set(places.filter(({ work }) => work === where.work).map(({ project }) => project));
  if (projects.size >= 2) return null;
  const instead = holdsEverywhere ? "It held in two kinds of work, so widen it to everywhere first, or narrow it to one project." : "Narrow it to one project first.";
  return `a rule for ${place(where)} needs evidence from two projects of that kind, and this has ${projects.size}. ${instead}`;
}

const vetoProblem = (rule, state) => {
  const veto = state.vetoes.find(({ for: ids }) => rule.for.every(id => ids.includes(id)));
  return veto ? `they took back "${veto.text}" on ${veto.date}, and this rests on the same entries. It needs at least one new one.` : null;
};
const proofProblems = (rule, state, log) => [routes[rule.route](rule, log), reachProblem(rule, log), vetoProblem(rule, state)].filter(Boolean);

/* Changes */

const SHAPE = {
  add: { needs: ["status", "polarity", "text", "where", "for"], may: ["route", "replaces"] },
  cite: { needs: ["id"], may: ["for", "against"] },
  promote: { needs: ["id", "route"] },
  widen: { needs: ["id", "where"] },
  narrow: { needs: ["id", "where"] },
  doubt: { needs: ["id", "why"] },
  settle: { needs: ["id", "for"] },
  retire: { needs: ["id", "why"] },
  label: { needs: ["entry", "about"] },
  seen: { needs: ["why"] },
};
const given = value => value !== undefined && value !== null;
const oneOf = options => value => (options.includes(value) ? [] : [`must be ${options.slice(0, -1).join(", ")} or ${options.at(-1)}.`]);
const someText = value => (isText(value) ? [] : ["must be text."]);

function entriesCheck(ids, { log }) {
  if (!Array.isArray(ids) || !ids.length) return ['must be a list of entry ids, such as ["e_0042"].'];
  return ids.flatMap(id => {
    const entry = log.byId.get(id);
    if (!entry) return [`${id} isn't in the log. Use an id that stats printed.`];
    const why = weakness(entry, log);
    return why ? [`${id} can't be evidence, because ${why}.`] : [];
  });
}
const ruleCheck = (id, { state }) => (state.rules.some(rule => rule.id === id) ? [] : [`${id} doesn't exist. Run show for the ids.`]);

const CHECKS = {
  status: oneOf(["guess", "rule"]),
  polarity: oneOf(["like", "avoid"]),
  route: oneOf(ROUTES),
  why: someText,
  text(value) {
    if (!isText(value) || value.includes("\n")) return ["must be one line of text."];
    const length = words(value).length;
    return length > MAX.text ? [`has ${length} words, and ${MAX.text} is the most. Keep one thing and cut the rest.`] : [];
  },
  where(value, { log }) {
    const keys = Object.keys(value);
    if (keys.length === 1 && value.work && (value.work === "everywhere" || WORKS.includes(value.work))) return [];
    if (keys.length !== 1 || !value.project) return [`must be { "project": "…" }, or { "work": "…" } with everywhere or one of ${WORKS.join(", ")}.`];
    return log.entries.some(entry => entry.project === value.project) ? [] : [`names the project ${value.project}, which isn't in the log. Use the project of an entry.`];
  },
  for: entriesCheck,
  against: entriesCheck,
  id: ruleCheck,
  replaces: ruleCheck,
  entry(value, { log }) {
    const entry = log.byId.get(value);
    if (!entry) return [`${value} isn't in the log. Use an id that stats printed.`];
    return entry.reason?.how === "own-words" ? [] : [`${value} has no words of their own, so there is nothing to label.`];
  },
  about: value => (Array.isArray(value) && value.length < 3 && value.every(isAspect) ? [] : [`must be a list of at most two of ${listed(Object.keys(ASPECTS))}. Send [] if none fits.`]),
};

function shapeProblems(change, context) {
  if (!Object.hasOwn(SHAPE, change?.do)) return [`.do: must be one of ${Object.keys(SHAPE).join(", ")}.`];
  const shape = SHAPE[change.do];
  const allowed = [...new Set([...shape.needs, ...(shape.may ?? []), "why"])];
  return [
    ...shape.needs.filter(key => !given(change[key])).map(key => `.${key}: is missing. ${change.do} needs ${listed(shape.needs)}.`),
    ...Object.keys(change).filter(key => key !== "do" && !allowed.includes(key)).map(key => `.${key}: isn't part of ${change.do}. It takes ${listed(allowed)}.`),
    ...allowed.filter(key => given(change[key])).flatMap(key => CHECKS[key](change[key], context).map(problem => `.${key}: ${problem}`)),
  ];
}

const width = where => (where.project ? 0 : where.work === "everywhere" ? 2 : 1);
const wrongStatus = (rule, hints = {}) => `${rule.id} is ${STATUS[rule.status]}. ${hints[rule.status] ?? "If there is new evidence, add it again as a guess."}`;

function cite(rule, side, ids) {
  const other = side === "for" ? "against" : "for";
  const both = ids.filter(id => rule[other].includes(id));
  if (both.length) return [`${listed(both)} already counts ${other} ${rule.id}. One entry can't do both.`];
  rule[side] = [...new Set([...rule[side], ...ids])];
  return [];
}

/** Two projects about one subject can look like proof for everything, so the agent has to look at the subjects. */
function subjectsBehind(rule, log) {
  if (rule.where.work !== "everywhere" || !["twice", "finished"].includes(rule.route)) return "";
  const subjects = [...new Set(evidence(rule.for, log).map(entry => entry.subject).filter(Boolean))];
  return ` It rests on ${listed(subjects)}. If those are really one subject, \`narrow\` it back to where it was.`;
}

/** Words that became a rule are always shown, because a wrong quote is the one mistake this file can't catch. */
function quotes(rule, log) {
  const said = evidence(rule.for, log).filter(entry => entry.reason?.how === "own-words" && !entry.answer).map(entry => `"${entry.reason.text}"`);
  return said.length ? `, from ${listed(said)}` : "";
}
const sides = rule => `(${rule.polarity}, ${place(rule.where)})`;
const became = { standing: "they said so", finished: "two builds agreed", twice: "the same reason held in two projects", sets: "it kept predicting which sets they keep" };
const newRule = (rule, log) => `${rule.id} is now a rule ${sides(rule)}, because ${became[rule.route]}${quotes(rule, log)}: ${rule.text}${subjectsBehind(rule, log)}`;

function replaceProblems(rule, old, log) {
  if (old.status === "retired") return [`${old.id} is already retired. Leave out replaces.`];
  if (old.status === "guess") return [];
  if (rule.status === "guess") return [`a guess can't replace ${old.id}, because that one is proven. Cite the new evidence against it instead.`];
  if (!isInside(old.where, rule.where, log)) return [`${old.id} applies ${applies(old.where)} and this one ${applies(rule.where)}, so leave out replaces. The narrower rule wins in its own place.`];
  if (unbeaten(evidence(rule.for, log), evidence(old.for, log), log).length) return [];
  return [`${old.id} rests on evidence that is newer or stronger than this. Cite this against it instead.`];
}

/* Each one changes the draft and returns { line }, or { problems }. The caller throws the draft away if anything failed. */
const CHANGE = {
  add(change, { state, log, date }) {
    const isRule = change.status === "rule";
    const old = given(change.replaces) ? state.rules.find(rule => rule.id === change.replaces) : null;
    const rule = {
      id: `g_${String(state.last_id + 1).padStart(3, "0")}`, status: change.status, route: change.route ?? null, polarity: change.polarity,
      text: change.text.trim(), where: change.where, for: [...new Set(change.for)], against: [],
      made: date, tests_from: log.last, rule_since: isRule ? log.last : null, doubt_since: null, settled: null,
      replaces: old?.id ?? null, history: [],
    };
    const same = state.rules.find(other => other !== old && other.status !== "retired" && other.polarity === rule.polarity && plain(other.text) === plain(rule.text) && place(other.where) === place(rule.where));
    const problems = [
      ...(same ? [`${same.id} already says this. Cite the entries there instead.`] : []),
      ...(isRule && !rule.route ? ["a rule needs a route. Use standing, finished or twice, or add it as a guess."] : []),
      ...(!isRule && rule.route ? ["a guess has no route. Leave it out, and promote the guess when it passes one."] : []),
      ...(isRule && rule.route ? proofProblems(rule, state, log) : [vetoProblem(rule, state)].filter(Boolean)),
      ...(old ? replaceProblems(rule, old, log) : []),
    ];
    if (problems.length) return { problems };
    state.last_id += 1;
    state.rules.push(rule);
    if (old) Object.assign(old, { status: "retired", history: [...old.history, { date, what: `Replaced by ${rule.id}` }] });
    const replaced = old ? ` It replaces ${old.id}: ${old.text}` : "";
    return { rule, isNewRule: isRule, what: isRule ? `Added as a rule by the ${rule.route} route` : "Added as a guess", line: (isRule ? newRule(rule, log) : `${rule.id} is a new guess ${sides(rule)}: ${rule.text}`) + replaced };
  },
  cite(change, { rule }) {
    if (rule.status === "retired") return { problems: [wrongStatus(rule)] };
    if (!given(change.for) && !given(change.against)) return { problems: ["cite needs for, against or both."] };
    const sides = ["for", "against"].filter(side => given(change[side]));
    const problems = sides.flatMap(side => cite(rule, side, change[side]));
    const what = `Cited ${sides.map(side => `${listed(change[side])} ${side} it`).join(" and ")}`;
    return problems.length ? { problems } : { rule, what, line: `${rule.id}: ${what[0].toLowerCase()}${what.slice(1)}.` };
  },
  promote(change, { rule, state, log }) {
    if (rule.status !== "guess") return { problems: [wrongStatus(rule, { rule: "It doesn't need promoting.", doubt: "Use settle, with new evidence." })] };
    Object.assign(rule, { status: "rule", route: change.route, rule_since: log.last });
    const problems = proofProblems(rule, state, log);
    return problems.length ? { problems } : { rule, isNewRule: true, what: `Became a rule by the ${change.route} route`, line: newRule(rule, log) };
  },
  widen(change, { rule, state, log }) {
    if (rule.status === "retired" || rule.status === "doubt") return { problems: [wrongStatus(rule, { doubt: "Settle it before you widen it." })] };
    if (width(change.where) <= width(rule.where)) return { problems: [`${rule.id} applies ${applies(rule.where)}, and ${place(change.where)} isn't wider.`] };
    rule.where = change.where;
    const problems = rule.status === "rule" ? proofProblems(rule, state, log) : [];
    return problems.length ? { problems } : { rule, what: `Widened to ${place(rule.where)}`, line: `${rule.id} now applies more widely, ${applies(rule.where)}: ${rule.text}${rule.status === "rule" ? subjectsBehind(rule, log) : ""}` };
  },
  narrow(change, { rule }) {
    if (rule.status === "retired") return { problems: [wrongStatus(rule)] };
    if (width(change.where) >= width(rule.where)) return { problems: [`${rule.id} applies ${applies(rule.where)}, and ${place(change.where)} isn't narrower.`] };
    rule.where = change.where;
    return { rule, what: `Narrowed to ${place(rule.where)}`, line: `${rule.id} now applies less widely, ${applies(rule.where)}: ${rule.text}` };
  },
  doubt(change, { rule, log }) {
    if (rule.status !== "rule") return { problems: [wrongStatus(rule, { guess: "Retire it if the evidence is against it.", doubt: "Settle or retire it." })] };
    if (isSaid(rule, log) && !unbeaten(openAgainst(rule, log), evidence(rule.for, log), log).length) {
      return { problems: [`${rule.id} is something they said, and nothing newer and as strong is cited against it where it applies. Ask them if it is still true, and save the answer as a standing note.`] };
    }
    Object.assign(rule, { status: "doubt", doubt_since: log.last });
    return { rule, what: `In doubt: ${change.why}`, line: `${rule.id} is in doubt: ${change.why}` };
  },
  settle(change, { rule, state, log }) {
    if (rule.status !== "doubt") return { problems: [wrongStatus(rule, { guess: "Only a rule in doubt can be settled.", rule: "It isn't in doubt." })] };
    if (!change.for.some(id => isAfter(id, rule.doubt_since)) && !isCleared(rule, log)) return { problems: ["Settling needs something new, and all of this was logged before the doubt."] };
    const problems = [...cite(rule, "for", change.for), vetoProblem(rule, state)].filter(Boolean);
    if (problems.length) return { problems };
    Object.assign(rule, { status: "rule", settled: log.last, rule_since: log.last, doubt_since: null });
    return { rule, what: `Held, because of ${listed(change.for)}`, line: `${rule.id} held, and is a rule again: ${rule.text}` };
  },
  retire(change, { rule }) {
    if (rule.status === "retired") return { problems: [wrongStatus(rule)] };
    rule.status = "retired";
    return { rule, what: `Retired: ${change.why}`, line: `${rule.id} is retired, because: ${change.why}` };
  },
  label({ entry, about }, { state, log }) {
    state.labels = { ...state.labels, [entry]: [...new Set(about)] };
    return { line: `"${log.byId.get(entry).reason.text}" is about ${listed(about) || "none of the aspects"}.` };
  },
  seen(change, { state, log }) {
    state.seen = log.last;
    return { line: `Everything up to ${log.last ?? "here"} is marked as read: ${change.why}` };
  },
};

/** A statement can say more than the rule it was cited for. Nothing else would tell the agent that a part is missing. */
function saidMore(rule, ids, log) {
  const more = statements({ for: ids }, log).find(entry => !isInside(reachOf(entry), rule.where, log));
  if (!more || rule.status === "retired") return [];
  const reach = reachOf(more);
  const wider = width(reach) > width(rule.where) ? reach : EVERYWHERE;
  const add = width(reach) > width(rule.where) ? "" : ", or `add` a rule there if they meant only that";
  return [`${more.id} applies ${applies(reach)}, and ${rule.id} doesn't. If they meant more, \`widen\` it to ${JSON.stringify(wider)}${add}.`];
}

/** Tries every change on a copy, so one bad change can't leave half of the others behind. */
export function applyChanges(before, log, changes, date) {
  const state = structuredClone(before);
  const lines = [];
  let hasQuotes = false;
  const problems = changes.flatMap((change, index) => {
    const at = `changes[${index}]`;
    const wrong = shapeProblems(change, { state, log });
    if (wrong.length) return wrong.map(problem => at + problem);
    const result = CHANGE[change.do](change, { state, log, date, rule: state.rules.find(rule => rule.id === change.id) });
    if (result.problems) return result.problems.map(problem => `${at}: ${problem}`);
    result.rule?.history.push({ date, what: result.what });
    lines.push(result.line);
    hasQuotes ||= Boolean(result.isNewRule && quotes(result.rule, log));
    return [];
  });
  if (!problems.length) {
    const cited = changes.filter(change => change.do === "cite" && change.for);
    lines.push(...cited.flatMap(change => saidMore(state.rules.find(rule => rule.id === change.id), change.for, log)));
  }
  const open = state.rules.filter(rule => rule.status === "guess").length;
  if (open > MAX.guesses) problems.push(`That makes ${open} open guesses, and ${MAX.guesses} is the most. Retire the ones with the weakest evidence.`);
  state.curated = log.last;
  return { state, lines, problems, hasQuotes };
}

/** What they press on the taste page is a statement of their own, so no route or limit stands in its way. */
export function applyAnswer(state, log, { id, answer, entry, project, date }) {
  const rule = state.rules.find(one => one.id === id);
  const keep = where => {
    rule.for.push(entry);
    Object.assign(rule, { status: "rule", route: "standing", where, rule_since: log.last, doubt_since: null });
  };
  const say = (what, line) => {
    rule.history.push({ date, what });
    return line;
  };
  if (answer === "true") {
    keep(rule.where);
    return say("They said it is still true", `${id} is still true and applies ${applies(rule.where)}: ${rule.text}`);
  }
  if (answer === "here" && project) {
    keep({ project });
    return say(`They said it only holds for ${project}`, `${id} now applies ${applies(rule.where)}: ${rule.text}`);
  }
  if (answer === "here") {
    rule.status = "retired";
    return say("They said it only holds for one private project", `${id} no longer applies to other work. This project is private, so add it to DIRECTION.md yourself: ${rule.text}`);
  }
  state.vetoes.push({ text: rule.text, for: [...rule.for], date, by: "answer" });
  rule.against.push(entry);
  rule.status = "retired";
  return say("They said it is wrong", `${id} was wrong and is gone: ${rule.text}`);
}

/** Going back also has to stop the same thing from returning on the same evidence. */
export function undoTo(before, now, date) {
  const was = id => before.rules.find(rule => rule.id === id);
  const returned = now.rules.filter(rule => {
    const old = was(rule.id);
    if (rule.status === "retired" || rule.status === "doubt") return false;
    return !old || (rule.status === "rule" && old.status !== "rule") || width(rule.where) > width(old.where);
  });
  const vetoes = returned.map(rule => ({ text: rule.text, for: [...rule.for], date, by: "undo" }));
  const state = { ...before, last_id: now.last_id, vetoes: [...before.vetoes, ...now.vetoes.filter(veto => veto.by === "undo" && !before.vetoes.some(old => sameVeto(old, veto))), ...vetoes] };
  const lines = now.rules.flatMap(rule => {
    const old = was(rule.id);
    if (!old) return rule.status === "retired" ? [] : [`${rule.id} is gone, and can't return without new evidence: ${rule.text}`];
    if (old.status !== rule.status) return [`${rule.id} is ${STATUS[old.status]} again: ${rule.text}`];
    if (place(old.where) !== place(rule.where)) return [`${rule.id} applies ${applies(old.where)} again: ${rule.text}`];
    return [];
  });
  return { state, lines };
}
const sameVeto = (a, b) => a.text === b.text && a.date === b.date && a.for.join() === b.for.join();

/* TASTE.md */

const HEAD = `# Taste

What this person likes and avoids, learned from their own words and choices. Read it before you design or change anything visual.

When two things disagree, this order wins: what they say now, the project's DIRECTION.md, the project's design system, then this file. Here, a line for one kind of work wins over a line for everywhere.

A script writes this file, so don't edit it by hand. \`show\` with an id prints the words and pictures behind a line.`;
const TESTING = "**These are guesses, not proven. Do not follow them when you build.** They are here so the next search can test them.";

/** Strongest first: what they said, then what builds and reasons proved, then what sets predicted. */
function byStaying(log) {
  const newest = rule => evidence(rule.for, log).map(entry => entry.date).sort().at(-1) ?? "";
  const byRecord = (a, b) => (a.route === "sets" ? testAsGuess(a, log).numbers.p - testAsGuess(b, log).numbers.p : 0);
  const byRoute = rule => (isSaid(rule, log) ? 0 : ROUTES.indexOf(rule.route));
  return (a, b) => byRoute(a) - byRoute(b) || byRecord(a, b) || newest(b).localeCompare(newest(a));
}

function writePage(rules, testing, left) {
  const section = (title, lines) => `## ${title}\n\n${lines.length ? lines.join("\n") : "Nothing yet."}`;
  const likes = rules.filter(rule => rule.polarity === "like");
  const everywhere = rule => rule.where.work === "everywhere";
  const tag = rule => (rule.where.project || everywhere(rule) ? rule.id : `${rule.id}, ${place(rule.where)}`);
  const line = rule => `- ${rule.text} (${rule.id})`;
  const kinds = WORKS.map(work => [work, likes.filter(rule => rule.where.work === work)]).filter(([, group]) => group.length);
  const kind = ([work, group]) => `### ${place({ work }).replace(/^./, first => first.toUpperCase())}\n\n${group.map(line).join("\n")}\n`;
  const maybe = rule => (rule.status === "doubt" ? "No longer sure" : rule.polarity === "like" ? "Maybe likes" : "Maybe avoids");
  return [
    HEAD,
    ...(left ? [`The page is full, so ${count(left, "line")} didn't fit. \`show\` prints them all.`] : []),
    section("Everywhere", likes.filter(everywhere).map(line)),
    section("By kind of work", kinds.map(kind)).trimEnd(),
    section("Never", rules.filter(rule => rule.polarity === "avoid").map(rule => `- ${rule.text} (${tag(rule)})`)),
    section("Testing now", testing.length ? [`${TESTING}\n`, ...testing.map(rule => `- ${maybe(rule)}: ${rule.text} (${tag(rule)})`)] : []),
  ].join("\n\n") + "\n";
}

/** Only what reaches beyond one project. When it is full, what isn't proven leaves before what is. */
export function tastePage(state, log) {
  const proven = state.rules.filter(rule => rule.status === "rule" && !rule.where.project).sort(byStaying(log));
  const testing = [...state.rules.filter(rule => rule.status === "doubt" && !rule.where.project), ...state.rules.filter(rule => rule.status === "guess")];
  const all = proven.length + testing.length;
  let rules = proven.slice(0, MAX.rules);
  let guesses = testing;
  const write = () => writePage(rules, guesses, all - rules.length - guesses.length);
  while (words(write()).length > MAX.words) {
    if (guesses.length) guesses = guesses.slice(0, -1);
    else rules = rules.slice(0, -1);
  }
  const text = write();
  return { text, rules: rules.length, words: words(text).length };
}
