import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import test from "node:test";
import { Refusal, readJson, readLines } from "../skills/design-references/lib/common.mjs";
import { checkStep, flat, cleanChoices, leftIn, pageStep } from "../skills/design-references/lib/steps.mjs";
import { markOf } from "../skills/design-references/lib/state.mjs";
import { FIRST, READING, SKILL, answerOf, brief, browser, firstSets, gaps, makeProject, picture, png, reading, set, sleep, until } from "./session.helpers.mjs";

const wait = { timeout: 90_000 };
const needIds = brief.needs.map(({ id }) => id);

/* start */

test("start makes the project and the session", async t => {
  const project = makeProject(t);
  const out = await project.ok(["start", "-"], { ...brief, loves: "my grandfather's barometer", private: false });
  assert.match(out, /Started session-001 in .*tide, project tide-[0-9a-f]{4}\./);
  assert.match(out, /^next: /m);
  assert.equal(readFileSync(join(project.root, ".taste/.gitignore"), "utf8"), "*\n");
  assert.ok(existsSync(join(project.root, ".taste/tmp")));
  const session = project.session();
  assert.deepEqual(session.brief, { words: brief.words, title: brief.title, work: "illustration", subject: "tide app", loves: "my grandfather's barometer" });
  assert.deepEqual(session.needs, brief.needs);
  assert.deepEqual([session.format, session.n, session.ended, session.saved, session.steps], [1, 1, null, false, []]);
  assert.match(session.key, /^[0-9a-f]{8}$/);
});

test("start lists every problem in the brief at once", async t => {
  const project = makeProject(t);
  const { code, err } = await project.run(["start", "-"], {
    title: "A title that goes on and on for much longer than sixty characters.", work: "website", subject: "", private: "yes",
    needs: [{ id: "Light", name: "Light", ask: "" }, { id: "a", name: "A", ask: "B" }, { id: "a", name: "A", ask: "B" }],
  });
  assert.equal(code, 1);
  for (const problem of [/words is missing/, /title has 66 characters/, /title ends with a period/, /work must be one of: product-ui/, /subject is missing/, /private must be/, /needs has 3/, /needs\[0\]\.id/, /needs\[0\]\.ask/, /needs\[2\]\.id "a" is used twice/]) assert.match(err, problem);
  assert.ok(!existsSync(join(project.root, ".taste")));
});

test("a brief that is private counts, even when a session is open", async t => {
  const project = makeProject(t);
  await project.ok(["start", "-"], brief);
  const isPrivate = () => readJson(join(project.root, ".taste/project.json")).private;
  const refused = await project.run(["start", "-"], { ...brief, private: true });
  assert.match(refused.err, /Session 1 is still open: "[^"]+"\. The project is private now\./);
  assert.equal(isPrivate(), true);

  const other = makeProject(t);
  await other.ok(["start", "-"], brief);
  assert.match(await other.ok(["note", "-"], { private: true }), /^This project is private now, so nothing from it will be saved outside it\./);
  assert.equal(readJson(join(other.root, ".taste/project.json")).private, true);
  assert.match(await other.ok(["save"]), /private, so nothing was saved/);
});

test("start refuses while a session is open, and --new ends it", async t => {
  const project = makeProject(t);
  await project.ok(["start", "-"], brief);
  const refused = await project.run(["start", "-"], brief);
  assert.equal(refused.code, 1);
  assert.match(refused.err, /Session 1 is still open: "A blunt tide app/);
  assert.match(refused.err, /next: .*--new/);
  assert.ok(refused.err.includes(`next: What was shown and chosen so far is in ${project.sessionDir()}: session.json, steps/ and pictures.json. Read them first.`), "another agent may be picking it up");
  assert.match(refused.err, /Skip steps marked stale, .* any step whose `moved` is null/);
  await project.ok(["start", "-", "--new"], { ...brief, private: true });
  assert.ok(project.session(1).ended);
  assert.equal(project.session(2).ended, null);
  assert.equal(readJson(join(project.root, ".taste/project.json")).private, true);
});

test("start says so when a private worktree can't mark its main checkout", { skip: process.platform === "win32" && "Windows has no chmod" }, async t => {
  const project = makeProject(t);
  const git = (...args) => execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.org", ...args], { cwd: project.root, stdio: "ignore" });
  const main = join(project.base, "main");
  git("init", main);
  git("-C", main, "commit", "--allow-empty", "-m", "first");
  git("-C", main, "worktree", "add", "--force", project.root);
  chmodSync(main, 0o555);
  try {
    assert.match(await project.ok(["start", "-"], { ...brief, private: true }), /Only this worktree is private\./);
  } finally {
    chmodSync(main, 0o755);
  }
});

test("commands say what to do when there is no session", async t => {
  const project = makeProject(t);
  for (const args of [["fetch", "-"], ["open"], ["say", "hello"], ["enough"], ["draw"]]) {
    const { code, err } = await project.run(args, { pictures: [] });
    assert.equal(code, 1, args[0]);
    assert.match(err, /No session was started here yet\.\nnext: Run `start`/);
  }
});

/* fetch, say, draw */

test("fetch prints every path and size, and can be run again", async t => {
  const project = makeProject(t);
  await project.ok(["start", "-"], brief);
  const found = { pictures: [{ id: "one", file: project.write("one.png", png(1200, 800)) }, { id: "gone", file: "nowhere.png" }] };
  const first = await project.ok(["fetch", "-"], found);
  assert.ok(first.includes(`one  ${join(project.sessionDir(), "img/one.png")}  1200 x 800`));
  assert.match(first, /gone: There is no file/);
  assert.match(await project.ok(["fetch", "-"], found), /Already here: one/);
  const none = await project.run(["fetch", "-"], { pictures: [{ id: "gone", file: "nowhere.png" }] });
  assert.equal(none.code, 1);
});

test("say changes the line, and a new step clears it", async t => {
  const project = makeProject(t);
  await project.ready(FIRST);
  await project.ok(["say", "Looking at 26\nnew pictures"]);
  assert.equal(project.session().say, "Looking at 26 new pictures");
  assert.equal((await project.run(["say", ""])).code, 1);
  assert.equal((await project.run(["say", "word ".repeat(40)])).code, 1);
  await project.ok(["open", "-", "--file"], firstSets());
  assert.equal(project.session().say, "");
});

test("draw never repeats itself in a session, and mixes in the shelf", async t => {
  const project = makeProject(t);
  await project.ok(["start", "-"], brief);
  const shelf = join(project.home, "shelf");
  mkdirSync(shelf, { recursive: true });
  writeFileSync(join(shelf, "tide-odd.png"), png());
  writeFileSync(join(shelf, "index.json"), JSON.stringify([{ id: "tide-odd", file: "tide-odd.png", thing: "An odd thing", date: "2026-01-01" }]));
  const { pairs } = JSON.parse(await project.ok(["draw"]));
  assert.equal(pairs.length, 3);
  for (let n = 0; n < 4; n++) pairs.push(...JSON.parse(await project.ok(["draw", "20"])).pairs);
  const things = pairs.flat().map(thing => thing.thing ?? thing);
  assert.equal(new Set(things).size, 166);
  const found = pairs.flat().filter(thing => thing.picture);
  assert.deepEqual(found, [{ thing: "An odd thing", picture: join(shelf, "tide-odd.png") }]);
  assert.ok(readJson(join(shelf, "index.json"))[0].used);
  assert.match((await project.run(["draw", "many"])).err, /from 1 to 20/);
});

/* Checking a step */

const known = (more = {}) => ({
  round: 1, nones: 0, weak: false, needs: needIds, openNeeds: needIds, judged: new Map([["old", {}]]), sets: ["charts"], rules: ["g_003"], cwd: "/",
  pictures: Object.fromEntries([...FIRST, ...READING, "old", "x1", "x2"].map(id => [id, {}])), ...more,
});
const problemsOf = (step, more) => {
  try {
    checkStep(step, known(more));
  } catch (error) {
    if (error instanceof Refusal) return error.problems;
    throw error;
  }
  return [];
};
const hasProblem = (problems, ...expected) => {
  for (const one of expected) assert.ok(problems.some(problem => problem.startsWith(one)), `Expected "${one}" in:\n${problems.join("\n")}`);
};

test("a good step has no problems, and warns about a need that no set settles", () => {
  assert.deepEqual(checkStep(firstSets(), known()), []);
  assert.deepEqual(checkStep(reading(), known()), []);
  const sets = firstSets();
  for (const one of sets.sets) one.settles = ["first", "type", "color"];
  assert.deepEqual(checkStep(sets, known()), ['No set settles "drawing". Search for it, unless you already did and found nothing good.']);
});

test("every bad reason is refused, with its place in the file", () => {
  const step = firstSets();
  const [first, second] = step.sets[0].pictures;
  const [third] = step.sets[1].pictures;
  first.reasons = { amount: "Too busy", light: "The mood and the light", shape: "A stunning line across the water" };
  second.reasons = { color: "Water", size: "This one goes on and on until it has far more than twelve words in it", words: "The fold cuts the name" };
  third.reasons = { amount: "the fold, cuts the NAME!", light: "The lamp only reaches one chair" };
  step.sets[1].reasons.color = "One reason more than there should be";
  step.sets[2].reasons.layout = "";
  hasProblem(problemsOf(step),
    'sets[0].pictures[0].reasons.amount "Too busy" would fit any picture.',
    'sets[0].pictures[0].reasons.shape "A stunning line across the water" uses the praise word "stunning"',
    'sets[0].pictures[1].reasons.color "Water" has 1 word.',
    'sets[0].pictures[1].reasons.size "This one goes on and on until it has far more than twelve words in it" has 16 words.',
    'sets[1].pictures[0].reasons.amount "the fold, cuts the NAME!" is the same as sets[0].pictures[1].reasons.words.',
    "sets[1].pictures[0].reasons has 2 reasons, and needs exactly 3, each about something else.",
    "sets[1].reasons has 4 reasons, and needs exactly 3, each about something else.",
    "sets[2].reasons.layout must be a sentence.");
  assert.equal(problemsOf(step).filter(problem => !problem.includes("guess")).length, 8, "“The mood and the light” has 5 words, so only the person can judge it");
});

test("words are counted in languages that don't put spaces between them", () => {
  const step = firstSets();
  step.sets[0].reasons.amount = "一束光照进黑暗的洞穴";
  assert.deepEqual(problemsOf(step), []);
  step.sets[0].reasons.amount = "水";
  hasProblem(problemsOf(step), 'sets[0].reasons.amount "水" has 1 word');
});

test("the shape of a sets step is checked", () => {
  const step = firstSets({ shelf: ["never"] });
  Object.assign(step.sets[0], { id: "Charts!", from: "elsewhere", settles: ["taste"], fits: ["g_003", "g_999"], breaks: ["g_003"], name: "" });
  step.sets[1].id = "murals";
  step.sets[1].pictures = [picture("old"), picture("m1"), picture("nothing")];
  hasProblem(problemsOf(step), 'shelf[0] "never" was never fetched', "sets[0].id must be", "sets[0].name is missing", "sets[0].from must be one of: search, away, longshot, user",
    'sets[0].settles[0] "taste" isn\'t on the list of needs (first, type, color, drawing)', 'sets[0].fits[1] "g_999" isn\'t a guess or a rule', 'sets[0] has "g_003" in both',
    'sets[1].pictures[0].id "old" was already liked or disliked', 'sets[1].pictures[2].id "nothing" was never fetched', 'sets[2].id "murals" is already used by sets[1].id', 'sets[2].pictures[0].id "m1" is already in sets[1].pictures[1].id');
});

test("the first round has three to eight sets and exactly one long shot, or a reason", () => {
  const [a, b, c] = firstSets().sets;
  hasProblem(problemsOf({ step: "sets", sets: [a, c] }), 'sets has 2, and needs 3 to 8. If the search really brought fewer, say why in "few".');
  assert.deepEqual(problemsOf({ step: "sets", few: "The archive only has these two.", sets: [a, c] }), []);
  hasProblem(problemsOf({ step: "sets", sets: [a, b, { ...c, from: "search" }] }), 'sets has no set from "longshot"');
  assert.deepEqual(problemsOf({ step: "sets", no_longshot: "I can't start a fresh copy here.", sets: [a, b, { ...c, from: "search" }] }), []);
  hasProblem(problemsOf({ step: "sets", sets: [a, { ...b, from: "longshot" }, c] }), 'sets has 2 sets from "longshot"');
  assert.deepEqual(problemsOf({ step: "sets", sets: [a] }, { round: 2 }), []);
  hasProblem(problemsOf({ step: "sets", sets: Array(9).fill(a) }, { round: 2 }), "sets has 9, and needs 1 to 8.");
});

test("after None of these, one of the new sets is a far one", () => {
  const from = (...kinds) => ({ step: "sets", sets: kinds.map((kind, n) => set(`s${n}`, [FIRST[n * 2] ?? "x1", FIRST[n * 2 + 1] ?? "x2"], { from: kind })) });
  const once = { round: 2, nones: 1 };
  const twice = { round: 3, nones: 2 };
  assert.deepEqual(problemsOf(from("search", "search"), { ...once, weak: true }), []);
  hasProblem(problemsOf(from("search", "search"), once), 'They turned every set down, so one new set is from "away".');
  assert.deepEqual(problemsOf(from("search", "search", "away"), once), []);
  hasProblem(problemsOf(from("user", "search"), twice), "They turned every set down 2 times in a row. Ask for one thing they love first.");
  assert.deepEqual(problemsOf(from("search", "search", "search", "away"), twice), []);
  assert.deepEqual(problemsOf(from("user"), twice), [], "nothing is missing when the person brought it all");
  assert.deepEqual(problemsOf({ ...from("search"), no_away: "No fresh copies here." }, twice), []);
});

test("every line of a reading needs a picture that tests it", () => {
  const step = reading();
  const [one] = step.readings;
  one.pictures[2].tests = one.pictures[3].tests = "l9";
  one.lines[0].text = "This line has a lot more to say than anyone could take off with one simple click";
  one.lines[1] = { ...one.lines[1], id: "l1", from: "nowhere", picture: "none", settles: "mood" };
  hasProblem(problemsOf(step), "readings[0].lines[0].text has 17 words. Use at most 14.", 'readings[0].lines[1].id "l1" is already used', "readings[0].lines[1].from must be", "readings[0].lines[1].picture must be",
    'readings[0].lines[1].settles "mood"', "readings[0].pictures[2].tests must be the id of a line in the same reading");
  const untested = reading();
  for (const shown of untested.readings[0].pictures) shown.tests = "l1";
  hasProblem(problemsOf(untested), 'readings[0].lines[1] "l2" has no picture that tests it.');
});

test("two readings need names, their own line ids and fewer pictures", () => {
  const [one] = reading().readings;
  const half = (id, line, pictures) => ({ id, lines: one.lines.map((old, n) => ({ ...old, id: `${line}${n}` })), pictures: pictures.map((name, n) => picture(name, { tests: `${line}${n % 2}` })) });
  hasProblem(problemsOf({ step: "reading", readings: [half("a", "l", ["r1", "r2"]), half("b", "l", ["r3", "r4"])] }), "readings[0].name is missing. Two readings each need a name", 'readings[1].lines[0].id "l0" is already used');
  assert.deepEqual(problemsOf({ step: "reading", readings: [{ ...half("a", "l", ["r1", "r2"]), name: "Crowded" }, { ...half("b", "m", ["r3", "r4"]), name: "Empty" }] }), []);
});

test("gaps and unknown steps are checked", () => {
  assert.deepEqual(problemsOf(gaps("type", ["c1", "c2", "d1"])), []);
  hasProblem(problemsOf(gaps("mood", ["c1", "c2"])), "gaps[0].need must be on the list of needs", "gaps[0].pictures has 2, and needs 3 to 6.");
  hasProblem(problemsOf({ step: "taste" }), 'step must be "sets", "reading", "gaps" or "compare"');
  hasProblem(problemsOf({ step: "sets", few: "x" }), "sets is missing");
  hasProblem(problemsOf(null), "step must be");
});

test("the examples in the skill pass the script's own checks", async t => {
  const text = readFileSync(join(SKILL, "explore.md"), "utf8");
  const examples = [...text.matchAll(/```json\n([\s\S]*?)```/g)].map(([, json]) => JSON.parse(json));
  const project = makeProject(t);
  await project.ok(["start", "-"], examples.find(example => example.needs));
  const example = examples.find(example => example.reasons);
  const pictures = Object.fromEntries(example.pictures.map(({ id }) => [id, {}]));
  assert.deepEqual(problemsOf({ step: "sets", few: "An example.", no_longshot: "An example.", sets: [example] }, { needs: ["type", "color", "drawing"], pictures }), []);
});

/* What the page gets, and what it may send */

test("the page never gets what is secret", () => {
  const step = firstSets({ shelf: ["d1"], few: "SECRET", no_longshot: "SECRET", no_away: "SECRET" });
  Object.assign(step.sets[0], { fits: ["g_003"], breaks: ["g_004"], note: "SECRET" });
  const sent = JSON.stringify([pageStep(flat(step), 1), pageStep(flat(reading()), 2)]);
  for (const word of ["guess", "aspects", "from", "fits", "breaks", "shelf", "longshot", "no_away", "few", "SECRET", "g_003", "tests"]) assert.ok(!sent.includes(`"${word}"`) && !sent.includes("SECRET"), word);
  assert.deepEqual(pageStep(step, 1).sets[0].pictures, ["c1", "c2"]);
});

test("choices keep only what belongs to the step", () => {
  const step = flat(firstSets());
  const [liked] = step.sets[0].pictures[0].like;
  const clean = cleanChoices(step, {
    rev: 4, moved: "build", kept: ["dials", "charts", "nope", 3], setNote: { charts: " why ", nope: "x", dials: "y".repeat(2001) },
    v: { c1: 1, c2: 5, nope: 1 }, pick: { c1: [liked, step.sets[0].pictures[1].dislike[0], "made up", "Not sure"], c2: ["x"] }, note: { c1: "n", c2: "no vote" }, seen: "charts", evil: true, off: ["l1"],
  });
  assert.equal(clean.moved, null);
  assert.deepEqual(clean.kept, ["charts", "dials"]);
  assert.deepEqual({ ...clean.setNote }, { charts: "why" });
  assert.deepEqual({ ...clean.v }, { c1: 1 });
  assert.deepEqual({ ...clean.pick }, { c1: [liked, "Not sure"] });
  assert.deepEqual({ ...clean.note }, { c1: "n" });
  assert.deepEqual([clean.seen, clean.off, clean.evil], [[], [], undefined]);
  assert.deepEqual(cleanChoices(step, { moved: "none", kept: ["charts"] }).kept, []);
  assert.equal(cleanChoices(step, null).rev, 0);
});

/* open */

test("open shows a step, waits, and prints what they chose", wait, async t => {
  const project = makeProject(t);
  await project.ready(FIRST);
  const sets = firstSets({ shelf: ["d2"] });
  sets.sets[0].settles = [];
  for (const one of sets.sets) one.settles = one.settles.filter(id => id !== "color");
  const job = project.begin(["open", "-"], { input: sets });
  const page = browser(await job.url());
  assert.match(job.out, /Check: No set settles "color"\..*\n(.*\n)*Step 1 \(sets\) is at http/);
  await until(() => job.out.includes("No browser was opened, so give them this address"), "the line about the browser");
  const boot = await page.page();
  assert.deepEqual([boot.mode, boot.n, boot.kind, boot.round, boot.first, boot.back, boot.waiting, boot.after, boot.choices], ["live", 1, "sets", 1, true, null, false, null, null]);
  assert.match(boot.session, /^tide-[0-9a-f]{4}\/[0-9a-f]{8}$/);
  assert.equal(boot.pictures.c1.src, "img/c1.png");
  const liked = boot.pictures.c1.like[1];
  await page.post(1, { rev: 1, kept: ["charts"], seen: ["charts"] });
  await sleep(600);
  assert.equal(job.child.exitCode, null, "it waits until they move on");
  await page.post(1, { rev: 2, moved: "continue", kept: ["charts"], setNote: { charts: "the numbers" }, seen: ["charts", "dials"], v: { c1: 1, d1: -1 }, pick: { c1: [liked] }, note: { d1: "too shiny" }, brought: "https://example.org/a" });
  const answer = answerOf(await job.done);
  assert.match(answer.next, /brought something of their own/);
  delete answer.next;
  assert.deepEqual(answer, {
    step: 1, kind: "sets", round: 1, moved: "continue", kept: [{ set: "charts", words: "the numbers" }], passed: ["dials"], unseen: ["murals"],
    liked: [{ picture: "c1", picked: [liked], words: "" }], disliked: [{ picture: "d1", picked: [], words: "too shiny" }], brought: "https://example.org/a", none: null,
  });
  assert.equal((await page.step()).waiting, true);
  assert.deepEqual(answerOf(await project.run(["open"])).kept, answer.kept, "a lost answer can be printed again");
});

test("open --check says what is wrong and shows nothing", async t => {
  const project = makeProject(t);
  await project.ready(FIRST);
  const path = project.write("sets.json", firstSets());
  assert.match(await project.ok(["open", path, "--check"]), /^The file is fine\./);
  const { code, err } = await project.run(["open", "-", "--check"], { step: "sets", sets: [{}] });
  assert.equal(code, 1);
  assert.match(err, /problems:\n- sets has 1/);
  assert.match(err, /- sets\[0\]\.reasons must say what each reason is about: \{ "amount": "…", "light": "…" \}\./);
  assert.deepEqual(project.session().steps, []);
  assert.equal((await project.run(["open", "missing.json"])).code, 1);
});

test("when time runs out nothing is lost, and open carries on", wait, async t => {
  const project = makeProject(t);
  await project.ready(FIRST);
  const late = await project.run(["open", "-", "--wait", "1"], firstSets());
  assert.equal(late.code, 3);
  assert.match(late.out, /The person is still choosing on step 1 \(sets\)\. Nothing is lost\.\nnext: Run `open` again without a file/);
  const [address] = late.out.match(/http:\S+/);
  await browser(address).post(1, { moved: "continue", kept: ["charts"] });
  const answer = await project.run(["open"]);
  assert.ok(!answer.out.includes("http:"), "the answer was already there, so there is nothing to show");
  assert.deepEqual(answerOf(answer).kept, [{ set: "charts", words: "" }]);
});

test("a step file sent again carries on with the same step", wait, async t => {
  const project = makeProject(t);
  await project.ready(FIRST);
  const path = project.write("sets.json", firstSets());
  const first = await project.run(["open", path, "--wait", "1"]);
  await browser(first.out.match(/http:\S+/)[0]).post(1, { v: { c1: 1 } });
  assert.equal((await project.run(["open", path, "--wait", "1"])).code, 3);
  assert.equal(project.session().steps.length, 1);
});

test("a step they have started on is only replaced with --new", wait, async t => {
  const project = makeProject(t);
  await project.ready([...FIRST, "x1", "x2"]);
  const first = await project.run(["open", "-", "--wait", "1"], firstSets());
  const other = firstSets();
  assert.equal((await project.run(["open", "-", "--wait", "1"], other)).code, 3, "nobody had started, so it is simply replaced");
  assert.deepEqual(project.session().steps.map(({ stale, round }) => [stale, round]), [[true, 1], [false, 1]]);
  await browser(first.out.match(/http:\S+/)[0]).post(2, { v: { c1: 1 } });
  const refused = await project.run(["open", "-"], firstSets());
  assert.equal(refused.code, 1);
  assert.match(refused.err, /already started choosing on step 2 \(sets\)/);
  assert.equal((await project.run(["open", "-", "--new", "--wait", "1"], firstSets())).code, 3);
  assert.equal(project.session().steps.length, 3);
});

test("two commands that wait at once both get the answer, and it counts once", wait, async t => {
  const project = makeProject(t);
  await project.ready(FIRST);
  const one = project.begin(["open", "-"], { input: firstSets() });
  const address = await one.url();
  const two = project.begin(["open"]);
  assert.equal(await two.url(), address);
  const page = browser(address);
  await page.post(1, { moved: "continue", kept: ["charts"] });
  const answers = [answerOf(await one.done), answerOf(await two.done)];
  assert.deepEqual(answers[0], answers[1]);

  const finish = [project.begin(["open", "finish"])];
  await finish[0].url();
  finish.push(project.begin(["open"]));
  await finish[1].url();
  await page.post(2, { moved: "continue" });
  await until(async () => (await page.step()).kind === "result", "the result");
  await sleep(700);
  assert.deepEqual(project.session().steps.map(({ kind }) => kind), ["sets", "whys", "result"]);
  await page.post(3, { moved: "build" });
  for (const job of finish) assert.equal(answerOf(await job.done).moved, "build");
});

test("an older rev never replaces a newer one", wait, async t => {
  const project = makeProject(t);
  await project.ready(FIRST);
  const job = project.begin(["open", "-"], { input: firstSets() });
  const page = browser(await job.url());
  assert.deepEqual(await page.post(1, { rev: 5, kept: ["charts", "dials"] }), { status: 200, ok: true, rev: 5 });
  assert.deepEqual(await page.post(1, { rev: 4, kept: [] }), { status: 200, ok: true, rev: 5 });
  assert.deepEqual((await page.step()).choices.kept, ["charts", "dials"]);
  await page.post(1, { rev: 6, moved: "continue", kept: ["dials"] });
  assert.deepEqual(answerOf(await job.done).kept, [{ set: "dials", words: "" }]);
});

test("a changed earlier step comes first, and what came after it is out of date", wait, async t => {
  const project = makeProject(t);
  await project.ready([...FIRST, ...READING]);
  await project.answer(["-"], { rev: 3, moved: "continue", kept: ["charts"] }, firstSets());
  const page = browser(`http://127.0.0.1:${project.serverOf().port}/${project.serverOf().key}/`);

  // They change their mind while the agent writes the reading.
  await page.post(1, { rev: 4, kept: ["charts", "dials"] });
  await page.post(1, { rev: 5, moved: "continue", kept: ["dials"] });
  const held = await project.run(["open", "-"], reading());
  assert.ok(!held.out.includes("http:"));
  const answer = answerOf(held);
  assert.equal(answer.changed, true);
  assert.deepEqual(answer.kept, [{ set: "dials", words: "" }]);
  assert.match(answer.next, /^Nothing new was shown\. They went back and changed step 1\./);
  assert.equal(project.session().steps.length, 1);

  // They change it again while the reading is on the page and the agent waits.
  const job = project.begin(["open", "-"], { input: reading() });
  await job.url();
  assert.equal((await page.step()).back, 1);
  assert.equal((await page.step(1)).n, 1);
  await page.post(1, { rev: 6, moved: "continue", kept: ["charts"], setNote: { charts: "after all" } });
  const again = answerOf(await job.done);
  assert.deepEqual([again.step, again.changed, again.kept], [1, true, [{ set: "charts", words: "after all" }]]);
  assert.deepEqual(project.session().steps.map(({ kind, stale }) => [kind, stale]), [["sets", false], ["reading", true]]);
  assert.equal((await page.step()).n, 1);
  assert.equal((await page.step()).waiting, true);
});

test("ending a session drops what was made from an answer they changed since", wait, async t => {
  const project = makeProject(t);
  await project.ready([...FIRST, ...READING]);
  await project.answer(["-"], { moved: "continue", kept: ["charts"] }, firstSets());
  await project.answer(["-"], { moved: "yes" }, reading());
  await browser(`http://127.0.0.1:${project.serverOf().port}/${project.serverOf().key}/`).post(1, { rev: 2, moved: "continue", kept: ["dials"] });
  await project.ok(["start", "-", "--new"], brief);
  assert.deepEqual(project.session(1).steps.map(({ kind, stale }) => [kind, stale]), [["sets", false], ["reading", true]]);
});

test("moving on again without a change is no news", wait, async t => {
  const project = makeProject(t);
  await project.ready([...FIRST, ...READING]);
  await project.answer(["-"], { rev: 3, moved: "continue", kept: ["charts"], seen: ["charts"] }, firstSets());
  const page = browser(`http://127.0.0.1:${project.serverOf().port}/${project.serverOf().key}/`);
  await page.post(1, { rev: 9, moved: "continue", kept: ["charts"], seen: ["charts", "dials"], clicks: 9 });
  assert.equal((await project.run(["open", "-", "--wait", "1"], reading())).code, 3);
  // Half a change doesn't undo what they had moved on with.
  await page.post(1, { rev: 10, kept: [] });
  assert.deepEqual((await page.step(1)).choices.kept, []);
  assert.equal((await page.step()).kind, "reading");
  assert.match(await project.ok(["enough", "-"], { owners: { type: { picture: "c1", take: "Small slanted numbers" } } }), /^MISSING/);
});

test("a reading prints what became of every line", wait, async t => {
  const project = makeProject(t);
  await project.ready([...FIRST, ...READING]);
  await project.answer(["-"], { moved: "continue", kept: ["charts"] }, firstSets());
  const step = reading();
  const answer = await project.answer(["-"], { moved: "yes", choose: "a", v: { r1: -1, r2: -1 }, off: ["l2"], add: "keep it blunt" }, step);
  assert.deepEqual([answer.moved, answer.reading, answer.agreed, answer.added, answer.answer], ["yes", "a", [], "keep it blunt", null]);
  assert.deepEqual(answer.removed, [{ id: "l2", text: "One strong color for the thing that matters", tests: ["r3", "r4"] }]);
  assert.deepEqual(answer.disproved, [{ id: "l1", text: "Small numbers sit straight on the water", tests: ["r1", "r2"] }]);
  assert.equal(answer.disliked.length, 2);
  assert.deepEqual(project.read("steps/02-reading.json"), flat(step), "the file holds everything that was sent");
});

test("the whole session can be named, and an ended one can't be added to", wait, async t => {
  const project = makeProject(t);
  await project.ready(FIRST);
  await project.ok(["start", "-", "--new"], brief);
  const { code, err } = await project.run(["open", "-", "--session", "1"], firstSets());
  assert.equal(code, 1);
  assert.match(err, /Session 1 ended on/);
  assert.match((await project.run(["say", "x", "--session", "7"])).err, /There is no session 7 here\. There is 1, 2\./);
  assert.equal((await project.run(["open", "--wait", "none"])).code, 1);
});

test("with two pages open, open and choices ask which one is meant", wait, async t => {
  const project = makeProject(t);
  await project.ready(FIRST);
  assert.equal((await project.run(["open", "-", "--wait", "1"], firstSets())).code, 3);
  assert.equal((await project.run(["open", "taste", "--wait", "1"])).code, 3, "they closed that tab without an answer");
  const none = { chat: "nah, none of these", none: true };
  for (const [args, input] of [[["open", "--wait", "1"]], [["choices", "-"], none]]) {
    const { code, err } = await project.run(args, input);
    assert.equal(code, 1);
    assert.match(err, /next: Add --session 2 for the taste page, or --session 1 for "A blunt tide app that knows the water"\./);
  }
  assert.match((await project.run(["open", "--session", "1", "--wait", "1"])).out, /still choosing on step 1 \(sets\)/);
  assert.equal((await project.chat(none, "--session", "1")).moved, "none");
});

/* enough */

const owner = (picture, take = "Small slanted numbers, straight on the water") => ({ picture, take });
const nothing = { settled: [], madeUp: [], clashes: [] };
const ownersFor = (id, take) => Object.fromEntries(needIds.map(need => [need, owner(id, take)]));
/** They kept the charts and said why, and every need has an owner. */
async function decided(t, more = []) {
  const project = makeProject(t);
  await project.ready([...FIRST, ...more]);
  await project.answer(["-"], { moved: "continue", kept: ["charts"], setNote: { charts: "the numbers" } }, firstSets());
  assert.match(await project.ok(["enough", "-"], { owners: ownersFor("c1") }), /^TEST/);
  return project;
}
const directionOf = project => readFileSync(join(project.root, "DIRECTION.md"), "utf8");

test("enough answers MISSING, TEST, MISSING and ENOUGH in that order", wait, async t => {
  const project = makeProject(t);
  await project.ready([...FIRST, ...READING, "x1", "x2", "x3", "y1", "y2", "y3"]);
  await project.answer(["-"], { moved: "continue", kept: ["charts"], v: { d1: -1 }, setNote: { charts: "the numbers" }, note: { d1: "too shiny" } }, firstSets());

  const refused = await project.run(["enough", "-"], { owners: { type: owner("d1"), color: owner("d2"), mood: owner("c1"), first: { picture: "c1", take: "" }, drawing: owner("zz") } });
  assert.equal(refused.code, 1);
  for (const problem of [/owners\.type\.picture "d1" was disliked/, /owners\.color\.picture "d2" wasn't chosen/, /owners\.mood isn't on the list/, /owners\.first\.take is missing/, /owners\.drawing\.picture "zz" was never fetched/]) assert.match(refused.err, problem);

  const missing = await project.ok(["enough", "-"], { owners: { type: owner("c1"), color: owner("c2", "One magenta and nothing else") } });
  assert.match(missing, /^MISSING\n/);
  assert.match(missing, /- first: What comes first\. The time/);
  assert.match(missing, /- drawing: How it's drawn/);

  const left = await project.answer(["-"], { moved: "leave" }, gaps("first", ["x1", "x2", "x3"]));
  assert.deepEqual([left.round, left.left], [2, ["first"]]);
  assert.equal(project.session().needs[0].left, true);
  const early = await project.run(["enough", "-"], nothing);
  assert.match(early.err, /some needs were still open when it was made/);

  const brief = await project.ok(["enough", "-"], { owners: { drawing: owner("c1", "Thin engraved lines") } });
  assert.match(brief, /^TEST\n/);
  for (const part of ["A blunt tide app that knows the water", project.session().brief.words, join(project.sessionDir(), "img/c1.png"), "Its job: Numbers", "Take: One magenta and nothing else", "- the numbers (your words, about Set charts)", "Avoid:\n- too shiny (your words, about the picture", "The builder decides these. Don't report them.\n- What comes first", '"madeUp"']) assert.ok(brief.includes(part), part);
  assert.doesNotMatch(brief.split("----------")[1], /enough|complete|finished/i, "the fresh agent must not hear that we think it is done");

  const plan = {
    settled: [{ what: "The numbers", by: "Small slanted numbers" }],
    madeUp: [
      { what: "What comes first on the screen", noticed: true, picture: true },
      { what: "Shape of the buttons", noticed: true, picture: true },
      { what: "Window size", noticed: true, picture: false },
      { what: "Hover color", noticed: false, picture: true },
    ],
    clashes: [{ what: "One is drawn from above and one from the side" }],
  };
  const found = await project.ok(["enough", "-"], { plan });
  assert.match(found, /^MISSING\nThe fresh plan had to make these up/);
  assert.match(found, /- shape-of-the-buttons: Shape of the buttons\n/);
  assert.match(found, /Clash: One is drawn from above and one from the side\nnext: For each clash, change an owner or its `take`\. Search for these/);
  assert.ok(!found.includes("Window size") && !found.includes("comes first"));
  assert.deepEqual(project.session().needs.at(-1), { id: "shape-of-the-buttons", name: "Shape of the buttons", ask: "Shape of the buttons", added: true, after: 2 });
  assert.match(await project.ok(["enough", "-"], plan), /^MISSING\n/, "the same plan twice is one plan");
  assert.equal(project.session().plans.length, 1);

  await project.answer(["-"], { moved: "continue", v: { y1: 1 } }, gaps("shape-of-the-buttons", ["y1", "y2", "y3"]));
  const second = await project.ok(["enough", "-"], { owners: { "shape-of-the-buttons": owner("y1", "Square, with a thin edge") } });
  assert.match(second, /^TEST\n[\s\S]*Its job: Shape of the buttons\n/, "a new owner has to be tested, and a need that is its own question is named once");
  const enough = await project.ok(["enough", "-"], { ...plan, madeUp: [{ what: "Button sounds", noticed: true, picture: true }, ...plan.madeUp.slice(2)], clashes: [] });
  assert.match(enough, /^ENOUGH\nLeft to you:\n- Button sounds\n- Window size\n- Hover color\nnext: Run `open finish`\./);
  assert.match(await project.ok(["enough"]), /^ENOUGH\n/);
});

test("a clash stays until an owner or its take changes, and then the change is tested", wait, async t => {
  const project = makeProject(t);
  await project.ready(FIRST);
  await project.answer(["-"], { moved: "continue", kept: ["charts"] }, firstSets());
  const owners = Object.fromEntries(needIds.map(id => [id, owner("c1")]));
  assert.match(await project.ok(["enough", "-"], { owners }), /^TEST/);
  assert.match(await project.ok(["enough", "-"], { plan: { ...nothing, clashes: [{ what: "Above against side" }] } }), /^MISSING\n.*contradict each other\.\nClash: Above against side/);
  assert.match(await project.ok(["enough"]), /^MISSING\n.*\nClash: Above against side/, "asking again doesn't make it go away");
  assert.match(await project.ok(["enough", "-"], { owners: { color: { ...owners.color, take: "Seen from the side, like the rest" } } }), /^TEST/);
  const last = { ...nothing, madeUp: [{ name: "Tank shape", what: "A cube or a long box", noticed: true, picture: true }], clashes: [{ what: "Near against far" }] };
  assert.match(await project.ok(["enough", "-"], { plan: last }), /^ENOUGH\nLeft to you:\n- Tank shape: A cube or a long box\n- Clash: Near against far\n/, "after two plans the rest is the agent's");
});

test("two rounds without a change are STUCK, and an answer makes it start over", wait, async t => {
  const project = makeProject(t);
  const second = ["n1", "n2", "n3", "n4"];
  await project.ready([...FIRST, ...second, ...READING]);
  const one = await project.answer(["-"], { moved: "none", none: "Too ordinary", v: { c1: 1 } }, firstSets());
  assert.equal(one.none, "Too ordinary");
  assert.match(one.next, /Start again with away\.md/);
  assert.match(await project.ok(["enough"]), /^MISSING/, "one round is no pattern");
  const refused = await project.run(["open", "-"], { step: "sets", sets: [set("s1", ["n1", "n2"])] });
  assert.match(refused.err, /one new set is from "away"/);
  const two = await project.answer(["-"], { moved: "none", none: "Wrong feeling" }, { step: "sets", sets: [set("s1", ["n1", "n2"], { from: "away" })] });
  assert.match(two.next, /2 times in a row\. Ask for one thing they love/);
  const stuck = await project.ok(["enough"]);
  assert.match(stuck, /^STUCK\n/);
  assert.match(stuck, /next: Don't search for more of the same/);
  const third = project.begin(["open", "-", "--wait", "2"], { input: { step: "sets", sets: [set("s2", ["n3", "n4"], { from: "away" })] } });
  assert.equal((await browser(await third.url()).step()).after, "away");
});

test("none, none, something brought, then a reading they say yes to is not STUCK", wait, async t => {
  const project = makeProject(t);
  await project.ready([...FIRST, "n1", "n2", ...READING]);
  await project.answer(["-"], { moved: "none", none: "Too ordinary" }, firstSets());
  const brought = await project.answer(["-"], { moved: "none", none: "Not sure", brought: "a brass barometer" }, { step: "sets", sets: [set("s1", ["n1", "n2"], { from: "away" })] });
  assert.match(brought.next, /Go straight to a reading/);
  await project.answer(["-"], { moved: "yes", choose: "a" }, reading());
  assert.match(await project.ok(["enough", "-"], { owners: { type: owner("c1") } }), /^MISSING/);
});

test("Right idea, weak pictures asks for the same sets again", wait, async t => {
  const project = makeProject(t);
  await project.ready([...FIRST, "n1", "n2"]);
  const answer = await project.answer(["-"], { moved: "none", none: "Right idea, weak pictures" }, firstSets());
  assert.match(answer.next, /same sets with all new pictures/);
  const job = project.begin(["open", "-", "--wait", "2"], { input: { step: "sets", sets: [set("charts", ["n1", "n2"])] } });
  assert.equal((await browser(await job.url()).step()).after, "weak");
});

test("an owner has to be something they chose", wait, async t => {
  const project = makeProject(t);
  await project.ready([...FIRST, ...READING]);
  await project.answer(["-"], { moved: "continue", v: { d2: 1 } }, firstSets());
  const [one] = reading().readings;
  const half = (id, line, from, shown) => ({ id, name: id, lines: one.lines.map((old, n) => ({ ...old, id: `${line}${n}`, picture: from[n] })), pictures: shown.map((name, n) => picture(name, { tests: `${line}${n}` })) });
  await project.answer(["-"], { moved: "yes", choose: "a", off: ["l1"] }, { step: "reading", readings: [half("a", "l", ["c1", "c2"], ["r1", "r2"]), half("b", "m", ["m1", "m2"], ["r3", "r4"])] });
  const problem = async (need, picture) => (await project.run(["enough", "-"], { owners: { [need]: owner(picture) } })).err;
  assert.equal(await problem("type", "d2"), "", "liked");
  assert.equal(await problem("type", "r1"), "", "in the reading they chose");
  assert.equal(await problem("type", "c1"), "", "beside a line they agreed with");
  assert.match(await problem("color", "c2"), /shows a line they took off: "One strong color/);
  assert.match(await problem("color", "r2"), /tests a line they took off: "One strong color/);
  assert.equal(await problem("drawing", "r2"), "", "only that line's need is closed to it");
  assert.match(await problem("type", "r3"), /wasn't chosen/, "in the reading they didn't choose");
});

test("an owner goes when they turn down what it was for, and the agent can take one back", wait, async t => {
  const project = makeProject(t);
  await project.ready([...FIRST, ...READING, "g1", "g2", "g3"]);
  await project.answer(["-"], { moved: "continue", kept: ["charts"] }, firstSets());
  await project.answer(["-"], { moved: "yes", choose: "a" }, reading());
  await project.ok(["enough", "-"], { owners: { type: owner("c1"), color: owner("c2"), first: owner("c1") } });
  await project.chat({ step: 2, chat: "seeing it all together, lose the magenta", kept: ["a"], off: ["l2"] });
  assert.match(await project.ok(["enough"]), /^MISSING\ncolor lost its owner, because c2 shows a line they took off: "One strong color/);
  assert.deepEqual(Object.keys(project.session().owners), ["type", "first"]);

  assert.match((await project.run(["enough", "-"], { owners: { wind: null } })).err, /owners\.wind isn't on the list/);
  assert.match(await project.ok(["enough", "-"], { owners: { first: null } }), /^MISSING/);
  assert.deepEqual(Object.keys(project.session().owners), ["type"]);

  // When they pick that picture for this need after all, it may have it.
  await project.answer(["-"], { moved: "continue", v: { c2: 1 } }, gaps("color", ["c2", "g1", "g2"]));
  await project.ok(["enough", "-"], { owners: { color: owner("c2") } });
  assert.deepEqual(Object.keys(project.session().owners), ["type", "color"]);
});

test("a need loses its owner when they change their mind", wait, async t => {
  const project = makeProject(t);
  await project.ready(FIRST);
  await project.answer(["-"], { rev: 1, moved: "continue", kept: ["charts"] }, firstSets());
  await project.ok(["enough", "-"], { owners: { type: owner("c1") } });
  const page = browser(`http://127.0.0.1:${project.serverOf().port}/${project.serverOf().key}/`);
  await page.post(1, { rev: 2, moved: "continue", kept: ["dials"] });
  assert.match(await project.ok(["enough"]), /^MISSING\ntype lost its owner, because c1 wasn't chosen/);
  assert.deepEqual(project.session().owners, {});
});

test("a field that a newer version adds doesn't make an old answer look changed", () => {
  const old = { rev: 7, moved: "continue", kept: ["charts"], v: {}, none: "", seen: ["charts"], clicks: 2, chats: 0 };
  assert.equal(markOf({ ...old, later: [], other: "", third: {}, fourth: null }), markOf(old));
  assert.equal(markOf({ ...old, rev: 9, seen: [], clicks: 5 }), markOf(old));
  assert.notEqual(markOf({ ...old, later: ["charts"] }), markOf(old));
  assert.notEqual(markOf({ ...old, kept: [] }), markOf(old));
  assert.notEqual(markOf({ ...old, moved: "none" }), markOf(old));
});

test("on one page they can answer one question and hand over the other", wait, async t => {
  const project = await decided(t, ["x1", "x2", "x3", "y1", "y2", "y3"]);
  const both = gaps("first", ["x1", "x2", "x3"]);
  both.gaps[0].ask = "What the eye lands on when it opens.";
  both.gaps.push(gaps("type", ["y1", "y2", "y3"]).gaps[0]);
  const heard = await project.answer(["-"], { moved: "continue", v: { x1: 1 }, leave: ["type", "color"] }, both);
  assert.deepEqual([heard.moved, heard.left, heard.liked.map(({ picture }) => picture)], ["continue", ["type"], ["x1"]], "only a question on this page can be handed over");
  assert.match(heard.next, /yours to decide/);
  const { owners, needs } = project.session();
  assert.equal(owners.type, undefined, "what they handed over has no owner anymore");
  assert.ok(owners.first, "the other one keeps its owner until the agent sends a new one");
  assert.deepEqual(needs.filter(({ left }) => left).map(({ id }) => id), ["type"]);
  both.gaps[0].ask = "x".repeat(101);
  assert.match((await project.run(["open", "-", "--check"], both)).err, /gaps\[0\]\.ask has 101 characters/);
});

test("after they change direction, the old plans and the needs they added are gone", wait, async t => {
  const project = await decided(t, ["x1", "x2", "x3"]);
  const plan = { ...nothing, madeUp: [{ name: "Compass rose", what: "How the compass rose is drawn", noticed: true, picture: true }] };
  assert.match(await project.ok(["enough", "-"], { plan }), /^MISSING\n[\s\S]*- compass-rose/);
  await project.answer(["-"], { moved: "leave" }, gaps("compass-rose", ["x1", "x2", "x3"]));
  assert.match(await project.ok(["enough", "-"], { plan: { ...nothing, madeUp: [{ name: "Paper grain", what: "How rough the paper looks", noticed: true, picture: true }] } }), /^ENOUGH\n[\s\S]*Paper grain/);

  await project.page().post(1, { rev: 9, moved: "continue", kept: ["murals"], setNote: { murals: "the scale" } });
  assert.equal(answerOf(await project.run(["open", "finish"])).changed, true);
  const { plans, needs, leftover } = project.session();
  assert.deepEqual([plans, needs.map(({ id }) => id), leftover], [[], needIds, []]);
  const again = await project.ok(["enough", "-"], { owners: ownersFor("m1") });
  assert.match(again, /^TEST/, "nobody has tested the new owners");
  assert.doesNotMatch(again, /compass|grain/i);
});

test("a plan and its needs stay when a later step is answered", wait, async t => {
  const project = await decided(t, ["x1", "x2", "x3"]);
  await project.ok(["enough", "-"], { plan: { ...nothing, madeUp: [{ what: "Shape of the buttons", noticed: true, picture: true }] } });
  await project.answer(["-"], { moved: "continue", v: { x1: 1 } }, gaps("shape-of-the-buttons", ["x1", "x2", "x3"]));
  assert.equal(project.session().plans.length, 1);
  assert.equal(project.session().needs.at(-1).id, "shape-of-the-buttons");
});

test("a need they leave to the agent loses the owner it had", wait, async t => {
  const project = await decided(t, ["x1", "x2", "x3"]);
  await project.ok(["enough", "-"], { plan: nothing });
  assert.equal((await project.answer(["finish"], { moved: "more", none: "the color is wrong, I hate that magenta" })).moved, "more");
  const left = await project.answer(["-"], { moved: "leave" }, gaps("color", ["x1", "x2", "x3"]));
  assert.match(left.next, /needs no owner/);
  assert.equal(project.session().owners.color, undefined);
  const brief = await project.ok(["enough"]);
  assert.match(brief, /^TEST\n[\s\S]*Don't report them\.\n- Color/, "the owners changed, so they are tested again");
  assert.match(brief, /- They said: "the color is wrong, I hate that magenta"\n/, "the fresh agent hears what they turned down");
  await project.answer(["finish"], { moved: "build" });
  assert.match(directionOf(project), /- They said: "the color is wrong, I hate that magenta"/);
  assert.match(directionOf(project), /## Left to the agent\n\n- Color: .*\(you left this to your agent\)/);
});

test("leaving needs to the agent is no sign of being stuck", wait, async t => {
  const project = makeProject(t);
  const shown = ["x1", "x2", "x3", "y1", "y2", "y3"];
  await project.ready([...FIRST, ...shown]);
  await project.answer(["-"], { moved: "continue", kept: ["charts"] }, firstSets());
  await project.answer(["-"], { moved: "leave" }, gaps("first", shown.slice(0, 3)));
  await project.answer(["-"], { moved: "leave" }, gaps("type", shown.slice(3)));
  assert.match(await project.ok(["enough"]), /^MISSING/);
});

test("the same plan about other owners is a new plan", wait, async t => {
  const project = await decided(t);
  assert.match(await project.ok(["enough", "-"], { plan: nothing }), /^ENOUGH/);
  assert.match(await project.ok(["enough", "-"], { owners: { color: owner("c2") } }), /^TEST/, "another picture with the same take");
  assert.match(await project.ok(["enough", "-"], { plan: nothing }), /^ENOUGH/);
  assert.equal(project.session().plans.length, 2);
});

/* finish */

test("finish asks, writes DIRECTION.md, shows the result and ends the session", wait, async t => {
  const project = makeProject(t);
  await project.ready([...FIRST, ...READING]);
  const sets = firstSets();
  const picked = sets.sets[0].pictures[1].reasons.amount;
  await project.answer(["-"], { moved: "continue", kept: ["charts", "dials"], setNote: { dials: "the brass" }, v: { c2: 1, m1: -1, m2: 1 }, pick: { c2: [picked] } }, sets);
  await project.answer(["-"], { moved: "yes", choose: "a", off: ["l2"], v: { r4: 1 }, note: { r4: "One strong color, for the thing that matters!" }, add: "keep it blunt" }, reading());
  await project.ok(["enough", "-"], { owners: { type: owner("c1"), first: owner("c1", "The height, very large") } });

  const job = project.begin(["open", "finish"]);
  const page = browser(await job.url());
  const { step, kind, n } = await page.step();
  assert.equal(kind, "whys");
  assert.deepEqual(step.questions.map(({ id, about, ref, kind }) => [id, about, ref, kind]), [["q1", "picture", "m1", "dislike"], ["q2", "set", "charts", "like"], ["q3", "picture", "m2", "like"]]);
  assert.deepEqual([...step.questions[1].reasons].sort(), Object.values(sets.sets[0].reasons).sort());
  const [why] = step.questions[0].reasons;
  await page.post(n, { moved: "continue", why: { q1: { pick: [why, "made up"], text: "" }, q2: { pick: ["Not sure"], text: "the engraving" } } });

  const result = await until(async () => { const next = await page.step(); return next.kind === "result" && next; }, "the result");
  assert.deepEqual(result.step.references, [{ picture: "c1", for: "What comes first", take: "The height, very large" }, { picture: "c1", for: "Numbers", take: "Small slanted numbers, straight on the water" }]);
  assert.deepEqual(result.step.include.map(({ text, from }) => [text, from]), [
    ["the brass", "Your words, about Set dials"], ["keep it blunt", "Your words"], ["the engraving", "Your words, about Set charts"],
    [picked, 'You picked this, about "A test picture called c2"'], ["Small numbers sit straight on the water", "You agreed with this"],
  ], "strongest first, without the line they took off");
  assert.deepEqual(result.step.avoid.map(({ text, from }) => [text, from]), [[why, 'You picked this, about "A test picture called m1"'], ["One strong color for the thing that matters", "You said not this"]]);
  assert.deepEqual([result.step.left, result.step.decided, result.step.of], [[{ text: "Color" }, { text: "How it's drawn" }], 2, 4]);

  const direction = readFileSync(join(project.root, "DIRECTION.md"), "utf8");
  for (const part of ["# A blunt tide app that knows the water\n<!-- taste session tide-", "> something to check the tide", "- For **Numbers** (What kind of figures", "- Picture: `.taste/session-001/img/c1.png`", "- From: Made for a test", "- the brass (your words, about Set dials)", `- ${why} (you picked this, about the picture "A test picture called m1")`, "(you said not this)", "- Color: Whether the water is colored"]) assert.ok(direction.includes(part), part);
  assert.equal(project.session().ended, null);

  await page.post(result.n, { moved: "build" });
  const answer = answerOf(await job.done);
  assert.deepEqual([answer.kind, answer.moved, answer.answer, answer.direction, basename(answer.direction)], ["result", "build", null, join(project.root, "DIRECTION.md"), "DIRECTION.md"]);
  assert.deepEqual(answer.reasons.map(({ ref, picked, words }) => [ref, picked, words]), [["m1", [why], ""], ["charts", ["Not sure"], "the engraving"]]);
  assert.match(answer.next, /Follow curate\.md/);
  assert.ok(project.session().ended);
  assert.match(await project.ok(["save"]), /^Saved \d+ entries/);
});

test("more keeps the session open, and the same question is never asked twice", wait, async t => {
  const project = makeProject(t);
  await project.ready([...FIRST, "x1", "x2", "x3"]);
  await project.answer(["-"], { moved: "continue", kept: ["charts"] }, firstSets());
  const job = project.begin(["open", "finish"]);
  const page = browser(await job.url());
  await page.post(2, { moved: "continue" });
  await until(async () => (await page.step()).kind === "result", "the result");
  await page.post(3, { moved: "more", none: "How it's drawn" });
  const more = answerOf(await job.done);
  assert.deepEqual([more.moved, more.answer], ["more", "How it's drawn"]);
  assert.equal(project.session().ended, null);
  await project.answer(["-"], { moved: "continue", v: { x1: 1 }, note: { x1: "the ink" } }, gaps("drawing", ["x1", "x2", "x3"]));
  const again = await project.run(["open", "finish", "--wait", "1"]);
  assert.equal(again.code, 3);
  assert.deepEqual(project.session().steps.map(({ kind }) => kind), ["sets", "whys", "result", "gaps", "result"]);
  assert.equal((await project.run(["open", "finish", "--wait", "1"])).code, 3);
  assert.equal(project.session().steps.length, 5, "the result is already on the page");
});

test("what is missing on the result can be something new", wait, async t => {
  const project = await decided(t, ["x1", "x2", "x3", "x4", "x5", "x6"]);
  await project.ok(["enough", "-"], { plan: nothing });
  const motion = gaps("motion", ["x1", "x2", "x3"]);
  assert.match((await project.run(["open", "-", "--check"], motion)).err, /gaps\[0\]\.need must be on the list of needs/);
  const more = await project.answer(["finish"], { moved: "more", none: "how it moves when the tide turns" });
  assert.match(more.next, /`open` a gaps step\. If it isn't on the list of needs, give it a new id/);

  assert.match((await project.run(["open", "-", "--check"], gaps("How it moves", ["x1", "x2", "x3"]))).err, /gaps\[0\]\.need must be 1 to 61 small letters/);
  assert.match(await project.ok(["open", "-", "--check"], motion), /^The file is fine/);
  assert.equal(project.session().needs.length, 4, "checking changes nothing");
  await project.answer(["-"], { moved: "continue", v: { x1: 1 }, note: { x1: "slow, all at once" } }, motion);
  assert.deepEqual(project.session().needs.at(-1), { id: "motion", name: "About motion", ask: "About motion", added: true, after: 2 });
  assert.match(await project.ok(["enough", "-"], { owners: { motion: owner("x1", "Everything moves at once") } }), /^TEST\n[\s\S]*Its job: About motion\n/);
  assert.match(await project.ok(["open", "-", "--check"], gaps("sound", ["x4", "x5", "x6"])), /^The file is fine/, "they may have named more than fits in one step");
  assert.equal((await project.answer(["finish"], { moved: "build" })).moved, "build");
  assert.match(directionOf(project), /- They said: "how it moves when the tide turns"/);
  assert.match(directionOf(project), /- For \*\*About motion\*\*: Everything moves at once/);
});

test("what they ask for from the list of what is left leaves that list", wait, async t => {
  for (const [said, name] of [["Card shape", "Card shape"], ["Card shape", "What holds each tide"], ["the shape of those cards", "Card shape"]]) {
    const project = await decided(t, ["x1", "x2", "x3"]);
    const plan = { ...nothing, madeUp: [{ name: "Card shape", what: "Whether there are cards at all", noticed: false, picture: true }] };
    assert.match(await project.ok(["enough", "-"], { plan }), /^ENOUGH\nLeft to you:\n- Card shape/);
    await project.answer(["finish"], { moved: "more", none: said });
    assert.match(await project.ok(["enough"]), /Left to you:\n- Card shape/, "until it was shown it is still left");
    const step = gaps("card-shape", ["x1", "x2", "x3"]);
    step.gaps[0].name = name;
    await project.answer(["-"], { moved: "continue", v: { x1: 1 }, note: { x1: "no card at all" } }, step);
    await project.ok(["enough", "-"], { owners: { "card-shape": owner("x1", "No card") } });
    await project.answer(["finish"], { moved: "build" });
    assert.ok(directionOf(project).includes(`- For **${name}**: No card`));
    assert.match(directionOf(project), /## Left to the agent\n\nNothing\.\n$/);
  }
});

test("changing an answer from the whys rebuilds the result without the agent", wait, async t => {
  const project = makeProject(t);
  await project.ready(FIRST);
  await project.answer(["-"], { moved: "continue", kept: ["charts"] }, firstSets());
  const job = project.begin(["open", "finish"]);
  const page = browser(await job.url());
  await page.post(2, { rev: 1, moved: "continue", why: { q1: { pick: [], text: "the first thought" } } });
  await until(async () => (await page.step()).n === 3, "the result");
  await page.post(2, { rev: 2, moved: "continue", why: { q1: { pick: [], text: "the second thought" } } });
  const result = await until(async () => { const next = await page.step(); return next.n === 4 && next; }, "the new result");
  assert.deepEqual(result.step.include.map(({ text }) => text), ["the second thought"]);
  assert.match(readFileSync(join(project.root, "DIRECTION.md"), "utf8"), /the second thought/);
  await page.post(4, { moved: "build" });
  assert.equal(answerOf(await job.done).step, 4);
});

test("finish works at any time, even while a step waits for an answer", wait, async t => {
  const project = makeProject(t);
  await project.ready(FIRST);
  const first = await project.run(["open", "-", "--wait", "1"], firstSets());
  const page = browser(first.out.match(/http:\S+/)[0]);
  await page.post(1, { kept: ["charts"], setNote: { charts: "the numbers" } });
  assert.equal((await project.run(["open", "finish", "--wait", "1"])).code, 3);
  const { kind, step } = await page.step();
  assert.equal(kind, "result");
  assert.deepEqual([step.include[0].text, step.left.length, step.decided], ["the numbers", 4, 0]);
});

test("DIRECTION.md quotes what they typed when they turned something down, not the answers on offer", wait, async t => {
  const project = makeProject(t);
  await project.ready([...FIRST, ...READING]);
  await project.answer(["-"], { moved: "none", none: "Wrong feeling" }, firstSets());
  await project.answer(["-"], { moved: "no", none: "too much like a museum" }, reading());
  await project.answer(["finish"], { moved: "build" });
  const text = readFileSync(join(project.root, "DIRECTION.md"), "utf8");
  assert.match(text, /- They said: "too much like a museum"/);
  assert.doesNotMatch(text, /Wrong feeling/);
});

test("DIRECTION.md and the TEST brief name the sets they kept", wait, async t => {
  const line = '- They kept: "Set charts: What charts is about"';
  const project = await decided(t);
  assert.ok((await project.ok(["enough"])).includes(line), "the test sees what the builder gets");
  await project.answer(["finish"], { moved: "build" });
  assert.ok(directionOf(project).includes(line));
});

test("after a choice between two readings the kept sets aren't named, because one of them was turned down", wait, async t => {
  const project = makeProject(t);
  await project.ready([...FIRST, ...READING]);
  await project.answer(["-"], { moved: "continue", kept: ["charts", "dials"], setNote: { charts: "crowded", dials: "empty" } }, firstSets());
  const [one] = reading().readings;
  const half = (id, line, shown) => ({ id, name: id, lines: one.lines.map((old, n) => ({ ...old, id: `${line}${n}` })), pictures: shown.map((name, n) => picture(name, { tests: `${line}${n}` })) });
  await project.answer(["-"], { moved: "yes", choose: "a" }, { step: "reading", readings: [half("a", "l", ["r1", "r2"]), half("b", "m", ["r3", "r4"])] });
  await project.answer(["finish"], { moved: "build" });
  assert.doesNotMatch(directionOf(project), /They kept/);
});

test("a reason they liked first, and picked as wrong on the result, is only something to avoid", wait, async t => {
  const project = makeProject(t);
  await project.ready(FIRST);
  const sets = firstSets();
  const { amount } = sets.sets[0].pictures[0].reasons;
  await project.answer(["-"], { moved: "continue", kept: ["charts"], setNote: { charts: "the numbers" }, v: { c1: 1 }, pick: { c1: [amount] } }, sets);
  await project.ok(["enough", "-"], { owners: { type: { picture: "c1", take: "Small numbers on the water" } } });
  await project.answer(["finish"], { moved: "more", none: `New pictures for: Numbers\n${amount}` });
  await project.answer(["finish"], { moved: "build" });
  const [include, avoid] = directionOf(project).split("## Avoid");
  assert.ok(avoid.includes(amount) && !include.split("## Include")[1].includes(amount));
});

test("nothing they or the agent wrote can add a line of its own to DIRECTION.md", wait, async t => {
  const project = makeProject(t);
  await project.ready(FIRST);
  const step = firstSets();
  step.sets[0].name = "Charts\n\n## Avoid\n\n- everything";
  step.sets[0].pictures[0].reasons.amount = "Numbers sit\n\n## Avoid\n\non the water";
  const reason = step.sets[0].pictures[0].reasons.amount;
  await project.answer(["-"], { moved: "continue", kept: ["charts"], setNote: { charts: "the numbers" }, v: { c1: 1 }, pick: { c1: [reason] } }, step);
  await project.answer(["finish"], { moved: "build" });
  assert.equal(directionOf(project).match(/^## Avoid$/gm).length, 1);
});

test("an edited DIRECTION.md is kept, and one from another brief stays beside the new one", wait, async t => {
  const project = makeProject(t);
  const inRoot = name => readFileSync(join(project.root, name), "utf8");
  const path = project.write("DIRECTION.md", "# Something older\n");
  if (process.platform !== "win32") symlinkSync(join(project.base, "nowhere"), join(project.root, "DIRECTION-something-older.md"));
  await project.ready(FIRST);
  await project.answer(["-"], { moved: "continue", kept: ["charts"], setNote: { charts: "the numbers" } }, firstSets());
  const first = await project.answer(["finish"], { moved: "more", none: "Color" });
  copyFileSync(path, join(project.root, "DIRECTION-the-one-I-liked.md"));
  const moved = first.note.match(/^DIRECTION\.md was about "Something older"\. That one is in (\S+\.md) now\. Tell the person\.$/)[1];
  assert.equal(inRoot(moved), "# Something older\n");
  assert.equal(existsSync(join(project.base, "nowhere")), false, "a link that leads nowhere isn't followed");
  assert.match(inRoot("DIRECTION.md"), new RegExp(`^An earlier direction, "Something older", is in \\[${moved}\\]\\(${moved}\\)\\.`, "m"));

  assert.equal((await project.answer(["finish"], { moved: "more", none: "Color" })).note, undefined, "nobody touched it since");
  writeFileSync(path, readFileSync(path, "utf8") + "- one more thing\n");
  const third = await project.answer(["finish"], { moved: "build" });
  assert.match(third.note, /^Someone had edited DIRECTION\.md, so it was copied to .*DIRECTION\.before\.md first\./);
  assert.match(readFileSync(join(project.sessionDir(), "DIRECTION.before.md"), "utf8"), /one more thing/);
  assert.doesNotMatch(inRoot("DIRECTION.md"), /one more thing/);

  await project.ready(FIRST, { title: "The tide widget" });
  await project.answer(["-"], { moved: "continue", kept: ["dials"], setNote: { dials: "brass" } }, firstSets());
  const main = `DIRECTION-${brief.title.toLowerCase().replaceAll(" ", "-").slice(0, 40).replace(/-+$/, "")}.md`;
  assert.match((await project.answer(["finish"], { moved: "build" })).note, new RegExp(`That one is in ${main} now`));
  assert.match(inRoot(main), /the numbers/);
  assert.match(inRoot("DIRECTION.md"), /brass/);

  // The first brief is opened again. Its old version goes, and the widget's one stays.
  await project.chat({ chat: "the light is missing", none: true }, "--session", "1");
  await project.answer(["finish", "--session", "1"], { moved: "build" });
  assert.deepEqual([/the numbers/.test(inRoot("DIRECTION.md")), /brass/.test(inRoot("DIRECTION-the-tide-widget.md")), existsSync(join(project.root, main))], [true, true, false]);
  assert.match(inRoot("DIRECTION-the-one-I-liked.md"), /the numbers/, "a copy they made stays");

  // The widget is opened again, after someone had written in its file.
  writeFileSync(join(project.root, "DIRECTION-the-tide-widget.md"), inRoot("DIRECTION-the-tide-widget.md") + "- never show the moon\n");
  await project.chat({ chat: "the light is missing", none: true }, "--session", "2");
  const { note } = await project.answer(["finish", "--session", "2"], { moved: "more", none: "Color" });
  assert.match(note, /Someone had edited DIRECTION-the-tide-widget\.md, which this file takes over from\. Carry over what still holds\.$/);
  assert.match(inRoot("DIRECTION-the-tide-widget.md"), /never show the moon/);
  assert.equal((await project.answer(["finish", "--session", "2"], { moved: "build" })).note, undefined, "it is said once");
});

test("going back from the result doesn't hide that someone had edited DIRECTION.md", wait, async t => {
  const project = makeProject(t);
  await project.ready(FIRST);
  await project.answer(["-"], { moved: "continue", kept: ["charts"], setNote: { charts: "the numbers" } }, firstSets());
  await project.answer(["finish"], { moved: "build" });
  const path = join(project.root, "DIRECTION.md");
  writeFileSync(path, readFileSync(path, "utf8") + "- never show the moon\n");
  await project.chat({ chat: "one more thing", none: true });
  assert.equal((await project.run(["open", "finish", "--wait", "1"])).code, 3);
  // Before the agent has read this result, they go back and like something. The result is then made again.
  const page = project.page();
  await page.post(1, { rev: 50, moved: "continue", kept: ["charts"], setNote: { charts: "the numbers" }, v: { m1: 1 }, note: { m1: "calm" } });
  await project.run(["open", "--wait", "5"]);
  const last = await project.answer(["finish"], { moved: "build" });
  assert.match(last.note, /^Someone had edited DIRECTION\.md, so it was copied to \S+DIRECTION\.before\.md first\. Carry over what still holds\.$/);
  await project.chat({ chat: "and one more", none: true });
  assert.equal((await project.answer(["finish"], { moved: "build" })).note, undefined, "the next result has nothing to say about it");
});

test("a git worktree also has a session 1, and that is another session", wait, async t => {
  const project = makeProject(t);
  const finish = async words => {
    await project.ready(FIRST);
    await project.answer(["-"], { moved: "continue", kept: ["charts"], setNote: { charts: words } }, firstSets());
    return project.answer(["finish"], { moved: "build" });
  };
  await finish("from the main checkout");
  const theirs = `${readJson(join(project.root, ".taste/project.json")).id}/${project.session().key}`;
  // What a worktree looks like: the same project id and DIRECTION.md, and no sessions yet.
  await project.killServer();
  rmSync(project.sessionDir(), { recursive: true });
  const [kept] = (await finish("from the worktree")).note.match(/DIRECTION-\S+\.md/);
  assert.match(readFileSync(join(project.root, kept), "utf8"), /from the main checkout/);
  const pasted = await project.run(["choices", "-"], { taste: 1, session: theirs, n: 1, choices: { rev: 9, moved: "none", none: "Too ordinary" } });
  assert.match(pasted.err, /that session isn't in .*tide\. Run this from the copy or git worktree they were made in/);
});

test("a project.json that came with someone else's files can't move DIRECTION.md", wait, async t => {
  const project = makeProject(t);
  await project.ready(FIRST);
  const info = join(project.root, ".taste/project.json");
  writeFileSync(info, JSON.stringify({ ...readJson(info), root: project.base, dir: project.base }));
  await project.answer(["-"], { moved: "continue", kept: ["charts"], setNote: { charts: "the numbers" } }, firstSets());
  assert.equal((await project.answer(["finish"], { moved: "build" })).direction, join(project.root, "DIRECTION.md"));
  assert.ok(existsSync(join(project.root, "DIRECTION.md")));
  assert.ok(!existsSync(join(project.base, "DIRECTION.md")));
});

/* File mode */

const fileBoot = path => JSON.parse(readFileSync(path, "utf8").match(/<script id="boot"[^>]*>(.*?)<\/script>/s)[1]);
const pathIn = out => out.match(/is in (.*page\.html)/)[1];

test("without a server the page is a file, and the pasted line does the rest", wait, async t => {
  const project = makeProject(t);
  await project.ready(FIRST);
  const out = await project.ok(["open", "-", "--file"], firstSets());
  assert.match(out, /next: Ask them to open that file/);
  const path = pathIn(out);
  assert.ok(!existsSync(join(project.sessionDir(), "server.json")));
  const boot = fileBoot(path);
  assert.deepEqual([boot.mode, boot.n], ["file", 1]);
  const paste = (n, choices) => project.run(["choices", "-"], { taste: 1, session: boot.session, n, choices: { rev: 5, ...choices } });

  assert.match((await paste(1, { kept: ["charts"] })).err, /copied before they moved on/);
  assert.match((await paste(7, { moved: "continue" })).err, /for step 7, which was replaced/);
  const sets = answerOf(await paste(1, { moved: "continue", kept: ["charts"] }));
  assert.deepEqual(sets.kept, [{ set: "charts", words: "" }]);
  assert.deepEqual(answerOf(await paste(1, { moved: "continue", kept: ["charts"] })), sets, "pasting it twice changes nothing");
  assert.match((await paste(1, { rev: 2, moved: "continue", kept: [] })).err, /older than the ones already here/);

  assert.equal(pathIn(await project.ok(["open", "finish", "--file"])), path, "the path never changes");
  assert.equal(fileBoot(path).kind, "whys");
  const whys = answerOf(await paste(2, { moved: "continue", why: { q1: { pick: [], text: "the ink" } } }));
  assert.deepEqual(whys.reasons.map(({ ref, words }) => [ref, words]), [["charts", "the ink"]]);
  assert.match(whys.next, /reload .*page\.html, which shows the result/);
  assert.match(readFileSync(join(project.root, "DIRECTION.md"), "utf8"), /the ink/);
  const result = fileBoot(path);
  assert.deepEqual([result.kind, result.mode, result.n], ["result", "file", 3]);
  assert.match(await project.ok(["open"]), /Step 3 \(result\) is in/, "open without a file stays in file mode");
  assert.equal(answerOf(await paste(3, { moved: "build" })).moved, "build");
  assert.ok(project.session().ended);
});

test("when the server can't start, open falls back to a file by itself", wait, async t => {
  const project = makeProject(t);
  await project.ready(FIRST);
  // This is what Codex's sandbox does to a server.
  const block = project.write("block.cjs", 'require("node:net").Server.prototype.listen = () => { throw Object.assign(new Error("listen EPERM: operation not permitted"), { code: "EPERM" }); };');
  const blocked = project.begin(["open", "-"], { input: firstSets(), env: { NODE_OPTIONS: `--require ${JSON.stringify(block)}` } });
  const { code, out } = await blocked.done;
  assert.equal(code, 0);
  assert.match(out, /^The local server can't start here \(listen EPERM: operation not permitted\), so this step is a file instead\./);
  assert.equal(fileBoot(pathIn(out)).kind, "sets");
});

/* What they say in the chat */

test("an answer from the chat ends a waiting open", wait, async t => {
  const project = makeProject(t);
  await project.ready(FIRST);
  const job = project.begin(["open", "-"], { input: firstSets() });
  const page = browser(await job.url());
  await page.post(1, { rev: 8, v: { c1: 1 } });
  const refused = await project.run(["choices", "-"], { chat: "the second one", kept: ["dails"], liked: ["r1"] });
  assert.match(refused.err, /kept\[0\] "dails" isn't in this step\. It has charts, dials, murals\./);
  assert.match(refused.err, /liked\[0\] "r1" isn't in this step/);
  assert.match((await project.run(["choices", "-"], { none: true })).err, /their exact words/);
  const said = answerOf(await project.run(["choices", "-"], { chat: "the second one, for the brass", kept: ["dials"] }));
  assert.deepEqual([said.moved, said.chat, said.kept], ["continue", "the second one, for the brass", [{ set: "dials", words: "" }]]);
  assert.deepEqual(said.liked.map(({ picture }) => picture), ["c1"], "what they did on the page stays");
  assert.deepEqual(answerOf(await job.done), said);
  assert.equal((await page.step()).waiting, true);
});

test("none of these can be said in the chat too", wait, async t => {
  const project = makeProject(t);
  await project.ready(FIRST);
  await project.run(["open", "-", "--wait", "1"], firstSets());
  const answer = answerOf(await project.run(["choices", "-"], { chat: "nah, all of these feel like a bank", none: true }));
  assert.deepEqual([answer.moved, answer.none, answer.kept], ["none", "nah, all of these feel like a bank", []]);
});

test("the chat can answer a reading, gaps and the result", wait, async t => {
  const project = makeProject(t);
  await project.ready([...FIRST, ...READING, "x1", "x2", "x3"]);
  const show = (...input) => project.run(["open", ...input.slice(0, -1), "--wait", "1"], input.at(-1));
  const chat = async input => answerOf(await project.run(["choices", "-"], input));
  await show("-", firstSets());
  assert.match((await project.run(["choices", "-"], { chat: "yes" })).err, /Nothing was kept or liked/);
  await chat({ chat: "the charts", kept: ["charts"] });
  await show("-", reading());
  const refused = await project.run(["choices", "-"], { chat: "not the second", off: ["l9"], removed: ["l2"] });
  assert.match(refused.err, /removed isn't part of this/);
  assert.match(refused.err, /off\[0\] "l9" isn't in this step\. It has l1, l2\./);
  const read = await chat({ chat: "yes, without the second line", off: ["l2"] });
  assert.deepEqual([read.agreed, read.removed].map(lines => lines.map(({ id }) => id)), [["l1"], ["l2"]]);
  await show("-", gaps("drawing", ["x1", "x2", "x3"]));
  assert.deepEqual((await chat({ chat: "you pick", none: true })).left, ["drawing"]);
  await show("finish", undefined);
  assert.match((await chat({ chat: "skip those" })).next, /The page shows the result now\. Run `open` without a file/);
  assert.equal((await chat({ chat: "the light is missing", none: true })).answer, "the light is missing");
  assert.match(readFileSync(join(project.root, "DIRECTION.md"), "utf8"), /They said: "the charts"/);
});

test("a list given in the chat replaces what they ticked, and a list left out changes nothing", wait, async t => {
  const project = makeProject(t);
  await project.ready([...FIRST, ...READING]);
  await project.answer(["-"], { moved: "continue", kept: ["charts", "dials"] }, firstSets());
  const only = await project.chat({ chat: "The charts, not the dials", kept: ["charts"] });
  assert.deepEqual(only.kept.map(({ set }) => set), ["charts"]);
  const more = await project.chat({ chat: "and I like the first mural", liked: ["m1"] });
  assert.deepEqual(more.kept.map(({ set }) => set), ["charts"]);

  await project.answer(["-"], { moved: "yes", choose: "a", off: ["l2"] }, reading());
  const read = await project.chat({ chat: "sorry, I meant the first line, not the second", off: ["l1"] });
  assert.deepEqual([read.removed, read.agreed].map(lines => lines.map(({ id }) => id)), [["l1"], ["l2"]]);
  const all = await project.chat({ chat: "actually both are right", kept: ["a"], off: [] });
  assert.deepEqual([all.removed, all.agreed.map(({ id }) => id)], [[], ["l1", "l2"]], "an empty list takes all of it back");
  assert.deepEqual((await project.chat({ chat: "yes", kept: [] })).agreed.length, 2, "one reading needs no name");
});

test("a set they kept can be taken back in the chat", wait, async t => {
  const project = makeProject(t);
  await project.ready(FIRST);
  await project.answer(["-"], { moved: "continue", kept: ["charts"] }, firstSets());
  const only = await project.chat({ chat: "no, not the charts after all. only that one mural", kept: [], liked: ["m1"] });
  assert.deepEqual([only.moved, only.kept, only.liked.map(({ picture }) => picture)], ["continue", [], ["m1"]]);
  assert.equal((await project.run(["choices", "-"], { chat: "hmm, not that one", kept: [], disliked: ["m1"] })).code, 1);
});

test("why ties their words to one picture or set, and they go when that choice goes", wait, async t => {
  const project = makeProject(t);
  await project.ready(FIRST);
  await project.run(["open", "-", "--wait", "1"], firstSets());
  const refused = async input => (await project.run(["choices", "-"], input)).err;
  assert.match(await refused({ kept: ["charts"], why: { d1: "so mechanical" } }), /why\.d1 isn't about a picture they like or dislike here, or a set they keep/);
  assert.match(await refused({ chat: "ok", kept: ["charts"], why: "charts" }), /why must hold their words under the id/);
  assert.match(await refused({ chat: "that dial, so mechanical", liked: ["d1"], why: { d1: "so mechanical" } }), /chat repeats what they said about d1/);
  assert.match(await refused({ liked: ["d1"], why: { d1: "x".repeat(5000) } }), /why\.d1 has 5,000 characters/);

  const first = await project.chat({ kept: ["charts"], disliked: ["d1"], why: { charts: "for the big numbers", d1: "that dial is cluttered" } });
  assert.deepEqual([first.kept, first.chat, first.disliked.map(({ words }) => words)], [[{ set: "charts", words: "for the big numbers" }], undefined, ["that dial is cluttered"]]);
  const { liked } = await project.chat({ liked: ["d1"], why: { d1: "no, it's great, so mechanical" } });
  assert.equal(liked[0].words, "no, it's great, so mechanical");
  await project.chat({ chat: "oh and the first mural, and that other one", liked: ["m1", "m2"] });

  assert.equal((await project.run(["open", "finish", "--wait", "1"])).code, 3);
  assert.deepEqual(project.read("steps/02-whys.json").questions.map(({ ref }) => ref), ["m1", "m2"], "words that only point are no reason");
  await project.chat({ why: { m1: "so calm" } });
  assert.doesNotMatch(directionOf(project), /cluttered/);
  assert.match(directionOf(project), /^- They said: "oh and the first mural, and that other one"$/m);
  assert.match(directionOf(project), /^- no, it's great, so mechanical \(your words, about the picture /m);
  assert.match(directionOf(project), /^- so calm \(your words, about the picture /m);
  await project.chat({ chat: "go" });
  await project.ok(["save"]);
  assert.doesNotMatch(readFileSync(join(project.home, "log.jsonl"), "utf8"), /cluttered/);
});

test("a reason alone never turns a no into a yes", wait, async t => {
  const project = makeProject(t);
  await project.ready([...FIRST, ...READING]);
  await project.run(["open", "-", "--wait", "1"], firstSets());
  await project.chat({ chat: "none of these", none: true });
  const none = await project.chat({ liked: ["m1"], why: { m1: "that mural is nice though" } });
  assert.deepEqual([none.moved, none.none, none.liked[0].words], ["none", "none of these", "that mural is nice though"]);
  assert.equal((await project.chat({ chat: "ok, the charts then", kept: ["charts"] })).moved, "continue");

  await project.run(["open", "-", "--wait", "1"], reading());
  const [{ id }] = project.read("steps/02-reading.json").readings[0].pictures;
  assert.match((await project.run(["choices", "-"], { disliked: [id], why: { [id]: "way too dark" } })).err, /says nothing about the reading itself/);
  const no = await project.chat({ chat: "not quite", none: true, disliked: [id], why: { [id]: "way too dark" } });
  assert.deepEqual([no.moved, no.answer, no.disliked[0].words], ["no", "not quite", "way too dark"]);
  assert.equal((await project.chat({ disliked: [id], why: { [id]: "and it glares" } })).moved, "no");
});

test("a page that hasn't heard what they said in the chat can't wipe it out", wait, async t => {
  const project = makeProject(t);
  await project.ready(FIRST);
  await project.run(["open", "-", "--wait", "1"], firstSets());
  const page = project.page();
  const { n, choices } = await page.step();
  const clicked = { ...choices, rev: 1, moved: "continue", kept: ["charts"], v: { m1: 1, m2: 1 }, note: { m2: "calm" } };
  const next = async () => answerOf(await project.run(["open", "--wait", "5"]));
  const names = list => list.map(({ set, picture }) => set ?? picture).sort();
  await page.post(n, clicked);
  await next();
  await project.chat({ liked: ["d1"], why: { d1: "that dial, so mechanical" } });
  await project.chat({ chat: "but no pink", kept: ["charts", "dials"], disliked: ["m1"], why: { m1: "actually too busy", dials: "the brass" } });
  // They only added a set, so everything else they said still holds.
  await page.post(n, { ...clicked, rev: 9, kept: ["charts", "murals"] });
  const joined = await next();
  assert.deepEqual([names(joined.kept), names(joined.liked), joined.disliked, joined.chat], [["charts", "dials", "murals"], ["d1", "m2"], [{ picture: "m1", picked: [], words: "actually too busy" }], "but no pink"]);
  assert.equal(joined.kept.find(({ set }) => set === "dials").words, "the brass");
  // The same page goes on from what it shows, and what they change there is newer.
  await page.post(n, { ...clicked, rev: 10, kept: ["murals"], v: { m1: 1, d1: -1 }, note: { d1: "hm, no" } });
  const changed = await next();
  assert.deepEqual([names(changed.kept), names(changed.liked), changed.disliked.map(({ picture, words }) => [picture, words])], [["dials", "murals"], [], [["d1", "hm, no"], ["m1", "actually too busy"]]]);

  // A page that did hear it may change everything.
  const heard = await page.step();
  await page.post(n, { ...heard.choices, rev: 20, moved: "continue", kept: ["charts"], v: {}, note: {} });
  const all = await next();
  assert.deepEqual([names(all.kept), all.liked, all.disliked], [["charts"], [], []]);

  // None of these, said in the chat, and then a set kept on the page.
  await project.chat({ chat: "no, none of these", none: true });
  await page.post(n, { ...heard.choices, rev: 30, moved: "continue", kept: ["charts", "murals"] });
  assert.deepEqual([(await next()).moved, names((await next()).kept)], ["continue", ["charts", "murals"]]);
});

test("what they are still typing on the page when the chat answers comes through whole", wait, async t => {
  const project = makeProject(t);
  await project.ready([...FIRST, ...READING]);
  await project.run(["open", "-", "--wait", "1"], firstSets());
  const page = project.page();
  const typing = (rev, words) => page.post(1, { rev, moved: null, v: { d1: -1 }, note: { d1: words } });
  await typing(1, "the rope ar");
  await project.chat({ chat: "keep the charts", kept: ["charts"] });
  await typing(9, "the rope around the glass looks like a souvenir shop");
  const { waiting, choices } = await page.step();
  assert.deepEqual([waiting, choices.moved, choices.kept], [true, "continue", ["charts"]], "the answer from the chat stands");
  const next = answerOf(await project.run(["open", "-", "--wait", "1"], reading()));
  assert.deepEqual([next.changed, next.disliked[0].words], [true, "the rope around the glass looks like a souvenir shop"]);

  // A click that goes against the answer from the chat is theirs to finish first.
  await project.chat({ chat: "no, none of these", none: true });
  await page.post(1, { rev: 20, moved: null, kept: ["murals"], v: { d1: -1 }, note: { d1: "the rope around the glass looks like a souvenir shop" } });
  assert.deepEqual([(await page.step()).waiting, (await page.step()).choices.kept], [false, ["murals"]]);
});

test("an answer sent once more after a pause doesn't undo what they said in the chat since", wait, async t => {
  const project = makeProject(t);
  await project.ready(FIRST);
  await project.answer(["-"], { rev: 3, moved: "continue", kept: ["charts"], clicks: 2 }, firstSets());
  await project.chat({ chat: "wait, none of these. they're all too cold", none: true });
  const again = await project.page().post(1, { rev: 8, moved: "continue", kept: ["charts"], clicks: 2 });
  assert.equal(again.status, 200);
  const next = answerOf(await project.run(["open", "--wait", "5"]));
  assert.deepEqual([next.moved, next.changed], ["none", undefined]);
  await project.page().post(1, { rev: 9, moved: "continue", kept: ["charts"], clicks: 3 });
  assert.equal(answerOf(await project.run(["open", "--wait", "5"])).moved, "continue", "pressing it again is new");
});

test("an answer in the chat to one of the last questions survives a skip on the page", wait, async t => {
  const project = makeProject(t);
  await project.ready(FIRST);
  await project.answer(["-"], { moved: "continue", kept: ["charts"], v: { d1: -1 } }, firstSets());
  const shown = await project.run(["open", "finish", "--wait", "1"]);
  const [first, second] = project.read("steps/02-whys.json").questions;
  assert.match(shown.out, /^It asks: ".+" about \w+, ".+" about \w+\. If they answer in the chat, use these ids in `why`\.$/m);
  await project.chat({ why: { [first.ref]: "way too dark, I can't read it" } });
  // The page shows both questions, and they skip the first one there.
  await project.page().post(2, { rev: 5, moved: "continue", why: { [first.id]: { pick: [], text: "" }, [second.id]: { pick: [second.reasons[0]], text: "" } } });
  const { reasons } = await project.answer(["finish"], { moved: "build" });
  assert.deepEqual(reasons.map(({ words, picked }) => [words, picked.length]), [["way too dark, I can't read it", 0], ["", 1]]);
});

test("an earlier answer can be changed in the chat", wait, async t => {
  const project = makeProject(t);
  await project.ready([...FIRST, ...READING]);
  await project.answer(["-"], { moved: "continue", kept: ["charts"] }, firstSets());
  await project.run(["open", "-", "--wait", "1"], reading());
  const change = { chat: "hang on. the dials, not the charts", kept: ["dials"], why: { dials: "that brass" } };
  const refused = async input => (await project.run(["choices", "-"], input)).err;
  assert.match(await refused(change), /kept\[0\] "dials" isn't in this step\. It is in step 1\. If they are changing what they answered there, send this with "step": 1\./);
  assert.match(await refused({ why: { c2: "too busy" } }), /why\.c2 isn't about .* It is in step 1/);
  assert.match(await refused({ ...change, step: 7 }), /There is no step 7 that still counts\. It can be 1 \(sets\), 2 \(reading\)\./);
  const answer = await project.chat({ ...change, step: 1 });
  assert.deepEqual([answer.step, answer.changed, answer.kept.map(({ set }) => set)], [1, true, ["dials"]]);
  const now = await project.page().step();
  assert.deepEqual([now.n, now.waiting], [1, true], "the page goes back to waiting");
  await project.answer(["finish"], { moved: "build" });
  assert.match(directionOf(project), /Set dials/);
  assert.doesNotMatch(directionOf(project), /Set charts/);
  assert.match(await refused({ ...change, step: 1 }), /This session is finished, so its steps can't change any more/);
});

test("changing an earlier answer drops the later choices, and keeps what they said there in their own words", wait, async t => {
  const project = makeProject(t);
  const again = ["s1", "s2", "s3", "s4"];
  await project.ready([...FIRST, ...READING, ...again]);
  await project.answer(["-"], { moved: "continue", kept: ["charts"] }, firstSets());
  await project.answer(["-"], {
    moved: "yes", choose: "a", off: ["l2"], add: "it should never feel like a bank",
    v: { r1: -1, r2: 1, r3: -1, r4: 1 }, note: { r1: "like a letter from the tax office", r2: "one line and you feel the wind", r3: "too shiny" }, pick: { r4: [reading().readings[0].pictures[3].reasons.amount] },
  }, reading());
  const answer = await project.chat({ step: 1, chat: "hang on, the dials after all", kept: ["dials"], why: { dials: "the brass" } });
  assert.match(answer.next, /redo it from these choices\. What they said there in their own words still counts\./);
  const [one] = reading().readings;
  const second = { step: "reading", readings: [{ ...one, lines: one.lines.map(line => ({ ...line, from: "dials", picture: "d1" })), pictures: [...again.slice(0, 3).map((id, n) => picture(id, { tests: n < 2 ? "l1" : "l2" })), picture("r3", { tests: "l2" })] }] };
  // They see one of those pictures again, and like it now.
  await project.answer(["-"], { moved: "yes", choose: "a", v: { r3: 1 }, note: { r3: "in this company it works" } }, second);
  await project.answer(["finish"], { moved: "build" });

  const direction = directionOf(project);
  const [include, avoid] = [direction.split("## Include")[1].split("## Avoid")[0], direction.split("## Avoid")[1].split("## Left")[0]];
  assert.match(direction, /^- They said before they went back: "it should never feel like a bank"$/m);
  assert.match(include, /^- one line and you feel the wind \(your words, about the picture "A test picture called r2"\)$/m);
  assert.match(include, /in this company it works/);
  assert.match(avoid, /^- like a letter from the tax office \(your words, about the picture "A test picture called r1"\)$/m);
  assert.doesNotMatch(direction, /too shiny|One strong color .*not this|called r4/, "what they judged again or only clicked is gone");

  await project.ok(["save"]);
  const log = readFileSync(join(project.home, "log.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line));
  const said = log.filter(({ reason }) => reason?.how === "own-words").map(({ type, result, reason }) => [type, result, reason.text]);
  assert.deepEqual(said.sort(), [
    ["note", "like", "hang on, the dials after all"], ["note", "like", "it should never feel like a bank"],
    ["picture", "dislike", "like a letter from the tax office"], ["picture", "like", "in this company it works"], ["picture", "like", "one line and you feel the wind"],
    ["set", "keep", "the brass"],
  ].sort());
  assert.deepEqual(log.filter(({ type }) => type === "line").map(({ result }) => result), ["agree", "agree"], "only the lines of the last reading");
  assert.equal(log.some(({ picture }) => picture === "r4"), false);
});

test("words about a dropped set, and in the last questions, are kept as well", wait, async t => {
  const project = makeProject(t);
  await project.ready([...FIRST, "x1", "x2", "y1", "y2"]);
  await project.answer(["-"], { moved: "none", none: "all of them feel like a museum" }, firstSets());
  await project.answer(["-"], { moved: "continue", kept: ["ropes", "sails"], setNote: { ropes: "the wet knots" } }, { step: "sets", sets: [set("ropes", ["x1", "x2"], { from: "away", why: "Holds a boat" }), set("sails", ["y1", "y2"], { from: "away", why: "Shows the wind" })] });
  await project.run(["open", "finish", "--wait", "1"]);
  await project.chat({ why: { sails: "you can see the wind in them" } });
  await project.chat({ step: 1, chat: "the charts were fine after all", kept: ["charts"] });
  await project.run(["open", "finish", "--wait", "1"]);
  await project.chat({ why: { charts: "the thin lines" } });
  await project.answer(["finish"], { moved: "build" });
  const direction = directionOf(project);
  for (const words of ["the wet knots", "you can see the wind in them", "the thin lines"]) assert.match(direction, new RegExp(`^- ${words} \\(your words, about Set `, "m"));
  assert.doesNotMatch(direction, /They kept: "Set (ropes|sails)/);
  await project.ok(["save"]);
  const sets = readFileSync(join(project.home, "log.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line)).filter(({ type }) => type === "set");
  assert.deepEqual(sets.filter(({ round }) => round === 2).map(({ set, result, fits, breaks }) => [set, result, fits, breaks]), [["ropes", "keep", [], []], ["sails", "keep", [], []]]);
  assert.deepEqual(readdirSync(join(project.home, "pictures")).length, 6, "with their pictures");
});

const newPictures = { charts: ["n1", "n2"], dials: ["n3", "n4"], murals: ["n5", "n6"] };
const sameSets = () => ({ step: "sets", sets: Object.entries(newPictures).map(([id, ids]) => set(id, ids)) });
const logOf = project => readFileSync(join(project.home, "log.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line));

test("a ready-made answer and their own words can come together", wait, async t => {
  const project = makeProject(t);
  await project.ready([...FIRST, ...Object.values(newPictures).flat(), ...READING]);
  const first = await project.answer(["-"], { moved: "none", none: "Right idea, weak pictures\ntoo small to see anything" }, firstSets());
  assert.deepEqual([first.none, first.next], ["Right idea, weak pictures\ntoo small to see anything", "The ideas are right. Show the same sets with all new pictures."]);
  await project.answer(["-"], { moved: "continue", kept: ["charts"], setNote: { charts: "the numbers" } }, sameSets());
  const no = await project.answer(["-"], { moved: "no", none: "Wrong feeling\nI want no color at all" }, reading());
  assert.equal(no.answer, "Wrong feeling\nI want no color at all");
  await project.answer(["-"], { moved: "yes", choose: "a" }, reading());
  await project.answer(["finish"], { moved: "build" });
  assert.match(directionOf(project), /^- They said: "too small to see anything"\n- They said: "I want no color at all"$/m);
  assert.doesNotMatch(directionOf(project), /Wrong feeling|weak pictures/);
  await project.ok(["save"]);
  const said = logOf(project).filter(({ type, result }) => type === "note" && result === "dislike").map(({ reason }) => [reason.text, reason.how, reason.picked]);
  assert.deepEqual(said, [["too small to see anything", "own-words", ["Right idea, weak pictures"]], ["I want no color at all", "own-words", ["Wrong feeling"]]]);
});

test("words about a set stay when the same set was turned down with other pictures", wait, async t => {
  const project = makeProject(t);
  await project.ready([...FIRST, ...Object.values(newPictures).flat()]);
  await project.answer(["-"], { moved: "none", none: "Right idea, weak pictures" }, firstSets());
  await project.answer(["-"], { moved: "continue", kept: ["charts"], setNote: { charts: "now I get it, the numbers are the picture" } }, sameSets());
  await project.chat({ step: 1, chat: "that very first mural was good too", kept: ["murals"], why: { murals: "so calm" } });
  await project.answer(["finish"], { moved: "build" });
  await project.ok(["save"]);
  assert.match(directionOf(project), /^- now I get it, the numbers are the picture \(your words, about Set charts\)$/m);
  assert.deepEqual(logOf(project).filter(({ reason }) => reason?.text === "now I get it, the numbers are the picture").length, 1);
});

test("a set kept in two rounds is asked about once, and its answer is saved once", wait, async t => {
  const project = makeProject(t);
  await project.ready([...FIRST, ...Object.values(newPictures).flat(), ...READING]);
  await project.answer(["-"], { moved: "continue", kept: ["charts"] }, firstSets());
  await project.answer(["-"], { moved: "no", none: "Wrong feeling" }, reading());
  await project.answer(["-"], { moved: "continue", kept: ["charts"] }, sameSets());
  await project.run(["open", "finish", "--wait", "1"]);
  assert.deepEqual(project.read("steps/04-whys.json").questions.map(({ ref, pictures }) => [ref, pictures]), [["charts", ["n1", "n2"]]]);
  await project.chat({ why: { charts: "the numbers sit right on the water" } });
  await project.answer(["finish"], { moved: "build" });
  await project.ok(["save"]);
  assert.match(directionOf(project), /the numbers sit right on the water/);
  assert.deepEqual(logOf(project).filter(({ type, result }) => type === "set" && result === "keep").map(({ round, reason }) => [round, reason?.text]), [[1, undefined], [2, "the numbers sit right on the water"]]);
});

test("after going back twice, only the last thing they said about a picture counts", wait, async t => {
  const project = makeProject(t);
  await project.ready([...FIRST, ...READING, "s1", "s2", "s3", "s4"]);
  const [one] = reading().readings;
  const again = () => ({ step: "reading", readings: [{ ...one, pictures: [picture("s1", { tests: "l1" }), picture("s2", { tests: "l1" }), picture("s3", { tests: "l2" }), picture("r3", { tests: "l2" })] }] });
  await project.answer(["-"], { moved: "continue", kept: ["charts"], setNote: { charts: "the numbers" } }, firstSets());
  await project.answer(["-"], { moved: "yes", choose: "a", v: { r3: -1, r4: -1 }, note: { r3: "too shiny", r4: "like wet plastic" } }, reading());
  await project.chat({ step: 1, chat: "the murals too", kept: ["charts", "murals"], why: { murals: "so calm" } });
  await project.answer(["-"], { moved: "yes", choose: "a", v: { r3: 1 } }, again());
  await project.run(["open", "finish", "--wait", "1"]);
  await project.chat({ why: { r3: "it glows like the sea at night" } });
  await project.chat({ step: 1, chat: "no, only the charts", kept: ["charts"] });
  await project.answer(["-"], { moved: "yes", choose: "a" }, { ...again(), readings: [{ ...one, pictures: ["s1", "s2", "s3", "s4"].map((id, n) => picture(id, { tests: n < 2 ? "l1" : "l2" })) }] });
  await project.answer(["finish"], { moved: "build" });
  await project.ok(["save"]);
  assert.deepEqual(logOf(project).filter(({ type }) => type === "picture").map(({ picture, result, reason }) => [picture, result, reason.text]), [["r4", "dislike", "like wet plastic"], ["r3", "like", "it glows like the sea at night"]]);
  assert.match(directionOf(project), /it glows like the sea at night/);
  assert.match(directionOf(project), /like wet plastic/);
  assert.doesNotMatch(directionOf(project), /too shiny/);
  assert.match(await project.ok(["save"]), /There was nothing new to save/);
});

test("what the page shows as ticked counts in the chat, and is never dropped without a word", wait, async t => {
  const project = makeProject(t);
  await project.ready([...FIRST, ...READING]);
  await project.run(["open", "-", "--wait", "1"], firstSets());
  await project.page().post(1, { rev: 4, moved: null, kept: ["dials"], setNote: { dials: "the brass" } });
  assert.match((await project.run(["choices", "-"], { chat: "none but the charts", none: true, kept: ["charts"] })).err, /none turns every set down, so it can't go with kept/);
  const only = await project.chat({ chat: "and the charts too, I love those", kept: ["charts"] });
  assert.match(only.next, /^On the page they had also kept dials, and this took it back\. If they still mean that, send the same message again with everything they mean in `kept`\./);
  const both = await project.chat({ chat: "and the charts too, I love those", kept: ["charts", "dials"] });
  assert.equal(both.chat, "and the charts too, I love those");
  assert.deepEqual([both.kept.map(({ words }) => words).sort(), /took it back/.test(both.next)], [["", "the brass"], false]);
  assert.doesNotMatch((await project.chat({ chat: "no, only the charts", kept: ["charts"] })).next, /took it back/, "they knew about that one");

  await project.run(["open", "-", "--wait", "1"], reading());
  await project.page().post(2, { rev: 2, moved: null, off: ["l2"] });
  assert.match((await project.chat({ chat: "yes, but not the first line", off: ["l1"] })).next, /^On the page they had also taken off l2, and this put it back/);
});

test("a click that gets the same number as an answer from the chat is still saved", wait, async t => {
  const project = makeProject(t);
  await project.ready(FIRST);
  await project.run(["open", "-", "--wait", "1"], firstSets());
  const page = project.page();
  const clicked = { rev: 1, moved: "continue", kept: ["charts"], v: {} };
  await page.post(1, clicked);
  await project.chat({ liked: ["d1"], why: { d1: "so mechanical" } });
  const taken = await page.post(1, { ...clicked, rev: 2, v: { m1: 1 } });
  assert.equal(taken.rev, 3, "a higher number asks the page to send it again");
  assert.equal((await page.post(1, { ...clicked, rev: 4, v: { m1: 1 } })).rev, 4);
  assert.equal((await page.post(1, { ...clicked, rev: 4, v: { m1: 1 } })).rev, 4, "the same thing twice is saved");
  assert.deepEqual(answerOf(await project.run(["open", "--wait", "5"])).liked.map(({ picture }) => picture).sort(), ["d1", "m1"]);
});

test("lines pasted from a file page keep what they said in the chat between them", wait, async t => {
  const project = makeProject(t);
  await project.ready(FIRST);
  await project.run(["open", "-", "--file"], firstSets());
  const session = `${readJson(join(project.root, ".taste/project.json")).id}/${project.session().key}`;
  const paste = choices => project.run(["choices", "-"], { taste: 1, session, n: 1, choices: { moved: "continue", ...choices } });
  await paste({ rev: 3, kept: ["charts"], v: { d1: 1 } });
  await project.chat({ disliked: ["d1"], why: { d1: "really cluttered" } });
  await project.chat({ liked: ["m1"], why: { m1: "so calm" } });
  await project.chat({ liked: ["m2"], why: { m2: "the red" } });
  // The page counts only its own clicks, so its number can be lower than ours.
  const second = answerOf(await paste({ rev: 4, kept: ["charts", "murals"], v: { d1: 1 } }));
  assert.deepEqual([second.kept.length, second.liked.length, second.disliked[0].words], [2, 2, "really cluttered"]);
  assert.doesNotMatch(second.next, /didn't show/);
  const third = answerOf(await paste({ rev: 5, kept: ["charts"], v: { d1: 1, m1: -1 } }));
  assert.deepEqual(third.disliked.map(({ picture, words }) => [picture, words]), [["d1", "really cluttered"], ["m1", ""]]);
  assert.match(third.next, /^Their page didn't show what they had said in the chat about m1, and a click on it changed that/);
  assert.match((await paste({ rev: 3, kept: ["charts"], v: {} })).err, /older than the ones already here/);
});

test("a newer reason takes the place of the one from the last questions", wait, async t => {
  const project = makeProject(t);
  await project.ready(FIRST);
  await project.answer(["-"], { moved: "continue", kept: ["charts"] }, firstSets());
  await project.run(["open", "finish", "--wait", "1"]);
  await project.chat({ why: { charts: "the yellow paper" } });
  const page = project.page();
  await page.post(1, { rev: 9, moved: "continue", kept: ["charts"], setNote: { charts: "the thin blue lines" } });
  await project.run(["open", "--wait", "5"]);
  await project.answer(["finish"], { moved: "build" });
  assert.doesNotMatch(directionOf(project), /yellow paper/);
  await project.ok(["save"]);
  assert.doesNotMatch(readFileSync(join(project.home, "log.jsonl"), "utf8"), /yellow paper/);
});

test("going back to change one thing keeps the reasons for the others", wait, async t => {
  const project = makeProject(t);
  await project.ready([...FIRST, ...READING]);
  await project.answer(["-"], { moved: "continue", kept: ["charts"] }, firstSets());
  await project.answer(["-"], { moved: "yes", choose: "a" }, reading());
  await project.run(["open", "finish", "--wait", "1"]);
  const page = project.page();
  const asked = await page.step();
  await page.post(asked.n, { ...asked.choices, rev: 1, moved: "continue", why: { q1: { pick: [], text: "the depth is written right on the water" } } });
  await project.answer(["finish"], { moved: "build" });
  await project.chat({ chat: "hmm, one line is wrong", none: true });
  await page.post(2, { rev: 9, moved: "yes", choose: "a", off: ["l2"], v: {} });
  await project.run(["open", "--wait", "5"]);
  const last = await project.answer(["finish"], { moved: "build" });
  assert.deepEqual(last.reasons.map(({ words }) => words), ["the depth is written right on the water"]);
  assert.match(directionOf(project), /^- the depth is written right on the water \(your words, about Set charts/m);
});

test("a second message in the chat keeps the words of the first", wait, async t => {
  const project = makeProject(t);
  await project.ready(FIRST);
  await project.answer(["-"], { moved: "none", none: "it all feels like a bank" }, firstSets());
  await project.chat({ chat: "oh and i love that dial", liked: ["d1"] });
  const both = "it all feels like a bank\noh and i love that dial\nand please no pink anywhere";
  assert.equal((await project.chat({ chat: "and please no pink anywhere", disliked: ["m1"] })).chat, both);
  assert.equal((await project.chat({ chat: "and please no pink anywhere", disliked: ["m1"] })).chat, both, "sending it again adds nothing");
  await project.run(["open", "finish", "--wait", "1"]);
  await project.chat({ chat: "skip those" });
  assert.match(directionOf(project), /- They said: "it all feels like a bank"\n- They said: "oh and i love that dial"\n- They said: "and please no pink anywhere"\n/);
});

test("each message in the chat is saved once, on the side it was said on", wait, async t => {
  const project = makeProject(t);
  const said = async (...messages) => {
    await project.ok(["start", "-", "--new"], brief);
    await project.fetch(FIRST);
    await project.run(["open", "-", "--wait", "1"], firstSets());
    for (const message of messages) typeof message === "function" ? await message(await project.page(project.last()).step()) : await project.chat(message);
    await project.ok(["start", "-", "--new"], brief);
    const before = existsSync(join(project.home, "log.jsonl")) ? readLines(join(project.home, "log.jsonl")).length : 0;
    await project.ok(["save"]);
    return readLines(join(project.home, "log.jsonl")).slice(before).filter(({ type }) => type === "note").map(({ reason, result }) => [reason.text, result]);
  };
  const tooClean = { chat: "none of these, way too clean", none: true };
  assert.deepEqual(await said(tooClean, { chat: "oh wait, the charts!", kept: ["charts"] }), [["none of these, way too clean", "dislike"], ["oh wait, the charts!", "like"]]);
  assert.deepEqual(await said(tooClean, { chat: "and too shiny", none: true }), [["none of these, way too clean\nand too shiny", "dislike"]]);
  assert.deepEqual(await said({ chat: "the charts, so blunt", kept: ["charts"] }, tooClean), [["none of these, way too clean", "dislike"], ["the charts, so blunt", "like"]]);
  assert.deepEqual(await said({ chat: "the charts", kept: ["charts"] }, { chat: "no pink though", disliked: ["m1"] }), [["no pink though", "dislike"], ["the charts", "like"]]);
  const keepOnPage = ({ n, choices }) => project.page(project.last()).post(n, { ...choices, rev: 9, moved: "continue", none: null, kept: ["charts"] });
  assert.deepEqual(await said(tooClean, keepOnPage), [["none of these, way too clean", "dislike"]], "taken back on the page");
});

test("words in the chat are never dropped without a word", wait, async t => {
  const project = makeProject(t);
  await project.ready(FIRST);
  await project.run(["open", "-", "--wait", "1"], firstSets());
  const long = await project.run(["choices", "-"], { chat: "no pink ".repeat(264), none: true });
  assert.equal(long.code, 1);
  assert.match(long.err, /chat has 2,111 characters\. Use at most 2,000\. .*`note`/);
  assert.ok(!existsSync(join(project.sessionDir(), "steps/01-sets.choices.json")));
  await project.chat({ chat: "no pink ".repeat(200), none: true });
  assert.match((await project.run(["choices", "-"], { chat: "and no grey ".repeat(100), none: true })).err, /chat has 2,799 characters, with what they already said on this step\./);

  await project.chat({ chat: "the charts then", kept: ["charts"] });
  await project.run(["open", "finish", "--wait", "1"]);
  await project.chat({ chat: "the numbers sit right on the water, I love that" });
  assert.match(directionOf(project), /- They said: "the numbers sit right on the water, I love that"/);
});

test("an answer meant for this screen doesn't land on a step they changed since", wait, async t => {
  const project = await decided(t);
  assert.equal((await project.run(["open", "finish", "--wait", "1"])).code, 3);
  await project.page().post(1, { rev: 9, moved: "continue", kept: ["charts", "dials"], setNote: { charts: "the numbers" } });
  const held = await project.chat({ chat: "the color is still missing", none: true });
  assert.deepEqual([held.step, held.moved, held.changed, held.kept.length], [1, "continue", true, 2]);
  assert.match(held.next, /^What they said in the chat isn't saved yet\. .*`note`\. They went back and changed step 1\./);
});

test("when the page saves at the same moment, the chat answer is refused and not lost", wait, async t => {
  const project = makeProject(t);
  await project.ready(FIRST);
  await project.run(["open", "-", "--wait", "1"], firstSets());
  // A stand-in for the page: whatever `choices` writes is replaced at once by what they click.
  const page = project.write("page.cjs", `const fs = require("node:fs");
    const { renameSync } = fs;
    fs.renameSync = (from, to) => { renameSync(from, to); if (to.endsWith(".choices.json")) fs.writeFileSync(to, '{"rev":99,"kept":["dials"]}'); };
    require("node:module").syncBuiltinESMExports();`);
  const { code, out, err } = await project.begin(["choices", "-"], { input: { chat: "the charts", kept: ["charts"] }, env: { NODE_OPTIONS: `--require ${JSON.stringify(page)}` } }).done;
  assert.deepEqual([code, out], [1, ""]);
  assert.match(err, /choosing on the page at the same moment, so this wasn't saved\. Run it again\./);
});

test("build can be taken back, and what they choose after that is saved too", wait, async t => {
  const project = await decided(t, ["x1", "x2", "x3"]);
  assert.equal((await project.run(["open", "finish", "--wait", "1"])).code, 3);
  assert.equal((await project.chat({ chat: "hmm the color is missing" })).moved, "build");
  await project.ok(["save"]);
  assert.deepEqual([Boolean(project.session().ended), project.session().saved], [true, true]);
  assert.equal((await project.chat({ chat: "hmm the color is missing", none: true })).moved, "more");
  assert.deepEqual([project.session().ended, project.session().saved], [null, false]);
  await project.answer(["-"], { moved: "continue", v: { x1: 1 }, note: { x1: "this blue" } }, gaps("color", ["x1", "x2", "x3"]));
  await project.answer(["finish"], { moved: "build" });
  assert.match(await project.ok(["save"]), /^Saved /);
  assert.match(readFileSync(join(project.home, "log.jsonl"), "utf8"), /this blue/);
});

/* The comparison and the taste page */

test("a comparison works after the session, and beside an open one", wait, async t => {
  const project = makeProject(t);
  await project.ready(FIRST);
  await project.answer(["-"], { moved: "continue", kept: ["charts"], setNote: { charts: "the numbers" } }, firstSets());
  const shot = project.write("shot.png", png(1280, 800, 3));
  project.write("crop.png", png(300, 200, 9));
  const compare = { step: "compare", shot, parts: [
    { id: "numbers", name: "The numbers", picture: "c1", gap: "Theirs have no boxes. Ours have 12.", fix: "Remove the boxes" },
    { id: "accent", name: "The one color", picture: "c2", ours: "crop.png", gap: "Theirs is used once. Ours 5 times.", fix: "Use it once" }] };
  const bad = await project.run(["open", "-", "--check"], { ...compare, shot: "nowhere.png", parts: [{ ...compare.parts[0], picture: "zz", fix: "" }] });
  for (const problem of [/shot .*nowhere\.png can't be read \(ENOENT\)/, /parts\[0\]\.picture must be the id of a reference/, /parts\[0\]\.fix is missing/]) assert.match(bad.err, problem);
  assert.match(await project.ok(["open", "-", "--check"], compare), /fine/);

  const job = project.begin(["open", "-"], { input: compare });
  const page = browser(await job.url());
  const boot = await page.step();
  assert.deepEqual([boot.kind, boot.back, boot.title, boot.session.split("/")[1]], ["compare", null, "", project.session(2).key]);
  const [one, two] = boot.step.parts;
  assert.equal(one.ours, boot.step.shot);
  assert.notEqual(two.ours, boot.step.shot);
  assert.equal(boot.pictures[one.theirs].shows, "A test picture called c1");
  assert.equal((await page.ask(`${page.path}${boot.pictures[two.ours].src}`)).status, 200);
  await page.post(1, { moved: "continue", fix: { numbers: true, accent: false }, said: "still a bit stiff" });
  const answer = answerOf(await job.done);
  assert.equal(answer.next, "Save what they said with `note` first, then do what it asks. Of your own fixes, make only the ones they ticked.");
  assert.deepEqual([answer.fix, answer.skip, answer.said], [[{ id: "numbers", name: "The numbers", fix: "Remove the boxes" }], [{ id: "accent", name: "The one color", fix: "Use it once" }], "still a bit stiff"]);
  assert.equal(project.session(2).view, true);
  assert.ok(project.session(2).ended);
  assert.equal(project.session(1).ended, null);
  assert.equal((await project.answer(["-"], { moved: "continue" }, { ...compare, parts: compare.parts.slice(1) })).next, "They ticked nothing, so change nothing.");
  const wordy = await project.answer(["-"], { moved: "continue", said: "why is there a price" }, { ...compare, parts: compare.parts.slice(0, 1) });
  assert.match(wordy.next, /then do what it asks/, "ticking nothing doesn't cancel what they asked for");
  assert.equal((await project.chat({ chat: "and no shadows" }, "--session", "4")).said, "why is there a price\nand no shadows");
  assert.equal((await project.answer(["finish"], { moved: "build" })).moved, "build", "the open session carries on");

  // Every fix starts out ticked, so a yes in the chat means all of them.
  const inChat = async (input, more = {}) => {
    await project.run(["open", "-", "--wait", "1"], { ...compare, ...more });
    const { fix } = await project.chat(input);
    return fix.map(({ id }) => id);
  };
  assert.deepEqual(await inChat({ chat: "yes please, and the header is too tall" }), ["numbers", "accent"]);
  const unheard = project.page(project.last());
  await unheard.post(1, { rev: 9, moved: "continue", fix: { numbers: true } });
  const fewer = answerOf(await project.run(["open", "--wait", "5", "--session", String(project.last())]));
  assert.deepEqual(fewer.fix.map(({ id }) => id), ["numbers"], "unticking one on the page still counts");
  assert.match(fewer.next, /^They changed or added to their answer, so go by this one\. /);
  assert.deepEqual(await inChat({ chat: "only the color", kept: ["accent"] }), ["accent"]);
  assert.deepEqual(await inChat({ chat: "leave it all", none: true }), []);
});

test("the taste page shows the rules, and their answers change them", wait, async t => {
  const project = makeProject(t);
  await project.ok(["note", "-"], { words: "never autoplay anything", kind: "standing", reach: "everywhere", result: "dislike", work: "product-ui", subject: "tide app" });
  await project.ok(["save"]);
  const { read_version } = JSON.parse(await project.ok(["stats"]));
  await project.ok(["apply", "-"], { read_version, changes: [{ do: "add", status: "rule", route: "standing", polarity: "avoid", text: "Nothing plays by itself.", where: { work: "everywhere" }, for: ["e_0001"] }] });
  const job = project.begin(["open", "taste"]);
  const page = browser(await job.url());
  const { kind, step } = await page.step();
  assert.equal(kind, "taste");
  assert.equal(step.rules[0].because[0].quote, "never autoplay anything");
  await page.post(1, { moved: "done", answers: { [step.rules[0].id]: "wrong", g_999: "true" } });
  const answer = answerOf(await job.done);
  assert.equal(answer.answers.length, 1);
  assert.match(answer.answers[0], /wrong and is gone/);
  assert.deepEqual(answerOf(await project.run(["open"])).answers, answer.answers, "it isn't applied twice");
});

test("help and mistakes in the command", async t => {
  const project = makeProject(t);
  assert.match(await project.ok(["help"]), /start <brief\.json>/);
  assert.match(await project.ok([]), /start <brief\.json>/);
  assert.match((await project.run(["strat"])).err, /There is no command "strat"/);
  assert.match((await project.run(["open", "--fiel"])).err, /Unknown option '--fiel'/);
  const { code, err } = await project.run(["start", "-"]);
  assert.equal(code, 1);
  assert.match(err, /Standard input isn't valid JSON/);
  assert.deepEqual(readdirSync(project.root), []);
});

/* In their own words, and asking for new pictures: every step has a way on that isn't one of the pictures */

const AGAIN = { avoided: "Photos of real rooms" };
const gapsAgain = (need, ids) => {
  const step = gaps(need, ids);
  Object.assign(step.gaps[0], AGAIN);
  return step;
};
const MORE_X = ["x1", "x2", "x3", "x4", "x5", "x6", "x7", "x8", "x9"];

test("a gap says what its pictures share, and a repeated one what was left out", () => {
  const step = gaps("type", ["c1", "c2", "d1"]);
  delete step.gaps[0].shares;
  hasProblem(problemsOf(step), "gaps[0].shares has 0 reasons, and needs 2 to 4.");
  hasProblem(problemsOf(gaps("type", ["c1", "c2", "d1"]), { again: ["type"] }), "gaps[0].avoided is missing. They asked for new pictures here");
  assert.deepEqual(problemsOf(gapsAgain("type", ["c1", "c2", "d1"]), { again: ["type"] }), []);
  const long = gapsAgain("type", ["c1", "c2", "d1"]);
  long.gaps[0].avoided = "x".repeat(101);
  hasProblem(problemsOf(long), "gaps[0].avoided has 101 characters. Say it in one plain line of at most 100.");
});

test("on a gap they can say what they want instead of liking a picture", wait, async t => {
  const project = await decided(t, MORE_X);
  const answer = await project.answer(["-"], { moved: "continue", own: { drawing: "ink lines, drawn by hand" } }, gaps("drawing", ["x1", "x2", "x3"]));
  assert.deepEqual([answer.said, answer.left, answer.again], [[{ need: "drawing", words: "ink lines, drawn by hand" }], [], []]);
  assert.match(answer.next, /What they said they want settles that need by itself/);
  assert.equal(project.session().owners.drawing, undefined);
  assert.match(await project.ok(["enough"]), /^TEST\n[\s\S]*ink lines, drawn by hand/, "their words are part of what the fresh agent plans from");
  await project.answer(["finish"], { moved: "build" });
  const direction = directionOf(project);
  assert.match(direction, /## Include[\s\S]*- ink lines, drawn by hand \(your words, about "About drawing"\)[\s\S]*## Avoid/);
  assert.match(direction, /## Left to the agent\n\nNothing\./);
});

test("asking for new pictures: enough says what to leave out, and twice in a row is stuck", wait, async t => {
  const project = await decided(t, MORE_X);
  const step = gaps("drawing", ["x1", "x2", "x3"]);
  const answer = await project.answer(["-"], { moved: "continue", again: ["drawing"], wrong: { drawing: [step.gaps[0].shares[0], "made up"] }, own: { drawing: "they look like stock photos" }, v: { x1: -1 }, note: { x1: "the plastic" } }, step);
  assert.deepEqual(answer.again, [{ need: "drawing", picked: [step.gaps[0].shares[0]], words: "they look like stock photos" }]);
  assert.deepEqual([answer.said, answer.left], [[], []]);
  assert.match(answer.next, /They want new pictures for drawing, and `enough` says what to leave out/);
  assert.equal(project.session().owners.drawing, undefined);

  const missing = await project.ok(["enough"]);
  assert.match(missing, /^MISSING/);
  assert.ok(missing.includes(`Leave out: ${step.gaps[0].shares[0]}`));
  assert.match(missing, /Their words: "they look like stock photos"/);
  assert.match((await project.run(["enough", "-"], { owners: { drawing: owner("x2", "Thin lines") } })).err, /They asked for new pictures there/);
  assert.match((await project.run(["open", "-", "--check"], gaps("drawing", ["x4", "x5", "x6"]))).err, /gaps\[0\]\.avoided is missing/);

  const again = await project.answer(["-"], { moved: "continue", again: ["drawing"] }, gapsAgain("drawing", ["x4", "x5", "x6"]));
  assert.deepEqual(again.again, [{ need: "drawing", picked: [], words: "" }]);
  const stuck = await project.ok(["enough"]);
  assert.match(stuck, /^STUCK\nThey asked for new pictures for drawing 2 times in a row\./);
  assert.match(stuck, /They didn't say why, so work it out\. Open x4, x5, x6 again/);

  await project.answer(["-"], { moved: "continue", v: { x7: 1 }, note: { x7: "the ink" } }, gapsAgain("drawing", ["x7", "x8", "x9"]));
  assert.doesNotMatch(await project.ok(["enough", "-"], { owners: { drawing: owner("x7", "Thin lines") } }), /new pictures/);
  await project.answer(["finish"], { moved: "build" });
  const direction = directionOf(project);
  assert.ok(direction.split("## Avoid")[1].includes(step.gaps[0].shares[0]), "what they picked as wrong stays something to avoid");
  assert.match(direction, /They said: "they look like stock photos"/);
});

test("asking for new pictures wins over leaving it to the agent", () => {
  const step = gaps("type", ["x1", "x2", "x3"]);
  const choices = cleanChoices(step, { moved: "leave", leave: ["type"], again: ["type"] });
  assert.deepEqual([choices.leave, choices.again], [[], ["type"]]);
  assert.deepEqual(leftIn({ data: step, choices }), []);
});

test("find more: what they kept stays, and the reading comes from all of it", wait, async t => {
  const project = makeProject(t);
  await project.ready([...FIRST, ...MORE_X]);
  const more = await project.answer(["-"], { moved: "more", kept: ["charts"], none: "More like what I kept\nbut with people in them" }, firstSets());
  assert.deepEqual([more.moved, more.kept.map(({ set }) => set), more.more], ["more", ["charts"], "More like what I kept\nbut with people in them"]);
  assert.match(more.next, /They keep that and want to see more beside it/);
  const second = { step: "sets", few: "They asked for more beside one set.", no_longshot: "Not the first round.", sets: [set("people", ["x1", "x2", "x3"])] };
  const job = project.begin(["open", "-"], { input: second });
  const page = browser(await job.url());
  const shown = await page.step();
  assert.deepEqual([shown.after, shown.before], ["more", 1]);
  await page.post(2, { moved: "continue" });
  assert.match(answerOf(await job.done).next, /^Write the reading/, "keeping nothing new is fine");
});

test("the chat can ask for all of it too", wait, async t => {
  const project = makeProject(t);
  await project.ready([...FIRST, ...MORE_X]);
  await project.run(["open", "-", "--wait", "1"], firstSets());
  assert.match((await project.run(["choices", "-"], { chat: "more", more: true })).err, /Nothing was kept or liked/);
  assert.match((await project.run(["choices", "-"], { chat: "more", more: true, none: true, kept: ["charts"] })).err, /more keeps some/);
  const more = await project.chat({ chat: "the charts, but show me others with people", more: true, kept: ["charts"] });
  assert.deepEqual([more.moved, more.kept.map(({ set }) => set)], ["more", ["charts"]]);

  await project.run(["open", "-", "--wait", "1"], gaps("drawing", ["x1", "x2", "x3"]));
  assert.match((await project.run(["choices", "-"], { chat: "hm" })).err, /Nothing was chosen\./);
  assert.match((await project.run(["choices", "-"], { chat: "others", again: ["mood"] })).err, /again\[0\] "mood" isn't in this step/);
  const again = await project.chat({ again: ["drawing"], why: { drawing: "all photos, I want drawings" } });
  assert.deepEqual(again.again, [{ need: "drawing", picked: [], words: "all photos, I want drawings" }]);
  const said = await project.chat({ again: [], why: { drawing: "ink lines" } });
  assert.deepEqual([said.again, said.said.map(({ need }) => need)], [[], ["drawing"]]);
  assert.deepEqual((await project.chat({ chat: "you pick that one", leave: ["drawing"] })).left, ["drawing"]);
});

test("another picture for one job on the result, without what is wrong with this one", wait, async t => {
  const project = await decided(t, MORE_X);
  await project.ok(["enough", "-"], { plan: nothing });
  const job = project.begin(["open", "finish"]);
  const page = browser(await job.url());
  await until(async () => ["whys", "result"].includes((await page.step()).kind), "the end");
  if ((await page.step()).kind === "whys") {
    await page.post(project.session().steps.length, { moved: "continue" });
    await until(async () => (await page.step()).kind === "result", "the result");
  }
  const { references } = (await page.step()).step;
  const [first] = references;
  const [wrong] = (await page.step()).pictures[first.picture].dislike;
  await page.post(project.session().steps.length, { moved: "more", none: `New pictures for: ${first.for}\n${wrong}\nand warmer` });
  assert.equal(answerOf(await job.done).answer, `New pictures for: ${first.for}\n${wrong}\nand warmer`);
  await project.answer(["finish"], { moved: "build" });
  const direction = directionOf(project);
  assert.ok(direction.split("## Avoid")[1].includes(wrong));
  assert.match(direction, /They said: "and warmer"/);
  assert.doesNotMatch(direction, /They said: "New pictures for/);
});
