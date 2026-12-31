# Explore

From a feeling to references that are enough for a first prototype, with the reasons behind them. One session is one brief. It takes as many rounds as it takes.

Read [reasons.md](reasons.md) before you write any reason, and [away.md](away.md) before step 3.

Three rules hold all the way through:

- **Never rank for the person.** Don't say which set you'd pick, in the chat or on the page. Your favorites are a poor guess at what they'll keep, and naming one bends their choice.
- **Never explain their choice for them.** Why they like something is learned from what they choose, not worked out from the picture. A guess of yours is never saved as their reason.
- **Never fill in for them.** A set they passed is not a dislike, a set they never saw says nothing, and a skipped reason stays empty.

## 1. Read before you search

1. Read the project, any `DIRECTION.md` or design system, and `~/.taste/TASTE.md`. A design system in use sets the limits.
2. Run `show`. It starts with **what they look for**: which kinds of reason they give more often than luck, how good your guesses were, and what they were shown before. Search with that in mind, and don't bring back a set they were shown unless they ask. Then note the ids of the rules that cover this work, and of every open guess. Step 5 needs them. If there are none, `fits` and `breaks` stay empty.
3. Say the brief back in one sentence, in their words. Ask one question at most: is there anything they already love for this? "No" is a fine answer. Skip it if they already named something.

**If they have no idea at all** ("just find me the best references"), that is a brief too. Don't press them for a feeling. Take what the thing is for from the project or their one line, and let the sets be far apart: what they keep is the brief. With a history, two or three sets start from what they look for, and the rest don't.

## 2. Write what has to be decided

List four to eight things the first prototype has to decide. Do it before any search, because a list written afterwards only describes what you happened to find. You can't take one off later. Each one must pass the first four, and the list must pass the last:

- **A picture could settle it.** Color can be settled that way. Window size can't.
- **Two answers would give two visibly different first screens.** If not, merge it into another.
- **It names a question, not an answer.** "Where the light comes from", not "One warm lamp".
- **The design system hasn't settled it already.**
- **At least two of them only make sense for this product.** Layout, type and color fit any brief, so ask even those about this one.

Always ask whether "how it's drawn" (flat, photographed, engraved, 3D) belongs. It is the one most often forgotten, and the first one people notice.

```json
{ "words": "something to check the tide before I swim. blunt, like someone who knows the water",
  "title": "A blunt tide app that knows the water",
  "work": "product-ui", "subject": "tide app",
  "needs": [
    { "id": "first", "name": "What comes first", "ask": "The time, the height or the water itself" },
    { "id": "type", "name": "Numbers", "ask": "What kind of figures, because most of the screen is figures" },
    { "id": "color", "name": "Color", "ask": "Whether the water is colored, or only the part that changes" },
    { "id": "drawing", "name": "How it's drawn", "ask": "Flat, photographed, engraved or 3D" },
    { "id": "change", "name": "Rising or falling", "ask": "How you can tell which way the water goes" } ],
  "loves": "my grandfather's brass barometer", "private": false }
```

Run `start` with it, without `loves` if they named nothing. If a session is already open, `start` says how to carry on. Use `--new` only for a different brief.

## 3. Search widely

Tell them in the chat that you are searching and that a page will open. Then start the long shot, as described in [away.md](away.md), so it works while you search.

**For everything but websites, where to look is up to you.** A list of places would bring everyone the same pictures. How to look isn't up to you:

- **Search for names, not adjectives.** "Cozy recipe app design" brings back templates and lists of trends. First turn the feeling into real things: who made something that feels like this, and which object, trade, place or year? Then search for those by name.
- **Go where somebody already chose.** A museum, an archive, a scanned book, a maker's own site or a prize list has been through a sharp eye once. "50 best" articles, template shops and stock photos haven't.
- **Follow a good one.** When a picture is right, look at its neighbors: the same maker, series, issue or drawer. One step from a good picture beats ten new searches. `find <address>` lists the pictures on any page, with their addresses.
- **Would they stop for it?** Keep a picture only if you could say in one line what someone would take from it. "Fits the theme" isn't that line.

### Websites

**When they are making a website or an app, about half of the sets are live websites and apps.** A painting can settle a color. Only a page shows how a page holds together.

1. **Start with the job.** Write down what people do on the screen they are making: choose a time, compare prices, copy one command. Then find websites where people do exactly that, in this field and in others. A list of volunteer shifts does what a cinema's "What's on" page and a radio schedule do. Search for the kind of place, such as "independent cinema programme". "Beautiful calendar design" brings templates and "50 best" lists. At least one set comes from here, and it's the one most often missing.
2. **Then look for the feeling.** These collect websites. `find <address>` prints the websites on a page, and the collection's own lists by style and kind. Skip the front page, because everybody sees that one. Take the list that fits their words, or an old page: `wander` prints three at random. When they want something plain, or say it all looks like someone trying, skip this step. Collections hold only websites that try.

   | For | Start at |
   | --- | --- |
   | Any website | httpster.net, minimal.gallery, onepagelove.com, hoverstat.es/archive |
   | A page for a product | saaslandingpage.com, onepagelove.com |
   | One part of a page | navbar.gallery, footer.design |
   | Letters | typewolf.com |
   | Something small that one person made | lobste.rs/t/show, news.ycombinator.com/show |

3. **Follow a good one.** Find out who made it. Look at their other work, and at what they link to.
4. **Use what you know, for up to half.** A website you already knew can be the best one for the job. But the same ones come to every agent's mind, and the person may have seen them. Look for the other half today.
5. **It has to fit, and the picture has to show it.** Keep a website only if you can point at one thing in your picture and say what it would become on their screen. If the good part is further down, take the picture there. Being unusual isn't a reason, and neither is a beautiful page about something else.
6. **For an app, get screens people really use.** `find "class booking"` brings pictures from the App Store. Many of those are adverts, so keep the ones where the screen itself fills the picture, large enough to read.
7. **Take the live page yourself.** `shot <address>` takes up to 8 at once and prints a list `fetch` can use. `--screens 3` goes further down, and `--phone` shows it on a phone. If letters or pictures are missing, take that one again by itself with `--wait 25`. Never use the small picture from the gallery.

If a website doesn't answer or doesn't let programs in, take the next one. If a collection shows empty tiles, go by the addresses from `find` and look at the websites themselves.

### Collecting

**When it runs dry**, two searches in a row with nothing you'd keep, change one thing: the language you search in, the decade or the field. If that brings nothing either, run `find "tide table" "harbor chart"` with the names of up to six things. It asks open collections that need no account. They match words and not looks, so expect to drop half. Never fill a set with weak pictures, and never keep them waiting for a better one: three strong sets now beat six later.

1. Collect at least twice as many pictures as you plan to show. Many won't survive a proper look.
2. Use picture addresses you saw on a page, never ones you remember. `url` is the picture itself and `source` is the page it was on.
3. Run `fetch`, with at most 24 at a time if your commands have a time limit. If it says too much came from one place, search somewhere different before you sort. Ignore this when you search for a reading or a gap.
4. Then check what it can't: are most of them the same **kind** of thing, even from different sites? If so, search again.
5. If a site refuses, drop that picture. Never work around it. If only the file type is refused, take a screenshot and pass it as `file`. If a site needs an account, ask to use their own browser session, or skip it. Use paid libraries only if they are already connected.

```json
{ "pictures": [
  { "id": "chart-estuary", "url": "https://example.org/charts/estuary-1884.jpg", "title": "Estuary survey, 1884",
    "source": "https://example.org/charts/estuary", "credit": "Example Map Library" },
  { "id": "brass-dial", "file": "/tmp/taste/brass-dial.png", "title": "Barometer dial", "credit": "The person's own photo" } ] }
```

## 4. Look at every picture

Open every file `fetch` printed before you write anything about it. Titles and search results are wrong often enough to ruin a set. While it is in front of you, write down what it really shows and three things in it you could point at. The reasons start from these.

Drop it if it isn't what you wanted it for, if text or a watermark covers it, or if it is too small to judge. If it is striking but fits nowhere, put its id on the `shelf`. Later sessions can draw from it.

## 5. Sort into sets

**How many sets there are comes from the search, not from a plan.**

1. **Would these lead to different first prototypes?** For each pair, finish "the first screen would be…" for both. If one sentence fits both, they are one set, however different the pictures look.
2. Name each set after a real thing: a product, maker, place, period or tradition. If nobody could look the name up, it is a mood and not a set.
3. Give it about three pictures and one line on why it is there. `settles` lists only the needs its pictures really show.
4. One or two sets means the search was too narrow. Search again before you settle for fewer. Above eight, merge the closest or keep some for later.
5. **Hold back two good pictures from each set, if you have them.** The reading needs new ones, and these give it a start, so no leftovers.
6. If they named something they love, it is a set too, with `"from": "user"`.
7. Exactly one set in the first round is the `longshot`. Never say which, unless it is marked `new` (see [away.md](away.md)).

**In the first round, mark in secret.** Later rounds aren't scored. For every guess and rule from step 1, including guesses from other projects, ask of each set:

| | The set shows it | The set shows the opposite | Neither |
| --- | --- | --- | --- |
| A "like" | id in `fits` | id in `breaks` | no mark |
| An "avoid" | id in `breaks` | id in `fits` | no mark |

- Mark before you open the page and never change it afterwards. The marks are predictions, and a prediction made later is worth nothing. Never tell the person, because then they'd choose with the guess in mind.
- If every set fits the same guess, or none does, this round can't test it. Show some of each when the search allows it. For a rule in doubt, show one set that follows it and one that breaks it.

**Then write the reasons and your secret guess of theirs**, with each picture open, by [reasons.md](reasons.md). Leave the held-back pictures until the page is open, and write theirs while the person chooses. If `open` blocks you, write them only for the sets they keep.

The file is `{ "step": "sets", "shelf": [], "sets": [] }`. If you have to break one of its rules, put the reason beside `step`, as a sentence: `few` for fewer than three sets in the first round, `no_longshot` or `no_away` when you can't start a fresh copy. One set, with two of its three pictures:

```json
{ "id": "harbor-charts", "name": "Admiralty harbor charts", "about": "Depth written straight onto the water, in hundreds of small numbers",
  "from": "search", "settles": ["type", "color", "drawing"], "fits": ["g_003"], "breaks": [],
  "reasons": { "layout": "Numbers sit on the water with no boxes around them", "feeling": "It feels official, because someone measured every spot",
    "amount": "The land is one flat shape with nothing on it" },
  "guess": "amount",
  "pictures": [
    { "id": "chart-estuary", "shows": "A river mouth with depths printed across the channel",
      "reasons": { "amount": "Hundreds of numbers, all the same size", "letters": "Slanted numbers, as if written by hand", "material": "Brown ink on paper that has gone yellow" },
      "guess": "amount" },
    { "id": "chart-lighthouse", "shows": "A headland with a colored arc for each lighthouse beam",
      "reasons": { "color": "One magenta arc is the only strong color", "idea": "The arc shows how far the light reaches", "letters": "Place names run in four directions" },
      "guess": "color" } ] }
```

Before you open it, check your own work:

- [ ] I had each picture open while I wrote its reasons.
- [ ] No two sets would give the same first screen, and no reason would fit another picture here.
- [ ] Every need is in the `settles` of some set, or I searched for it and found nothing good.
- [ ] In the first round, I asked about every guess and rule for every set.

Tell them in the chat how many pictures you looked at, how many directions there are, and that one click is enough. Nothing else, except how to send their choices if there is no server. Then run `open`.

**While they wait, use `say`.** The page lists your lines, ticks off the older ones and counts the time on the newest. One line that never changes looks stuck, however hard you are working. So say what you are doing now, in under ten words, with a fact in it: `say "Looking at 26 new pictures of tide tables"`. Send one as soon as you have their answer, one each time the work changes, and one before a fresh agent or a long search starts. Never promise a time.

## 6. What came back

| Step | They | You |
| --- | --- | --- |
| Any | Changed an earlier step | Drop what you prepared and redo it from the new choices |
| Any | Say in the chat to just build it, or that you choose | Send the owners their choices already allow, as in step 8, then `open finish`. No prototypes |
| Sets | Kept one or more | Write the reading |
| Sets | Kept none, but liked some pictures | New sets around those pictures. Name what they share first |
| Sets | Brought something of their own | See below |
| Sets | "Right idea, weak pictures" | The same sets, with all new pictures |
| Sets | "Find more" | More sets beside the ones they kept, where their answer points, with no picture they saw. The reading comes after that, from all of it |
| Sets | "Find new ones", for any other reason | [away.md](away.md). If they didn't say what is wrong, work it out, as below |
| Reading | "Yes, this is it" | Owners, step 8. Lines they took off are things to avoid. What they added counts as their words |
| Reading | Said yes but disliked the pictures that test a line | The line was wrong, whatever they said. It settles nothing |
| Reading | "Not quite" | If one line is off, a new reading with new pictures. If the direction is off, new sets |
| Gaps | Liked a picture | It can own that need |
| Gaps | Said it in their own words | That settles the need. It has no owner, unless a picture they liked shows the same |
| Gaps | "Find new pictures" | Run `enough`. It names the need again, with what to leave out |
| Gaps | "Let my agent choose", on each question | The needs in `left` are yours to decide and have no owner anymore. Don't ask again |
| Prototypes | Anything | [prototypes.md](prototypes.md), step 5 |
| Finish | `build` | Step 10 |
| Finish | `more` | Their answer says what to look for next, as a gap. If no need fits it, give the gap a new `need` id |

**When they want new pictures, find out what to leave out.** What they picked or typed comes first. If they gave no reason, they are asking you to work it out:

1. Open every picture they were just shown for this, and list what most of them share: how much is there, how it is drawn, how close you are, the light, the mood.
2. Cross out what is also in the pictures they liked. What is left is probably what is wrong.
3. Search for pictures without it, and say it in `avoided`, in one plain line of at most 100 characters: "Dark rooms with one lamp". The page shows it above the new pictures, so they can correct you.

It is your guess. Never save it as something they said, and never show a picture they already passed.

**When they bring something, go straight to the reading**, even after "Find new ones". Build it on what they brought and anything they kept. If they said it in the chat and you didn't send those words to `choices`, save them with `note` first. If it is a web page, open it and fetch its pictures, or take two or three screenshots of what stands out. If it is only words, search for the thing they named. A line's `from` can be a picture's id.

## 7. The reading: "Is this what you mean?"

Write what you think they want, in two to five lines of at most 14 words. Each line has the set or picture it came from, and the need it settles if it settles one.

- **Could they say "not this" to it?** "Easy to read at a glance" gets a yes from anyone, so it tells you nothing. "The height is the biggest thing on screen" can be wrong.
- **One line says one thing, and says what is there.** If they take it off, it goes under Avoid as you wrote it, and "Avoid: no boxes" asks for boxes. If they disliked something for a reason, one line says what you'd do instead.
- Say only what their choices and words show. If they liked a picture for its light, don't add its layout.

Then add four to eight **new** pictures, none they already judged, starting with the ones you held back. You'll usually need one short search for the rest. `tests` is the line a picture tests. Every line needs at least one, because anyone can agree with a sentence and the pictures show whether it was true. If a picture tests no line, leave it out.

**If two kept sets answer the same need differently**, such as crowded and empty, don't blend them. Write two readings that differ only there, each with a `name`, two to four lines and two to four pictures. What both sets agree on goes in both. No line id and no picture appears twice. They pick one.

The file is `{ "step": "reading", "readings": [] }`. One reading, with one of its lines and one of its pictures:

```json
{ "id": "a", "lines": [
    { "id": "l1", "text": "Small numbers sit straight on the water", "from": "harbor-charts", "picture": "chart-estuary", "settles": "type" } ],
  "pictures": [
    { "id": "chart-shoal", "tests": "l1", "shows": "A sandbank as a ring of dots, with depths inside and out",
      "reasons": { "amount": "The sandbank is only dots, with no outline", "layout": "Numbers crowd together where it's shallow", "use": "You count on the numbers to tell sand from water" },
      "guess": "amount" } ] }
```

## 8. Give each need one owner

An owner is the one picture that settles a need. It must be one they liked, or one from a set they kept or a reading they said yes to, and not one they disliked.

- `take` says what to build from it. How to write one is below.
- If they gave a reason, the picture owns only that. Picked for its light, it doesn't own the layout, even when they kept its whole set. The other pictures in that set can.
- A picture that tests a line they took off can't own that line's need. If they chose between two readings, the set behind the other one can only own what both agree on.
- A better picture replaces the owner. It never joins it, because averaged references turn bland.
- If nothing they chose settles a need, leave it out of the file. If it had an owner that no longer fits, send `null` for it: `"color": null`. A gap costs one click. A wrong owner costs the prototype.

```json
{ "owners": {
  "type": { "picture": "chart-estuary", "take": "Numbers sit straight on the water, with no box around them. They are small and slanted, a third as tall as the main one, and the main one changes with the tide" },
  "color": { "picture": "chart-lighthouse", "take": "One color means now: magenta (#c2307a), on the single thing that matters at this moment. Everything else is black ink on buff paper (#ead9b0)" } } }
```

### Write the `take`

It tells someone who can't see the picture what to build. It doesn't describe the picture. Open the picture while you write, and keep it under 60 words.

1. **Open with the idea, as a rule for the thing being made.** One sentence, one idea.
2. Say what makes it work, well enough to feel real: what it is made of, how the light falls, how much is empty. Give two or three numbers or color codes, only where the idea needs them.
3. Say what it does when something changes, if anything does.
4. Leave out the picture's subject. Leave out its layout too, unless layout is the need it owns. Don't strip it to a bare shape: keep the light and the material.
5. **Look again at every "only", "all", "everyone" and "nothing else".** These are what agents get wrong most. If one thing in the picture breaks it, cut the word.

| Describes the picture | Says what to build |
| --- | --- |
| A snowy field at dusk, nine tenths dusty blue. One amber window low on the right, a fiftieth of the picture | Only one thing on each screen is warm: the next step. It glows like a lamp in a window, soft at the edges. The rest is dusty blue (#6f86a0) and close in tone, so nothing competes. When the step is done, the glow moves on |

## 9. Ask whether it is enough

Send the owners to `enough`, or run it with no file if none changed. **You never decide this yourself**, even when it looks obvious. You have been searching for a while, so everything looks settled to you.

- **MISSING.** Search for the needs it names and nothing else. Show three to six pictures for each in a step `{ "step": "gaps", "gaps": [] }`, where each gap has `need`, `name`, `ask`, `shares` and `pictures`, with reasons as in a set. `ask` is the question in one plain line for the person, at most 100 characters: "Can you read how long is left, or do you only see it in the light?" Without it, the page shows the need as you wrote it for the agent. `shares` holds two to four things these pictures have in common that could be what is wrong with them. It is a plain list of sentences, not reasons with a word in front. What they pick goes under Avoid, so it has to make sense on its own: "Photos of real rooms", not "They are all photos". Every picture should be a different answer. Each question lets them choose or say it themselves, ask for new pictures, or leave it to you. If they asked for new ones here before, add `avoided`. Then update the owners and run `enough` again. If it names something they already left to you, don't show it. If it names nothing else, run `open finish`.
- **TEST.** Only for work that isn't a website or an app, because there the prototypes show what is missing. It prints a brief. Start a fresh copy of yourself with no memory of this conversation, and give it that brief word for word. Don't add that you think it is complete, because then it agrees. Send its answer back to `enough` unedited, as the value of `plan`. It can ask twice. Use a new copy each time.
  - Never write the plan yourself. If you can't start a fresh copy, ask the person to paste the brief into a new conversation in this same tool and folder, because it points to files, and bring the answer back. If they'd rather not, run `open finish` and tell them this check was skipped.
  - If it reports a clash, such as one reference seen from above and one from the side, change an owner. If you can't tell which one should give way, show it as a gap.
- **STUCK.** Nothing changed for two rounds, or they asked for new pictures twice for the same need. Never search for more of the same. Start again with [away.md](away.md) if you haven't yet this session. If you have, ask for one thing they love from any field. If that brings nothing, run `open finish`. What is open goes under "Left to the agent".
- **ENOUGH.** For a website or an app, follow [prototypes.md](prototypes.md) now, and come back for step 10 when a screen is chosen. For anything else, go on.

## 10. Finish, save, build

1. Look for one tip, as below. Then run `open finish`. The script asks up to three questions about choices they didn't explain, and skips the ones where your guess has proved good enough. It writes `DIRECTION.md` and shows it. Without a server this takes two pastes, so follow the `next` line.
2. When it ends with `build`, follow [curate.md](curate.md). It saves the session and ends in a line or two in the chat.
3. They clicked "Start building", so build. Read `DIRECTION.md` first, and correct what the script can miss. If one idea is under both Include and Avoid, the line they took off wins, because it came later. If they disliked the pictures that test an included line, take that line out. If a "They said" line turns something down, take out the Include lines it goes against.
   - If it has a chosen screen, follow [prototypes.md](prototypes.md), step 6. The rest of this list is for when there is none.
   - Each need comes from its one owner, everything under Include is in, and everything under Avoid is out. Decide what is under "Left to the agent" yourself instead of coming back to ask.
   - Use how a reference works, never its actual picture, logo or text. If the build needs photos or drawings you don't have, ask for theirs first. If they have none, use a plain placeholder at the right size and say so.
4. When the real screen is ready to look at, follow [check.md](check.md).

### One tip, if it is worth it

People only ask for what they already notice. If something they never mentioned will clearly make or break this build, show it to them once, at the end. Skip it when nothing is that important. A weak tip teaches them to ignore the next one.

1. Take something nobody mentioned in this session, and that `show` doesn't list as something they look for. "Offered, but never given" is the best place to look, because they had the chance and passed it by. What was never offered, they may know well.
2. **Would they see the difference?** Best is a picture you make: draw the plainest version of the screen, once without it and once with it, take a screenshot of each and `fetch` them with `file`. Two pictures you found also work, if this is the first thing that differs between them. If you can't show it, drop the tip.
3. `why` says what goes wrong for the people using it, in one or two plain lines, with no design words. `take` is the line for `DIRECTION.md` if they say yes. `term` is the name they could look it up by, if there is one.

```text
{ "step": "finish", "tip": { "about": "motion", "name": "How the number changes",
    "why": "The height changes all day. If it jumps, people think something broke. If it rolls slowly, they see the tide move.",
    "take": "The number rolls to its new value over about a second, never jumps", "term": "animated counter",
    "without": "number-jumps", "with": "number-rolls" } }
```

Send that to `open` in place of `open finish`. On the page it says "Worth noticing", with **Include it** and **Not this time**. The script refuses a tip about something they already look at, or one they turned down for this kind of work. If they say no, build without it and don't bring it up again.
