# Starting again, and the long shot

After a page of pictures, everything in this conversation leads back to what you already found. So the next search is done by a fresh copy of yourself that knows what was wrong and nothing else.

| When | What |
| --- | --- |
| First round | One long shot. See the end of this file |
| They turned every set down, unless it was "Right idea, weak pictures" | Start again: new sets from a fresh copy, and one far set |
| They turned every set down twice in a row | First ask for one thing they love, from any field. If they bring something, go back to [explore.md](explore.md), step 6. If not, start again, with both rounds in the case |
| `enough` says STUCK | Start again for the needs still open. For one or two needs, show the new pictures as gaps instead |

When you start again, tell the person in one line that you are starting two extra agents, and that it uses more of their allowance.

## 1. Write the case

This is all the fresh copy will know, so it has to be complete. Under 250 words:

- **What they asked for**, in their own words, and what the first screen has to decide: the needs still open.
- **What they turned down**, each with its name and one line on what it looks like.
- **What they said**, word for word. If they said nothing, write that.
- **What all of it had in common:** three to five facts you can see in **every** set they turned down. Open the pictures again and look, or go by their one-line descriptions if you no longer have them. "All of them were made by professionals", "All of them are photographs taken in good light", "All of them show one thing at a time". Facts, not praise, and nothing that is true of only some.
- **What they liked**, if anything, and what `show` says about their taste.

Leave out what you would do next. The fresh copy is there because your next idea is close to your last one.

## 2. Give it to a fresh copy

Start it with no memory of this conversation. If your tool can pass the conversation along, turn that off. Fill in the parts in brackets and change nothing else.

```text
Someone is choosing design references for something they are going to build. They turned down everything they were shown. Find [FOUR] new sets of pictures.

[THE CASE]

Read steps 3 to 5 of [THIS FOLDER]/explore.md and search that way. Use `node [THIS FOLDER]/taste.mjs` only for `find`, `shot` and `wander`. Skip the long shot, start no other agents, and don't open other files in this project.

1. Before you search, write down at least fifteen real things, one line each, with what each would become on their first screen. Begin with what they said was wrong: who already does it without that? Then where people do this same job, in any field. Then where one of the facts in common is the other way round.
2. Cross out anything that would give the same first screen as something they turned down. Cross out anything that needs a sentence to explain what it has to do with this. They see the pictures first.
3. Search for the rest. Drop a thing without at least three good real pictures, and take the next one. A picture of the thing itself, not of a page about it. Leave a website that doesn't let programs in. Stop when you have [FOUR] good sets, and after 20 minutes return what you have.
4. Keep the [FOUR] that are most different from each other. If they are making a website or an app, at least half of them are live websites or apps, taken with `shot`. For an idea about an object, look for who already does it on a screen.

Return only this JSON. Each picture is the line that `find` or `shot` printed for it, unchanged:
{ "sets": [ { "name": "", "about": "what you see in the pictures, in one plain line", "pictures": [] } ],
  "ideas": [ "every idea, also the ones you dropped" ] }
```

When it comes back, `fetch` the pictures and look at each one. Take out what doesn't open, is too small, or shows something they already passed. Don't take out a set because you wouldn't have chosen it. Then write the reasons and the step as in [explore.md](explore.md), step 5. `from` is `search`.

## 3. One far set

At the same time, start a second fresh copy with this brief. It gets the scene and the facts, and doesn't know what is being made. The scene is the one you wrote for the long shot. Add what they said was wrong, and check it against the test below.

```text
Something is going to be made. This page is all there is to know about it.

[THE SCENE]

Everything tried so far was turned down, and all of it had these in common:
[THE FACTS, one per line]

Work from this page alone. Do not search the web, and do not open any files.

1. For each fact, name real things in the world that do the same job and where the opposite is true. Go to where people solve this without thinking about design: at work, at home, in the street, in other countries.
2. Turn the best of them into ideas for what this could look and feel like. Each breaks at least one fact, and rests on something real that has been photographed or is online.
3. Drop any that break the page. Return the five that are furthest from each other.

Return only this JSON:
[ { "name": "the real thing", "idea": "what the first screen would be, in one sentence", "breaks": "which fact" } ]
```

Take the first idea on its list that has at least three good real pictures, passes the two rules in step 2 of the brief above, and isn't already in the other sets. If it's an idea about an object, first ask who already does this on a screen. A river authority's live page of water levels shows more than a photograph of a painted pole. `from` is `away`, and there is exactly one. Never mention that it is meant to be unusual.

## If you can't start a fresh copy

Write the case, then work from the case alone and do the first brief yourself, all four steps, in writing. Leave the far set out and put the reason in `no_away`.

## The scene

What is being made, without saying what it is. Under 120 words, in three parts:

- **What it has to do**, as a scene: who, where, and what they need from it.
- **How it should feel**, in the person's own words.
- **Hard limits** that can't change: the device, the time they have, what must be on it.

Leave out the product category, search terms, pictures, references and the names of any sets. Any of them pulls a fresh copy straight back. If people will touch or buy the thing itself, name it. Test: could a stranger guess from the scene what your pictures so far looked like? If so, rewrite it.

"A tide app" becomes: "Something you glance at by the door, towel over your shoulder, to decide whether to go into cold water now or in two hours."

## The long shot

One set in every first round, so there is always something they wouldn't have searched for.

1. Write the scene and run `draw 1`. Use the pair as it comes, even when it looks useless, because your choice would come from this conversation. If something in the pair has a picture, add its path.
2. Start one fresh copy, with no memory of this conversation, and give it only this:

```text
Something is going to be made. This page is all there is to know about it.

[THE SCENE]

Work from this page alone. Do not search the web, and do not open any files except a picture named below.

1. Say what this is really for, three ways: as the person using it, as someone watching them, and as someone who only finds it years later.
2. Two things picked at random: [THING ONE] and [THING TWO]. For each, say how it works: what it waits for, what it hides, what it makes people do. Ignore how it looks.
3. Give twelve wild ideas for what this could look and feel like. At least half must borrow how one of those two things works. Each must rest on something real that has been photographed or drawn: a place, an object, a maker, a tradition, a period.
4. For each idea, say how many people out of 100 would have suggested it.
5. Drop any that break the page. Return the five with the lowest numbers.

Return only this JSON:
[ { "name": "the real thing", "idea": "what the first screen would be, in one sentence", "odds": 3 } ]
```

3. Take the idea with the lowest odds that has three good real pictures. Never draw or generate one. `from` is `longshot`.
4. Write its `about` like the other sets', as what you see in the pictures. An "If…" among plain descriptions gives it away.

**When `show` says what they look for, or may look for, make it something new to them.** Among the ideas with low odds, take one from a field they were never shown that still has the thing they look for. "Shown before" in `show` lists what they have seen. If that line isn't there, you can't know, so leave `new` out. Then say so on the set: `"new": { "about": "amount", "why": "From a field you haven't seen here, and just as little on each page" }`. The page puts "New to you" beside the name with your line under it. `about` has to be one of those things, and `why` is at most 100 characters, in words they'd use. This one set may give itself away. What it can't do is say you recommend it. `show` counts how many of these they kept. If they passed the last three, go further from what they know, or nearer, but don't stop.

If you can't start a fresh copy, leave the set out and put the reason in `no_longshot`. Don't ask the person to paste anything for it.
