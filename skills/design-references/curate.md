# Curate

A folder of old choices is not taste. Curate decides what the choices mean, so the next agent gets a short page that is still true. Run it when an Explore session ends, and after a `standing` note, a `finished` one about `taste`, or a correction.

You judge meaning. The script counts and refuses what breaks the rules. If it refuses, the evidence isn't there yet. Don't look for a wording that gets through.

## The procedure

1. **Collect.** Read back through this conversation for reactions nobody saved. Add them with `note`, in their exact words.
2. **Save.** Run `save`. If the project is private or `save` was refused, stop here, and say in one line that their choices stay in this project, with anything else `save` said about it. If it says this was the first save, see "The first time" in [SKILL.md](SKILL.md).
3. **Count.** Run `stats`. Keep its `read_version`. Under each rule and guess it prints the totals and the 3 strongest entries on each side. When there is a lot, it keeps those entries only where something has to be decided. `show <id>` prints them all.
4. **Label their own words.** For each one in `to_label`, say what it is about, with the words from [reasons.md](reasons.md): `{ "do": "label", "entry": "e_0042", "about": ["amount"] }`. One, or two if they clearly named two things. `[]` if none fits, as with "nice" or "the second one". Go by what they said, not by the picture. `stats` doesn't show what you had guessed, so your label can't lean towards it.
5. **Judge** every entry in `new`, oldest first, as below. Then look at `guesses` and `rules`.
6. **Apply.** Always finish with `apply`. An `apply` with changes also marks everything in `new` as seen, except a statement no rule rests on yet. If nothing changes, send `seen`, or the same entries come back next time. If it says the version is old, run `stats` again and judge again, because another agent changed something.
7. **Tell** the person in one or two lines.

## Judge one entry

Stop at the first line that fits.

1. **It has no strength.** Leave it. That is a line they only agreed with, an entry with only your `reading`, anything marked `execution`, a corrected entry, or someone else's words.
2. **It speaks for or against a rule or guess you have.** For it: `cite` it. If it is a standing statement that reaches further ("never, anywhere"), `widen` the rule to there in the same file, before any `promote`. Against it: go to "When things disagree" before you cite it. If a statement says a second thing as well, that part goes on to the next line. If the kind of work explains it and it isn't a standing statement, it isn't against the rule. Don't cite it, and go on to the next line.
3. **It is a standing statement.** Add a rule now, by the `standing` route.
4. **It is a fact about this project.** Leave it. Test: would it help an agent on a different project for a different client?
5. **It is a reason or a reaction to a build, and it might travel.** Add a guess, if there is room. At most 8 are open.
6. **It is a bare keep, like or dislike.** On its own it says too little. Add a guess only when two or more share one thing you can name.

**In the current project the newest reaction leads, whatever its strength.** If it changes what is being built, change the matching line or reference in `DIRECTION.md` now and mark it "your words". Do the same for a new rule that contradicts a line there or covers only this project, because `TASTE.md` leaves out rules for one project. If there is no `DIRECTION.md`, tell them that only `show` lists a rule for this project.

Then:

- A guess with `ready: true`: `promote` it by the `sets` route. If `by_work` shows it held in more places than it covers, `widen` it first, in the same file: to that kind of work, or to `everywhere` for two or more. If the script refuses that reach, promote it where it is.
- A guess or two entries that now pass another route: `promote`, or `add` a rule.
- A rule with `should_doubt`: if it names an entry, go to "When things disagree". If it says where the rule still holds, do what it says, and `doubt` the rule only if the script refuses that. Otherwise `doubt` it.
- Something that holds in one kind of work and fails in the others, as `by_work` shows: give it that kind as its `where`, instead of doubting or retiring it. Use `narrow`, or `widen` if it is still tied to one project. If they said themselves how far it reaches, don't change it. `stats` says `ask` when it is time to ask them.
- A rule with `should_narrow`: `narrow` it to the place it names, or `retire` it if another rule already says so there. If it names a rule that was replaced, and that one still holds elsewhere, `add` it again in the same file.
- Anything else with `should_retire`: `retire` it.
- A rule with `should_settle`: `settle` it, with the entries it names.
- A rule with `waiting`: leave it in doubt, unless a newer standing statement answers it. If that is for the rule, `settle` it with that entry. If it is against, see 3 under "When things disagree".
- A rule with `ask`: ask the person that question in the chat, and save the answer as a `standing` note. Then:
  - Still true: `cite` the answer for the rule.
  - Only true in one place ("only on my shop sites"): `cite` it for the rule, and `narrow` the rule to there.
  - Not in another kind of work ("just not for logos"): save it with that `work` and `reach` `work`, then see 3 under "When things disagree".
  - Not for something smaller, or not true any more: see 3 there too.
- No room for a better guess: `retire` the open one with the weakest evidence.

## Strength

| | Evidence |
| --- | --- |
| 1 | A statement meant to last |
| 2 | A reaction to a finished build |
| 3 | A reason in their own words |
| 4 | A reason they picked from the list, or a line they took off a reading |
| 5 | A keep, like or dislike with no reason |

Agreeing with your reading has no strength, because people tend to say yes. A set they never saw isn't evidence of anything. Many weak entries don't add up to a strong one.

## Routes: how a guess becomes a rule

| Route | What it takes |
| --- | --- |
| `standing` | One standing statement |
| `finished` | Two reactions that agree, about two different builds |
| `twice` | The same reason, in their words or picked, in two projects, with nothing as strong against it |
| `sets` | `ready` in `stats`. A pattern found in old choices proves nothing until it predicts new ones |

**Where it applies.** Everything starts in its own project. It covers a kind of work with evidence from two projects of that kind, and `everywhere` with evidence from two kinds of work in two projects. A standing statement reaches as far as the person said. Two projects about one subject, such as two about the sea, don't prove `everywhere`, even when the script allows it. Leave the guess where it is, or put the subject in its text.

## Write the text

- One thing, at most 25 words, as an instruction someone can follow without having been here. Write an `avoid` as what not to do: "No bright green in the water", not "Bright green in the water".
- Keep their nouns. The rule never says more than the evidence does. "No carousels" doesn't become "no motion".
- You must be able to ask it of a set and get yes or no. "One photo fills the first screen" works. "Strong photography" doesn't.

## The apply file

```json
{ "read_version": 14, "changes": [
  { "do": "add", "status": "guess", "polarity": "like", "text": "One photo fills the first screen, with nothing beside it.",
    "where": { "project": "bakery-91c2" }, "for": ["e_0042"] },
  { "do": "cite", "id": "g_003", "for": ["e_0060"], "against": ["e_0061"] },
  { "do": "retire", "id": "g_005", "why": "Two rounds in doubt and no answer" } ] }
```

**Rules from their words go last, each in an `apply` of its own,** because `undo` takes back a whole `apply`. Their statement stays in `new` until a rule cites it, but a `seen` clears it, so don't send `seen` before. Run `stats` for the new version, and send:

```json
{ "read_version": 15, "changes": [
  { "do": "add", "status": "rule", "route": "standing", "polarity": "avoid", "text": "Nothing plays by itself: no video, sound or slides.",
    "where": { "work": "everywhere" }, "for": ["e_0051"] } ] }
```

| `do` | Needs | Use it when |
| --- | --- | --- |
| `add` | `status`, `polarity`, `text`, `where`, `for`. A rule also needs `route`, and `replaces` if it takes over from one | There is something new |
| `cite` | `id`, and `for`, `against` or both | An entry speaks to something you have |
| `promote` | `id`, `route` | A guess passes a route |
| `widen`, `narrow` | `id`, `where` | It holds in more places, or in fewer |
| `doubt` | `id`, `why` | Newer evidence at least as strong disagrees |
| `settle` | `id`, `for` | A rule in doubt held after all |
| `retire` | `id`, `why` | It is wrong, or it didn't matter enough |
| `label` | `entry`, `about` | An entry has their own words, and `stats` lists it under `to_label` |
| `seen` | `why` | You read everything and nothing changes |

- `polarity` is `like` or `avoid`.
- `where` is `{ "project": "bakery-91c2" }`, `{ "work": "marketing-site" }` or `{ "work": "everywhere" }`. The project id is the `project` on the entry.
- Changes run in order, so `cite` before the `widen` or `promote` that depends on it. Never cite an entry you haven't read.

## When things disagree

A guess is simple. If a standing statement goes against it, that is the rule: `add` it with `replaces`. Otherwise `cite` the entry against it, and `retire` it unless something stronger still supports it, or something as strong and newer. If the kind of work explains the entry, `narrow` the guess and don't cite it. The rest is about rules.

1. **Can the kind of work or the subject explain it?** If it is a standing statement, go to 3. They like crowded tables in a ledger and empty pages in a portfolio. If that explains every entry, keep both, each in its place. `add` the new one, and `narrow` the old one unless they said themselves how far it reaches.
2. **Is the new evidence weaker?** `cite` it as `against`. The rule stays.
3. **Is it a standing statement?** They changed their mind, or made an exception. If it reaches as far as the old rule or further, `add` it with `replaces`, which retires the old one. Newer evidence that passes a route by itself can do that too. If they only take the old one back and want nothing instead, `cite` it against that rule and `retire` it. If it reaches less far, `cite` it against the old rule, `add` it without `replaces`, and leave the old rule as it is. The narrower one wins in its own place. If it is an exception for something smaller than a kind of work ("fine on shops"), `add` the old rule again with the exception in its text, with `replaces`, and with the old entries and this one in `for`.
4. **Is it newer and at least as strong, but no route yet?** `cite` it, then `doubt` the rule. The next first round shows one set that follows it and one that breaks it. If they keep only one, that answers it: `settle` or `retire`. After two such rounds with no answer, `retire`.

Sets alone never put a standing rule in doubt. People keep things for other reasons than the one you are testing. `stats` gives you a question to ask instead.

## Cases that are easy to get wrong

**A choice that turned out wrong.** They picked it as a picture, then disliked it once built. `cite` it against the guess, and `retire` the guess if that was all it stood on. Don't write the opposite rule: they turned down that build, not the subject.

**Your own mistake.** You misread them and built the wrong thing. Save their real words. If the misreading was saved too, point `corrects` at its id, which you can look up in `~/.taste/log.jsonl`. What they said about the wrong build is `finished` and `execution`, so it can't become a rule.

**Picked, then taken off.** If they picked a reason and later took off the line you made from it, make no guess from either.

**Not worth a place.** A rule nobody would notice being broken isn't worth one of the 25 places.

**Old.** Age alone never removes a rule. Newer evidence or failed tests do.

**A veto.** If they undid a rule, it can't return on the same entries. It needs at least one new one. What they called wrong is under `taken_back` in `stats`. Don't bring any of it back, in any wording, unless they say it themselves in a standing statement.

## Imported notes

Read the files they point to: decision files, a `DESIGN.md`, a folder of screenshots. Send them to `note` as an array, one entry for each statement. Skip sizes and one-off fixes. Then go on from step 2 of the procedure.

- Run it inside the project the notes came from. Entries are filed under the project you are in, and agreeing in two projects counts as proof. If they pasted the notes, ask which project they are from.
- Keep the original `date`, and `who` said it if that isn't the person. If a line has no date, use the file's. If you have neither, it is a `reading`, because an undated quote would look new.
- Their own words, in quotes or clearly written by them, go in `words`.
- Everything else goes in `reading` with no `words`. "User prefers muted colors" was written by an agent. It is stored, and it never counts. If you can't tell who wrote a line and it matters, ask them about that one.

```json
[ { "words": "the old paper form was better, you could see everything at once", "kind": "reason", "result": "like",
    "work": "marketing-site", "subject": "payroll site", "about": "taste", "date": "2026-03-18" },
  { "reading": "Prefers muted colors, according to an old DESIGN.md", "kind": "reason", "result": "like",
    "work": "marketing-site", "subject": "payroll site", "about": "taste", "date": "2026-02-02" } ]
```

## Worked examples

| What happened | Right result |
| --- | --- |
| "Never autoplay anything" | A rule everywhere, by `standing`. Tell them, with the quote |
| Bakery site: picked "One photo fills the screen before any text". Pottery shop, later: "I like that each bowl gets the whole page" | One reason, two projects of one kind. See the file below |
| Spring: "Always serif headlines". Autumn: "I'm done with serifs" | A changed mind. Add the new rule with `replaces` |
| Liked dense tables for a ledger, liked near-empty pages for a photographer | No conflict. Two guesses, each with its own `where` |
| Kept a newspaper set. The build: "it feels like homework" | Cite against the guess about newspaper columns, and retire it. No rule that says "avoid newspapers" |
| Asked for "the receipt one". You built the ticket. "This is ugly" | Correct the misreading. "Ugly" stays with the ticket build |
| "Make the tide number 120 pixels" | Stays in the project |
| Kept two dim sets out of four | At most a guess |

The bakery and the pottery shop, when `g_003` was a guess from the bakery:

```json
{ "read_version": 22, "changes": [
  { "do": "cite", "id": "g_003", "for": ["e_0060"] },
  { "do": "widen", "id": "g_003", "where": { "work": "marketing-site" } },
  { "do": "promote", "id": "g_003", "route": "twice" } ] }
```

## Tell the person

One or two lines, at the end of what you were already saying. If nothing they would notice changed, say nothing.

- A rule from their words always shows the quote and where it applies, because a wrong quote is the one mistake the script can't catch: New rule for all your work, from "never autoplay anything": nothing plays by itself. Say undo to reverse.
- A rule from choices says where it held: "New rule: one photo fills the first screen. It held for the bakery and the pottery shop."
- Guesses only: "Two guesses to test next time. Nothing I'd build on yet."
- After a first session, don't claim to know their taste. The reasons they picked are in this project's `DIRECTION.md`, and that is all it has so far.
