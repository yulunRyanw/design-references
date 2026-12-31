import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, test } from "node:test";
import { apply, note, save, stats } from "../skills/design-references/lib/memory.mjs";
import { aSet, enterProject, newHome, picture, readJson, writeSession } from "./memory.helpers.mjs";

/* Seven cases that are easy to get wrong, from collecting to TASTE.md. Everything in them is made up.
   Each shows the right changes, and that the tempting wrong ones are refused where the script can tell. */

let base, home, project;
beforeEach(() => {
  ({ base, home } = newHome());
  project = enterProject(base, "harbor-0001");
});

const page = () => readFileSync(join(home, "TASTE.md"), "utf8");
const proven = () => page().split("## Testing now")[0];
const rule = id => readJson(join(home, "rules.json")).rules.find(one => one.id === id);
const change = (...changes) => apply({ read_version: stats().read_version, changes });
const refused = (why, ...changes) => assert.rejects(() => change(...changes), why);
const idOf = text => stats().new.find(entry => entry.reason?.text === text || entry.name === text || entry.reading === text).id;
const here = { project: "harbor-0001" };
const inWork = { work: "marketing-site" };
const everywhere = { work: "everywhere" };
const add = (status, polarity, text, where, ids, more = {}) => ({ do: "add", status, polarity, text, where, for: ids, ...more });
const say = (words, more) => note({ words, work: "marketing-site", subject: "ferry site", ...more });

/** One session with a round of sets, and the ones they kept. */
const showSets = (n, sets, kept, choices = {}) => writeSession(project, n, {
  brief: { work: "marketing-site", subject: "ferry site" },
  steps: [{ content: { step: "sets", sets }, choices: { kept, seen: sets.map(({ id }) => id), ...choices } }],
});

describe("seven cases", () => {
  test("1. bare ticket booth, then a decorated ferry deck: each stays with its own thing", async () => {
    await say("nothing on the booth, just the timetable", { subject: "ticket booth", kind: "standing", reach: "project", result: "dislike", date: "2026-02-01" });
    showSets(1, [aSet("decks", { name: "Dressed ferry decks", reasons: ["Flags run the whole length of the rail", "b b b", "c c c", "d d d"] }), aSet("piers"), aSet("buoys")], ["decks"], { setNote: { decks: "all the flags" } });
    await save();
    const [bare, flags] = [idOf("nothing on the booth, just the timetable"), idOf("Dressed ferry decks")];

    await refused(/reaches everywhere/, add("rule", "avoid", "No decoration.", everywhere, [bare], { route: "standing" }));
    await refused(/two projects of that kind/, add("rule", "avoid", "No decoration.", inWork, [bare], { route: "standing" }));
    await refused(/two projects, and this has 1/, add("rule", "like", "Decorate with flags.", inWork, [flags], { route: "twice" }));

    await change({ do: "seen", why: "The flags lead this build and go in DIRECTION.md. They say nothing about other work" });
    await refused(/standing route needs a statement/, add("rule", "like", "Decorate with flags.", here, [flags], { route: "standing" }));
    await change(add("rule", "avoid", "Nothing on the ticket booth but the timetable.", here, [bare], { route: "standing" }));

    await refused(/newer or stronger/, add("rule", "like", "Flags on everything.", here, [flags], { route: "twice", replaces: "g_001" }));
    await refused(/something they said/, { do: "doubt", id: "g_001", why: "They kept the flags" });
    assert.equal(rule("g_001").status, "rule");
    assert.doesNotMatch(page(), /booth|[Ff]lags|ecorat/);
  });

  test("2. good as printed proofs, dull on the wall: the newer reaction wins", async () => {
    await say("these are really good", { kind: "finished", build: "proofs", result: "like", date: "2026-02-01" });
    await save();
    const liked = idOf("these are really good");
    await change(add("guess", "like", "Posters in two flat inks.", here, [liked]));
    await say("pretty dull now that it hangs there", { kind: "finished", build: "wall", result: "dislike", date: "2026-02-20" });
    await save();
    const dull = idOf("pretty dull now that it hangs there");

    await refused(/two reactions that agree/, add("rule", "like", "Two flat inks on posters.", here, [liked, dull], { route: "finished" }));
    await change({ do: "cite", id: "g_001", against: [dull] });
    await refused(/two reactions that agree/, { do: "promote", id: "g_001", route: "finished" });
    assert.match(stats().guesses[0].should_retire, new RegExp(dull));

    await change({ do: "retire", id: "g_001", why: "They liked the proofs, and not the posters themselves" });
    assert.doesNotMatch(page(), /flat inks/);
  });

  test("3. a lighthouse picked from sketches, turned down once built: no rule about lighthouses", async () => {
    showSets(1, [aSet("lights", { name: "Lighthouse stairs", pictures: [picture("spiral", { like: ["The stairs turn like a shell", "b b b", "c c c"] }), picture("lamp")] }), aSet("piers"), aSet("buoys")], ["lights"], { v: { spiral: 1 }, pick: { spiral: ["The stairs turn like a shell"] } });
    await save();
    const picked = idOf("The stairs turn like a shell");
    await change(add("guess", "like", "Everything turns around one spiral stair.", here, [picked]));
    await say("no. it feels like a car park", { kind: "finished", build: "lighthouse-1", result: "dislike" });
    await save();
    const rejected = idOf("no. it feels like a car park");

    await refused(/two reactions that agree/, add("rule", "avoid", "No lighthouses.", here, [rejected], { route: "finished" }));
    await refused(/a statement they meant to last/, add("rule", "avoid", "No lighthouses.", everywhere, [rejected], { route: "standing" }));
    await refused(/two projects, and this has 1/, { do: "promote", id: "g_001", route: "twice" });

    await change({ do: "cite", id: "g_001", against: [rejected] });
    assert.match(stats().guesses[0].should_retire, new RegExp(rejected));
    await change({ do: "retire", id: "g_001", why: "It only stood on a sketch, and the build failed" });
    assert.equal(stats().rules.length + stats().guesses.length, 0);
    assert.doesNotMatch(page(), /spiral|lighthouse/i);
  });

  test("4. the wrong thing was built from a misread sentence: the misreading goes, and no dislike comes of it", async () => {
    await say("go with the first one", { kind: "reason", result: "like", reading: "They want the seagull poster" });
    await save();
    const misread = idOf("go with the first one");
    await change(add("guess", "like", "One seagull, very large.", here, [misread]));

    await say("the FIRST one, the rope one", { kind: "reason", result: "like", corrects: misread });
    await say("this is awful", { kind: "finished", build: "seagull-1", result: "dislike", about: "execution", reading: "I built the wrong poster" });
    await save();
    const [meant, awful] = [idOf("the FIRST one, the rope one"), idOf("this is awful")];

    await refused(/not about taste/, add("guess", "avoid", "Seagulls.", here, [awful]));
    await refused(/not about taste/, { do: "cite", id: "g_001", against: [awful] });
    await refused(/a later entry corrected it/, add("guess", "like", "Seagulls.", here, [misread]));
    assert.match(stats().guesses[0].should_retire, /Nothing behind it counts/);

    await change({ do: "retire", id: "g_001", why: "I misread them" }, add("guess", "like", "Rope makes the letters.", here, [meant]));
    assert.doesNotMatch(page(), /seagull/i);
    assert.match(page(), /Maybe likes: Rope makes the letters\./);
  });

  test("5. an agent's old note against something they later chose: only their own words count", async () => {
    await note({ reading: "Do not borrow the arcade cabinet's chunky look", kind: "reason", result: "dislike", work: "marketing-site", subject: "ferry site", date: "2026-01-10" });
    await say("the arcade one is the reference, chunky and all", { kind: "reason", result: "like", date: "2026-02-10" });
    await save();
    const [opinion, own] = [idOf("Do not borrow the arcade cabinet's chunky look"), idOf("the arcade one is the reference, chunky and all")];

    await refused(/only a reading, without their own words/, add("guess", "avoid", "Chunky shapes.", here, [opinion]));
    await change(add("guess", "like", "Chunky shapes with hard edges.", here, [own]));
    await refused(/only a reading/, { do: "cite", id: "g_001", against: [opinion] });
    assert.equal(rule("g_001").status, "guess");
    assert.doesNotMatch(proven(), /[Cc]hunky/);
  });

  test("6. 'B, stamp size' is about one screen, and stays in the project", async () => {
    await say("B, stamp size", { kind: "reason", result: "like" });
    await save();
    const size = idOf("B, stamp size");

    await refused(/standing route needs a statement/, add("rule", "like", "Pictures are the size of a stamp.", everywhere, [size], { route: "standing" }));
    await refused(/two projects, and this has 1/, add("rule", "like", "Pictures are the size of a stamp.", inWork, [size], { route: "twice" }));

    await change({ do: "seen", why: "A size for this screen. It goes in DIRECTION.md" });
    assert.deepEqual([stats().rules, stats().guesses, stats().new], [[], [], []]);
    assert.doesNotMatch(page(), /stamp/);
  });

  test("7. two foggy sets kept out of four shown: a guess and nothing more", async () => {
    const sets = marks => ["fog", "mist", "noon", "noise"].map((id, index) => aSet(id, { name: `${id} harbor`, fits: index < 2 ? marks : [] }));
    showSets(1, sets([]), ["fog", "mist"]);
    await save();
    const keeps = [idOf("fog harbor"), idOf("mist harbor")];

    await refused(/at least 2 first rounds/, add("rule", "like", "Fog hides the far half of the picture.", here, keeps, { route: "sets" }));
    await refused(/two projects, and this has 0/, add("rule", "like", "Fog hides the far half of the picture.", here, keeps, { route: "twice" }));
    await change(add("guess", "like", "Fog hides the far half of the picture.", here, keeps));

    showSets(2, sets(["g_001"]), ["fog", "mist"]);
    await save();
    const [guess] = stats().guesses;
    assert.deepEqual([guess.ready, guess.test.rounds], [false, 1], "the round it was found in proves nothing, and one more isn't enough");
    await refused(/This has 1 round/, { do: "promote", id: "g_001", route: "sets" });
    assert.match(page(), /Do not follow them when you build[^#]*Maybe likes: Fog hides/);
    assert.doesNotMatch(proven(), /Fog/);
  });
});
