/* Random histories, checked against what a person would expect. The seeds are fixed, so a failure comes back every time. */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { advice, applyChanges, emptyState, evidence, indexLog } from "../skills/design-references/lib/rules.mjs";
import { saveChoices, saveFromChat, storedChoices } from "../skills/design-references/lib/state.mjs";
import { cleanChoices } from "../skills/design-references/lib/steps.mjs";

function dice(seed) {
  const roll = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  return { chance: part => roll() < part, pick: list => list[Math.floor(roll() * list.length)] };
}

/* A person who goes back and forth between the page and the chat. Whatever they did last about one thing has to win. */

const PICTURES = ["p1", "p2", "p3", "p4"];
const SETS = ["a", "b"];
const STEP = {
  step: "sets",
  sets: SETS.map((id, index) => ({
    id, name: id, about: "", reasons: [], pictures: PICTURES.slice(index * 2, index * 2 + 2).map(id => ({ id, shows: id, like: ["x"], dislike: ["y"] })),
  })),
};

function playSession(dir, { chance, pick }) {
  const meta = { n: 1, kind: "sets", file: "steps/1.json" };
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, "steps"), { recursive: true });
  writeFileSync(join(dir, meta.file), JSON.stringify(STEP));
  writeFileSync(join(dir, "session.json"), JSON.stringify({ steps: [meta] }));

  const story = [];
  const expected = { votes: new Map(), kept: new Set() };
  const vote = (id, v, words) => {
    const before = expected.votes.get(id);
    const said = before?.v === v ? before.words : [];
    if (v) expected.votes.set(id, { v, words: [...said, ...(words ? [words] : [])] });
    else expected.votes.delete(id);
  };
  let page = { rev: 0, moved: null, kept: [], v: {}, note: {}, chats: 0 };
  let count = 0;
  const send = () => {
    for (let rev; (rev = saveChoices(dir, 1, structuredClone(page))) > page.rev; ) page.rev = rev + 1;
  };

  const stored = () => cleanChoices(STEP, storedChoices(dir, meta));
  const hear = () => {
    const { moved, rev, chats, ...now } = stored();
    page = { moved, rev, chats, kept: now.kept, v: { ...now.v }, note: { ...now.note } };
    story.push("the page hears it");
  };
  const sayInChat = (about = PICTURES) => {
    const latest = stored();
    const [id, v, words] = [pick(about), pick([1, -1]), `chat ${++count}`];
    const kept = chance(0.4) ? SETS.filter(() => chance(0.5)) : latest.kept;
    const note = { ...latest.note, [id]: [latest.v[id] === v && latest.note[id], words].filter(Boolean).join("\n") };
    saveFromChat(dir, 1, { ...latest, v: { ...latest.v, [id]: v }, note, kept, moved: "continue" });
    vote(id, v, words);
    expected.kept = new Set(kept);
    story.push(`chat: ${id} ${v} "${words}", keeps ${kept}`);
    if (!chance(0.3)) return;
    hear();
  };
  const clickOnPage = () => {
    for (const id of PICTURES.filter(() => chance(0.35))) {
      const v = pick([1, -1, 0].filter(v => v !== (page.v[id] ?? 0)));
      const words = v && chance(0.5) ? `page ${++count}` : "";
      delete page.v[id];
      delete page.note[id];
      if (v) page.v[id] = v;
      if (words) page.note[id] = words;
      page.rev++;
      vote(id, v, words);
      story.push(`page: ${id} ${v} "${words}"`);
    }
    if (chance(0.5)) {
      const id = pick(SETS);
      const isKept = page.kept.includes(id);
      page.kept = isKept ? page.kept.filter(one => one !== id) : [...page.kept, id];
      expected.kept[isKept ? "delete" : "add"](id);
      page.rev++;
      story.push(`page: ${isKept ? "drops" : "keeps"} ${id}`);
    }
    if (chance(0.4)) {
      page.moved = null;
      send();
      if (chance(0.5)) return story.push("and stays there");
    }
    page.moved = "continue";
    page.rev++;
    send();
  };
  // They type a reason slowly, so the chat can answer when only half of it is there.
  const typeOnPage = () => {
    hear();
    const id = pick(PICTURES);
    const words = `page ${++count} and the rest`;
    const v = page.v[id] ?? pick([1, -1]);
    page.v[id] = v;
    page.moved = null;
    page.note[id] = words.slice(0, 7);
    page.rev++;
    send();
    vote(id, 0); // The field held what they had said before, so what they type there replaces it.
    vote(id, v, words);
    story.push(`page: types "${words}" about ${id}, ${v}`);
    if (chance(0.5)) sayInChat(PICTURES.filter(other => other !== id));
    page.note[id] = words;
    page.v[id] = v;
    page.rev++;
    send();
  };

  for (let turn = 0; turn < 8; turn++) {
    if (chance(0.5)) sayInChat();
    else if (chance(0.3)) typeOnPage();
    else clickOnPage();
    const { v, note, kept } = stored();
    const seen = PICTURES.filter(id => v[id]).map(id => [id, v[id], (note[id] ?? "").split("\n").filter(Boolean).sort()]);
    const wanted = PICTURES.filter(id => expected.votes.has(id)).map(id => [id, expected.votes.get(id).v, expected.votes.get(id).words.toSorted()]);
    assert.deepEqual([seen, [...kept].sort()], [wanted, [...expected.kept].sort()], story.join("\n"));
  }
}

test("whatever they did last wins, on the page or in the chat", () => {
  const base = mkdtempSync(join(tmpdir(), "taste-test-"));
  try {
    const luck = dice(7);
    for (let run = 0; run < 400; run++) playSession(join(base, "session-001"), luck);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

/* An agent that does everything stats says. That always has to be allowed, and it has to come to an end. */

const PROJECTS = { bakery: "marketing-site", pottery: "marketing-site", ledger: "product-ui", till: "product-ui", dune: "3d-game" };

function playYears({ chance, pick }) {
  const entries = [];
  let state = emptyState();
  const hates = chance(0.5) && "product-ui"; // Some people want none of it in one kind of work.
  const story = [];
  const add = more => {
    const id = `e_${String(entries.length + 1).padStart(4, "0")}`;
    entries.push({ date: "2026-03-01", who: "me", session: null, round: null, type: "note", about: "taste", ...more, id, key: id });
    story.push(JSON.stringify(entries.at(-1)));
    return id;
  };
  const apply = change => {
    const result = applyChanges(state, indexLog(entries), [change], "2026-03-01");
    if (!result.problems.length) {
      state = result.state;
      story.push(JSON.stringify(change));
    }
    return result.problems;
  };
  const say = () => {
    const [project, work] = pick(Object.entries(PROJECTS));
    const kind = pick(["standing", "finished", "reason", "reason"]);
    const extra = { standing: { reach: pick(["everywhere", "work", "project"]) }, finished: { build: `${project} ${pick([1, 2])}` } }[kind];
    return add({ project, work, kind, subject: project, result: "like", reason: { text: `words ${entries.length}`, how: "own-words" }, ...extra });
  };
  const live = () => state.rules.filter(rule => rule.status !== "retired");
  const reaches = ({ where }) => ({ reach, work, project }) =>
    reach === "everywhere" || (reach === "work" ? work === (where.work ?? PROJECTS[where.project]) : project === where.project);

  const learn = () => {
    const ids = [say(), ...(chance(0.6) ? [say()] : [])];
    if (live().length && chance(0.4)) return apply({ do: "cite", id: pick(live()).id, [pick(["for", "for", "against"])]: ids });
    const where = pick([{ work: "everywhere" }, { work: "marketing-site" }, { work: "product-ui" }, { project: entries.at(-1).project }]);
    return ["standing", "finished", "twice"].some(route => !apply({ do: "add", status: "rule", route, polarity: "like", text: `Rule ${entries.length}`, where, for: ids }).length);
  };
  const correct = () => {
    const open = entries.filter(({ id, type }) => type === "note" && !entries.some(({ corrects }) => corrects === id));
    if (!open.length) return;
    const old = pick(open);
    add({ ...old, corrects: old.id, ...(old.reach && { reach: pick(["everywhere", "work", "project"]) }) });
  };
  const seeSets = session => {
    const [project, work] = pick(Object.entries(PROJECTS));
    const { id } = live().length ? pick(live()) : { id: "g_000" };
    for (const [set, side] of ["fits", "fits", "breaks", "breaks"].entries()) {
      const result = work === hates ? (side === "fits" ? "pass" : "keep") : pick(["keep", "pass"]);
      add({ type: "set", set: `s${set}`, round: 1, session, project, work, result, fits: [], breaks: [], [side]: [id] });
    }
  };
  const followAdvice = () => {
    for (let step = 0; ; step++) {
      const log = indexLog(entries);
      const [rule, said] = live().map(rule => [rule, advice(rule, log, state.rules)]).find(([, said]) => Object.keys(said).some(key => key.startsWith("should_"))) ?? [];
      if (!rule) return;
      const why = `${rule.id} ${JSON.stringify(said)}\n${story.join("\n")}`;
      assert.ok(step < 9, `It never ends: ${why}`);
      if (/corrected/.test(said.should_retire)) assert.ok(!evidence(rule.for, log).some(entry => entry.kind === "standing" && reaches(rule)(entry)), `They said it themselves: ${why}`);
      // It holds in some kinds of work and not in others. That can still be refused, and then doubting it is the answer.
      const better = said.should_doubt?.match(/`narrow` it to (\{.*?\})/)?.[1];
      const again = said.should_doubt?.match(/again with "(except in .*?)" in its text, all of (.*?) in `for`/);
      if (better && !apply({ do: "narrow", id: rule.id, where: JSON.parse(better) }).length) continue;
      if (again && ["finished", "twice"].some(route => !apply({ do: "add", status: "rule", route, polarity: rule.polarity, text: `${rule.text}, ${again[1]}`.split(" ").slice(0, 25).join(" "), where: rule.where, for: again[2].match(/e_\d+/g), replaces: rule.id }).length)) continue;
      const change = said.should_narrow ? { do: "narrow", where: JSON.parse(said.should_narrow.match(/\{.*?\}/)[0]) }
        : said.should_retire ? { do: "retire", why: "x" }
          : said.should_doubt ? { do: "doubt", why: "x" }
            : { do: "settle", for: said.should_settle.match(/e_\d+/g) };
      assert.deepEqual(apply({ id: rule.id, ...change }), [], why);
    }
  };

  for (let turn = 0; turn < 14; turn++) {
    if (chance(0.45)) learn();
    else if (chance(0.5)) correct();
    else for (let round = 0; round < 3; round++) seeSets(turn * 3 + round);
    followAdvice();
  }
}

test("what stats advises is always allowed, comes to an end, and never drops what they said themselves", () => {
  const luck = dice(11);
  for (let run = 0; run < 400; run++) playYears(luck);
});
