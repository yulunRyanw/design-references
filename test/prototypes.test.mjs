import assert from "node:assert/strict";
import { existsSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { FIRST, brief, browser, firstSets, makeProject, png } from "./session.helpers.mjs";

const wait = { timeout: 90_000 };
const needs = brief.needs.map(({ id }) => id);
const PAGE = "<!doctype html><style>:root{--ink:#123;--gap:8px}\nbody{color:var(--ink)}</style><h1>14:32</h1>";

const part = (id, more = {}) => ({ id, name: `The ${id}`, does: `The ${id} fills the left half`, ...more });
const recipe = (lead, more = {}) => ({
  name: `Led by ${lead}`, first: `The ${lead}, larger than anything else`,
  weights: Object.fromEntries(needs.map(need => [need, need === lead ? "lead" : "quiet"])),
  parts: [part("figure"), part("line"), part("ground")], ...more,
});
const three = (more = {}) => ({ size: "computer", content: "High water 14:32. 4.1 metres.", recipes: [recipe("first", { familiar: "Weather apps: the hour on top, the week below" }), recipe("type"), recipe("color")], ...more });

/** A tide app where everything has an owner, so prototypes come next. */
async function decided(t) {
  const project = makeProject(t);
  await project.ready(FIRST, { work: "product-ui" });
  await project.answer(["-"], { moved: "continue", kept: ["charts"], setNote: { charts: "the numbers" } }, firstSets());
  const owners = Object.fromEntries(needs.map(need => [need, { picture: "c1", take: "Small slanted numbers" }]));
  assert.match(await project.ok(["enough", "-"], { owners }), /^ENOUGH\nnext: Build prototypes, as in prototypes\.md/, "no plan has to be imagined first");
  const folder = number => join(project.sessionDir(), "prototypes", String(number));
  let shade = 10;
  /** What the builders and `prototype` do, without a real browser. */
  const build = async (input, numbers) => {
    const out = await project.ok(["prototype", "-"], input);
    for (const number of numbers) writeFileSync(join(folder(number), "index.html"), `${PAGE}${number}`);
    const { items } = project.session().batch;
    const pictures = Object.fromEntries(items.map(({ number }) => [number, project.write(`shot-${number}.png`, png(1440, 900, shade++))]));
    await project.ok(["prototype", "-"], { pictures });
    return out;
  };
  return { ...project, folder, build };
}
const show = (project, choices) => project.answer(["prototypes"], choices);
const directionOf = project => readFileSync(join(project.root, "DIRECTION.md"), "utf8");

test("recipes are checked before anyone builds from them", wait, async t => {
  const project = await decided(t);
  const refused = async (input, ...problems) => {
    const { code, err } = await project.run(["prototype", "-"], input);
    assert.equal(code, 1, err);
    for (const problem of problems) assert.match(err, problem);
  };
  await refused({}, /needs "size", "content" and "recipes"/);
  await refused({ recipes: [recipe("first")] }, /size must be/, /content is missing/, /recipes has 1, and needs 3 to 6.*"few"/, /Exactly one recipe is "familiar"/);
  await refused(three({ recipes: [recipe("first", { familiar: "Weather apps" }), recipe("type"), recipe("type", { name: "Again" })] }), /recipes\[2\] has the same weights and the same first thing as recipes\[1\]/);
  const even = recipe("type", { weights: Object.fromEntries(needs.map(need => [need, "strong"])) });
  const two = recipe("color", { weights: { ...recipe("color").weights, first: "lead" }, parts: [part("a"), part("a"), part("b", { from: "prototype-9-x" })] });
  await refused(three({ recipes: [recipe("first", { familiar: "x" }), even, two] }), /recipes\[1\]\.weights has 0 that lead/, /recipes\[2\]\.weights has 2 that lead/, /"a" is used twice/, /from "prototype-9-x" isn't a part/);
  await refused(three({ recipes: [recipe("first", { weights: {}, parts: [] }), null, recipe("type")] }), /weights\.type must be/, /parts has 0/, /recipes\[1\] must be an object/);
  assert.equal(project.session().batch, undefined, "nothing was saved");
});

test("each builder gets its own recipe and never hears of the others", wait, async t => {
  const project = await decided(t);
  const out = await project.ok(["prototype", "-"], three());
  assert.match(out, /3 prototypes to build:[\s\S]*BRIEF\.md[\s\S]*next: Start one fresh copy of yourself for each/);
  const text = readFileSync(join(project.folder(2), "BRIEF.md"), "utf8");
  assert.match(text, /# Build one first screen: Led by type/);
  assert.ok(text.indexOf("### Numbers: lead") < text.indexOf("### Color: quiet"), "what leads comes first");
  assert.match(text, /Picture, only for this: .*c1\.png/);
  assert.match(text, /the numbers/, "what they said is in it");
  assert.match(text, /High water 14:32\. 4\.1 metres\./);
  assert.match(text, /1440 by 900/);
  assert.doesNotMatch(text, /Led by color|Led by first|prototypes to build/);

  const early = await project.run(["open", "prototypes"]);
  assert.match(early.err, /Prototype 1 has no picture yet/);
  assert.match((await project.run(["prototype"])).err, /Prototype 1 isn't built yet/);
  for (const n of [1, 2, 3]) writeFileSync(join(project.folder(n), "index.html"), n === 2 ? `${PAGE}<script src="https://cdn.example.com/x.js"></script><link href="https://fonts.googleapis.com/css2?family=Inter" rel="stylesheet">` : PAGE);
  const outside = (await project.run(["prototype"])).err;
  assert.match(outside, /Prototype 2 asks for https:\/\/cdn\.example\.com\/x\.js/);
  assert.doesNotMatch(outside, /googleapis/, "typefaces may come from there");
});

test("a recipe that didn't change keeps its number and what was built", wait, async t => {
  const project = await decided(t);
  await project.build(three(), [1, 2, 3]);
  const recipes = three().recipes;
  const out = await project.ok(["prototype", "-"], { recipes: [recipes[0], recipe("drawing"), recipes[2]] });
  assert.match(out, / {2}1 .*already built/);
  assert.match(out, / {2}4 {2}Led by drawing/);
  assert.match(out, / {2}3 .*already built/);
});

test("prototypes are served to the page alone, in a frame that reaches nothing", wait, async t => {
  const project = await decided(t);
  await project.build(three(), [1, 2, 3]);
  writeFileSync(join(project.folder(1), "a b.css"), "x{}");
  symlinkSync(join(project.root, "DIRECTION.md"), join(project.folder(1), "out.html"));
  writeFileSync(join(project.root, "DIRECTION.md"), "secret");
  const job = project.begin(["open", "prototypes"]);
  const page = browser(await job.url());
  const boot = await page.step();
  assert.equal(boot.kind, "prototypes");
  assert.deepEqual(boot.step.prototypes.map(({ number, lead }) => [number, lead]), [[1, "What comes first"], [2, "Numbers"], [3, "Color"]]);
  assert.equal(boot.step.prototypes[0].weights, undefined, "the page doesn't say which weights the agent gave");
  assert.ok(boot.pictures["prototype-1"].src);

  const src = boot.step.prototypes[0].src;
  const got = await page.ask(`${page.path}${src}`);
  assert.equal(got.status, 200);
  assert.match(got.text, /14:32/);
  const policy = got.headers["content-security-policy"];
  for (const rule of [/connect-src 'none'/, /form-action 'none'/, /sandbox allow-scripts allow-forms$/]) assert.match(policy, rule);
  assert.doesNotMatch(policy, /allow-same-origin|allow-top-navigation|allow-popups/);
  assert.match((await page.ask(page.path)).headers["content-security-policy"], /frame-src 'self'/);
  assert.equal((await page.ask(`${page.path}prototypes/1/a%20b.css`)).status, 200);
  for (const path of ["1", "1/", "1/BRIEF.md", "1/out.html", "1/../../session.json", "1/%2e%2e/%2e%2e/session.json", "1/..%2f..%2fsession.json", "x/index.html", "1/%zz", "9/index.html", "1/.hidden.css"]) {
    assert.equal((await page.ask(`${page.path}prototypes/${path}`)).status, 404, path);
  }
  assert.equal((await page.ask(`/${"0".repeat(32)}/${src}`)).status, 404, "not without the key");
  await page.post(boot.n, { moved: "leave" });
  await job.done;
});

test("one kept is the screen, and everything after it follows it", wait, async t => {
  const project = await decided(t);
  await project.build(three(), [1, 2, 3]);
  const chosen = await show(project, { moved: "lock", kept: ["prototype-2"], setNote: { "prototype-2": "the numbers feel like a dial" }, v: { "prototype-2-line": 1, "prototype-3-ground": -1, "prototype-1-figure": 1 }, note: { "prototype-3-ground": "too loud" } });
  assert.equal(chosen.chosen, "prototype-2");
  assert.match(chosen.next, /`open finish`/);
  assert.deepEqual(chosen.disliked.map(({ part, words }) => [part, words]), [["prototype-3-ground", "too loud"]]);

  const job = project.begin(["open", "finish"]);
  const page = browser(await job.url());
  let boot = await page.step();
  if (boot.kind === "whys") {
    await page.post(boot.n, { moved: "continue" });
    boot = await page.step();
  }
  assert.equal(boot.kind, "result");
  assert.deepEqual(boot.step.screen, { id: "prototype-2", number: 2, name: "Led by type", by: "them" });
  assert.deepEqual(boot.step.left, [], "the screen shows every decision");
  await page.post(boot.n, { moved: "build" });
  await job.done;

  const direction = directionOf(project);
  assert.match(direction, /## The chosen screen\n\n\*\*Led by type\.\*\* They chose this one after 3 prototypes/);
  assert.match(direction, /prototypes\/2\/index\.html/);
  assert.match(direction, /--ink:#123;[\s\S]*--gap:8px;/);
  assert.match(direction, /the numbers feel like a dial/);
  assert.match(direction, /The line: The line fills the left half/);
  assert.doesNotMatch(direction.split("## Avoid")[0], /The figure fills/, "a part they liked on another screen isn't asked for any more");
  assert.match(direction.split("## Avoid")[1], /too loud/);
  assert.ok(existsSync(project.folder(2)));
  for (const n of [1, 3]) assert.ok(!existsSync(project.folder(n)), "the others are gone, so no agent copies one");
  assert.ok(existsSync(join(project.sessionDir(), project.read("pictures.json")["prototype-1"].file)), "their pictures stay");

  assert.match(await project.ok(["save"]), /./);
  const log = readFileSync(join(project.home, "log.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line));
  const about = text => log.find(entry => entry.reason?.text === text);
  assert.equal(about("too loud").result, "dislike");
  assert.equal(about("The line: The line fills the left half").result, "like");
  assert.equal(about("the numbers feel like a dial").result, "like");
});

test("mixing keeps what they liked, drops what they didn't, and never loses a kept one", wait, async t => {
  const project = await decided(t);
  await project.build(three(), [1, 2, 3]);
  const told = await show(project, { moved: "continue", kept: ["prototype-1", "prototype-3"], v: { "prototype-2-line": 1, "prototype-3-ground": -1 } });
  assert.match(told.next, /Every part they liked is in at least one/);

  const mix = from => recipe("type", { name: "Mix", parts: [part("figure"), part("line", from && { from }), part("ground")] });
  const refused = async (from, problem) => assert.match((await project.run(["prototype", "-"], { recipes: [mix(from)] })).err, problem);
  await refused(null, /They liked "The line" \(prototype-2-line\), and no recipe uses it/);
  await refused("prototype-3-ground", /They disliked "The ground"/);
  await project.build({ recipes: [mix("prototype-2-line")] }, [4]);
  const brief = readFileSync(join(project.folder(4), "BRIEF.md"), "utf8");
  assert.match(brief, /\*\*The line\.\*\* .*They liked this on another screen: .*prototypes[\\/]2[\\/]index\.html/, "its builder can see the part they liked");
  assert.equal(brief.match(/on another screen/g).length, 1);

  const job = project.begin(["open", "prototypes"]);
  const page = browser(await job.url());
  const boot = await page.step();
  assert.deepEqual(boot.step.prototypes.map(({ number, before }) => [number, before]), [[4, false], [1, true], [3, true]]);
  assert.equal(boot.votes["prototype-3-ground"].v, -1, "what they said about a kept one is still there");
  // They change their mind about the part, under its new id.
  await page.post(boot.n, { moved: "continue", kept: ["prototype-4"], none: "Just more like this one", v: { "prototype-4-line": -1 } });
  await job.done;
  await refused("prototype-4-line", /They disliked "The line" \(prototype-4-line\)/);
  await refused("prototype-2-line", /They disliked "The line"/);
});

test("none of them asks what was off, and twice in a row starts again", wait, async t => {
  const project = await decided(t);
  await project.build(three(), [1, 2, 3]);
  assert.match((await show(project, { moved: "none", none: "How it looks" })).next, /The references are off/);
  await project.build({ recipes: [recipe("drawing")] }, [4]);
  const second = await show(project, { moved: "none", none: "What is on it\nno week, only today" });
  assert.match(second.next, /away\.md/);
  assert.equal(second.round, 2);

  const other = await decided(t);
  await other.build(three(), [1, 2, 3]);
  const told = await show(other, { moved: "none", none: "What is on it\nno week, only today" });
  assert.match(told.next, /Change `content` as they said/);
  await other.ok(["prototype", "-"], { recipes: [recipe("drawing")], content: "14:32" });
  assert.match(readFileSync(join(other.folder(4), "BRIEF.md"), "utf8"), /no week, only today/, "the next builder hears what they said");
});

test("they can leave the choice to the agent, and answer in the chat", wait, async t => {
  const project = await decided(t);
  assert.match((await project.run(["lock", "1"])).err, /didn't leave this choice to you/);
  await project.build(three(), [1, 2, 3]);
  const job = project.begin(["open", "prototypes"]);
  await job.url();
  assert.match((await project.run(["choices", "-"], { chat: "hm" })).err, /Nothing was chosen/);
  const told = await project.chat({ chat: "you pick", choose: true });
  assert.match(told.next, /Run `lock <number>`/);
  await job.done;
  assert.match((await project.run(["lock", "7"])).err, /1, 2 and 3/);
  assert.match(await project.ok(["lock", "3"]), /Prototype 3, "Led by color", is the chosen screen/);

  const again = await project.chat({ step: project.session().steps.at(-1).n, chat: "no wait, number two", kept: ["prototype-2"] });
  assert.equal(again.chosen, "prototype-2");
  assert.equal(project.session().locked ?? null, null, "their own choice replaces the agent's");
});

test("a changed page needs a new picture, and an earlier answer that changes drops the recipes", wait, async t => {
  const project = await decided(t);
  await project.build(three(), [1, 2, 3]);
  writeFileSync(join(project.folder(1), "index.html"), "<h1>other</h1>");
  assert.match((await project.run(["open", "prototypes"])).err, /Prototype 1 changed since its picture was taken/);
  await project.chat({ step: 1, chat: "the dials after all", kept: ["dials"] });
  assert.match((await project.run(["open", "prototypes"])).err, /no recipes yet, or they changed an earlier answer/);
});

test("the script takes the pictures itself, and reports a page that breaks", { timeout: 120_000 }, async t => {
  const project = await decided(t);
  await project.ok(["prototype", "-"], three());
  for (const n of [1, 2, 3]) writeFileSync(join(project.folder(n), "index.html"), `${PAGE}${"<p>The tide turns at noon</p>".repeat(20)}${n === 2 ? "<script>missing()</script>" : ""}`);
  const { code, out, err } = await project.run(["prototype"]);
  if (/no Chrome, Edge/.test(err)) return t.skip("no browser here");
  assert.equal(code, 0, err);
  assert.match(out, /Check: prototype 2 has an error: .*missing is not defined/);
  assert.doesNotMatch(out, /prototype [13] has an error/);
  const { w, h } = project.read("pictures.json")["prototype-1"];
  assert.deepEqual([w, h], [1440, 900]);
});
