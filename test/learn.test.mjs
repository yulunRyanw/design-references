/* What this person looks for, how good the guesses are, and what the page does with it. Everything here is made up. */
import assert from "node:assert/strict";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ASPECTS, Refusal } from "../skills/design-references/lib/common.mjs";
import { answersIn, chanceOf, guessRecord, learned, learnedText, lookFor } from "../skills/design-references/lib/learn.mjs";
import { indexLog, strength } from "../skills/design-references/lib/rules.mjs";
import { checkStep, checkTip, flat } from "../skills/design-references/lib/steps.mjs";
import { FIRST, brief, browser, firstSets, gaps, makeProject, picture, set, until } from "./session.helpers.mjs";

const wait = { timeout: 20_000 };
const OFFERED = ["amount", "light", "material"];
let made = 0;
/** One like in the log: what was offered, what they picked, and what was guessed. */
const like = (picked, { guess = "amount", offered = OFFERED, ...more } = {}) => {
  made += 1;
  const texts = offered.map(aspect => `${aspect} reason ${made}`);
  return {
    id: `e_${String(made).padStart(4, "0")}`, key: `x/${made}`, who: "me", type: "picture", picture: `p${made}`, shows: "x", result: "like", work: "product-ui", project: "tide-0001", date: "2026-03-01", session: 1, round: 1, subject: "tide app",
    reason: { text: texts[offered.indexOf(picked)], how: "picked", offered: texts, aspects: offered }, guess, ...more,
  };
};
const words = (text, more = {}) => {
  const entry = like("amount", more);
  return { ...entry, reason: { ...entry.reason, text, how: "own-words" } };
};
const log = entries => indexLog(entries);
const times = (n, make) => Array.from({ length: n }, (_, index) => make(index));

test("the chance of at least this many hits is exact", () => {
  const byHand = (hits, chances) => {
    let total = 0;
    for (let all = 0; all < 2 ** chances.length; all++) {
      const hit = chances.map((_, index) => Boolean(all & (1 << index)));
      if (hit.filter(Boolean).length >= hits) total += hit.reduce((product, isHit, index) => product * (isHit ? chances[index] : 1 - chances[index]), 1);
    }
    return total;
  };
  const chances = [1 / 3, 1 / 3, 2 / 3, 1 / 4, 0];
  for (let hits = 0; hits <= 6; hits++) assert.ok(Math.abs(chanceOf(hits, chances) - byHand(hits, chances)) < 1e-12, `${hits} hits`);
});

test("a preference has to be more than luck", () => {
  const same = answersIn(log(times(6, () => like("amount"))));
  const [amount] = lookFor(same);
  assert.deepEqual([amount.aspect, amount.gave, amount.offered, amount.luck, amount.leads], ["amount", 6, 6, 2, true]);
  const even = lookFor(answersIn(log(times(12, index => like(OFFERED[index % 3])))));
  assert.ok(even.every(({ leads, leans }) => !leads && !leans));
  const four = lookFor(answersIn(log(times(4, index => like(index < 3 ? "amount" : "light")))));
  assert.equal(four[0].leads, false, "three of four could be luck");
});

test("their own words count once somebody has said what they are about", () => {
  const entry = words("way too much of everything");
  const before = learned(log([entry]), {});
  assert.deepEqual([before.answers, before.unread, before.guesses.of], [0, [{ id: entry.id, words: "way too much of everything" }], 0]);
  const after = learned(log([entry]), { [entry.id]: ["amount"] });
  assert.deepEqual([after.answers, after.unread, after.guesses.right, after.guesses.of], [1, [], 1, 1]);
  const other = learned(log([entry]), { [entry.id]: ["feeling"] });
  assert.deepEqual([other.guesses.right, other.guesses.of, other.guesses.listed], [0, 1, 0], "their reason wasn't on the list, so the guess was wrong");
  assert.equal(learned(log([entry]), { [entry.id]: [] }).answers, 1, "none fits is an answer too");
  const { aspects, offered, ...bare } = entry.reason;
  assert.equal(learned(log([{ ...entry, type: "note", reason: bare }]), { [entry.id]: [] }).answers, 0, "but not when it says which one, and not why");
});

test("agreeing with a guess they were shown teaches nothing, and giving another reason does", () => {
  const agreed = { ...like("amount"), led: true }, other = { ...like("light"), led: true };
  const answers = answersIn(log([agreed, other]));
  assert.deepEqual(answers.map(({ agrees }) => agrees), [true, false]);
  assert.equal(guessRecord(answers).of, 0, "neither tests the guess");
  const looks = lookFor(answers);
  assert.deepEqual(looks.filter(({ gave }) => gave).map(({ aspect }) => aspect), ["light"]);
  assert.deepEqual([strength(agreed, log([agreed])), strength(other, log([other]))], [5, 4], "it is a like with no reason of its own");
});

test("a guess is trusted once it was right often, and no longer when it stops being right", () => {
  const good = times(8, () => like("amount"));
  assert.deepEqual(learned(log(good), {}, "product-ui").guesses.trusted, ["amount"]);
  const lead = [{ aspect: "amount" }];
  const wrong = times(4, () => like("light"));
  assert.deepEqual(guessRecord(answersIn(log([...good, ...wrong])), lead).trusted, [], "4 of the last 8 is too few");
  assert.deepEqual(guessRecord(answersIn(log(good.slice(0, 4))), lead).trusted, [], "4 tries are too few");
  assert.deepEqual(guessRecord(answersIn(log(good)), []).trusted, [], "only for something they clearly look for");
});

test("one kind of work counts by itself once there is enough of it", () => {
  const app = times(10, () => like("amount")), site = times(3, () => like("light", { work: "marketing-site" }));
  const here = learned(log([...app, ...site]), {}, "product-ui"), there = learned(log([...app, ...site]), {}, "marketing-site");
  assert.deepEqual([here.work, here.answers, there.work, there.answers], ["product-ui", 10, null, 13]);
});

test("what show prints can be read without a manual", () => {
  assert.match(learnedText(learned(log([]), {})), /^What they look for: nothing yet\./);
  const text = learnedText(learned(log([...times(8, () => like("amount")), like("light")]), {}, "product-ui"));
  assert.match(text, /^What they look for, from 9 reasons:\n {2}amount: 8 times, and by luck about 3\. Offered 9 times/);
  assert.match(text, /Offered, but never given: material \(9 times\)\.\nNever offered, so nobody knows: layout, size/);
  assert.match(text, /Your guesses of their reason: right 8 of the last 9, and by luck 3\. .* About amount you are right often enough/);
});

/* What a step may hold */

const known = (more = {}) => ({ round: 1, nones: 0, weak: false, needs: ["first", "type", "color", "drawing"], openNeeds: [], more: false, again: [], pictures: Object.fromEntries(FIRST.map(id => [id, {}])), judged: new Map(), sets: [], rules: [], cwd: "/", ...more });
/** The problems, or the warnings when there are none. */
const say = work => {
  try {
    return work() ?? [];
  } catch (error) {
    if (error instanceof Refusal) return error.problems;
    throw error;
  }
};
const problemsOf = (step, more) => say(() => checkStep(step, known(more)));
const has = (list, part) => assert.ok(list.some(problem => problem.includes(part)), `Expected "${part}" in:\n${list.join("\n")}`);

test("every reason says what it is about, and every picture and set has a guess", () => {
  const step = firstSets();
  const [first, second] = step.sets[0].pictures;
  first.reasons = ["The fold cuts the name", "A line across the water", "Ink that has gone brown"];
  delete step.sets[2].pictures[0].guess;
  second.guess = "motion";
  second.reasons.mood = second.reasons.material;
  delete second.reasons.material;
  delete step.sets[1].guess;
  const problems = problemsOf(step);
  has(problems, 'sets[0].pictures[0].reasons must say what each reason is about');
  has(problems, "sets[2].pictures[0].guess must be one of the reasons beside it");
  has(problems, "sets[0].pictures[1].guess must be one of the reasons beside it: amount, light and mood");
  has(problems, "sets[0].pictures[1].reasons.mood isn't something a reason can be about");
  has(problems, "sets[1].guess must be one of the reasons beside it");
});

test("a set that is new to them needs something they look for", () => {
  const fresh = about => { const step = firstSets(); step.sets[2].new = { about, why: "From a field you haven't seen, and as empty" }; return step; };
  assert.deepEqual(problemsOf(fresh("amount"), { leads: ["amount"] }), []);
  assert.deepEqual(problemsOf(fresh("light"), { leans: ["light"] }), [], "a maybe is enough to go looking");
  has(problemsOf(fresh("amount")), "nothing stands out yet, so leave \"new\" out");
  has(problemsOf(fresh("color"), { leads: ["amount"] }), "must be something they look for (amount)");
  const wrong = firstSets();
  wrong.sets[0].new = { about: "amount", why: "It is empty" };
  has(problemsOf(wrong, { leads: ["amount"] }), 'sets[0].new is only for the set from "longshot"');
  has(problemsOf(firstSets(), { leads: ["amount"] }), "Pick a long shot that shares one of those");
  has(problemsOf(firstSets(), { leads: ["motion"] }), "c1 and c2 offer no reason about motion");
});

const tip = (more = {}) => ({ about: "motion", name: "How the number changes", why: "If it jumps, people think it broke.", take: "The number rolls to its new value", term: "animated counter", without: "c1", with: "c2", ...more });
test("a tip has to be new to them, and has to be shown", () => {
  const about = { pictures: { c1: {}, c2: {} }, given: ["light"], leads: ["amount"], declined: ["words"] };
  const refused = more => say(() => checkTip(tip(more), about));
  assert.deepEqual(refused({}), []);
  has(refused({ about: "light" }), "they gave a reason about that in this session");
  has(refused({ about: "amount" }), "which they look for already");
  has(refused({ about: "words" }), "They turned down a tip about");
  has(refused({ about: "mood" }), "tip.about must be one of");
  has(refused({ with: "nope" }), "tip.with must be the id of a picture you fetched");
  has(refused({ with: "c1" }), "are the same picture");
  has(refused({ why: "x ".repeat(120) }), "so it stays two short lines");
  has(refused({ score: 3 }), "tip.score isn't part of a tip");
});

/* The whole way, with the real script and a stand-in for the browser */

const logOf = project => readFileSync(join(project.home, "log.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line));
const keepCharts = { moved: "continue", kept: ["charts"], setNote: { charts: "the brown ink" } };
/** Someone who has answered often enough that guesses about "amount" can be trusted. */
function withHistory(project, entries = times(10, () => like("amount"))) {
  mkdirSync(project.home, { recursive: true });
  appendFileSync(join(project.home, "log.jsonl"), entries.map((entry, index) => JSON.stringify({ ...entry, id: `e_${String(index + 1).padStart(4, "0")}` }) + "\n").join(""));
}

test("a guess stays secret, is saved with the answer, and stats hides it until the words have a label", wait, async t => {
  const project = makeProject(t);
  await project.ready(FIRST);
  const sets = firstSets();
  const picked = sets.sets[0].pictures[0].reasons.light;
  const job = project.begin(["open", "-"], { input: sets });
  const page = browser(await job.url());
  const seen = JSON.stringify(await page.step());
  for (const secret of ["guess", "aspects", "first\":{", "\"light\""]) assert.ok(!seen.includes(secret), secret);
  await page.post(1, { ...keepCharts, v: { c1: 1, c2: -1 }, pick: { c1: [picked] }, note: { c2: "so many little numbers" } });
  await job.done;
  await project.answer(["finish"], { moved: "build" });
  await project.ok(["save"]);
  const [one, two] = ["c1", "c2"].map(id => logOf(project).find(({ picture }) => picture === id));
  assert.deepEqual([one.guess, one.reason.aspects[one.reason.offered.indexOf(picked)], one.led], ["amount", "light", undefined]);
  assert.deepEqual([two.guess, two.reason.how, [...two.reason.aspects].sort()], ["amount", "own-words", ["amount", "light", "material"]]);

  const stats = JSON.parse(await project.ok(["stats"]));
  const set = logOf(project).find(({ set }) => set === "charts");
  assert.deepEqual(stats.to_label, [set.id, two.id]);
  assert.ok(stats.new.length && !JSON.stringify(stats).includes('"guess":') && !JSON.stringify(stats).includes('"aspects":'));
  const apply = changes => project.run(["apply", "-"], { read_version: stats.read_version, changes });
  assert.match((await apply([{ do: "label", entry: one.id, about: ["light"] }])).err, /has no words of their own/);
  assert.match((await apply([{ do: "label", entry: two.id, about: ["mood"] }])).err, /must be a list of at most two of amount/);
  assert.match((await apply([{ do: "seen", why: "nothing yet" }])).out, new RegExp(`Still without a label: ${set.id}, ${two.id}\\.`));
  const next = JSON.parse(await project.ok(["stats"]));
  const { out } = await project.run(["apply", "-"], { read_version: next.read_version, changes: [{ do: "label", entry: two.id, about: ["amount"] }] });
  assert.match(out, /"so many little numbers" is about amount\./);
  assert.match(await project.ok(["show"]), /amount: 1 time, .*In their words: "so many little numbers"/);
  const left = async () => JSON.parse(await project.ok(["stats"])).to_label.map(line => line.slice(0, 6));
  assert.deepEqual(await left(), [set.id]);
  await project.ok(["undo"]);
  assert.deepEqual(await left(), [set.id, two.id], "a wrong label can be taken back");
});

test("once a guess is trusted the page shows it first, still asks openly at times, and asks less at the end", wait, async t => {
  const project = makeProject(t);
  withHistory(project);
  const ids = times(6, index => `c${index + 1}`);
  await project.ready([...ids, "d1", "d2", "m1", "m2"]);
  const sets = firstSets({ sets: [
    set("charts", ids, { guess: "amount" }), set("dials", ["d1", "d2"]), set("murals", ["m1", "m2"], { from: "longshot", new: { about: "amount", why: "From a field you haven't seen, and as empty" } })] });
  sets.sets[0].pictures[5] = picture("c6", { guess: "light" });
  const job = project.begin(["open", "-"], { input: sets });
  const page = browser(await job.url());
  const step = await page.step();
  assert.equal(step.step.sets[2].fresh, "From a field you haven't seen, and as empty");
  const { led } = project.session().steps[0];
  for (const id of ids) {
    const said = sets.sets[0].pictures.find(one => one.id === id).reasons.amount;
    assert.deepEqual(step.pictures[id].first, led?.[id] ? { like: said, dislike: said } : undefined, "only a guess that is trusted, and only when it isn't a check");
  }
  assert.equal(step.pictures.c6.first, undefined, "a guess about something else isn't trusted");
  const [shown] = Object.keys(led ?? {});
  await page.post(1, { moved: "continue", kept: ["charts"], seen: ["charts", "dials", "murals"], v: { c6: 1, c5: 1, ...(shown && { [shown]: 1 }) }, pick: shown ? { [shown]: [step.pictures[shown].first.like] } : {} });
  await job.done;
  const asked = project.begin(["open", "finish"]);
  const last = browser(await asked.url());
  const { step: whys } = await last.step();
  assert.deepEqual(whys.questions.map(({ ref }) => ref), ["c6"], "the kept set and c5 have a guess that is good enough");
  await last.post(2, { moved: "continue" });
  await until(async () => (await last.step()).n === 3, "the result");
  await last.post(3, { moved: "build" });
  await asked.done;
  await project.ok(["save"]);
  const saved = logOf(project);
  if (shown) assert.equal(saved.find(({ picture }) => picture === shown).led, true);
  assert.equal(saved.find(({ set }) => set === "murals").new, "amount");
  assert.equal(saved.find(({ picture, session }) => picture === "c5" && session === 1 && shown !== "c5")?.reason, undefined, "a guess is never saved as their reason");
});

test("a tip they say yes to is built, one they turn down stays away, and one they skip is only named", wait, async t => {
  const project = makeProject(t);
  const finish = async choices => {
    await project.answer(["-"], keepCharts, firstSets());
    const job = project.begin(["open", "-"], { input: { step: "finish", tip: tip() } });
    const page = browser(await job.url());
    const sent = await page.step();
    assert.deepEqual(Object.keys(sent.step.tip).sort(), ["name", "term", "why", "with", "without"], "the page doesn't get what it is about");
    assert.ok(sent.pictures.c1.src && sent.pictures.c2.src);
    await page.post(sent.n, { moved: "build", ...choices });
    const { out } = await job.done;
    await project.ok(["save"]);
    return { out, direction: readFileSync(join(project.root, "DIRECTION.md"), "utf8") };
  };
  await project.ready(FIRST);
  const yes = await finish({ tip: "yes" });
  assert.match(yes.direction.split("## Avoid")[0], /- The number rolls to its new value \(a tip you said yes to\)/i);
  assert.deepEqual(logOf(project).filter(({ type }) => type === "tip").map(({ aspect, result }) => [aspect, result]), [["motion", "agree"]]);
  await project.ok(["start", "-", "--new"], brief);
  await project.fetch(FIRST);
  const no = await finish({ tip: "no" });
  assert.doesNotMatch(no.direction, /rolls to its new value|How the number changes/);
  await project.ok(["start", "-", "--new"], brief);
  await project.fetch(FIRST);
  await project.answer(["-"], keepCharts, firstSets());
  const again = await project.run(["open", "-"], { step: "finish", tip: tip() });
  assert.match(again.err, /They turned down a tip about "motion" for this kind of work/);
  const skipped = await project.answer(["-"], { moved: "build" }, { step: "finish", tip: tip({ about: "shape" }) });
  assert.equal(skipped.tip?.answer, "none");
  assert.match(readFileSync(join(project.root, "DIRECTION.md"), "utf8").split("## Left")[1], /How the number changes: .*your agent's tip, which you haven't answered/);
});

test("a bad tip is found before the page opens, and leaving everything to the agent isn't a taste", wait, async t => {
  const project = makeProject(t);
  await project.ready(FIRST);
  await project.answer(["-"], keepCharts, firstSets());
  const check = more => project.run(["open", "-", "--check"], { step: "finish", tip: tip(more) });
  assert.match((await check({ with: "nope" })).err, /tip\.with must be the id of a picture you fetched/);
  assert.match((await check({})).out, /The tip is fine/);
  const shares = { amount: "Every one is a photo", light: "All of them are pale" };
  const gap = { need: "color", name: "Color", shares, pictures: ["c1", "c2", "d1"].map(id => picture(id)) };
  assert.match((await project.run(["open", "-", "--check"], { step: "gaps", gaps: [gap] })).err, /gaps\[0\]\.shares must be a plain list of sentences/);
});

test("what they left to the agent doesn't take another decision with it, and isn't saved as a taste", wait, async t => {
  const project = makeProject(t);
  const needs = brief.needs.map(need => (need.id === "drawing" ? { ...need, name: "How time shows", ask: "Read, or seen in the light" } : need));
  await project.ok(["start", "-"], { ...brief, needs });
  await project.fetch([...FIRST, "x1", "x2", "x3"]);
  await project.answer(["-"], keepCharts, firstSets());
  await project.run(["open", "-", "--wait", "1"], gaps("drawing", ["x1", "x2", "x3"]));
  await project.run(["choices", "-"], { chat: "eh, you pick that", leave: ["drawing"] });
  const owner = { picture: "c1", take: "Brown ink on pale paper" };
  await project.ok(["enough", "-"], { owners: { first: owner, type: owner, color: owner } });
  const plan = { settled: [], clashes: [], madeUp: [{ what: "What changes on screen when the time is up", noticed: true, picture: true }, { what: "How the time shows at night", noticed: true, picture: true }] };
  const found = await project.ok(["enough", "-"], { plan });
  assert.match(found, /What changes on screen when the time is up/);
  assert.doesNotMatch(found, /at night/, "that one is what they left");
  await project.answer(["finish"], { moved: "build" });
  await project.ok(["save"]);
  assert.ok(!logOf(project).some(({ reason }) => reason?.text.includes("you pick that")));
});

test("the instructions name every aspect the script knows, and no other", () => {
  const text = readFileSync(new URL("../skills/design-references/reasons.md", import.meta.url), "utf8");
  const named = [...text.slice(text.indexOf("| Word |"), text.indexOf("The page never shows these words")).matchAll(/^\| (`[^|]+) \|/gm)].flatMap(([, cell]) => [...cell.matchAll(/`(\w+)`/g)].map(([, name]) => name));
  assert.deepEqual(named.sort(), Object.keys(ASPECTS).sort());
  assert.ok(existsSync(new URL("../skills/design-references/lib/learn.mjs", import.meta.url)));
});
