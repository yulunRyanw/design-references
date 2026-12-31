/* Whole stories, from a brief to what is remembered. The agent runs the real commands, and the person answers with what page.html sends. */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { CLOSER, MORE, NO_SCREEN, WORK_IT_OUT, WRONG } from "../skills/design-references/lib/steps.mjs";
import { FIRST, READING, SKILL, answerOf, brief, browser, firstSets, gaps, isAlive, makeProject, picture, png, reading, set, until } from "./session.helpers.mjs";

const wait = { timeout: 120_000 };
const HTML = readFileSync(join(SKILL, "page.html"), "utf8");

/** Every field the page sends, with what they did filled in. */
const BLANK = { moved: null, kept: [], setNote: {}, v: {}, pick: {}, note: {}, seen: [], none: null, tip: null, brought: "", choose: null, off: [], leave: [], again: [], wrong: {}, own: {}, add: "", why: {}, fix: {}, answers: {}, said: "", clicks: 1 };
const chose = (more, rev = 1) => ({ ...BLANK, rev, ...more });

const logOf = home => readFileSync(join(home, "log.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line));
const tasteOf = home => readFileSync(join(home, "TASTE.md"), "utf8");
const statsOf = async project => JSON.parse(await project.ok(["stats"]));
const apply = async (project, ...changes) => project.run(["apply", "-"], { read_version: (await statsOf(project)).read_version, changes });
const direction = project => readFileSync(join(project.root, "DIRECTION.md"), "utf8");

/** Does what `open` waits for, and returns what it printed. `act` gets the stand-in browser and the current step. */
async function show(project, args, input, act) {
  const job = project.begin(["open", ...args], { input });
  const page = browser(await job.url());
  await act(page, await page.step());
  return answerOf(await job.done);
}
const nextStep = (page, kind) => until(async () => {
  const boot = await page.step();
  return boot.kind === kind && boot;
}, `the ${kind}`);

/** A first round of four sets where they keep the two that show the guess. */
async function roundFor(t, home, work, fits) {
  const project = makeProject(t, { TASTE_HOME: home });
  const names = ["one", "two", "three", "four"];
  const ids = name => [`${name}-a`, `${name}-b`];
  await project.ready(names.flatMap(ids), { work, subject: `a ${work}` });
  const sets = names.map((name, index) => set(name, ids(name), { from: index === 3 ? "longshot" : "search", ...(index < 2 && { fits }) }));
  await show(project, ["-"], { step: "sets", sets }, async (page, boot) => {
    assert.doesNotMatch(JSON.stringify(boot), /fits|breaks|longshot|g_\d/, "the page never learns what is being tested");
    await page.post(boot.n, chose({ moved: "continue", kept: ["one", "two"], seen: names, setNote: { one: "so calm", two: "the empty half" } }));
  });
  await project.answer(["finish"], chose({ moved: "build" }));
  await project.ok(["save"]);
  return project;
}

test("a session ends in a guess, and two other projects turn it into a rule", wait, async t => {
  const tide = makeProject(t);
  const { home } = tide;
  await tide.ready([...FIRST, ...READING, "r5", "g1", "g2", "g3"]);
  assert.match(await tide.ok(["show"]), /Nothing is known about their taste yet/);

  const first = firstSets();
  const [charts] = first.sets;
  const reason = charts.pictures[0].reasons.amount;
  const picked = { v: { c1: 1 }, pick: { c1: [reason] }, setNote: { charts: "the numbers on the water" }, seen: ["charts", "dials"], moved: "continue" };
  const sets = await tide.answer(["-"], chose({ ...picked, kept: ["charts"] }), first);
  assert.deepEqual([sets.kept, sets.passed, sets.unseen], [[{ set: "charts", words: "the numbers on the water" }], ["dials"], ["murals"]]);

  // They go back and keep another set while the agent writes the reading.
  const page = browser(`http://127.0.0.1:${tide.serverOf(1).port}/${tide.serverOf(1).key}/`);
  await page.post(1, chose({ ...picked, kept: ["charts", "dials"] }, 2));
  const read = reading();
  read.readings[0].lines.push({ id: "l3", text: "The land is one flat shape", from: "dials", picture: "d2", settles: "drawing" });
  read.readings[0].pictures.push(picture("r5", { tests: "l3" }));
  const held = answerOf(await tide.run(["open", "-"], read));
  assert.deepEqual([held.step, held.changed, held.kept.length], [1, true, 2]);

  const said = await show(tide, ["-"], read, async (page, boot) => {
    assert.equal(boot.pictures.r5.tests, "l3", "the page shows which pictures belong to a line");
    await page.post(boot.n, chose({ moved: "yes", choose: "a", off: ["l2"], v: { r1: -1, r2: -1 }, note: { r1: "too cramped", r2: "same" } }));
  });
  assert.deepEqual([said.agreed, said.removed, said.disproved].map(lines => lines.map(({ id }) => id)), [["l3"], ["l2"], ["l1"]]);

  const owners = { type: { picture: "c1", take: "Slanted numbers on the water" }, color: { picture: "c1", take: "Black ink on cream paper" }, drawing: { picture: "d2", take: "Flat shapes" } };
  const refused = await tide.run(["enough", "-"], { owners: { ...owners, color: { picture: "r3", take: "One magenta" } } });
  assert.match(refused.err, /tests a line they took off/);
  assert.match((await tide.run(["enough", "-"], { owners: { ...owners, color: { picture: "c2", take: "One magenta" } } })).err, /shows a line they took off/);
  assert.match(await tide.ok(["enough", "-"], { owners }), /^MISSING\n[^\n]+\n- first: What comes first/);
  const left = await tide.answer(["-"], chose({ moved: "leave" }), gaps("first", ["g1", "g2", "g3"]));
  assert.deepEqual(left.left, ["first"]);
  assert.match(await tide.ok(["enough"]), /^TEST\n[\s\S]*Don't report them\.\n- What comes first/);
  assert.match(await tide.ok(["enough", "-"], { plan: { settled: [], madeUp: [{ what: "What comes first on the screen", noticed: true, picture: true }], clashes: [] } }), /^ENOUGH/);

  const end = await show(tide, ["finish"], undefined, async (page, whys) => {
    assert.deepEqual(whys.step.questions.map(({ ref }) => ref), ["dials"], "only what they didn't explain");
    await tide.ok(["choices", "-"], { chat: "skip those, just build it" });
    const result = await nextStep(page, "result");
    assert.deepEqual([result.step.decided, result.step.of, result.step.left], [3, 4, [{ text: "What comes first" }]]);
    await page.post(result.n, chose({ moved: "build" }));
  });
  assert.equal(end.moved, "build");
  const [include, avoid, rest] = direction(tide).split(/## Include|## Avoid|## Left to the agent/).slice(1);
  assert.match(include, /The land is one flat shape/);
  assert.match(avoid, /One strong color for the thing that matters \(you said not this\)/);
  assert.match(rest, /What comes first.*\(you left this to your agent\)/);
  assert.doesNotMatch(direction(tide), /Small numbers sit straight/, "a line whose pictures they disliked is in neither list");

  assert.match(await tide.ok(["save"]), /This was the first save on this machine/);
  assert.match(await tide.ok(["save"]), /There was nothing new to save/);
  const log = logOf(home);
  assert.deepEqual(log.filter(({ type }) => type === "line").map(({ result, reason }) => [result, reason.text]), [["remove", "One strong color for the thing that matters"], ["agree", "The land is one flat shape"]]);
  assert.ok(!log.some(({ reason }) => /just build it|skip/.test(reason?.text ?? "")), "wanting to go on isn't taste");
  const kept = log.find(({ type, result }) => type === "set" && result === "keep");
  assert.equal(kept.reason.text, "the numbers on the water");
  const guess = { do: "add", status: "guess", polarity: "like", text: "Half of the first screen stays empty.", where: { project: kept.project }, for: [kept.id] };
  assert.match((await apply(tide, guess)).out, /g_001 is a new guess/);
  assert.match(tasteOf(home), /Do not follow them when you build[\s\S]*Maybe likes: Half of the first screen stays empty/);

  const ledger = await roundFor(t, home, "product-ui", ["g_001"]);
  assert.equal((await statsOf(ledger)).guesses[0].ready, false);
  const promote = [{ do: "widen", id: "g_001", where: { work: "everywhere" } }, { do: "promote", id: "g_001", route: "sets" }];
  assert.match((await apply(ledger, ...promote)).err, /needs at least 2 first rounds/);
  const label = await roundFor(t, home, "brand", ["g_001"]);
  const [ready] = (await statsOf(label)).guesses;
  assert.deepEqual([ready.ready, ready.test.rounds, ready.test.kept], [true, 2, 4]);
  assert.match((await apply(label, ...promote)).out, /g_001 is now a rule \(like, everywhere\)/);
  assert.match(tasteOf(home), /## Everywhere\n\n- Half of the first screen stays empty\. \(g_001\)/);

  assert.match(await label.ok(["undo"]), /g_001 is a guess again/);
  assert.match((await apply(label, ...promote)).err, /they took back "Half of the first screen stays empty\."/);
});

test("None of these twice, then something they brought in the chat", wait, async t => {
  const project = makeProject(t);
  const second = ["e1", "e2", "f1", "f2"];
  await project.ready([...FIRST, ...second, ...READING, "lake"]);
  const none = await project.answer(["-"], chose({ moved: "none", none: "Too ordinary", seen: ["charts"] }), firstSets());
  assert.match(none.next, /Start again with away\.md/);
  const again = from => ({ step: "sets", sets: [set("hedge", ["e1", "e2"], { from: "away" }), set("fork", ["f1", "f2"], { from })] });

  const job = project.begin(["open", "-"], { input: again("away") });
  await job.url();
  const chat = "nah, these are all wallpaper";
  await project.ok(["choices", "-"], { chat, none: true });
  assert.match(answerOf(await job.done).next, /2 times in a row\. Ask for one thing they love/);
  assert.match((await project.run(["open", "-", "--check"], { step: "sets", sets: [set("more", ["r1", "r2"])] })).err, /2 times in a row/);

  const words = "the lake at my uncle's. whole trees lying on the bottom";
  await project.ok(["note", "-"], { words, kind: "reason", result: "like" });
  const read = reading();
  for (const line of read.readings[0].lines) Object.assign(line, { from: "lake", picture: "lake" });
  const answer = await show(project, ["-"], read, () => project.ok(["choices", "-"], { chat: "yes, but not the one about color", off: ["l2"] }));
  assert.deepEqual([answer.agreed.map(({ id }) => id), answer.removed.map(({ id }) => id)], [["l1"], ["l2"]]);
  assert.match(await project.ok(["enough", "-"], { owners: { type: { picture: "lake", take: "Everything lies still at the bottom" } } }), /^MISSING/, "a yes isn't being stuck");

  await project.answer(["finish"], chose({ moved: "build" }));
  assert.match(direction(project), /- They said: "nah, these are all wallpaper"/);
  await project.ok(["save"]);
  const notes = logOf(project.home).filter(({ type }) => type === "note").map(({ result, reason }) => [result, reason.how, reason.text]);
  assert.deepEqual(notes, [
    ["dislike", "picked", "Too ordinary"],
    ["dislike", "own-words", chat],
    ["agree", "agreed", "yes, but not the one about color"],
    ["like", "own-words", words],
  ]);
});

test("going back and changing nothing in the end leaves the next step standing", wait, async t => {
  const project = makeProject(t);
  await project.ready([...FIRST, ...READING]);
  const first = chose({ moved: "continue", kept: ["charts"], seen: ["charts"] });
  await project.answer(["-"], first, firstSets());
  await show(project, ["-"], reading(), async (page, boot) => {
    // The page asks for the current step after every answer, and shows what it gets.
    await page.post(1, { ...first, rev: 2, moved: null, kept: [] });
    await page.post(1, { ...first, rev: 3 });
    const same = await page.step();
    assert.deepEqual([same.n, same.waiting], [boot.n, false], "nothing changed, so the page goes on to the reading");
    await page.post(1, { ...first, rev: 4, kept: ["charts", "dials"] });
    const changed = await page.step();
    assert.deepEqual([changed.n, changed.waiting], [1, true], "a real change makes the reading out of date");
  });
});

test("a killed open and a killed server lose nothing", wait, async t => {
  const project = makeProject(t);
  await project.ready([...FIRST, ...READING]);
  const lost = project.begin(["open", "-"], { input: firstSets() });
  const url = await lost.url();
  const page = browser(url);
  const { pid } = project.serverOf(1);
  lost.child.kill("SIGKILL");
  await lost.done;
  assert.ok(isAlive(pid));
  await page.post(1, chose({ moved: "continue", kept: ["charts"], setNote: { charts: "the numbers" } }));
  assert.equal(answerOf(await project.run(["open"])).kept[0].set, "charts");

  const job = project.begin(["open", "-"], { input: reading() });
  await job.url();
  await project.killServer(1);
  await until(() => project.serverOf(1).pid !== pid, "the server to come back");
  assert.equal((await page.step()).kind, "reading", "the old address works again");
  await page.post(2, chose({ moved: "yes", choose: "a" }));
  assert.equal(answerOf(await job.done).agreed.length, 2);
});

test("a private project works from files alone, and nothing leaves it", wait, async t => {
  const project = makeProject(t);
  await project.ready([...FIRST, ...READING], { private: true });
  const path = join(project.sessionDir(), "page.html");
  const paste = more => {
    const boot = JSON.parse(readFileSync(path, "utf8").match(/<script id="boot"[^>]*>(.*?)<\/script>/s)[1]);
    assert.equal(boot.mode, "file");
    return { taste: 1, session: boot.session, n: boot.n, choices: chose(more(boot.step)) };
  };
  const send = async more => answerOf(await project.run(["choices", "-"], paste(more)));

  assert.ok((await project.ok(["open", "-", "--file"], firstSets())).includes(path));
  assert.match((await project.run(["choices", "-"], paste(() => ({ kept: ["charts"] })))).err, /copied before they moved on/);
  assert.equal((await send(() => ({ kept: ["charts"], moved: "continue" }))).kept[0].set, "charts");
  await project.ok(["open", "-", "--file"], reading());
  assert.equal((await send(() => ({ moved: "yes", choose: "a" }))).agreed.length, 2);

  await project.ok(["open", "finish", "--file"]);
  const whys = await send(({ questions: [{ id, reasons }] }) => ({ moved: "continue", why: { [id]: { pick: [reasons[0]], text: "" } } }));
  assert.equal(whys.reasons.length, 1);
  assert.match(whys.next, /reload .*page\.html, which shows the result/);
  const end = await send(() => ({ moved: "build" }));
  assert.deepEqual([end.moved, end.reasons], ["build", whys.reasons]);
  assert.match(end.next, /The session is finished/);

  assert.ok(!existsSync(join(project.sessionDir(), "server.json")), "no server was started");
  assert.match(await project.ok(["save"]), /private, so nothing was saved/);
  assert.ok(!existsSync(project.home));
});

test("every answer on the taste page changes its rule, and undo takes all of them back", wait, async t => {
  const project = makeProject(t);
  const { home } = project;
  const statements = ["never autoplay anything", "I always want one photo first", "no dark rooms, ever", "always serif headlines"];
  await project.ok(["note", "-"], statements.map(words => ({ words, kind: "standing", reach: "everywhere", result: "like", work: "product-ui", subject: "tide app" })));
  await project.ok(["save"]);
  for (const [index, words] of statements.entries()) {
    const added = await apply(project, { do: "add", status: "rule", route: "standing", polarity: "like", text: `Rule ${index + 1}.`, where: { work: "everywhere" }, for: [`e_000${index + 1}`] });
    assert.match(added.out, new RegExp(`from "${words}"`));
  }
  const byId = () => Object.fromEntries(JSON.parse(readFileSync(join(home, "rules.json"), "utf8")).rules.map(({ id, status, where }) => [id, [status, where.work ?? where.project]]));
  const before = byId();

  const { answers } = await project.answer(["taste"], chose({ moved: "done", answers: { g_001: "true", g_002: "here", g_003: "wrong" } }));
  assert.equal(answers.length, 3);
  const { id } = JSON.parse(readFileSync(join(project.root, ".taste", "project.json"), "utf8"));
  assert.deepEqual(byId(), { g_001: ["rule", "everywhere"], g_002: ["rule", id], g_003: ["retired", "everywhere"], g_004: ["rule", "everywhere"] });
  await project.ok(["undo"]);
  assert.deepEqual(byId(), before);

  const secret = makeProject(t, { TASTE_HOME: home });
  await secret.ok(["start", "-"], { ...brief, private: true });
  const here = await secret.answer(["taste"], chose({ moved: "done", answers: { g_004: "here" } }));
  assert.match(here.answers[0], /private, so add it to DIRECTION\.md yourself: Rule 4\./);
  const { id: secretId } = JSON.parse(readFileSync(join(secret.root, ".taste", "project.json"), "utf8"));
  for (const file of ["log.jsonl", "rules.json", "TASTE.md"]) assert.ok(!readFileSync(join(home, file), "utf8").includes(secretId), `${file} never names a private project`);
});

test("a finished screen beside its references, and what they say about it", wait, async t => {
  const project = makeProject(t);
  await project.ready(FIRST);
  await project.answer(["-"], chose({ moved: "continue", kept: ["charts"], setNote: { charts: "the numbers" } }), firstSets());
  await project.answer(["finish"], chose({ moved: "build" }));
  project.write("shot.png", png(1280, 800, 3));
  const part = (id, picture) => ({ id, name: `The ${id}`, picture, gap: "Theirs have no boxes. Ours have 12.", fix: `Change the ${id}` });
  const answer = await project.answer(["-"], chose({ moved: "continue", fix: { numbers: true, color: false }, said: "it feels like homework" }), { step: "compare", shot: "shot.png", parts: [part("numbers", "c1"), part("color", "c2")] });
  assert.deepEqual([answer.fix.map(({ id }) => id), answer.skip.map(({ id }) => id)], [["numbers"], ["color"]]);
  assert.match(answer.next, /^Save what they said with `note` first, then do what it asks\. Of your own fixes, make only the ones they ticked/);

  await project.ok(["note", "-"], { words: answer.said, kind: "finished", build: "tide-1", result: "dislike", about: "taste" });
  await project.ok(["save"]);
  const last = logOf(project.home).at(-1);
  assert.deepEqual([last.kind, last.build, last.reason.text, last.subject], ["finished", "tide-1", "it feels like homework", "tide app"]);
  assert.equal(logOf(project.home).filter(({ reason }) => reason?.text === answer.said).length, 1, "what they say on a comparison is saved once, by `note`");
});

test("the page and the script agree on what they share", () => {
  assert.deepEqual(JSON.parse(HTML.match(/^const WRONG = (\[.*\]);$/m)[1]), WRONG);
  assert.deepEqual(JSON.parse(HTML.match(/^const MORE = (\[.*\]);$/m)[1]), MORE);
  assert.deepEqual(JSON.parse(HTML.match(/^const NO_SCREEN = (\[.*\]);$/m)[1].replace("WORK_IT_OUT", JSON.stringify(WORK_IT_OUT))), NO_SCREEN);
  assert.deepEqual(JSON.parse(HTML.match(/^const CLOSER = (\[.*\]);$/m)[1]), CLOSER);
  const sent = HTML.match(/^const blank = \(\) => \(\{ (.*) \}\);$/m)[1].split(/, (?=\w+: )/).map(field => field.split(":")[0]);
  assert.deepEqual(sent.sort(), ["rev", ...Object.keys(BLANK)].sort());
});
