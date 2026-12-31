/*
 * What this person looks for, and how well the agent guesses it.
 *
 * Every reason on the page is about one aspect, such as "amount" or "light". Before a step opens, the agent writes down in secret
 * which one they would give. Their answers are then counted against that, and against luck. Nothing here is stored: it is worked out
 * from the log each time, so a corrected entry is out at once.
 */
import { ASPECTS, count, isAspect } from "./common.mjs";
import { isAgreeing, weakness } from "./rules.mjs";

/** How many of the last guesses the record shows. */
const LAST = 12;
/** A guess about one aspect is shown first once this many of the last ones about it were right. */
const TRIES = 8;
const RIGHT = 5;
/** One in this many is still asked openly afterwards, or nobody would notice when the guesses go wrong. */
export const CHECK_EVERY = 4;
/**
 * With this many aspects to look at, one of them often stands out by luck. In a simulation, one person in four who had no
 * preference seemed to have one at the first level, and one in thirty at the second. So the first is only ever a "maybe".
 */
const MAYBE = 0.05;
const SURE = 0.01;
/** With fewer answers than this in one kind of work, every kind of work counts. */
const ENOUGH_HERE = 10;

const sum = numbers => numbers.reduce((total, number) => total + number, 0);

/** The chance of at least `hits` when every try has its own chance. */
export function chanceOf(hits, chances) {
  let ways = [1];
  for (const p of chances) ways = [...ways, 0].map((_, n) => (ways[n] ?? 0) * (1 - p) + (ways[n - 1] ?? 0) * p);
  return sum(ways.slice(hits));
}

/**
 * Every answer with a reason, oldest first. `gave` holds the aspects they named, by pressing a reason or in their own words.
 * Their own words have none until an agent has read them and applied a label.
 */
export function answersIn(log, labels = {}) {
  return log.entries.flatMap(entry => {
    const { id, type, work, result, reason, guess } = entry;
    if (weakness(entry, log) || type === "line" || !reason || entry.answer) return [];
    const isOwn = reason.how === "own-words";
    const picked = reason.picked ?? (isOwn ? [] : reason.text.split("; "));
    const aspectOf = text => reason.aspects?.[reason.offered.indexOf(text)];
    const pressed = picked.map(aspectOf).filter(isAspect);
    const said = labels[id] ?? [];
    // "The jars one, definitely" says which, not why.
    if (isOwn && !reason.aspects && labels[id] && !said.length) return [];
    return [{
      id, work, result, words: isOwn ? reason.text : "", pressed, said, gave: [...new Set([...pressed, ...said])],
      offered: reason.aspects ?? [], guess: guess ?? null, led: Boolean(entry.led), agrees: isAgreeing(entry), unread: isOwn && !Object.hasOwn(labels, id),
    }];
  });
}

/** Only an answer they gave without seeing the guess tests it, and only once it is known what they meant. */
const isTest = ({ guess, led, unread, offered }) => Boolean(guess) && !led && !unread && offered.length > 0;

/** How often the guess was right, over the last answers, how often luck would have been, and which guesses can be trusted by now. */
export function guessRecord(answers, leads = []) {
  const tests = answers.filter(isTest);
  const isTrusted = ({ aspect }) => tests.filter(({ guess }) => guess === aspect).slice(-TRIES).filter(({ gave }) => gave.includes(aspect)).length >= RIGHT;
  const last = tests.slice(-LAST);
  const chances = last.map(({ gave, offered }) => gave.filter(aspect => offered.includes(aspect)).length / offered.length);
  const right = last.filter(({ gave, guess }) => gave.includes(guess)).length;
  return {
    of: last.length, all: tests.length, right, luck: Number(sum(chances).toFixed(1)),
    listed: last.filter(({ gave, offered }) => gave.some(aspect => offered.includes(aspect))).length,
    trusted: leads.filter(isTrusted).map(({ aspect }) => aspect),
  };
}

/** For each aspect: how often it was offered, how often they gave it, and whether that is more than luck. */
export function lookFor(answers) {
  // Agreeing with a guess they were shown proves nothing. Giving another reason instead does.
  const usable = answers.filter(({ agrees, unread, gave, offered }) => !agrees && !unread && (gave.length || offered.length));
  return Object.keys(ASPECTS).map(aspect => {
    const chances = usable.map(({ pressed, said, offered }) => {
      const listed = offered.includes(aspect) ? pressed.length / offered.length : 0;
      return Math.max(listed, said.length / Object.keys(ASPECTS).length);
    });
    const gave = usable.filter(answer => answer.gave.includes(aspect));
    const likes = gave.filter(({ result }) => result !== "dislike").length;
    const chance = gave.length < 3 ? 1 : chanceOf(gave.length, chances);
    return {
      aspect, offered: usable.filter(({ offered }) => offered.includes(aspect)).length, gave: gave.length, likes, dislikes: gave.length - likes,
      luck: Number(sum(chances).toFixed(1)), said: gave.filter(({ said }) => said.includes(aspect)).map(({ words }) => words).slice(-2),
      leads: chance < SURE, leans: chance >= SURE && chance < MAYBE,
    };
  });
}

/** Everything known about one person, for one kind of work when there is enough of it. */
export function learned(log, labels, work) {
  const all = answersIn(log, labels);
  const here = all.filter(answer => answer.work === work);
  const isHere = here.filter(({ unread }) => !unread).length >= ENOUGH_HERE;
  const answers = isHere ? here : all;
  const aspects = lookFor(answers);
  const byLuck = list => list.sort((a, b) => b.gave / (b.luck || 1) - a.gave / (a.luck || 1));
  const leads = byLuck(aspects.filter(({ leads }) => leads));
  const tips = log.entries.filter(({ type }) => type === "tip");
  return {
    work: isHere ? work : null,
    answers: answers.filter(({ unread }) => !unread).length,
    unread: all.filter(({ unread }) => unread).map(({ id, words }) => ({ id, words })),
    leads,
    leans: byLuck(aspects.filter(({ leans }) => leans)),
    given: aspects.filter(({ gave }) => gave).sort((a, b) => b.gave - a.gave),
    never: aspects.filter(({ gave }) => !gave),
    // A detail they turned down is for that kind of work. In another one it may matter.
    declined: [...new Set(tips.filter(tip => tip.result === "pass" && tip.work === work).map(({ aspect }) => aspect))],
    guesses: guessRecord(all, leads),
    fresh: log.entries.filter(entry => entry.type === "set" && entry.new && !weakness(entry, log)).map(({ name, result }) => ({ name, kept: result === "keep" })),
    shown: [...new Set(log.entries.filter(({ type }) => type === "set").map(({ name }) => name))].slice(-30),
  };
}

const quoted = said => (said.length ? `. In their words: ${said.map(text => `"${text}"`).join(", ")}` : "");
const line = ({ aspect, gave, offered, luck, said, dislikes }) => `  ${aspect}: ${count(gave, "time")}, and by luck about ${luck}. Offered ${count(offered, "time")}${dislikes ? `. ${dislikes} of them against a picture` : ""}${quoted(said)}`;

/** What `show` tells the agent before it searches. */
export function learnedText({ work, answers, leads, leans, given, never, declined, guesses, fresh, shown }) {
  if (!answers) return "What they look for: nothing yet. Guess anyway, so there is something to learn from.";
  const others = given.filter(({ leads, leans }) => !leads && !leans);
  const passed = never.filter(({ offered }) => offered).sort((a, b) => b.offered - a.offered), unasked = never.filter(({ offered }) => !offered);
  const { of, right, luck, listed, trusted } = guesses;
  return [
    `What they look for, from ${count(answers, "reason")}${work ? ` in ${work}` : ""}:`,
    ...(leads.length ? leads.map(line) : ["  Nothing stands out clearly yet."]),
    ...(leans.length ? ["Maybe, but it could still be luck:", ...leans.map(line)] : []),
    ...(others.length ? ["Also given, but no more often than luck:", ...others.map(line)] : []),
    ...(passed.length ? [`Offered, but never given: ${passed.map(({ aspect, offered }) => `${aspect} (${count(offered, "time")})`).join(", ")}.`] : []),
    ...(unasked.length ? [`Never offered, so nobody knows: ${unasked.map(({ aspect }) => aspect).join(", ")}.`] : []),
    ...(declined.length ? [`They turned down a tip about ${declined.join(", ")} for this kind of work.`] : []),
    of
      ? `Your guesses of their reason: right ${right} of the last ${of}, and by luck ${luck}. Their reason was on the list ${listed} of ${of} times.${trusted.length ? ` About ${trusted.join(" and ")} you are right often enough that the page shows your guess first.` : ""}`
      : "None of your guesses has been tested yet.",
    ...(fresh.length ? [`New to them: kept ${fresh.filter(({ kept }) => kept).length} of ${fresh.length} (${fresh.slice(-5).map(({ name, kept }) => `${name}, ${kept ? "kept" : "passed"}`).join("; ")}).`] : []),
    ...(shown.length ? [`Shown before: ${shown.join("; ")}.`] : []),
  ].join("\n");
}
