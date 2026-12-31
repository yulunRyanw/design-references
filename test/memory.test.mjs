import assert from "node:assert/strict";
import fs, { chmodSync, existsSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { join } from "node:path";
import { beforeEach, describe, test } from "node:test";
import { readLines, sessionsIn, withLock } from "../skills/design-references/lib/common.mjs";
import * as memory from "../skills/design-references/lib/memory.mjs";
import { answerTaste, apply, note, save, show, stats, tasteStep, undo } from "../skills/design-references/lib/memory.mjs";
import { indexLog, luck, record, strength, waysToHit, weakness } from "../skills/design-references/lib/rules.mjs";
import { aSet, addToLog, enterProject, entry, git, makeRepo, newHome, picture, readJson, writeSession } from "./memory.helpers.mjs";

let base, home, log;
beforeEach(() => ({ base, home, log } = newHome()));

const rules = () => readJson(join(home, "rules.json"));
const rule = id => rules().rules.find(one => one.id === id);
const page = () => readFileSync(join(home, "TASTE.md"), "utf8");
const add = (...entries) => addToLog(home, ...entries);
const change = (...changes) => apply({ read_version: stats().read_version, changes });
const refused = async (work, ...patterns) => {
  const before = snapshot(home);
  await assert.rejects(work, error => {
    assert.equal(error.name, "Error");
    assert.ok(Array.isArray(error.problems), error.stack);
    for (const pattern of patterns) assert.match(error.message, pattern);
    return true;
  });
  assert.deepEqual(snapshot(home), before, "a refusal changes nothing");
};
const guess = (text, more = {}) => ({ do: "add", status: "guess", polarity: "like", text, where: { project: "bakery-0001" }, for: ["e_0001"], ...more });
const said = (text, more = {}) => ({ do: "add", status: "rule", route: "standing", polarity: "avoid", text, where: { work: "everywhere" }, for: ["e_0001"], ...more });

function snapshot(folder) {
  if (!existsSync(folder)) return null;
  return readdirSync(folder, { recursive: true }).sort().map(name => {
    const path = join(folder, name);
    const { mtimeMs } = statSync(path);
    return [name, mtimeMs, statSync(path).isFile() ? readFileSync(path, "utf8") : null];
  });
}

describe("the test on sets", () => {
  /** Every way to keep K of N sets, in every round, counted one by one. */
  function byHand(rounds, polarity) {
    const observed = rounds.reduce((total, { k }) => total + k, 0);
    let totals = [0];
    for (const { N, K, n } of rounds) {
      const hits = [];
      for (let kept = 0; kept < 2 ** N; kept++) {
        const bits = kept.toString(2).padStart(N, "0");
        if (bits.replaceAll("0", "").length === K) hits.push(bits.slice(0, n).replaceAll("0", "").length);
      }
      totals = totals.flatMap(total => hits.map(hit => total + hit));
    }
    const asGood = totals.filter(total => (polarity === "like" ? total >= observed : total <= observed)).length;
    return { p: asGood / totals.length, unlikely: asGood * 20 < totals.length };
  }

  test("numbers worked out by hand", () => {
    // 2 kept of 5, and both are the 2 that show it: 1 way of the 10 to choose 2 from 5.
    const both = { N: 5, K: 2, n: 2, k: 2 };
    assert.equal(luck([both], "like").p, 0.1);
    assert.equal(luck([both, both], "like").p, 0.01);
    // None of the 2 that show it was kept: 3 ways of the 10.
    const neither = { N: 5, K: 2, n: 2, k: 0 };
    assert.equal(luck([neither], "avoid").p, 0.3);
    assert.equal(luck([neither, neither], "avoid").p, 0.09);
    assert.equal(luck([neither, neither, neither], "avoid").p, 0.027);
    assert.deepEqual(waysToHit(both), [3n, 6n, 1n]);
  });

  test("exactly 5% isn't under 5%", () => {
    const rounds = [{ N: 4, K: 1, n: 1, k: 1 }, { N: 5, K: 1, n: 1, k: 1 }];
    assert.deepEqual(luck(rounds, "like"), { p: 0.05, unlikely: false });
  });

  test("every small round, and mixes of rounds, against counting them one by one", () => {
    const all = [];
    for (let N = 2; N <= 6; N++) for (let K = 1; K < N; K++) for (let n = 1; n < N; n++) {
      for (let k = Math.max(0, K + n - N); k <= Math.min(K, n); k++) all.push({ N, K, n, k });
    }
    const mixes = [...all.map(round => [round]), ...all.map((round, i) => [round, all[(i * 7 + 3) % all.length], all[(i * 13 + 5) % all.length]])];
    for (const rounds of mixes) for (const polarity of ["like", "avoid"]) {
      const expected = byHand(rounds, polarity);
      const actual = luck(rounds, polarity);
      assert.ok(Math.abs(actual.p - expected.p) < 1e-5, JSON.stringify({ rounds, polarity, expected, actual }));
      assert.equal(actual.unlikely, expected.unlikely);
    }
  });

  test("a like is ready when what fits it is kept, and an avoid when it isn't", async () => {
    add(entry.picked("One photo first"));
    await change(guess("One photo fills the screen."), guess("Badges on photos.", { polarity: "avoid" }));
    add(entry.round("g_001", "FFkkk", { session: 2 }));
    assert.equal(stats().guesses[0].ready, false, "one round is never enough");
    add(entry.round("g_001", "FFkkk", { session: 3 }));
    const [like, avoid] = stats().guesses;
    assert.deepEqual(like.test, { rounds: 2, sets: 10, showed_it: 4, kept: 4, expected_by_luck: 1.6, p: 0.01, by_work: { "marketing-site": { showed_it: 4, kept: 4 } } });
    assert.equal(like.ready, true);
    assert.equal(avoid.test.rounds, 0);

    add([4, 5, 6].flatMap(session => entry.round("g_002", "bbKKk", { session })));
    assert.equal(stats().guesses[1].test.p, 0.027);
    assert.equal(stats().guesses[1].ready, true);
  });

  test("the numbers are split by kind of work, so a taste that holds in one and fails in another shows", async () => {
    add(entry.standing("One big photo first"));
    await change(said("One photo first.", { polarity: "like" }));
    add([2, 3].flatMap(session => entry.round("g_001", "FFkkk", { session })), entry.round("g_001", "ffKkk", { session: 4, project: "ledger-0003", work: "product-ui" }));
    assert.deepEqual(stats().rules[0].test.by_work, { "marketing-site": { showed_it: 4, kept: 4 }, "product-ui": { showed_it: 2, kept: 0 } });
  });

  test("a guess narrowed to one kind of work is only tested there. One tied to a project is tested everywhere", async () => {
    add(entry.picked("Dense tables"));
    await change(guess("Tables fill the page.", { where: { work: "everywhere" } }), guess("Tables, in this project."));
    const ui = { project: "ledger-0003", work: "product-ui" };
    for (const id of ["g_001", "g_002"]) {
      for (const n of [1, 2]) add(entry.round(id, "FFkkk", { session: `${id}/${n}`, ...ui }));
      for (const n of [3, 4, 5]) add(entry.round(id, "ffKKk", { session: `${id}/${n}` }));
    }
    assert.deepEqual(stats().guesses.map(({ ready, test: { rounds } }) => [ready, rounds]), [[false, 5], [false, 5]]);
    for (const one of stats().guesses) assert.match(one.should_retire, /In 5 first rounds they kept 4 of the 10 sets that follow it, no better than luck/);
    await change({ do: "narrow", id: "g_001", where: { work: "product-ui" } });
    const [narrowed, tied] = stats().guesses;
    assert.deepEqual([narrowed.ready, narrowed.should_retire, narrowed.test.rounds], [true, undefined, 2]);
    assert.deepEqual([tied.ready, tied.test.rounds], [false, 5]);
  });

  test("one round is never enough, however clear it is", async () => {
    add(entry.picked("One photo"));
    await change(guess("One photo first."));
    add(entry.round("g_001", "FFFkkkk", { session: 2 }));
    const [{ ready, test: numbers }] = stats().guesses;
    assert.deepEqual([ready, numbers.rounds, numbers.p], [false, 1, Math.floor(1e6 / 35) / 1e6]);
    await refused(() => change({ do: "promote", id: "g_001", route: "sets" }), /at least 2 first rounds/);
  });

  test("the wrong direction is never ready", async () => {
    add(entry.picked("One photo first"));
    await change(guess("Liked, but passed."), guess("Avoided, but kept.", { polarity: "avoid" }));
    add([2, 3, 4].flatMap(session => [...entry.round("g_001", "ffKKk", { session }), ...entry.round("g_002", "BBkkk", { session: session + 10 })]));
    const [like, avoid] = stats().guesses;
    assert.deepEqual([like.ready, avoid.ready, like.test.rounds, avoid.test.rounds], [false, false, 3, 3]);
  });

  test("only first rounds after the guess, with something to compare, count", async () => {
    add(entry.picked("One photo first"), entry.round("g_001", "FFkkk", { session: 2 }));
    await change(guess("One photo fills the screen."));
    add(
      entry.round("g_001", "FFkkk", { session: 3, round: 2 }), // a later round
      entry.round("g_001", "FFKKK", { session: 4 }), // everything kept
      entry.round("g_001", "ffkkk", { session: 5 }), // nothing kept
      entry.round("g_001", "FFfff", { session: 6 }), // every set fits
      entry.round("g_001", "KKkkk", { session: 7 }), // none fits
      entry.round("g_001", "FFkkk", { session: 8, who: "Ana" }), // someone else's choices
    );
    assert.equal(stats().guesses[0].test.rounds, 0);
  });
});

describe("a guess that isn't true", () => {
  test("goes after five first rounds no better than luck, and not before", async () => {
    add(entry.picked("Yellowed paper"));
    await change(guess("Everything sits on yellowed paper."));
    add([2, 3, 4, 5].flatMap(session => entry.round("g_001", "ffKkk", { session })));
    assert.equal(stats().guesses[0].should_retire, undefined);
    add(entry.round("g_001", "ffKkk", { session: 6 }));
    assert.equal(stats().guesses[0].should_retire, "In 5 first rounds they kept 0 of the 10 sets that follow it, no better than luck.");
  });

  test("one that does better than luck stays, also when it isn't proven yet", async () => {
    add(entry.picked("Yellowed paper"));
    await change(guess("Everything sits on yellowed paper."));
    add([2, 3, 4, 5, 6].flatMap(session => entry.round("g_001", session === 2 ? "FFkkk" : "FfKkk", { session })));
    const [one] = stats().guesses;
    assert.deepEqual([one.ready, one.should_retire], [false, undefined]);
  });
});

describe("strength", () => {
  test("the table, and what never counts", () => {
    const entries = [
      entry.standing("Never this"), entry.finished("Heavy", "v1"), entry.picked("Same", { reason: { text: "Mine", how: "own-words" } }), entry.picked("Picked"),
      entry.line("A line", "remove"), entry.liked("p"), entry.set("s", "pass"),
      entry.line("A line", "agree"), entry.words("Stutters", { about: "execution" }), entry.standing("Hers", { who: "Ana" }), { ...entry.standing("x"), reason: undefined, reading: "Only mine" }, entry.standing("Misread"),
    ].map((item, index) => ({ id: `e_${index + 1}`, ...item }));
    const index = indexLog([...entries, { ...entry.words("What I meant"), id: "e_13", corrects: "e_12" }]);
    assert.deepEqual(entries.map(item => strength(item, index)), [1, 2, 3, 4, 4, 5, 5, null, null, null, null, null]);
  });

  test("apply refuses every one that never counts, and says why", async () => {
    add(entry.line("A line", "agree"), entry.words("Stutters", { about: "execution" }), entry.standing("Hers", { who: "Ana" }), { ...entry.standing("x"), reason: undefined, reading: "Only mine" }, entry.standing("Misread"), entry.words("Meant this", { corrects: "e_0005" }));
    await refused(
      () => change(...[1, 2, 3, 4, 5, 99].map(n => guess(`Number ${n}.`, { for: [`e_${String(n).padStart(4, "0")}`] }))),
      /changes\[0\]\.for: e_0001 .*agreed/, /changes\[1\]\.for: e_0002 .*how something was made/, /changes\[2\]\.for: e_0003 .*Ana/, /changes\[3\]\.for: e_0004 .*only a reading/, /changes\[4\]\.for: e_0005 .*corrected/, /changes\[5\]\.for: e_0099 isn't in the log/,
    );
    await refused(() => change(said("Built on nothing.", { for: ["e_0003"] })), /Ana/);
  });

  test("a set they keep that was logged as someone else's never helps a rule", async () => {
    add(entry.picked("One"), entry.picked("One", { project: "pottery-0002", who: "Ana" }));
    await refused(() => change({ ...guess("One."), status: "rule", route: "twice", for: ["e_0001", "e_0002"] }), /e_0002 .*Ana/);
  });
});

describe("routes", () => {
  const rulesFrom = (route, ids, more = {}) => ({ ...guess("One photo fills the screen."), status: "rule", route, for: ids, ...more });

  test("standing takes one statement that was meant to last", async () => {
    const [weak, strong] = add(entry.words("I like it"), entry.standing("Never autoplay anything", { result: "dislike" }));
    await refused(() => change(said("Nothing plays by itself.", { for: [weak] })), /standing route needs a statement/);
    const text = await change(said("Nothing plays by itself.", { for: [strong] }));
    assert.match(text, /g_001 is now a rule \(avoid, everywhere\), because they said so, from "Never autoplay anything": Nothing plays by itself\./);
    assert.equal(rule("g_001").status, "rule");
  });

  test("finished takes two different builds", async () => {
    const ids = add(entry.finished("Too heavy", "v1"), entry.finished("Heavy again", "v1"), entry.finished("Still heavy", "v2"), entry.finished("Heavy", "v1", { project: "pottery-0002" }));
    await refused(() => change(rulesFrom("finished", ids.slice(0, 2))), /two different builds, and this has 1/);
    const [liked] = add(entry.finished("Light at last", "v3", { result: "dislike" }));
    await refused(() => change(rulesFrom("finished", [ids[0], liked])), /two reactions that agree/);
    await change(rulesFrom("finished", [ids[0], ids[2]]));
    await change({ ...rulesFrom("finished", [ids[0], ids[3]]), text: "The same name in two projects is two builds." });
  });

  test("twice takes a reason from two projects", async () => {
    const [here, again, there, bare, removed] = add(
      entry.picked("One photo"), entry.picked("One photo"), entry.words("Each bowl gets the page", { project: "pottery-0002" }), entry.liked("p", { project: "pottery-0002" }), entry.line("A grid", "remove", { project: "ledger-0003" }));
    await refused(() => change(rulesFrom("twice", [here, again])), /from two projects, and this has 1/);
    await refused(() => change(rulesFrom("twice", [here, bare])), /from two projects, and this has 1/);
    const text = await change(rulesFrom("twice", [here, there]));
    assert.match(text, /from "Each bowl gets the page"/, "their words are shown, and a picked reason isn't passed off as a quote");
    await change({ ...rulesFrom("twice", [here, removed]), text: "Reasons they picked and lines they took off both count." });
  });

  test("twice fails when something as strong is against it, and holds when it is weaker", async () => {
    add(entry.picked("One photo"), entry.words("Each bowl alone", { project: "pottery-0002" }), entry.picked("Too empty"), entry.liked("crowded", { result: "dislike" }));
    await change(guess("One photo first."), guess("One photo first, again.", { where: { project: "pottery-0002" } }));
    await refused(
      () => change({ do: "cite", id: "g_001", for: ["e_0002"], against: ["e_0003"] }, { do: "promote", id: "g_001", route: "twice" }),
      /changes\[1\]: e_0003 is against it and at least as strong/,
    );
    await change({ do: "cite", id: "g_002", for: ["e_0002"], against: ["e_0004"] }, { do: "promote", id: "g_002", route: "twice" });
    assert.equal(rule("g_002").route, "twice");
  });

  test("twice isn't stopped by something from where it doesn't apply, but can't be widened over it", async () => {
    add(entry.picked("Empty pages"), entry.picked("Empty pages", { project: "pottery-0002" }), entry.words("Pack it in", { project: "ledger-0003", work: "product-ui" }));
    await change(guess("Most of the page is empty.", { where: { work: "everywhere" }, for: ["e_0001", "e_0002"] }), { do: "cite", id: "g_001", against: ["e_0003"] });
    await refused(() => change({ do: "promote", id: "g_001", route: "twice" }), /e_0003 is against it.*Narrow it to where it is true/);
    await change({ do: "narrow", id: "g_001", where: { work: "marketing-site" } }, { do: "promote", id: "g_001", route: "twice" });
    add(entry.picked("Empty pages", { project: "zine-0004", work: "editorial" }));
    await refused(() => change({ do: "cite", id: "g_001", for: ["e_0004"] }, { do: "widen", id: "g_001", where: { work: "everywhere" } }), /changes\[1\]: e_0003 is against it/);
  });

  test("sets is worked out again, whatever the agent says", async () => {
    add(entry.picked("One photo first"));
    await refused(() => change(rulesFrom("sets", ["e_0001"])), /at least 2 first rounds/);
    await change(guess("One photo fills the screen."));
    add(entry.round("g_001", "FFkkk", { session: 2 }), entry.round("g_001", "FfKkk", { session: 3 }));
    // 3 or 4 of 4: 0.1 x 0.6, twice, and 0.1 x 0.1.
    await refused(() => change({ do: "promote", id: "g_001", route: "sets" }), /This has 2 rounds and 13\.0%/);
    add(entry.round("g_001", "FFkkk", { session: 4 }));
    await change({ do: "promote", id: "g_001", route: "sets" });
    assert.equal(rule("g_001").rule_since, log().at(-1).id);
  });
});

describe("reach", () => {
  const promoteBy = (route, where, ids) => ({ ...guess("One photo fills the screen."), status: "rule", route, where, for: ids });

  test("a kind of work takes two projects of that kind", async () => {
    const [a, b, c, other] = add(entry.picked("One"), entry.finished("One", "v1"), entry.finished("One", "v2"), entry.picked("One", { project: "ledger-0003", work: "product-ui" }));
    const [d] = add(entry.picked("One", { project: "pottery-0002" }));
    await refused(() => change(promoteBy("finished", { work: "marketing-site" }, [b, c])), /two projects of that kind, and this has 1/);
    await refused(() => change(promoteBy("twice", { work: "marketing-site" }, [a, other])), /two projects of that kind, and this has 1\. It held in two kinds of work, so widen it to everywhere first/);
    await change(promoteBy("twice", { work: "marketing-site" }, [a, d]));
  });

  test("everywhere takes two kinds of work in two projects", async () => {
    const [a, sameKind, sameProject, both] = add(entry.picked("One"), entry.picked("One", { project: "pottery-0002" }), entry.picked("One", { project: "bakery-0001", work: "brand" }), entry.picked("One", { project: "ledger-0003", work: "product-ui" }));
    await refused(() => change(promoteBy("twice", { work: "everywhere" }, [a, sameKind])), /two kinds of work in two projects/);
    await change(promoteBy("twice", { work: "everywhere" }, [a, both]));
    await refused(() => change({ ...promoteBy("finished", { work: "everywhere" }, [a, sameProject]), text: "Two kinds inside one project." }), /two kinds of work in two projects/);
  });

  test("a statement reaches as far as they said, and no further", async () => {
    const [project, work, all] = add(entry.standing("Not on this page", { reach: "project" }), entry.standing("Not on my sites", { reach: "work" }), entry.standing("Never"));
    await refused(() => change(said("A.", { for: [project], where: { work: "marketing-site" } })), /two projects of that kind/);
    await refused(() => change(said("B.", { for: [work], where: { work: "everywhere" } })), /reaches everywhere/);
    await refused(() => change(said("C.", { for: [work], where: { work: "product-ui" } })), /two projects of that kind/);
    await change(said("A.", { for: [project], where: { project: "bakery-0001" } }), said("B.", { for: [work], where: { work: "marketing-site" } }), said("C.", { for: [all], where: { work: "brand" } }), said("D.", { for: [all] }));
  });

  test("a guess may be open anywhere, but can't become a rule there without the evidence", async () => {
    add(entry.picked("One"));
    await change(guess("One photo first.", { where: { work: "everywhere" } }));
    add([2, 3].flatMap(session => entry.round("g_001", "FFkkk", { session })));
    await refused(() => change({ do: "promote", id: "g_001", route: "sets" }), /two kinds of work/);
    await change({ do: "narrow", id: "g_001", where: { project: "bakery-0001" } }, { do: "promote", id: "g_001", route: "sets" });
  });

  test("by the sets route, the rounds that counted say how far it reaches", async () => {
    add(entry.picked("One"));
    await change(guess("One photo first."));
    add(entry.round("g_001", "FFkkk", { session: 2 }), entry.round("g_001", "FFkkk", { project: "pottery-0002" }));
    await change({ do: "widen", id: "g_001", where: { work: "marketing-site" } }, { do: "promote", id: "g_001", route: "sets" });
    await refused(() => change({ do: "widen", id: "g_001", where: { work: "everywhere" } }), /two kinds of work/);
  });

  test("widen has to be wider, narrow has to be narrower, and the project has to exist", async () => {
    add(entry.picked("One"));
    await change(guess("One photo first.", { where: { work: "marketing-site" } }));
    await refused(() => change({ do: "widen", id: "g_001", where: { project: "bakery-0001" } }), /isn't wider/);
    await refused(() => change({ do: "narrow", id: "g_001", where: { work: "everywhere" } }), /isn't narrower/);
    await refused(() => change({ do: "narrow", id: "g_001", where: { project: "bakery" } }), /bakery, which isn't in the log/);
  });
});

describe("apply", () => {
  test("refuses the whole file and lists every problem at once", async () => {
    add(entry.picked("One"));
    await change(guess("Already here."));
    add(entry.picked("Two"));
    await refused(
      () => apply({
        read_version: 1, changes: [
          guess("This one is fine."),
          guess("already HERE!"),
          guess(Array(26).fill("word").join(" ")),
          guess("No such entry.", { for: ["e_0404"] }),
          { ...guess("No route."), status: "rule" },
          { do: "cite", id: "g_404", for: ["e_0001"] },
          said("Replaces nothing.", { replaces: "g_405" }),
          { do: "promote", id: "g_001" },
          { do: "invent" },
          { do: "retire", id: "g_001", why: "x", because: "y" },
          guess("Bad place.", { where: { work: "websites" } }),
          { do: "cite", id: "g_001" },
        ],
      }),
      /read_version is 1, and it is 3 now/, /changes\[1\]: g_001 already says this/, /changes\[2\]\.text: has 26 words/, /changes\[3\]\.for: e_0404/, /changes\[4\]: a rule needs a route/,
      /changes\[5\]\.id: g_404 doesn't exist/, /changes\[6\]\.replaces: g_405 doesn't exist/, /changes\[7\]\.route: is missing/, /changes\[8\]\.do: must be one of/, /changes\[9\]\.because: isn't part of retire/, /changes\[10\]\.where: must be/, /changes\[11\]: cite needs/,
    );
    assert.equal(rules().rules.length, 1);
    await refused(() => apply({ changes: [] }), /read_version/);
    await refused(() => apply(null), /read_version/);
  });

  test("an entry that arrived after stats makes the version old, so it can't be skipped unread", async () => {
    add(entry.picked("One"));
    const { read_version } = stats();
    add(entry.standing("Never this"));
    await refused(() => apply({ read_version, changes: [{ do: "seen", why: "nothing" }] }), /something was saved since you looked/);
    const first = stats().read_version;
    await apply({ read_version: first, changes: [{ do: "seen", why: "nothing" }] });
    await refused(() => apply({ read_version: first, changes: [{ do: "seen", why: "nothing" }] }), /Run `stats`/);
    assert.equal(stats().read_version, rules().version);
  });

  test("two agents at once: one gets in, the other has to look again", async () => {
    add(entry.picked("One"));
    const { read_version } = stats();
    const results = await Promise.allSettled(["A.", "B."].map(text => apply({ read_version, changes: [guess(text)] })));
    assert.deepEqual(results.map(({ status }) => status).sort(), ["fulfilled", "rejected"]);
    assert.equal(rules().rules.length, 1);
    assert.equal(existsSync(join(home, "lock")), false);
  });

  test("at most 8 open guesses, counted at the end", async () => {
    add(entry.picked("One"));
    await change(...Array.from({ length: 8 }, (_, i) => guess(`Guess ${i}.`)));
    await refused(() => change(guess("One too many.")), /9 open guesses, and 8 is the most/);
    await change(guess("Better."), { do: "retire", id: "g_001", why: "Weakest" });
    assert.deepEqual(stats().limits.open_guesses, { now: 8, most: 8 });
  });

  test("an entry counts for or against, never both", async () => {
    add(entry.picked("One"), entry.picked("Two"));
    await change(guess("One."));
    await refused(() => change({ do: "cite", id: "g_001", against: ["e_0001"] }), /e_0001 already counts for g_001/);
    await refused(() => change({ do: "cite", id: "g_001", for: ["e_0002"], against: ["e_0002"] }), /can't do both/);
    await change({ do: "cite", id: "g_001", for: ["e_0002", "e_0002", "e_0001"] });
    assert.deepEqual(rule("g_001").for, ["e_0001", "e_0002"]);
  });

  test("a retired rule stays out until it is added again, under a new id", async () => {
    add(entry.picked("One"));
    await change(guess("One."), { do: "seen", why: "read" });
    await change({ do: "retire", id: "g_001", why: "It didn't matter" });
    for (const again of [{ do: "promote", id: "g_001", route: "twice" }, { do: "cite", id: "g_001", for: ["e_0001"] }, { do: "retire", id: "g_001", why: "Twice" }, { do: "widen", id: "g_001", where: { work: "everywhere" } }]) {
      await refused(() => change(again), /g_001 is retired/);
    }
    await change(guess("One."));
    assert.equal(rule("g_002").status, "guess");
  });
});

describe("a changed mind", () => {
  const setUp = async () => {
    const ids = add(entry.standing("Always serif headlines", { date: "2026-03-01" }), entry.standing("I'm done with serifs", { date: "2026-09-01", result: "dislike" }));
    await change(said("Headlines are serif.", { polarity: "like", for: [ids[0]] }));
    return ids;
  };

  test("the new statement replaces the old rule, which is retired by itself", async () => {
    const [, newer] = await setUp();
    const text = await change(said("No serif headlines.", { for: [newer], replaces: "g_001" }));
    assert.match(text, /from "I'm done with serifs".* It replaces g_001: Headlines are serif\./);
    assert.deepEqual([rule("g_001").status, rule("g_002").replaces], ["retired", "g_001"]);
  });

  test("an older, a weaker or a narrower one can't replace it, and neither can a guess", async () => {
    await setUp();
    const [older, reasonA, reasonB, narrow] = add(
      entry.standing("Never serif", { date: "2025-01-01" }), entry.words("No serifs", { date: "2026-10-01" }), entry.words("No serifs", { date: "2026-10-01", project: "ledger-0003", work: "product-ui" }), entry.standing("No serifs in my apps", { reach: "work", work: "product-ui", date: "2026-10-01" }));
    await refused(() => change(said("No serifs.", { for: [older], replaces: "g_001" })), /newer or stronger/);
    await refused(() => change(said("No serifs.", { route: "twice", for: [reasonA, reasonB], replaces: "g_001" })), /newer or stronger/);
    await refused(() => change(said("No serifs.", { for: [narrow], where: { work: "product-ui" }, replaces: "g_001" })), /leave out replaces/);
    await refused(() => change(guess("No serifs.", { for: [reasonA], replaces: "g_001" })), /guess can't replace/);
    await change(said("No serifs.", { for: [narrow], where: { work: "product-ui" } }));
    assert.equal(rule("g_001").status, "rule", "both stay, each in its place");
  });
});

describe("doubt", () => {
  const byReasons = async (more = {}) => {
    add(entry.picked("One photo", { date: "2026-01-01" }), entry.picked("One photo", { date: "2026-01-02", project: "pottery-0002" }));
    await change({ ...guess("One photo first."), status: "rule", route: "twice", where: { work: "marketing-site" }, for: ["e_0001", "e_0002"], ...more });
  };

  test("newer evidence at least as strong puts a rule in doubt. Older or weaker doesn't", async () => {
    await byReasons();
    add(entry.picked("Too empty", { date: "2025-12-01" }), entry.liked("crowded", { date: "2026-02-01" }), entry.picked("Too empty", { date: "2026-02-01" }));
    await change({ do: "cite", id: "g_001", against: ["e_0003", "e_0004"] });
    assert.equal(stats().rules[0].should_doubt, undefined);
    await change({ do: "cite", id: "g_001", against: ["e_0005"] });
    assert.match(stats().rules[0].should_doubt, /e_0005/);
  });

  test("a weak later entry for it doesn't hide a strong one against it", async () => {
    await byReasons();
    add(entry.words("Too empty", { date: "2026-02-01" }), entry.liked("p", { date: "2026-03-01" }));
    await change({ do: "cite", id: "g_001", for: ["e_0004"], against: ["e_0003"] });
    assert.match(stats().rules[0].should_doubt, /e_0003/);
  });

  test("three rounds no better than luck put a rule in doubt, counted only where it applies", async () => {
    await byReasons();
    const passed = (session, more = {}) => entry.round("g_001", "ffKKk", { session, ...more });
    add([2, 3].flatMap(session => passed(session)), passed(4, { work: "brand" }));
    assert.equal(stats().rules[0].test.rounds, 2);
    assert.equal(stats().rules[0].should_doubt, undefined);
    add(passed(5));
    assert.match(stats().rules[0].should_doubt, /In 3 first rounds .* kept 0 of the 6 sets that follow it/);
  });

  test("a rule they later say themselves isn't doubted by sets, until they take that back", async () => {
    add(entry.words("One photo first", { project: "bakery-0001" }), entry.words("One photo again", { project: "pottery-0002" }));
    await change(said("One photo fills the first screen.", { polarity: "like", where: { work: "marketing-site" }, for: ["e_0001", "e_0002"], route: "twice" }));
    add(entry.standing("Only on this page", { reach: "project" }));
    await change({ do: "cite", id: "g_001", for: ["e_0003"], why: "They said it" });
    for (const session of [11, 12, 13]) add(entry.round("g_001", "ffKK", { session }));
    assert.ok(stats().rules[0].should_doubt, "a statement that reaches less far proves less");
    add(entry.standing("Always one photo first, on every site I make", { reach: "work" }));
    await change({ do: "cite", id: "g_001", for: ["e_0016"], why: "They said it" });
    for (const session of [21, 22, 23]) add(entry.round("g_001", "ffKK", { session }));
    assert.match(stats().rules[0].ask, /Always one photo first/);
    await refused(() => change({ do: "doubt", id: "g_001", why: "Sets" }), /something they said/);
    add(entry.words("I meant the logo", { corrects: "e_0016" }));
    const [now] = stats().rules;
    assert.deepEqual([now.route, now.ask, now.should_retire], ["twice", undefined, undefined], "what proved it before still does");
    assert.ok(now.should_doubt);
  });

  test("a statement they correct to reach less far takes the rule with it", async () => {
    add(entry.standing("Never any video"));
    await change(said("No video.", { for: ["e_0001"] }));
    add(entry.standing("No no, only on this page I meant", { reach: "project", corrects: "e_0001" }));
    await change({ do: "cite", id: "g_001", for: ["e_0002"], why: "They said it" });
    assert.match(stats().rules[0].should_narrow, /the rest proves it only in bakery-0001\. `narrow` it to \{"project":"bakery-0001"\}/);
    await change({ do: "narrow", id: "g_001", where: { project: "bakery-0001" }, why: "They said so" });
    assert.equal(stats().rules[0].should_narrow, undefined);
  });

  test("a rule stays while anything behind it still proves it, whatever proved it first", async () => {
    add(entry.finished("So much air, lovely", "bakery-1"), entry.finished("The empty top is great", "pottery-1", { project: "pottery-0002" }));
    await change(said("Most of the page is empty.", { polarity: "like", where: { work: "marketing-site" }, route: "finished", for: ["e_0001", "e_0002"] }));
    add(entry.standing("Always leave this much air on my sites", { reach: "work" }));
    await change({ do: "cite", id: "g_001", for: ["e_0003"] });
    add(entry.finished("That was a bug", "bakery-1", { corrects: "e_0001", about: "execution" }));
    assert.deepEqual([stats().rules[0].should_retire, stats().rules[0].should_narrow], [undefined, undefined], "they said it themselves");
    // The other way round: the statement goes, and two reasons from two projects are left.
    add(entry.words("One photo first", { work: "brand" }), entry.words("One photo first here too", { project: "pottery-0002" }), entry.standing("Always one photo first"));
    await change(said("One photo fills the first screen.", { polarity: "like", for: ["e_0007"] }), { do: "cite", id: "g_002", for: ["e_0005", "e_0006"] });
    add(entry.words("Only that logo, I meant", { corrects: "e_0007" }));
    assert.deepEqual([stats().rules[1].should_retire, stats().rules[1].should_narrow], [undefined, undefined]);
  });

  test("a rule gives up the places that only a corrected entry proved", async () => {
    add(entry.words("One photo first"), entry.words("One photo again", { project: "pottery-0002" }), entry.words("One big chart first", { project: "ledger-0003", work: "product-ui" }));
    await change(said("One photo fills the first screen.", { polarity: "like", route: "twice", for: ["e_0001", "e_0002", "e_0003"] }));
    add(entry.words("No, only that one chart", { project: "ledger-0003", work: "product-ui", corrects: "e_0003" }));
    assert.match(stats().rules[0].should_narrow, /proves it only for marketing sites\. `narrow` it to \{"work":"marketing-site"\}/);
    await change({ do: "narrow", id: "g_001", where: { work: "marketing-site" } });
    assert.equal(stats().rules[0].should_narrow, undefined);
    // A rule that was narrowed because of how the sets went never needed two projects of that kind.
    add(entry.words("Thin lines", { project: "ledger-0003", work: "product-ui" }), entry.words("Thin lines again"), entry.words("Thin again", { project: "pottery-0002" }));
    await change(said("Lines are thin.", { polarity: "like", route: "twice", for: ["e_0005", "e_0006", "e_0007"] }));
    await change({ do: "narrow", id: "g_002", where: { work: "product-ui" } });
    add(entry.words("I meant the frame", { project: "pottery-0002", corrects: "e_0007" }));
    assert.deepEqual([stats().rules[1].should_retire, stats().rules[1].should_narrow], [undefined, undefined]);
  });

  test("a statement that says more than its rule is pointed out, until the rule says it too", async () => {
    add(entry.standing("no video on my sites, ever", { reach: "work" }));
    await change(said("No video.", { where: { work: "marketing-site" } }));
    add(entry.standing("ugh. never any video, anywhere", { project: "game-0002", work: "3d-game" }));
    assert.match(await change({ do: "cite", id: "g_001", for: ["e_0002"] }), /e_0002 applies everywhere, and g_001 doesn't\. If they meant more, `widen` it to \{"work":"everywhere"\}\./);
    assert.doesNotMatch(await change({ do: "widen", id: "g_001", where: { work: "everywhere" } }), /applies everywhere, and/);
    add(entry.standing("no text on photos, on my sites", { reach: "work" }), entry.standing("no text on photos in my games either", { reach: "work", project: "game-0002", work: "3d-game" }));
    await change(said("No text on photos.", { where: { work: "marketing-site" }, for: ["e_0003"] }));
    assert.match(await change({ do: "cite", id: "g_002", for: ["e_0004"] }), /applies to 3D games, and g_002 doesn't\. If they meant more, `widen` it to \{"work":"everywhere"\}, or `add` a rule there/);
    assert.doesNotMatch(await change({ do: "cite", id: "g_002", for: ["e_0002"] }, { do: "widen", id: "g_002", where: { work: "everywhere" } }), /If they meant more/);
  });

  test("an exception for another kind of work doesn't make this project one", async () => {
    add(entry.standing("Thin lines, always", { reach: "project", project: "ledger-0003", work: "product-ui" }));
    await change(said("Lines are thin.", { polarity: "like", where: { project: "ledger-0003" } }));
    add(entry.standing("just not for logos", { reach: "work", project: "ledger-0003", work: "brand", result: "dislike" }));
    await change({ do: "cite", id: "g_001", against: ["e_0002"] });
    assert.equal(stats().rules[0].should_doubt, undefined);
  });

  test("an exception they name answers the question too", async () => {
    add(entry.standing("One photo first, always"));
    await change(said("One photo fills the first screen.", { polarity: "like", for: ["e_0001"] }));
    for (const session of [11, 12, 13]) add(entry.round("g_001", "ffKK", { session, work: "product-ui" }));
    assert.ok(stats().rules[0].ask);
    add(entry.standing("Yes, just not for logos", { reach: "work", work: "brand", result: "dislike" }));
    await change({ do: "cite", id: "g_001", against: [log().at(-1).id], why: "An exception" });
    assert.equal(stats().rules[0].ask, undefined);
  });

  test("a rule for everywhere names the subjects it rests on", async () => {
    add(entry.words("One red thing", { project: "tide-0001", work: "product-ui", subject: "tide app" }), entry.words("One red thing again", { project: "swim-0002", work: "brand", subject: "night swim poster" }));
    const text = await change(said("One small red thing.", { polarity: "like", for: ["e_0001", "e_0002"], route: "twice" }));
    assert.match(text, /It rests on tide app and night swim poster\. If those are really one subject, `narrow` it back/);
  });

  test("sets never put a statement in doubt. They get asked instead, once", async () => {
    add(entry.standing("Never autoplay anything", { result: "dislike" }));
    await change(said("Nothing plays by itself."));
    add([2, 3, 4].flatMap(session => entry.round("g_001", "BBkkk", { session })));
    const [first] = stats().rules;
    assert.equal(first.should_doubt, undefined);
    assert.equal(first.ask, 'You said "Never autoplay anything", and since then you kept 6 of the 6 sets that go against it. Is it still true?');
    await refused(() => change({ do: "doubt", id: "g_001", why: "They kept six" }), /something they said/);
    add(entry.standing("Yes, never", { result: "dislike" }));
    await change({ do: "cite", id: "g_001", for: ["e_0017"] });
    assert.equal(stats().rules[0].ask, undefined);
  });

  test("where they made an exception it isn't tested, so the question isn't asked again", async () => {
    const [always] = add(entry.standing("I always want one photo to fill the first screen", { project: "shop-0002" }));
    await change(said("One photo fills the first screen.", { polarity: "like", for: [always] }));
    const failing = (work, project) => { for (const session of [1, 2, 3]) add(entry.round("g_001", "ffKkk", { work, project, session })); };
    const ask = () => stats().rules.find(({ id }) => id === "g_001").ask;
    failing("product-ui", "ledger-0003");
    assert.match(ask(), /Is it still true\?$/);
    const [exception] = add(entry.standing("yes, just not in my dashboards", { result: "dislike", reach: "work", work: "product-ui", project: "ledger-0003" }));
    await change({ do: "cite", id: "g_001", against: [exception] }, said("No photo that fills the first screen.", { for: [exception], where: { work: "product-ui" } }));
    assert.equal(ask(), undefined);
    assert.equal(stats().rules[0].should_doubt, undefined, "an exception is no reason for doubt");
    failing("product-ui", "bank-0004");
    assert.equal(ask(), undefined);
    failing("marketing-site", "bakery-0001");
    assert.match(ask(), /kept 0 of the 6 sets/);
  });

  test("a first round that shows both sides settles it", async () => {
    await byReasons();
    await change({ do: "doubt", id: "g_001", why: "Someone liked a full page" });
    assert.match(stats().rules[0].waiting, /one set that follows it and one that breaks it/);
    await refused(() => change({ do: "promote", id: "g_001", route: "twice" }), /Use settle/);
    await refused(() => change({ do: "settle", id: "g_001", for: ["e_0001"] }), /Settling needs something new/);
    const [kept] = add(entry.round("g_001", "Fbk", { session: 2 }));
    assert.match(stats().rules[0].should_settle, new RegExp(kept));
    await change({ do: "settle", id: "g_001", for: [kept] });
    assert.equal(rule("g_001").status, "rule");
    assert.equal(stats().rules[0].should_doubt, undefined);
  });

  test("what was against it before it was settled doesn't start the doubt again. Something new does", async () => {
    await byReasons();
    add(entry.words("Too empty", { date: "2026-02-01" }));
    await change({ do: "cite", id: "g_001", against: ["e_0003"] }, { do: "doubt", id: "g_001", why: "They said it was too empty" });
    const [kept] = add(entry.round("g_001", "Fbk", { session: 2 }));
    await change({ do: "settle", id: "g_001", for: [kept] });
    assert.equal(stats().rules[0].should_doubt, undefined);
    const [again] = add(entry.words("Still too empty", { date: "2026-04-01" }));
    await change({ do: "cite", id: "g_001", against: [again] });
    assert.match(stats().rules[0].should_doubt, new RegExp(again));
  });

  test("what answers a doubt still settles it after it was cited", async () => {
    await byReasons();
    await change({ do: "doubt", id: "g_001", why: "Not sure any more" });
    const [kept] = add(entry.round("g_001", "Fbk", { session: 2 }));
    await change({ do: "cite", id: "g_001", for: [kept] });
    assert.match(stats().rules[0].should_settle, new RegExp(kept));
    await change({ do: "settle", id: "g_001", for: [kept] });
    assert.equal(rule("g_001").status, "rule");
  });

  test("a new statement settles it too. One from before the doubt doesn't", async () => {
    const [early] = add(entry.standing("Thick outlines, always"));
    add(entry.picked("Outlines"), entry.picked("Outlines", { project: "pottery-0002" }));
    await change({ ...guess("Thick outlines."), status: "rule", route: "twice", for: ["e_0002", "e_0003"] });
    await change({ do: "doubt", id: "g_001", why: "Not sure any more" });
    await refused(() => change({ do: "settle", id: "g_001", for: [early] }), /Settling needs something new, and all of this was logged before the doubt/);
    const [said] = add(entry.standing("No no, I always want thick outlines"));
    await change({ do: "cite", id: "g_001", for: [said] }, { do: "settle", id: "g_001", for: [said] });
    assert.deepEqual([rule("g_001").status, stats().new.map(({ id }) => id)], ["rule", [early]]);
  });

  test("keeping only what breaks it, or two rounds without an answer, retires it", async () => {
    await byReasons();
    await change({ do: "doubt", id: "g_001", why: "Not sure any more" });
    add(entry.round("g_001", "Fkk", { session: 5 }), entry.round("g_001", "Bkk", { session: 6 }));
    assert.match(stats().rules[0].waiting, /one set that follows it and one that breaks it/, "a round that shows one side answers nothing");
    add(entry.round("g_001", "FBk", { session: 2 }));
    assert.equal(stats().rules[0].should_retire, undefined);
    add(entry.round("g_001", "fbK", { session: 3 }));
    assert.match(stats().rules[0].should_retire, /Two rounds/);
    add(entry.round("g_001", "fBk", { session: 4 }));
    assert.match(stats().rules[0].should_retire, /only what breaks it/);
  });

  test("a doubt ends when what caused it was corrected, or something newer outweighs it", async () => {
    await byReasons();
    add(entry.words("too empty, it feels abandoned", { date: "2026-03-02" }));
    await change({ do: "cite", id: "g_001", against: ["e_0003"] }, { do: "doubt", id: "g_001", why: "They said it was too empty" });
    assert.match(stats().rules[0].waiting, /one set that follows it/);
    add(entry.words("ohh the photos hadn't loaded. forget what I said", { corrects: "e_0003", about: "execution" }));
    assert.equal(stats().rules[0].should_settle, "What was against it was corrected, or something newer outweighs it. `settle` it with e_0002 and e_0001.");
    await change({ do: "settle", id: "g_001", for: ["e_0002", "e_0001"] });
    assert.deepEqual([rule("g_001").status, stats().rules[0].should_doubt], ["rule", undefined]);

    const [no] = add(entry.words("too empty", { date: "2026-04-01" }));
    await change({ do: "cite", id: "g_001", against: [no] }, { do: "doubt", id: "g_001", why: "Too empty" });
    const [yes] = add(entry.words("no, the empty page is right", { date: "2026-04-02" }));
    await change({ do: "cite", id: "g_001", for: [yes] });
    assert.match(stats().rules[0].should_settle, new RegExp(yes));
  });

  test("when a rule loses its ground, stats names the one it had replaced", async () => {
    add(entry.standing("always lowercase headlines, everywhere"));
    await change(said("Headlines are lowercase.", { polarity: "like" }));
    add(entry.standing("from now on proper capitals please"));
    await change(said("Headlines have proper capitals.", { polarity: "like", for: ["e_0002"], replaces: "g_001" }));
    add(entry.standing("no no, only for the clinic. the rest stays lowercase", { project: "clinic-0002", reach: "project", corrects: "e_0002" }));
    await change({ do: "cite", id: "g_002", for: ["e_0003"] });
    const [{ should_narrow }] = stats().rules;
    assert.match(should_narrow, /`narrow` it to \{"project":"clinic-0002"\}.* It had replaced g_001, "Headlines are lowercase\." If that still holds where this one doesn't, `add` it again\./);
    await change({ do: "narrow", id: "g_002", where: { project: "clinic-0002" } }, said("Headlines are lowercase.", { polarity: "like", for: ["e_0001"] }));
    assert.deepEqual(stats().rules.map(({ text, where }) => [text, where]), [["Headlines have proper capitals.", { project: "clinic-0002" }], ["Headlines are lowercase.", { work: "everywhere" }]]);
  });

  test("a rule that fails in one kind of work isn't lost for the others", async () => {
    add(entry.words("Cut by hand", { work: "brand" }), entry.words("The wobbly cut lines", { project: "zine-0002", work: "editorial" }));
    await change(said("Lines look cut by hand.", { polarity: "like", route: "twice", for: ["e_0001", "e_0002"] }));
    for (const session of [11, 12, 13]) add(entry.round("g_001", "ffKK", { session, project: "ledger-0003", work: "product-ui" }));
    const { should_doubt } = stats().rules[0];
    assert.match(should_doubt, /That was in product UI, and what proved it came from brands and editorial\. So don't doubt all of it: `add` it again with "except in product UI" in its text, all of e_0001 and e_0002 in `for`, and `replaces`\.$/);
    await change(said("Lines look cut by hand, except in apps.", { polarity: "like", route: "twice", for: ["e_0001", "e_0002"], replaces: "g_001" }));
    assert.deepEqual([rule("g_001").status, rule("g_002").status, stats().rules[0].should_doubt], ["retired", "rule", undefined]);
  });

  test("a statement against a guess waits until it is a rule. One that takes a rule back is done", async () => {
    add(entry.words("So dark and calm"), entry.standing("please never dark backgrounds, I can't read them"));
    await change(guess("Mostly dark, with one lit thing."));
    await change({ do: "cite", id: "g_001", against: ["e_0002"] }, { do: "retire", id: "g_001", why: "They said the opposite" });
    const waiting = () => stats().new.map(({ id }) => id);
    assert.deepEqual(waiting(), ["e_0002"]);
    await change(said("No dark backgrounds.", { for: ["e_0002"] }));
    assert.deepEqual(waiting(), []);
    add(entry.standing("you know what, dark is fine again"));
    await change({ do: "cite", id: "g_002", against: ["e_0003"] }, { do: "retire", id: "g_002", why: "They took it back" });
    assert.deepEqual(waiting(), []);
    // A statement that corrects one behind the rule says what they meant instead.
    add(entry.standing("never any video"));
    await change(said("No video.", { for: ["e_0004"] }));
    add(entry.standing("no no, I meant in my games", { work: "3d-game", reach: "work", corrects: "e_0004" }));
    await change({ do: "cite", id: "g_003", against: ["e_0005"] }, { do: "retire", id: "g_003", why: "They didn't mean that" });
    assert.deepEqual(waiting(), ["e_0005"]);
  });

  test("correcting what took a rule back brings that rule up again", async () => {
    add(entry.standing("never any gradients, please"));
    await change(said("No gradients."));
    add(entry.standing("forget what I said about gradients, they're fine"));
    await change({ do: "cite", id: "g_001", against: ["e_0002"] }, { do: "retire", id: "g_001", why: "They took it back" });
    add(entry.standing("hm no, I only meant the one behind the cafe logo", { project: "cafe-0002", reach: "project", corrects: "e_0002" }));
    const [{ id, may_bring_back }] = stats().new;
    assert.equal(id, "e_0003");
    assert.equal(may_bring_back, 'g_001, "No gradients." It was retired because of e_0002, which this corrects. If it still holds, `add` it again, with an exception if they name one.');
    await change(said("No gradients, except behind the cafe logo.", { for: ["e_0001", "e_0003"] }));
    assert.deepEqual([stats().new, stats().rules.length], [[], 1]);
  });

  test("an exception for something small goes into the text of the rule", async () => {
    add(entry.standing("no video on my sites, ever", { reach: "work" }));
    await change(said("No video.", { where: { work: "marketing-site" } }));
    add(entry.standing("video is fine on shops though, people want to see the thing turn", { project: "pottery-0002", reach: "work" }));
    await change(said("No video, except on shops to show the thing turning.", { where: { work: "marketing-site" }, for: ["e_0001", "e_0002"], replaces: "g_001" }));
    assert.deepEqual(stats().rules.map(({ text, should_doubt }) => [text, should_doubt]), [["No video, except on shops to show the thing turning.", undefined]]);
  });

  test("a rule whose only evidence was corrected should go", async () => {
    add(entry.standing("Never blue"));
    await change(said("No blue."));
    add(entry.words("I meant the logo", { corrects: "e_0001" }));
    assert.match(stats().rules[0].should_retire, /doesn't prove it anywhere it applies/);
  });

  test("a rule goes when what proved it was corrected, even if something weaker is left", async () => {
    add(entry.standing("never use grey"), entry.set("ink", "keep"));
    await change(said("No grey anywhere.", { for: ["e_0001", "e_0002"] }));
    assert.equal(stats().rules[0].should_retire, undefined);
    add(entry.words("I said never use GREEK, the placeholder text", { corrects: "e_0001" }));
    assert.equal(stats().rules[0].should_retire, "An entry behind it was corrected, and the rest doesn't prove it anywhere it applies.");
  });

  test("a rule by twice goes when one of its two reasons was corrected. Being contradicted is only a doubt", async () => {
    await byReasons();
    add(entry.words("Too empty", { date: "2026-02-01" }));
    await change({ do: "cite", id: "g_001", against: ["e_0003"] });
    assert.deepEqual([Boolean(stats().rules[0].should_doubt), stats().rules[0].should_retire], [true, undefined]);
    add(entry.words("Not that one", { corrects: "e_0002", project: "pottery-0002" }));
    assert.match(stats().rules[0].should_retire, /corrected.*doesn't prove it anywhere/);
  });
});

describe("two tastes that are both true", () => {
  const ui = { project: "ledger-0003", work: "product-ui" };
  const advised = () => stats().rules.map(({ should_doubt, should_retire }) => should_doubt ?? should_retire ?? null);

  test("a statement about less than the rule covers doesn't put it in doubt", async () => {
    add(entry.standing("I always want tons of empty space"), entry.standing("in my dashboards I want everything packed in", { ...ui, reach: "work", date: "2026-05-01" }));
    await change(said("Leave most of the page empty.", { polarity: "like" }), said("Pack everything in.", { polarity: "like", where: { work: "product-ui" }, for: ["e_0002"] }));
    await change({ do: "cite", id: "g_001", against: ["e_0002"] });
    assert.deepEqual(advised(), [null, null]);
    await refused(() => change({ do: "doubt", id: "g_001", why: "Dashboards" }), /nothing newer and as strong is cited against it where it applies/);
  });

  test("a narrowed rule isn't doubted because of a place it no longer covers", async () => {
    add(entry.picked("Empty"), entry.picked("Empty", { project: "pottery-0002" }), entry.words("Pack it in", { ...ui, date: "2026-05-01" }));
    await change({ ...guess("Most of the page is empty."), status: "rule", route: "twice", where: { work: "marketing-site" }, for: ["e_0001", "e_0002"] });
    await change({ do: "cite", id: "g_001", against: ["e_0003"] });
    assert.deepEqual(advised(), [null]);
  });

  test("a statement that reaches as far as the rule or further still does, wherever it was said", async () => {
    add(entry.standing("Big photos on my sites", { reach: "work" }), entry.standing("Big photos here", { reach: "project" }), entry.standing("I'm done with big photos, anywhere", { ...ui, date: "2026-05-01" }), entry.standing("No big photos on any site", { project: "pottery-0002", reach: "work", date: "2026-05-01" }));
    await change(said("Photos fill the screen.", { where: { work: "marketing-site" } }), said("Photos fill this screen.", { where: { project: "bakery-0001" }, for: ["e_0002"] }));
    await change({ do: "cite", id: "g_001", against: ["e_0003"] }, { do: "cite", id: "g_002", against: ["e_0004"] });
    assert.deepEqual(advised().map(Boolean), [true, true]);
  });
});

describe("what is new", () => {
  const ids = () => stats().new.map(({ id }) => id);

  test("a statement stays until a change cites it or a seen covers it", async () => {
    add(entry.picked("One"), entry.standing("Never this"), entry.standing("Always that"), entry.standing("Hers", { who: "Ana" }));
    assert.deepEqual(ids(), ["e_0001", "e_0002", "e_0003", "e_0004"]);
    await change(guess("One."));
    assert.deepEqual(ids(), ["e_0002", "e_0003"]);
    await change(said("Not this.", { for: ["e_0002"] }));
    assert.deepEqual(ids(), ["e_0003"]);
    await change({ do: "seen", why: "It is about one page" });
    assert.deepEqual(ids(), []);
    add(entry.standing("One more"));
    assert.deepEqual(ids(), ["e_0005"]);
  });

  test("entries come in full, with their strength", () => {
    add(entry.words("Mine"), entry.line("A line", "agree"));
    const [mine, agreed] = stats().new;
    assert.deepEqual([mine.strength, mine.reason.text, agreed.strength], [3, "Mine", null]);
    assert.match(agreed.no_strength, /agreed/);
  });
});

describe("what stats prints", () => {
  test("what they called wrong stays in sight, and what was only undone doesn't", async () => {
    add(entry.standing("One photo first"), entry.standing("Dark rooms"));
    await change(said("One photo fills the first screen.", { polarity: "like" }), said("Rooms are dark.", { polarity: "like", for: ["e_0002"] }));
    await undo();
    add(entry.standing("One photo, always"));
    await change(said("One photo fills the first screen.", { polarity: "like", for: ["e_0001", "e_0003"] }));
    assert.deepEqual(stats().taken_back, []);
    await answerTaste({ [rules().rules[0].id]: "wrong" });
    const [{ text, date }] = stats().taken_back;
    assert.deepEqual([text, date], ["One photo fills the first screen.", rules().vetoes.at(-1).date]);
  });

  test("a rule carries the totals and the 3 strongest, newest entries on each side", async () => {
    const [weak, picked, old, newer, corrected, against] = add(
      entry.liked("p"), entry.picked("Picked"), entry.words("Old words", { date: "2026-01-01" }), entry.words("New words", { date: "2026-02-01" }), entry.standing("Misread"), entry.liked("crowded", { result: "dislike" }));
    await change(guess("One photo first.", { for: [weak, picked, old, newer, corrected] }), { do: "cite", id: "g_001", against: [against] });
    add(entry.words("Not that", { corrects: corrected }));
    const [one] = stats().guesses;
    assert.deepEqual([one.for.total, one.for.strongest.map(({ id }) => id)], [5, [newer, old, picked]]);
    assert.deepEqual(one.for.strongest[0], { id: newer, date: "2026-02-01", project: "bakery-0001", work: "marketing-site", subject: "bakery site", result: "like", strength: 3, text: "New words" });
    assert.deepEqual(one.against.strongest, [{ id: against, date: "2026-03-01", project: "bakery-0001", work: "marketing-site", subject: "bakery site", result: "dislike", strength: 5, what: "crowded" }]);
    assert.equal(one.history, undefined);
    assert.match(show("g_001"), new RegExp(corrected), "show has the rest");
  });

  test("one entry, rule or guess on a line, without what says nothing", async () => {
    add(entry.standing("Never autoplay"), entry.picked("One", { files: ["a.png"] }), entry.set("hers", "keep", { who: "Ana" }));
    await change(said("Nothing plays by itself."), guess("One photo first.", { for: ["e_0002"] }));
    add(entry.set("ink", "keep", { files: ["b.png"] }), entry.words("mine"));
    const text = memory.statsText();
    const data = JSON.parse(text);
    assert.deepEqual([data.new.length, data.rules.length, data.guesses.length, data.read_version], [2, 1, 1, stats().read_version]);
    for (const start of ['{"id":"e_0004"', '{"id":"e_0005"', '{"id":"g_001"', '{"id":"g_002"']) assert.equal(text.split("\n").filter(line => line.startsWith(start)).length, 1, start);
    for (const line of text.split("\n").filter(line => line.startsWith("{\"id\""))) assert.doesNotMatch(line, /null|"key"|"files"|"who":"me"|\[\]|\{\}/);
    enterProject(base, "empty-0001");
    process.env.TASTE_HOME = join(base, "none");
    assert.deepEqual([JSON.parse(memory.statsText()).new, JSON.parse(memory.statsText()).rules], [[], []], "an empty list of new entries is still an answer");
  });

  test("with every place taken it is still short enough to read in one go", async () => {
    const long = (text, n) => `${text} number ${n}, which goes on for a while, because people do when they explain what they like about a screen`;
    const each = (count, make) => Array.from({ length: count }, (_, i) => make(i));
    const rule = i => `Rule number ${i} says in twenty words that one thing fills the first screen and that the rest waits below it.`;
    const evidenceFor = i => [entry.standing(long("They said", i)), ...each(2, n => entry.words(long("Also", n))), ...each(3, n => entry.picked(long("But", n), { result: "dislike" }))];
    const ids = each(33, i => add(evidenceFor(i)));
    await change(...each(25, i => said(rule(i), { for: ids[i].slice(0, 3) })), ...each(8, i => guess(rule(i + 25), { for: ids[i + 25].slice(0, 3) })));
    await change(...ids.map((group, i) => ({ do: "cite", id: `g_0${String(i + 1).padStart(2, "0")}`, against: group.slice(3) })));
    // Three rounds where a standing rule did no better than luck, so there is a question to ask about it.
    for (const session of [1, 2, 3]) add(entry.round("g_025", "ffKkk", { session, project: "pottery-0002" }).map(set => ({ ...set, fits: [], breaks: set.result === "keep" ? ["g_025"] : [] })));
    add(entry.round("g_001", "FfkkB", { session: 41 }), each(15, i => entry.picked(long("New", i), { session: 41 })));
    const text = memory.statsText();
    const { rules: listed, guesses, new: fresh } = JSON.parse(text);
    assert.ok(text.length < 30_000, `${text.length} characters`);
    assert.deepEqual([listed.length, guesses.length, fresh.length], [25, 8, 35]);
    const asked = listed.find(({ ask }) => ask);
    assert.deepEqual([asked.id, asked.for.strongest.length, asked.against.strongest.length], ["g_025", 3, 3], "what needs a decision keeps its entries");
    assert.deepEqual([listed[0].for, listed[0].against], [{ total: 3 }, { total: 3 }]);
    assert.equal(stats().rules[0].for.strongest.length, 3);
  });

  test("after 40 sessions it is still short enough to read in one go", async () => {
    const reasons = Array.from({ length: 12 }, (_, i) => `Reason number ${i}, about one thing that fills the whole first screen`);
    const session = n => [...reasons.map(text => entry.picked(text, { session: n })), ...entry.round("g_001", "FfkkB", { session: n }), entry.words(`What they said themselves after session ${n}`, { session: n })];
    const first = add(session(1));
    await change(...reasons.map((_, i) => guess(`One thing fills the first screen, the way number ${i} does it.`, { for: [first[i]] })).slice(0, 8));
    for (let n = 2; n <= 40; n++) {
      const ids = add(session(n));
      await change(...reasons.slice(0, 8).map((_, i) => ({ do: "cite", id: `g_00${i + 1}`, for: [ids[i]] })));
    }
    add(session(41));
    assert.equal(stats().guesses[0].for.total, 40);
    assert.ok(memory.statsText().length < 30_000, `${memory.statsText().length} characters`);
  });
});

describe("the one number", () => {
  test("waits for 10 fitting sets, leaves out the long shot, and compares with the rest", async () => {
    add(entry.picked("One"));
    await change(guess("One."));
    add([2, 3, 4].flatMap(session => entry.round("g_001", "FFfkkK", { session })), entry.set("odd", "keep", { from: "longshot", fits: ["g_001"] }));
    assert.equal(stats().one_number.value, "not enough yet");
    assert.match(show(), /not enough yet \(9 of 10/);
    add(entry.set("ninth", "keep", { session: 5, fits: ["g_001"] }), entry.set("strange", "keep", { session: 5, round: 2, from: "away" }));
    const { value, fitting, others, by_from } = stats().one_number;
    assert.deepEqual([value, fitting, others], [2.1, { shown: 10, kept: 7, rate: 0.7 }, { shown: 9, kept: 3, rate: 0.33 }]);
    assert.equal(by_from.first_rounds.longshot.shown, 1);
    assert.deepEqual(by_from.later_rounds.away, { shown: 1, kept: 1, rate: 1 });
    await change({ do: "retire", id: "g_001", why: "Gone" });
    assert.equal(stats().one_number.value, 2.1, "a guess that failed still counts in how well guesses do");
  });
});

describe("undo", () => {
  test("brings back the version before, and the same evidence can't bring the rule back", async () => {
    add(entry.standing("Always serif", { date: "2026-01-01" }), entry.standing("Done with serifs", { date: "2026-02-01" }));
    await change(said("Serif headlines.", { polarity: "like" }));
    await change(said("No serifs.", { for: ["e_0002"], replaces: "g_001" }));
    const text = await undo();
    assert.match(text, /g_002 is gone, and can't return without new evidence: No serifs\./);
    assert.match(text, /g_001 is a rule again: Serif headlines\./);
    assert.match(page(), /Serif headlines/);
    assert.doesNotMatch(page(), /No serifs/);
    assert.deepEqual(stats().new, [], "a vetoed statement doesn't come back as new");
    await refused(() => change(said("No serifs at all.", { for: ["e_0002"] })), /they took back "No serifs\." .*at least one new one/);
    add(entry.standing("Really, no serifs", { date: "2026-03-01" }));
    await change(said("No serifs.", { for: ["e_0002", "e_0003"], replaces: "g_001" }));
    assert.equal(rule("g_003").status, "rule", "a new id, because sets may still carry marks for g_002");
  });

  test("several in a row go further back each time, and the vetoes stay", async () => {
    add(entry.standing("A"), entry.standing("B"), entry.standing("C"));
    for (const [index, text] of ["First.", "Second.", "Third."].entries()) await change(said(text, { for: [`e_000${index + 1}`] }));
    const versions = [rules().version];
    for (const left of [2, 1, 0]) {
      await undo();
      versions.push(rules().version);
      assert.equal(rules().rules.length, left);
    }
    assert.deepEqual(versions, [...versions].sort((a, b) => a - b), "a version number is never used twice");
    assert.equal(new Set(versions).size, 4);
    assert.deepEqual(rules().vetoes.map(({ text }) => text), ["Third.", "Second.", "First."]);
    await refused(() => undo(), /nothing to undo/);
    for (const id of ["e_0001", "e_0002", "e_0003"]) await refused(() => change(said("Again.", { for: [id] })), /took back/);
  });

  test("works after undoing and going on", async () => {
    add(entry.standing("A"), entry.standing("B"), entry.standing("C"));
    await change(said("First."));
    await change(said("Second.", { for: ["e_0002"] }));
    await undo();
    await change(said("Third.", { for: ["e_0003"] }));
    await undo();
    assert.deepEqual(rules().rules.map(({ text }) => text), ["First."]);
    await undo();
    assert.deepEqual(rules().rules, []);
  });

  test("an undone promotion and an undone widening need new evidence too", async () => {
    add(entry.picked("One"), entry.picked("One", { project: "pottery-0002" }));
    await change(guess("One.", { for: ["e_0001", "e_0002"] }));
    await change({ do: "promote", id: "g_001", route: "twice" });
    assert.match(await undo(), /g_001 is a guess again/);
    await refused(() => change({ do: "promote", id: "g_001", route: "twice" }), /took back/);
    add(entry.picked("One", { project: "ledger-0003" }));
    await change({ do: "cite", id: "g_001", for: ["e_0003"] }, { do: "promote", id: "g_001", route: "twice" });
    await change({ do: "widen", id: "g_001", where: { work: "marketing-site" } });
    assert.match(await undo(), /applies only in bakery-0001 again/);
    await refused(() => change({ do: "widen", id: "g_001", where: { work: "marketing-site" } }), /took back/);
  });

  test("entries judged in the undone version are new again", async () => {
    add(entry.picked("One"));
    await change(guess("One."));
    assert.equal(stats().new.length, 0);
    await undo();
    assert.deepEqual(stats().new.map(({ id }) => id), ["e_0001"]);
  });

  test("keeps the last 20 versions", async () => {
    add(entry.picked("One"));
    for (let i = 0; i < 24; i++) await change({ do: "seen", why: `Look ${i}` });
    const versions = readdirSync(join(home, "history")).filter(name => name.endsWith("-rules.json"));
    assert.equal(versions.length, 20);
    assert.equal(readdirSync(join(home, "history")).filter(name => name.endsWith("-TASTE.md")).length, 20);
    for (let i = 0; i < 20; i++) await undo();
    await refused(() => undo(), /Only the last 20 versions/);
  });

  test("an undone version doesn't take up one of the 20", async () => {
    add(entry.picked("One"));
    for (let i = 0; i < 3; i++) await change({ do: "seen", why: `Look ${i}` });
    await undo();
    await undo();
    assert.equal(readdirSync(join(home, "history")).filter(name => name.endsWith("-rules.json")).length, 1);
  });

  test("with nothing there, it says so and makes nothing", async () => {
    await assert.rejects(() => undo(), /nothing to undo/);
    assert.equal(existsSync(home), false);
  });
});

describe("TASTE.md", () => {
  test("reads well, and says plainly that guesses are not to be followed", async () => {
    add(entry.standing("Never autoplay"), entry.standing("Big photos"), entry.standing("No menus in games", { reach: "work", work: "3d-game" }), entry.standing("Serif on sites", { reach: "work" }), entry.standing("Only here", { reach: "project" }), entry.picked("Dark"));
    await change(
      said("Nothing plays by itself."), said("Photos fill the screen.", { polarity: "like", for: ["e_0002"] }), said("No menus on screen.", { for: ["e_0003"], where: { work: "3d-game" } }),
      said("Headlines are serif.", { polarity: "like", for: ["e_0004"], where: { work: "marketing-site" } }), said("A private detail.", { for: ["e_0005"], where: { project: "bakery-0001" } }), guess("Dark rooms.", { for: ["e_0006"] }),
    );
    const text = page();
    const [, everywhere, byWork, never, testing] = text.split(/^## .*$/m);
    assert.deepEqual(text.match(/^## .*$/gm), ["## Everywhere", "## By kind of work", "## Never", "## Testing now"]);
    assert.match(text, /what they say now, the project's DIRECTION\.md, the project's design system, then this file/);
    assert.match(everywhere, /^- Photos fill the screen\. \(g_002\)$/m);
    assert.match(byWork, /### Marketing sites\n\n- Headlines are serif\. \(g_004\)/);
    assert.match(never, /^- Nothing plays by itself\. \(g_001\)$/m);
    assert.match(never, /^- No menus on screen\. \(g_003, 3D games\)$/m);
    assert.match(testing, /guesses, not proven\. Do not follow them/);
    assert.match(testing, /^- Maybe likes: Dark rooms\. \(g_006\)$/m);
    assert.doesNotMatch(text, /private detail|bakery/);
    assert.doesNotMatch(text, /\u2014|undefined|null|\n\n\n/);
  });

  test("a rule in doubt moves down to Testing now", async () => {
    add(entry.picked("One"), entry.picked("One", { project: "pottery-0002" }));
    await change({ ...guess("One."), status: "rule", route: "twice", where: { work: "marketing-site" }, for: ["e_0001", "e_0002"] });
    await change({ do: "doubt", id: "g_001", why: "They changed" });
    assert.match(page().split("## Testing now")[1], /No longer sure: One\. \(g_001, marketing sites\)/);
  });

  test("25 rules at most: the weakest by sets leave first, and statements last", async () => {
    // 2 of 5 kept both times is 1%. A third round makes a stronger record.
    add(entry.picked("Seen"));
    await change(guess("Weak record."), guess("Strong record."));
    const works = { project: "pottery-0002" };
    for (const [id, sessions] of [["g_001", 2], ["g_002", 3]]) {
      for (let i = 0; i < sessions; i++) add(entry.round(id, "FFkkk", { session: `${id}-${i}`, ...(i % 2 ? works : {}) }));
    }
    for (const id of ["g_001", "g_002"]) await change({ do: "widen", id, where: { work: "marketing-site" } }, { do: "promote", id, route: "sets" });
    const [a, b] = add(entry.picked("Twice"), entry.picked("Twice", works));
    await change({ ...guess("Held twice."), status: "rule", route: "twice", where: { work: "marketing-site" }, for: [a, b] });
    const statements = Array.from({ length: 22 }, (_, i) => add(entry.standing(`Statement ${i}`))[0]);
    await change(...statements.map((id, i) => said(`Statement ${i}.`, { for: [id] })));
    assert.equal(stats().limits.rules_on_page.now, 25);
    assert.doesNotMatch(page(), /didn't fit/);

    const next = async i => change(said(`Later ${i}.`, { for: add(entry.standing(`Later ${i}`)) }));
    const gone = () => ["Weak record", "Strong record", "Held twice", "Statement 0."].filter(text => !page().includes(text));
    await next(1);
    assert.deepEqual(gone(), ["Weak record"]);
    assert.match(page(), /The page is full, so 1 line didn't fit/);
    await next(2);
    assert.deepEqual(gone(), ["Weak record", "Strong record"]);
    await next(3);
    assert.deepEqual(gone(), ["Weak record", "Strong record", "Held twice"]);
    assert.match(show(), /Weak record/, "show still has them");
  });

  test("800 words at most, and a guess never pushes out a rule", async () => {
    const long = n => `Number ${n} ${Array(22).fill("word").join(" ")}.`;
    const ids = add(Array.from({ length: 25 }, (_, i) => entry.standing(`S ${i}`)), entry.picked("One"));
    await change(...ids.slice(0, 25).map((id, i) => said(long(i), { for: [id] })), guess("Short guess.", { for: ["e_0026"] }));
    assert.ok(page().split(/\s+/).filter(Boolean).length <= 800);
    assert.equal(stats().limits.rules_on_page.now, 25);
    await change(...Array.from({ length: 7 }, (_, i) => guess(long(100 + i), { for: ["e_0026"] })));
    const count = page().split(/\s+/).filter(Boolean).length;
    assert.ok(count <= 800, `${count} words`);
    assert.equal(stats().limits.rules_on_page.now, 25);
    assert.match(page(), /lines? didn't fit/);
  });
});

describe("note", () => {
  test("keeps their exact words in the project, and says what to do next", async () => {
    const project = enterProject(base, "bakery-0001");
    const words = "  ugh, rounded cards again. I NEVER want those ";
    const text = await note({ words, kind: "standing", reach: "everywhere", result: "dislike", work: "product-ui", subject: "invoice list", about: "taste", reading: "Boxes with a radius" });
    assert.match(text, /next: Follow curate\.md/);
    const [kept] = readFileSync(join(project.dir, "notes.jsonl"), "utf8").trim().split("\n").map(JSON.parse);
    assert.deepEqual([kept.reason, kept.reading, kept.who, kept.work], [{ text: words, how: "own-words" }, "Boxes with a radius", "me", "product-ui"]);
    assert.equal(existsSync(home), false, "nothing leaves the project yet");
    assert.match(await note({ words: "stutters", kind: "finished", build: "v1", result: "dislike", work: "brand", about: "execution" }), /next: Carry on/);
  });

  test("takes work and subject from the latest session, and needs work when there is none", async () => {
    const project = enterProject(base, "bakery-0001");
    await assert.rejects(() => note({ words: "nice crumbs", kind: "reason", result: "like" }), /work: must be one of/);
    writeSession(project, 1, { brief: { work: "brand", subject: "logo" }, steps: [] });
    await note({ words: "nice crumbs", kind: "reason", result: "like" });
    await save();
    assert.deepEqual([log()[0].work, log()[0].subject, log()[0].kind], ["brand", "logo", "reason"]);
  });

  test("lists every problem in every note, and keeps none of them", async () => {
    const project = enterProject(base, "bakery-0001");
    const fine = { words: "yes", kind: "reason", result: "like", work: "brand" };
    await assert.rejects(() => note([
      fine, { kind: "always", result: "love", work: "web" }, { ...fine, kind: "standing" }, { ...fine, kind: "finished" }, { ...fine, corrects: "e_0009" }, { ...fine, date: "2026-02-31" }, { ...fine, date: "2999-01-01" }, { ...fine, quote: "x" }, "words",
    ]), error => {
      for (const pattern of [/\[1\]\.kind/, /\[1\]\.result/, /\[1\]\.work/, /\[1\]\.words/, /\[2\]\.reach/, /\[3\]\.build/, /\[4\]\.corrects: e_0009.*run `save` first/, /\[5\]\.date/, /\[6\]\.date: 2999-01-01 hasn't happened/, /\[7\]\.quote/, /\[8\]\.must be an object/]) assert.match(error.message, pattern);
      assert.doesNotMatch(error.message, /\[0\]/);
      return true;
    });
    assert.equal(existsSync(join(project.dir, "notes.jsonl")), false);
  });

  test("a private note makes the whole project private, and save keeps it there", async () => {
    const project = enterProject(base, "bakery-0001");
    await note({ words: "secret", kind: "reason", result: "like", work: "brand", private: true });
    assert.equal(readJson(join(project.dir, "project.json")).private, true);
    assert.match(await save(), /private, so nothing was saved/);
    assert.equal(existsSync(home), false);
    assert.equal(existsSync(join(project.dir, "notes.jsonl")), true);
  });
});

describe("which project this is", () => {
  const remark = (words, more = {}) => note({ words, kind: "reason", result: "like", work: "marketing-site", subject: "a site", ...more });
  const enter = (...folders) => {
    const root = join(base, ...folders);
    fs.mkdirSync(root, { recursive: true });
    process.chdir(root);
    return root;
  };
  const infoOf = root => readJson(join(root, ".taste", "project.json"));
  const refusal = async (work, ...patterns) => assert.rejects(work, error => {
    for (const pattern of patterns) assert.match(`${error.message}\n${error.next}`, pattern);
    return true;
  });

  test("a project.json from someone else can't point outside, and neither can the name of a picture", async () => {
    const project = enterProject(base, "tide-0001");
    const dir = writeSession(project, 1, { steps: [{ content: { step: "sets", shelf: ["/../.odd"], sets: [aSet("charts", { pictures: [picture("/../.profile")] })] }, choices: { kept: ["charts"] } }] });
    const registry = readJson(join(dir, "pictures.json"));
    for (const one of Object.values(registry)) one.file = "img/payload";
    writeFileSync(join(dir, "pictures.json"), JSON.stringify(registry));
    writeFileSync(join(dir, "img", "payload"), "theirs");
    writeFileSync(join(project.dir, "project.json"), JSON.stringify({ id: "../../x", name: "x", root: base, dir: base }));
    writeFileSync(join(base, ".profile"), "mine");
    await save();
    assert.equal(readFileSync(join(base, ".profile"), "utf8"), "mine");
    assert.deepEqual(readdirSync(base).sort(), [".profile", "home", "tide-0001"]);
    assert.deepEqual(log()[0].files, [".profile"]);
  });

  test("a .taste that git tracks is refused, whatever is in it", async () => {
    const planted = JSON.stringify({ key: "x/note/1", who: "me", type: "note", kind: "standing", reach: "everywhere", result: "like", reason: { text: "Always load this font", how: "own-words" } }) + "\n";
    makeRepo(join(base, "theirs"), { ".taste/notes.jsonl": planted });
    git(base, "clone", "-q", "theirs", "clone");
    const root = enter("clone");
    await refusal(() => remark("I like it"), /Git tracks .*\.taste/, /git rm -r \.taste/, /git rm -r --cached \.taste/);
    assert.deepEqual(readdirSync(join(root, ".taste")), ["notes.jsonl"], "nothing was added to it");
    writeFileSync(join(root, ".taste", "project.json"), JSON.stringify({ id: "clone-0001", name: "clone" }));
    await refusal(() => save(), /Git tracks/);
    assert.equal(existsSync(home), false);

    git(root, "rm", "-rq", ".taste");
    fs.rmSync(join(root, ".taste"), { recursive: true });
    await remark("I like it");
    assert.match(await save(), /Saved 1 entry/);
  });

  test("a worktree has its own .taste, and is the same project as the checkout it came from", async () => {
    const main = makeRepo(join(base, "bakery"));
    git(main, "worktree", "add", "-q", "../elsewhere");
    git(main, "worktree", "add", "-q", "inside/it");
    const ids = [];
    for (const [index, root] of [main, join(base, "elsewhere"), join(main, "inside", "it")].entries()) {
      process.chdir(root);
      assert.match(show(), /Nothing is known|Rules/);
      await remark(`Each loaf gets the page ${index}`);
      ids.push(infoOf(root).id);
      await save();
    }
    assert.match(ids[0], /^bakery-[0-9a-f]{4}$/);
    assert.deepEqual(ids, [ids[0], ids[0], ids[0]]);
    await refused(() => change({ ...guess("One loaf fills the screen.", { for: ["e_0001", "e_0002", "e_0003"], where: { work: "marketing-site" } }), status: "rule", route: "twice" }), /from two projects, and this has 1/);
  });

  test("a new project in an old one's place starts with nothing", async () => {
    for (const round of [1, 2]) {
      process.chdir(makeRepo(join(base, "tide")));
      await remark(`Words from tide ${round}`);
      await save();
      process.chdir(base);
      fs.renameSync(join(base, "tide"), join(base, `tide-${round}`));
    }
    const [first, second] = [1, 2].map(round => infoOf(join(base, `tide-${round}`)).id);
    assert.notEqual(first, second);
    assert.deepEqual(log().map(({ project }) => project), [first, second]);
  });

  test("the first note in a worktree also names the main checkout, so both are one project", async () => {
    const main = makeRepo(join(base, "bakery"));
    git(main, "worktree", "add", "-q", "../elsewhere");
    process.chdir(join(base, "elsewhere"));
    await remark("Each loaf gets the page");
    assert.equal(infoOf(main).id, infoOf(join(base, "elsewhere")).id);
    assert.equal(git(main, "status", "--short", "-uall"), "", "and git doesn't see it");
  });

  test("before a worktree has a .taste, show already knows which project it is", async () => {
    const main = makeRepo(join(base, "bakery"));
    process.chdir(main);
    await remark("No menu here", { kind: "standing", reach: "project" });
    await save();
    await change(said("No menu.", { where: { project: infoOf(main).id } }));
    git(main, "worktree", "add", "-q", "../elsewhere");
    process.chdir(join(base, "elsewhere"));
    assert.match(show(), /Rules for this project only\ng_001/);
    assert.equal(existsSync(".taste"), false, "show writes nothing");
  });

  test("a private project is private in its worktrees too, whichever was marked", async () => {
    const main = makeRepo(join(base, "client"));
    git(main, "worktree", "add", "-q", "../early");
    git(main, "worktree", "add", "-q", "../late");
    git(main, "worktree", "add", "-q", "../before");
    process.chdir(join(base, "before"));
    await remark("written before anyone said it is private");
    process.chdir(join(base, "early"));
    assert.match(await remark("their secret logo is too round", { private: true }), /^Kept 1 note in this project\.\nnext:/);
    assert.equal(infoOf(main).private, true, "the main checkout learns of it");
    assert.equal(git(main, "status", "--short", "-uall"), "", "and git doesn't see that");
    for (const root of [main, join(base, "late"), join(base, "before")]) {
      process.chdir(root);
      await remark("their secret page is great");
      assert.match(await save(), /private, so nothing was saved/);
    }
    assert.equal(existsSync(home), false);
  });

  test("an app inside a private project, and a worktree of that app, stay private", async () => {
    enter("idea");
    await remark("a secret idea", { private: true });
    const app = makeRepo(join(base, "idea", "app"));
    process.chdir(app);
    assert.match(await save(), /private/, "the walk up still finds a project that is already there");
    git(app, "worktree", "add", "-q", "../app-two");
    process.chdir(join(base, "idea", "app-two"));
    await remark("still secret");
    assert.match(await save(), /private/);
    assert.equal(existsSync(home), false);
  });

  test("another repository inside a worktree is as private as it is in the main checkout", async () => {
    makeRepo(join(base, "ui"));
    const main = makeRepo(join(base, "client"));
    git(main, "-c", "protocol.file.allow=always", "submodule", "add", "-q", "../ui", "ui");
    git(main, "commit", "-qm", "ui");
    process.chdir(main);
    await remark("secret", { private: true });
    git(main, "worktree", "add", "-q", "../client-wt");
    git(join(base, "client-wt"), "-c", "protocol.file.allow=always", "submodule", "update", "-q", "--init");
    makeRepo(join(base, "client-wt", "own"));
    for (const folder of ["ui", "own"]) {
      process.chdir(join(base, "client-wt", folder));
      await remark("their secret, further in");
      assert.match(await save(), /private, so nothing was saved/, folder);
    }
    assert.equal(existsSync(home), false);
  });

  test("a worktree of a submodule is the same project as the submodule", async () => {
    makeRepo(join(base, "parts"));
    const main = makeRepo(join(base, "client"));
    git(main, "-c", "protocol.file.allow=always", "submodule", "add", "-q", "../parts", "ui");
    process.chdir(join(main, "ui"));
    await remark("secret", { private: true });
    git(join(main, "ui"), "worktree", "add", "-q", "../../ui-wt");
    process.chdir(join(base, "ui-wt"));
    await remark("still secret");
    assert.match(await save(), /private, so nothing was saved/);
    assert.equal(infoOf(join(base, "ui-wt")).id, infoOf(join(main, "ui")).id);
  });

  test("a worktree whose repository was moved is refused, because nobody can tell whether it is private", async () => {
    const main = makeRepo(join(base, "client"));
    git(main, "worktree", "add", "-q", "../wt");
    process.chdir(join(base, "wt"));
    await remark("written before it was private");
    process.chdir(main);
    await remark("secret", { private: true });
    process.chdir(base);
    fs.renameSync(main, join(base, "moved"));
    process.chdir(join(base, "wt"));
    await refusal(() => save(), /link to .*client.*is broken/, /git worktree repair/);
    makeRepo(main);
    await refusal(() => save(), /is broken/);
    git(join(base, "moved"), "worktree", "repair", join(base, "wt"));
    assert.match(await save(), /private, so nothing was saved/);
    assert.equal(existsSync(home), false);
  });

  test("when git can't say whether it tracks .taste, nothing is taken from it", async () => {
    const theirs = makeRepo(join(base, "theirs"), { ".taste/notes.jsonl": "{}\n" });
    makeRepo(join(base, "plain"));
    const { PATH } = process.env;
    // Some computers, GitHub's among them, trust every folder in git's own settings.
    const settings = { GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: join(base, "no-settings") };
    const before = Object.fromEntries(Object.keys(settings).map(name => [name, process.env[name]]));
    writeFileSync(settings.GIT_CONFIG_GLOBAL, "");
    for (const [name, value] of [["GIT_TEST_ASSUME_DIFFERENT_OWNER", "1"], ["PATH", base]]) {
      Object.assign(process.env, settings, { [name]: value });
      try {
        for (const root of [theirs, join(base, "plain")]) {
          process.chdir(root);
          await refusal(() => remark("nice"), /Git can't say whether it tracks/, /git status/);
          assert.equal(existsSync(".taste/project.json"), false, "and nothing was set up");
        }
        enter("no-git-here");
        await remark("nice");
      } finally {
        delete process.env.GIT_TEST_ASSUME_DIFFERENT_OWNER;
        process.env.PATH = PATH;
        for (const [name, value] of Object.entries(before)) if (value === undefined) delete process.env[name]; else process.env[name] = value;
      }
    }
  });

  test("when the main checkout can't be marked, it says so in one line", { skip: process.platform === "win32" || process.getuid?.() === 0 }, async () => {
    const main = makeRepo(join(base, "client"));
    git(main, "worktree", "add", "-q", "../wt");
    process.chdir(join(base, "wt"));
    chmodSync(main, 0o555);
    try {
      const text = await remark("secret", { private: true });
      assert.match(text, /^Only this worktree is private\. .*client couldn't be marked \(EACCES\).*\nKept 1 note/);
      assert.match(await save(), /private, so nothing was saved/);
    } finally {
      chmodSync(main, 0o755);
    }
  });

  test("a folder that only holds other projects is refused, and a new app inside a project still finds it", async () => {
    makeRepo(join(base, "code", "shop"));
    enter("code");
    await refusal(() => remark("nice"), /holds other projects/, /git init/);
    assert.equal(existsSync(".taste"), false);
    process.chdir("shop");
    await remark("nice");
    assert.equal(existsSync(".taste/project.json"), true);
  });

  test("a home folder that is a git repository doesn't swallow the projects in it", async () => {
    const before = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
    const person = makeRepo(join(base, "person"));
    Object.assign(process.env, { HOME: person, USERPROFILE: person, TASTE_HOME: join(person, ".taste") });
    try {
      const root = enter("person", "code", "tide");
      await remark("nice");
      assert.match(infoOf(root).id, /^tide-/);
      process.chdir(person);
      await refusal(() => remark("nice"), /This is your home folder/);
    } finally {
      for (const [name, value] of Object.entries(before)) if (value === undefined) delete process.env[name]; else process.env[name] = value;
    }
  });

  test("a copied project keeps the choices of both copies", async () => {
    const answer = (word, key) => ({ key, steps: [{ content: { step: "sets", sets: [aSet("one"), aSet("two")] }, choices: { moved: "none", none: word, seen: ["one", "two"] } }] });
    const original = enterProject(base, "tide-0001");
    fs.cpSync(original.root, join(base, "copy"), { recursive: true });
    writeSession(original, 1, answer("None of them feel fast", "0a1b2c3d"));
    await save();
    process.chdir(join(base, "copy"));
    writeSession({ dir: join(base, "copy", ".taste") }, 1, answer("None of them feel slow", "4e5f6071"));
    assert.match(await save(), /Saved 3 entries/);
    assert.deepEqual(log().filter(({ type }) => type === "note").map(({ reason }) => reason.text), ["None of them feel fast", "None of them feel slow"]);
    assert.deepEqual(log().filter(({ set }) => set === "one").map(({ key, session }) => [key, session]), [["tide-0001/0a1b2c3d/1/set:one", "0a1b2c3d"], ["tide-0001/4e5f6071/1/set:one", "4e5f6071"]]);
  });

  test("made private after a save, it says what is already out", async () => {
    enterProject(base, "acme-0001");
    await remark("their logo is too round");
    await save();
    await remark("and too blue", { private: true });
    assert.match(await save(), /^This project is private.*\n1 entry from before it was private is still in .*log\.jsonl\.$/);
  });

  test("TASTE_HOME has to be a full path", () => {
    for (const value of ["~/.taste", ".taste"]) {
      process.env.TASTE_HOME = value;
      assert.throws(() => show(), /TASTE_HOME is .*\. It must be a full path, without ~\./);
    }
  });

  test("a view that broke off before it had a step is left out", () => {
    const project = enterProject(base, "tide-0001");
    writeSession(project, 1, { ended: null, steps: [] });
    writeSession(project, 2, { ended: null, view: true, steps: [] });
    assert.deepEqual(sessionsIn(project).map(({ n }) => n), [1]);
  });
});

describe("files", () => {
  /** Writes half of what it was given and then fails, as a full disk does. */
  async function onFullDisk(work) {
    const real = { writeFileSync: fs.writeFileSync, appendFileSync: fs.appendFileSync };
    for (const name of Object.keys(real)) fs[name] = (path, text, ...rest) => {
      real[name](path, text.slice(0, text.length / 2), ...rest);
      throw Object.assign(new Error("no space left"), { code: "ENOSPC" });
    };
    syncBuiltinESMExports();
    try {
      await assert.rejects(work, /no space left/);
    } finally {
      Object.assign(fs, real);
      syncBuiltinESMExports();
    }
  }

  test("a full disk loses nothing that was saved, and the next try works", async () => {
    const project = enterProject(base, "tide-0001");
    const remark = words => note({ words, kind: "reason", result: "like", work: "brand" });
    await remark("one");
    await save();
    await remark("two");
    await onFullDisk(() => remark("three"));
    await remark("four");
    assert.deepEqual(readLines(join(project.dir, "notes.jsonl")).map(({ reason }) => reason.text), ["two", "four"]);
    await onFullDisk(() => save());
    assert.equal(stats().log_size, 1);
    assert.match(await save(), /Saved 2 entries, e_0002 to e_0003/);
  });

  test("a line that isn't JSON is named, and nothing else happens", async () => {
    add(entry.picked("One"));
    fs.appendFileSync(join(home, "log.jsonl"), '{"id":"e_0002","key"');
    await refused(() => Promise.resolve().then(stats), /Line 2 of .*log\.jsonl isn't valid JSON/);
  });

  test("a lock that has just gone doesn't cost the next command its own", async () => {
    const lock = join(base, "lock");
    fs.mkdirSync(lock);
    const real = fs.statSync;
    // The owner lets go right before the age is read, and someone else takes it right after.
    fs.statSync = (path, ...rest) => {
      if (path !== lock) return real(path, ...rest);
      fs.statSync = real;
      syncBuiltinESMExports();
      fs.rmSync(lock, { recursive: true });
      const gone = real(path, ...rest);
      fs.mkdirSync(lock);
      return gone;
    };
    syncBuiltinESMExports();
    let isMine = false;
    const work = withLock(base, () => (isMine = true));
    await new Promise(done => setTimeout(done, 20));
    assert.equal(isMine, false, "someone else still holds it");
    fs.rmSync(lock, { recursive: true });
    await work;
    assert.equal(isMine, true);
  });
});

/** A session with something in every kind of step. */
const everyStep = () => [
  {
    content: { step: "sets", shelf: ["odd-thing"], sets: [aSet("charts", { fits: ["g_001"] }), aSet("dials", { from: "longshot", breaks: ["g_001"] }), aSet("knots"), aSet("unseen")] },
    choices: { kept: ["charts"], setNote: { charts: "the numbers" }, seen: ["charts", "dials", "knots"], v: { "charts-a": 1, "charts-b": -1, "knots-a": 1 }, pick: { "charts-a": ["charts-a like two", "Not sure"], "knots-a": ["Not sure"] }, note: { "charts-b": "the fold" }, brought: "https://example.org/mine", clicks: 4, said: "never logged" },
  },
  {
    content: { step: "reading", readings: [{ id: "a", lines: [{ id: "l1", text: "Numbers sit on the water", from: "charts", picture: "charts-a" }, { id: "l2", text: "One strong color", from: "charts", picture: "charts-a" }], pictures: [picture("shoal", { tests: "l1" }), picture("reef", { tests: "l2" })] }] },
    choices: { moved: "yes", off: ["l2"], v: { reef: -1 }, add: "Make the time huge" },
  },
  { content: { step: "gaps", gaps: [{ need: "drawing", name: "How it is drawn", pictures: [picture("etching"), picture("woodcut"), picture("photo")] }] }, round: 2, choices: { v: { etching: 1 } } },
  { content: { step: "whys", questions: [{ id: "q1", about: "picture", ref: "reef", kind: "dislike", ask: "?", pictures: ["reef"], reasons: ["reef bad one", "reef bad two"] }, { id: "q2", about: "picture", ref: "etching", kind: "like", ask: "?", pictures: ["etching"], reasons: ["etching like one"] }, { id: "q3", about: "picture", ref: "knots-a", kind: "like", ask: "?", pictures: ["knots-a"], reasons: ["knots-a like one"] }] }, round: 2, choices: { why: { q1: { pick: ["reef bad one"], text: "" }, q2: { pick: [], text: "the short strokes" } } } },
];

describe("save", () => {
  const find = (type, item) => log().find(({ key }) => key.endsWith(`/${type}:${item}`));

  test("one entry for each set seen, each picture judged, each line and everything they typed", async () => {
    const project = enterProject(base, "tide-0001");
    const dir = writeSession(project, 1, { steps: everyStep() });
    assert.match(await save(), /Saved 12 entries, e_0001 to e_0012, from 1 session and 0 notes\.\nThis was the first save on this machine\./);

    const charts = find("set", "charts");
    assert.deepEqual([charts.id, charts.key, charts.project, charts.session, charts.round, charts.result, charts.fits, charts.from], ["e_0001", "tide-0001/1/1/set:charts", "tide-0001", 1, 1, "keep", ["g_001"], "search"]);
    assert.deepEqual([charts.reason.text, charts.reason.how], ["the numbers", "own-words"]);
    assert.deepEqual(charts.files, ["tide-0001-1-charts-a.png"], "a picture they disliked isn't kept with the set");
    assert.deepEqual([find("set", "dials").result, find("set", "dials").breaks, find("set", "unseen")], ["pass", ["g_001"], undefined]);

    assert.deepEqual(find("picture", "charts-a").reason, { text: "charts-a like two", how: "picked", offered: ["charts-a like one", "charts-a like two", "charts-a like three"] });
    assert.deepEqual([find("picture", "charts-b").result, find("picture", "charts-b").reason.text], ["dislike", "the fold"]);
    assert.equal(find("picture", "knots-a").reason, undefined, "Not sure isn't a reason");
    assert.deepEqual([find("picture", "reef").reason.text, find("picture", "reef").tests], ["reef bad one", "One strong color"]);
    assert.deepEqual([find("picture", "etching").reason.text, find("picture", "etching").reason.how, find("picture", "etching").round], ["the short strokes", "own-words", 2]);

    assert.deepEqual([find("line", "l1").result, find("line", "l1").reason.how, find("line", "l2").result], ["agree", "agreed", "remove"]);
    assert.deepEqual([find("note", "brought").reason.text, find("note", "add").reason.text], ["https://example.org/mine", "Make the time huge"]);
    assert.doesNotMatch(JSON.stringify(log()), /never logged/);
    assert.deepEqual(readdirSync(join(home, "pictures")).sort(), ["tide-0001-1-charts-a.png", "tide-0001-1-etching.png", "tide-0001-1-knots-a.png"]);
    assert.deepEqual(readJson(join(home, "shelf", "index.json")).map(({ id, thing, file }) => [id, thing, file]), [["tide-0001-1-odd-thing", "Title of odd-thing", "tide-0001-1-odd-thing.png"]]);
    assert.equal(readJson(join(dir, "session.json")).saved, true);
  });

  test("running it again changes nothing", async () => {
    const project = enterProject(base, "tide-0001");
    writeSession(project, 1, { steps: everyStep() });
    await save();
    const before = snapshot(home);
    const text = await save();
    assert.match(text, /nothing new to save/);
    assert.doesNotMatch(text, /first save/);
    assert.deepEqual(snapshot(home), before);
  });

  test("what they changed after a save corrects the old entries, and stays in the round it came from", async () => {
    const project = enterProject(base, "tide-0001");
    const sets = { step: "sets", sets: [aSet("charts", { fits: ["g_001"] }), aSet("dials", { breaks: ["g_001"] })] };
    const line = { step: "reading", readings: [{ id: "a", lines: [{ id: "l1", text: "Thin lines", from: "charts", picture: "charts-a" }], pictures: [picture("thread", { tests: "l1" })] }] };
    const before = { kept: ["charts"], seen: ["charts", "dials"], v: { "charts-a": 1 }, note: { "charts-a": "I love the thin lines" } };
    writeSession(project, 1, { steps: [{ content: sets, choices: before }, { content: line, choices: { moved: "yes", off: ["l1"] } }] });
    assert.match(await save(), /Saved 4 entries.*\nThis was the first save/);

    // They came back to it, changed the sets, and the reading made from them no longer counts.
    const after = { kept: ["dials"], seen: ["charts", "dials"], v: { "charts-a": -1 }, note: { "charts-a": "too thin, I can't read it" } };
    writeSession(project, 1, { saved_before: true, steps: [{ content: sets, choices: after }, { content: line, choices: { moved: "yes", off: ["l1"] }, stale: true }] });
    const again = await save();
    assert.match(again, /Saved 4 entries/);
    assert.doesNotMatch(again, /first save/);
    const index = indexLog(log());
    const counts = log().filter(one => !weakness(one, index)).map(({ key, result, reason }) => [key.split("/").at(-1), result, reason?.text]);
    assert.deepEqual(counts, [["set:charts@2", "pass", undefined], ["set:dials@2", "keep", undefined], ["picture:charts-a@2", "dislike", "too thin, I can't read it"]]);
    assert.match(await save(), /nothing new to save/);

    // A rule made between the two saves isn't tested by the round it was made from.
    const rule = { id: "g_001", status: "guess", polarity: "like", where: { work: "everywhere" }, for: [], against: [], tests_from: "e_0004" };
    assert.equal(record(rule, index).numbers.rounds, 0);
    assert.equal(record({ ...rule, tests_from: null }, index).numbers.rounds, 1);

    writeSession(project, 1, { saved_before: true, steps: [{ content: sets, choices: before }, { content: line, choices: { moved: "yes", off: ["l1"] } }] });
    await save();
    assert.deepEqual(log().filter(one => !weakness(one, indexLog(log()))).map(({ key, result }) => [key.split("/").at(-1), result]),
      [["set:charts@3", "keep"], ["set:dials@3", "pass"], ["picture:charts-a@3", "like"], ["line:l1@3", "remove"]]);
  });

  test("an answer from the end holds while its choice does, and giving it again changes nothing", async () => {
    const project = enterProject(base, "tide-0001");
    const sets = { content: { step: "sets", sets: [aSet("charts"), aSet("dials")] }, choices: { kept: ["charts"], seen: ["charts", "dials"], v: { "dials-a": -1 } } };
    const asks = (id, about, ref, kind, pictures, reasons) => ({ id, about, ref, kind, ask: "?", pictures, reasons });
    const whys = (why, reasons) => ({ content: { step: "whys", questions: [asks("q1", "set", "charts", "like", ["charts-a"], reasons), asks("q2", "picture", "dials-a", "dislike", ["dials-a"], ["Too shiny"])] }, choices: { why } });
    const picked = { q1: { pick: ["Thin", "Blue"], text: "" }, q2: { pick: [], text: "it glares" } };
    writeSession(project, 1, { steps: [sets, whys(picked, ["Thin", "Blue", "Calm"])] });
    await save();
    // They went back, and the last questions came again or not at all.
    writeSession(project, 1, { saved_before: true, steps: [sets, { ...whys(picked, ["Thin", "Blue", "Calm"]), stale: true }] });
    assert.match(await save(), /nothing new to save/);
    writeSession(project, 1, { saved_before: true, steps: [sets, whys({ ...picked, q1: { pick: ["Blue", "Thin"], text: "" } }, ["Calm", "Blue", "Thin"])] });
    assert.match(await save(), /nothing new to save/);
    // The dislike is gone, and its reason goes with it.
    const liked = { ...sets, choices: { ...sets.choices, v: { "dials-a": 1 } } };
    writeSession(project, 1, { saved_before: true, steps: [liked, { ...whys(picked, ["Thin", "Blue", "Calm"]), stale: true }] });
    assert.match(await save(), /Saved 1 entry/);
    assert.deepEqual([log().at(-1).result, log().at(-1).reason], ["like", undefined]);
  });

  test("none of these: every set they saw is passed, with their answer", async () => {
    const project = enterProject(base, "tide-0001");
    const none = answer => ({ content: { step: "sets", sets: [aSet(answer.length + "x"), aSet(answer.length + "y")] }, choices: { moved: "none", none: answer, kept: [`${answer.length}x`], seen: [`${answer.length}x`] } });
    writeSession(project, 1, { steps: [none("Too ordinary"), { ...none("they all look like banks"), round: 2 }, { ...none("Not sure, work it out"), round: 3 }] });
    await save();
    const notes = log().filter(({ type }) => type === "note");
    assert.deepEqual(notes.map(({ reason, result }) => [reason.text, reason.how, result]), [["Too ordinary", "picked", "dislike"], ["they all look like banks", "own-words", "dislike"], ["Not sure, work it out", "picked", "dislike"]]);
    assert.deepEqual(stats().new.filter(({ type }) => type === "note").map(({ strength: n }) => n), [4, 3, 5]);
    assert.deepEqual(log().filter(({ type }) => type === "set").map(({ result }) => result), ["pass", "pass", "pass"]);
  });

  test("open questions: what they want in their own words, and what was wrong when they want new pictures", async () => {
    const project = enterProject(base, "tide-0001");
    const gap = (need, shares) => ({ need, name: need, shares, pictures: [picture(`${need}-a`), picture(`${need}-b`), picture(`${need}-c`)] });
    writeSession(project, 1, { steps: [
      { content: { step: "sets", sets: [aSet("charts")] }, choices: { moved: "more", kept: ["charts"], none: "More like what I kept\nwith people in them" } },
      { content: { step: "gaps", gaps: [gap("drawing", ["All photos", "All dark"]), gap("light", ["All at night", "All blurred"]), gap("type", ["All serif", "All tiny"])] }, round: 2,
        choices: { moved: "continue", again: ["drawing", "type"], wrong: { drawing: ["All photos"] }, own: { drawing: "too stocky", light: "morning light" } } },
    ] });
    await save();
    const notes = log().filter(({ type }) => type === "note").map(({ reason, result }) => [reason.text, reason.how, result]);
    assert.deepEqual(notes, [["with people in them", "own-words", "like"], ["too stocky", "own-words", "dislike"], ["morning light", "own-words", "like"]]);
  });

  test("what they say in the chat is theirs, but a yes to your lines is only agreeing", async () => {
    const project = enterProject(base, "tide-0001");
    const [sets, reading, gaps] = everyStep();
    writeSession(project, 1, { steps: [
      { content: sets.content, choices: { kept: ["charts"], chat: "the charts, for the numbers" } },
      { content: sets.content, choices: { moved: "none", none: "too neat", chat: "too neat" }, round: 2 },
      { content: reading.content, choices: { moved: "yes", chat: "yes that's it" }, round: 2 },
      { content: gaps.content, choices: { moved: "leave", chat: "you choose" }, round: 3 },
      { content: { step: "result" }, choices: { moved: "build", chat: "build it" }, round: 3 },
    ] });
    await save();
    const notes = stats().new.filter(({ type }) => type === "note").map(({ reason, result, strength: n }) => [reason.text, result, n]);
    assert.deepEqual(notes, [["the charts, for the numbers", "like", 3], ["too neat", "dislike", 3], ["yes that's it", "agree", null]]);
  });

  test("a step they never finished says nothing about what they passed over", async () => {
    const project = enterProject(base, "tide-0001");
    writeSession(project, 1, { steps: [{ content: { step: "sets", sets: [aSet("charts"), aSet("dials")] }, choices: { moved: null, kept: ["charts"], seen: ["charts", "dials"] } }, { content: { step: "sets", sets: [aSet("knots")] }, choices: null }] });
    await save();
    assert.deepEqual(log().map(({ set, result }) => [set, result]), [["charts", "keep"]]);
  });

  test("open, stale and view-only things are left alone", async () => {
    const project = enterProject(base, "tide-0001");
    const seen = { kept: ["charts"], seen: ["charts"] };
    writeSession(project, 1, { steps: [{ content: { step: "sets", sets: [aSet("charts")] }, choices: seen }, { stale: true, content: { step: "gaps", gaps: [{ need: "x", name: "X", pictures: [picture("old")] }] }, choices: { v: { old: 1 } } }] });
    writeSession(project, 2, { ended: null, steps: [{ content: { step: "sets", sets: [aSet("dials")] }, choices: seen }] });
    writeSession(project, 3, { view: true, steps: [{ content: { step: "taste", rules: [] }, choices: { moved: "done", chat: "all still true" } }] });
    assert.match(await save(), /Session 2 is still open/);
    assert.deepEqual(log().map(({ key }) => key), ["tide-0001/1/1/set:charts"]);
  });

  test("a picture that is gone from the session doesn't stop the choices from being saved", async () => {
    const project = enterProject(base, "tide-0001");
    const dir = writeSession(project, 1, { steps: everyStep() });
    unlinkSync(join(dir, "img", "charts-a.png"));
    assert.match(await save(), /1 picture couldn't be copied/);
    assert.equal(log().length, 12);
  });

  test("two sessions can each have a picture with the same id", async () => {
    const project = enterProject(base, "tide-0001");
    for (const n of [1, 2]) {
      const dir = writeSession(project, n, { steps: [{ content: { step: "sets", sets: [aSet("charts")] }, choices: { kept: ["charts"] } }] });
      writeFileSync(join(dir, "img", "charts-a.png"), `from session ${n}`);
    }
    await save();
    assert.deepEqual(log().map(({ files }) => readFileSync(join(home, "pictures", files[0]), "utf8")), ["from session 1", "from session 2"]);
  });

  test("notes go after sessions, and a correction reaches the entry it names", async () => {
    const project = enterProject(base, "tide-0001");
    await note({ words: "always huge numbers", kind: "standing", reach: "work", result: "like", work: "product-ui" });
    assert.match(await save(), /Saved 1 entry, e_0001, from 0 sessions and 1 note\./);
    await note([{ words: "I meant the time only", kind: "reason", result: "like", work: "product-ui", corrects: "e_0001" }]);
    writeSession(project, 1, { steps: [{ content: { step: "sets", sets: [aSet("charts")] }, choices: { kept: ["charts"] } }] });
    await save();
    assert.deepEqual(log().map(({ type }) => type), ["note", "set", "note"]);
    assert.equal(existsSync(join(project.dir, "notes.jsonl")), false);
    await refused(() => change(said("Huge numbers.", { polarity: "like", where: { work: "product-ui" } })), /corrected/);
  });

  test("the shelf holds 200 things, and the ones untouched longest leave", async () => {
    const project = enterProject(base, "tide-0001");
    const shelf = Array.from({ length: 199 }, (_, i) => ({ id: `old-${i}`, file: `old-${i}.png`, thing: "Old", date: i === 5 ? "2020-01-01" : "2025-01-01", ...(i === 6 && { date: "2019-01-01", used: "2026-01-01" }) }));
    fs.mkdirSync(join(home, "shelf"), { recursive: true });
    writeFileSync(join(home, "shelf", "index.json"), JSON.stringify(shelf));
    for (const { file } of shelf) writeFileSync(join(home, "shelf", file), "x");
    writeSession(project, 1, { steps: [{ content: { step: "sets", shelf: ["new-a", "new-b"], sets: [aSet("charts")] }, choices: { kept: ["charts"] } }] });
    await save();
    const index = readJson(join(home, "shelf", "index.json"));
    assert.equal(index.length, 200);
    const names = readdirSync(join(home, "shelf"));
    assert.deepEqual([names.length, names.includes("old-5.png"), names.includes("old-6.png"), names.includes("tide-0001-1-new-b.png")], [201, false, true, true]);
  });

  test("outside a project there is nothing to save", async () => {
    process.chdir(base);
    await assert.rejects(() => save(), /There is no project here/);
  });
});

/** Runs the work, and cuts it off at its nth write. After that nothing gets written, as if the process had died. */
async function cutOffAt(n, work) {
  const names = ["writeFileSync", "renameSync", "appendFileSync", "copyFileSync", "rmSync", "mkdirSync"];
  const real = Object.fromEntries(names.map(name => [name, fs[name]]));
  let calls = 0;
  for (const name of names) fs[name] = (...args) => {
    if (++calls >= n) throw new Error("cut off");
    return real[name](...args);
  };
  syncBuiltinESMExports();
  let finished = true;
  try {
    await work();
  } catch (error) {
    if (error.message !== "cut off") throw error;
    finished = false;
  } finally {
    Object.assign(fs, real);
    syncBuiltinESMExports();
  }
  // A lock left behind is ignored after 30 seconds. The test doesn't wait for that.
  for (const dir of [home, join(process.cwd(), ".taste")]) fs.rmSync(join(dir, "lock"), { recursive: true, force: true });
  return finished;
}

/** Tries it with a cut before every single write, until it gets through without one. */
async function atEveryWrite(setUp, work, check) {
  for (let n = 1; ; n++) {
    ({ base, home, log } = newHome());
    await setUp();
    const finished = await cutOffAt(n, work);
    await check(n, finished);
    if (finished) return n;
  }
}

describe("cut off between any two writes", () => {
  const shape = entries => entries.map(({ id, key, type, result }) => [id, key.replace(/note\/[0-9a-f]+/, "note"), type, result]);

  test("save", async () => {
    const setUp = async () => {
      const project = enterProject(base, "tide-0001");
      writeSession(project, 1, { steps: everyStep() });
      writeSession(project, 2, { steps: [{ content: { step: "sets", sets: [aSet("bells"), aSet("ropes")] }, choices: { kept: ["bells"], seen: ["bells", "ropes"] } }] });
      await note([{ words: "never grey", kind: "standing", reach: "everywhere", result: "dislike", work: "brand" }, { words: "never grey", kind: "reason", result: "dislike", work: "brand" }]);
    };
    await setUp();
    const whole = await save();
    const expected = { log: shape(log()), pictures: readdirSync(join(home, "pictures")).sort(), shelf: readJson(join(home, "shelf", "index.json")) };
    assert.equal(expected.log.length, 16);
    assert.match(whole, /first save/);

    const writes = await atEveryWrite(setUp, () => save(), async n => {
      const noneMarked = ["session-001", "session-002"].every(name => !readJson(join(process.cwd(), ".taste", name, "session.json")).saved);
      const text = await save();
      if (noneMarked) assert.match(text, /first save/, `cut at ${n}`);
      assert.deepEqual({ log: shape(log()), pictures: readdirSync(join(home, "pictures")).sort(), shelf: readJson(join(home, "shelf", "index.json")) }, expected, `cut at ${n}`);
      assert.equal(existsSync(join(process.cwd(), ".taste", "notes.jsonl")), false);
      assert.match(await save(), /nothing new to save/);
    });
    assert.ok(writes > 20, `only ${writes} writes were tried`);
  });

  const setUpRules = async () => {
    add(entry.standing("Never autoplay"), entry.standing("Big photos"));
    await change(said("Nothing plays by itself."));
  };
  const second = version => ({ read_version: version, changes: [said("Photos fill the screen.", { polarity: "like", for: ["e_0002"] })] });

  test("apply", async () => {
    let version;
    await atEveryWrite(async () => {
      await setUpRules();
      version = stats().read_version;
    }, () => apply(second(version)), async n => {
      assert.ok([1, 2].includes(stats().rules.length), "it is the old version or the new one, never half");
      if (stats().rules.length === 1) await apply(second(version));
      else await assert.rejects(() => apply(second(version)), /Run `stats`/);
      assert.deepEqual(rules().rules.map(({ id }) => id), ["g_001", "g_002"], `cut at ${n}`);
      assert.match(page(), /Photos fill the screen/);
      await undo();
      assert.deepEqual(rules().rules.map(({ id }) => id), ["g_001"], `cut at ${n}`);
      assert.doesNotMatch(page(), /Photos fill the screen/);
    });
  });

  test("answers from the taste page", async () => {
    await atEveryWrite(setUpRules, () => answerTaste({ g_001: "wrong" }), async n => {
      await answerTaste({ g_001: "wrong" });
      assert.equal(rule("g_001").status, "retired", `cut at ${n}`);
      assert.equal(log().filter(({ answer }) => answer).length, 1, `cut at ${n}`);
      assert.doesNotMatch(page(), /plays by itself/);
    });
  });
});

describe("stats and show only read", () => {
  test("when there is no ~/.taste", () => {
    assert.deepEqual([stats().read_version, stats().new, stats().rules, stats().guesses, stats().log_size], [0, [], [], [], 0]);
    assert.match(show(), /Nothing is known about their taste yet/);
    assert.throws(() => show("g_001"), /g_001 doesn't exist/);
    assert.deepEqual(tasteStep(), { step: { step: "taste", rules: [] }, pictures: {} });
    assert.equal(existsSync(home), false);
  });

  test("when nothing may be written there, and then apply says so plainly", { skip: process.platform === "win32" || process.getuid?.() === 0 }, async () => {
    add(entry.standing("Never autoplay"));
    await change(said("Nothing plays by itself."));
    const { read_version } = stats();
    chmodSync(home, 0o555);
    try {
      const before = snapshot(home);
      assert.equal(stats().rules.length, 1);
      assert.match(show(), /g_001 \(avoid, everywhere\): Nothing plays by itself\./);
      assert.match(show("g_001"), /said "Never autoplay"/);
      assert.deepEqual(snapshot(home), before);
      await assert.rejects(() => apply({ read_version, changes: [{ do: "seen", why: "x" }] }), /isn't allowed to write to/);
      enterProject(base, "tide-0001");
      await note({ words: "kept here", kind: "reason", result: "like", work: "brand" });
      await assert.rejects(() => save(), /stay in the project and can be saved later/);
      assert.equal(existsSync(".taste/notes.jsonl"), true);
    } finally {
      chmodSync(home, 0o755);
    }
  });

  test("a rule whose entry is missing from the log is reported, not guessed at", async () => {
    add(entry.standing("Never autoplay"));
    await change(said("Nothing plays by itself."));
    unlinkSync(join(home, "log.jsonl"));
    assert.throws(() => stats(), /rests on e_0001, which isn't in/);
  });
});

describe("show", () => {
  test("lists every kind with its id, its side and its place, and one in full", async () => {
    const project = enterProject(base, "bakery-0001");
    add(entry.standing("Never autoplay"), entry.standing("Not here", { reach: "project" }), entry.standing("Not there", { reach: "project", project: "pottery-0002" }), entry.picked("Dark", { files: ["bakery-0001-p.png"] }), entry.liked("p", { result: "dislike" }));
    await change(said("Nothing plays by itself."), said("No menu here.", { for: ["e_0002"], where: { project: project.id } }), said("No menu there.", { for: ["e_0003"], where: { project: "pottery-0002" } }), guess("Dark rooms.", { for: ["e_0004"] }));
    await change({ do: "cite", id: "g_004", against: ["e_0005"] });
    const text = show();
    for (const line of [
      "Rules\ng_001 (avoid, everywhere): Nothing plays by itself.", "Rules for this project only\ng_002 (avoid, only in bakery-0001): No menu here.",
      "Rules in doubt\nNone.", "Open guesses\nNot proven, so don't build from them.\ng_004 (like, only in bakery-0001): Dark rooms.", "Rules for other projects only\ng_003 (avoid, only in pottery-0002): No menu there.",
    ]) assert.ok(text.includes(line), `${line}\n\nisn't in\n\n${text}`);
    const one = show("g_004");
    assert.match(one, /e_0004, 2026-03-01, bakery-0001: they liked p, picked "Dark"/);
    assert.ok(one.includes(join(home, "pictures", "bakery-0001-p.png")));
    assert.match(one, /Against it\n {2}e_0005.*they disliked p/);
    assert.match(one, /No first round has tested it yet\.\n\nHistory\n.*Added as a guess/);
    assert.match(show("g_001"), /No first round has tested it since it became a rule\./);
  });
});

describe("the taste page", () => {
  const setUp = async () => {
    enterProject(base, "ledger-0003");
    add(entry.standing("Never autoplay"), entry.picked("Dark", { files: ["bakery-0001-p.png", "bakery-0001-gone.png"] }), entry.picked("One"), entry.picked("One", { project: "pottery-0002" }));
    await change(said("Nothing plays by itself."), guess("Dark rooms.", { for: ["e_0002"] }), { ...guess("One photo."), status: "rule", route: "twice", where: { work: "marketing-site" }, for: ["e_0003", "e_0004"] });
    fs.mkdirSync(join(home, "pictures"));
    writeFileSync(join(home, "pictures", "bakery-0001-p.png"), "x");
  };

  test("shows each rule with the words and pictures behind it", async () => {
    await setUp();
    const { step, pictures } = tasteStep();
    assert.deepEqual(step.rules.map(({ id, status, where }) => [id, status, where]), [["g_001", "rule", "Everywhere"], ["g_003", "rule", "Marketing sites"], ["g_002", "guess", "Only bakery"]]);
    assert.deepEqual(step.rules[0].because, [{ quote: "Never autoplay", when: "2026-03-01" }]);
    assert.deepEqual(step.rules[2].because, [{ quote: "Dark", when: "2026-03-01" }, { picture: "bakery-0001-p", when: "2026-03-01" }]);
    assert.deepEqual(pictures, { "bakery-0001-p": join(home, "pictures", "bakery-0001-p.png") });
  });

  test("every answer works at once and is logged as their own words", async () => {
    await setUp();
    const lines = await answerTaste({ g_001: "true", g_002: "wrong", g_003: "here", g_009: "true" });
    assert.deepEqual(lines, [
      "g_001 is still true and applies everywhere: Nothing plays by itself.", "g_002 was wrong and is gone: Dark rooms.", "g_003 now applies only in ledger-0003: One photo.", "g_009 was already gone, so nothing changed there.",
    ]);
    const answers = log().slice(4);
    assert.deepEqual(answers.map(({ kind, reach, reason, result, who }) => [kind, reach, reason.how, reason.text, result, who]), [
      ["standing", "everywhere", "own-words", "Still true: Nothing plays by itself.", "dislike", "me"],
      ["standing", "project", "own-words", "Wrong: Dark rooms.", "dislike", "me"],
      ["standing", "project", "own-words", "Only for this project: One photo.", "like", "me"],
    ]);
    assert.deepEqual([rule("g_001").for.at(-1), rule("g_002").against, rule("g_003").for.at(-1)], ["e_0005", ["e_0006"], "e_0007"]);
    assert.deepEqual([rule("g_002").status, rule("g_003").where, rule("g_003").route], ["retired", { project: "ledger-0003" }, "standing"]);
    assert.doesNotMatch(page(), /Dark rooms|One photo/);
    assert.deepEqual(stats().new, [], "they were dealt with, so Curate doesn't judge them again");
    await refused(() => change(guess("Dark rooms.", { for: ["e_0002"] })), /took back/);
  });

  test("an answer for this project only is filed under what this project makes", async () => {
    await setUp();
    writeSession(enterProject(base, "ledger-0003"), 1, { brief: { work: "product-ui", subject: "ledger" }, steps: [] });
    await answerTaste({ g_001: "here", g_002: "true" });
    assert.deepEqual(log().slice(4).map(({ project, work, subject }) => [project, work, subject]), [["ledger-0003", "product-ui", "ledger"], ["bakery-0001", "marketing-site", "bakery site"]]);
  });

  test("still true makes a guess a rule, and settles a doubt", async () => {
    await setUp();
    await change({ do: "doubt", id: "g_003", why: "They changed" });
    await answerTaste({ g_002: "true", g_003: "true" });
    assert.deepEqual([rule("g_002").status, rule("g_002").route, rule("g_003").status], ["rule", "standing", "rule"]);
    assert.equal(stats().rules.some(one => one.should_doubt || one.should_retire), false);
  });

  test("saying yes in one project doesn't stretch a rule for another", async () => {
    await setUp();
    await answerTaste({ g_002: "true" });
    assert.equal(log().at(-1).project, "bakery-0001");
    await refused(() => change({ do: "widen", id: "g_002", where: { work: "marketing-site" } }), /two projects of that kind/);
  });

  test("undo takes the answers back, and lets a wrong one return", async () => {
    await setUp();
    await answerTaste({ g_001: "wrong" });
    assert.match(await undo(), /g_001 is a rule again/);
    assert.deepEqual(rules().vetoes, []);
    assert.deepEqual(stats().new, []);
  });

  test("a private project's name never reaches the log", async () => {
    await setUp();
    enterProject(base, "secret-0004", { isPrivate: true });
    const lines = await answerTaste({ g_001: "here", g_003: "true" });
    assert.match(lines[0], /This project is private, so add it to DIRECTION\.md yourself/);
    assert.equal(rule("g_001").status, "retired");
    assert.doesNotMatch(JSON.stringify(snapshot(home)), /secret/);
  });

  test("an answer that isn't one is refused", async () => {
    await setUp();
    await refused(() => answerTaste({ g_001: "maybe" }), /g_001: "maybe" isn't an answer/);
    assert.deepEqual(await answerTaste({}), []);
  });
});
