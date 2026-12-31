# Prototypes

References say what the parts could be. Only a screen shows whether they work together. So before anything is built for real, the person chooses between real first screens that weigh their references differently.

Do this for websites and apps, once `enough` says ENOUGH. Skip it if they said to just build it. For other work, such as a logo or a game, go straight to `open finish`.

**Tell them the price first, in one line:** "I'll build a few versions of the first screen, usually three to six, with one agent for each. That uses more of your allowance than one. Say 'just build one' if you'd rather not." Then go on without waiting. Before a later round, say only how many you are building.

## 1. Settle what is on it

Write `content`: every word and number the first screen holds, real ones, in the order that matters. All prototypes show the same, so the design is the only thing to choose.

- What do people come here to do? Leave out what doesn't help with that. Every extra thing makes all the prototypes weaker.
- Take facts from the project and from what they said. Realistic sample data is fine in an app. On a website, never invent customers, quotes, prices or numbers. Leave those out.
- What a press does isn't a word on the screen. Put it in a last line that starts with "How it works:". If there is something to finish or select, show one finished, so the person sees how that looks.
- `size` is `computer` or `phone`: where most people will see it.

## 2. Write ten recipes, keep the ones that differ

A recipe says **who leads**. Exactly one need is `lead`, a few are `strong`, and the rest are `quiet`. An even blend of good references turns bland.

**First read every `take` next to the others.** Do any two forbid each other? "Color only on what is done, nowhere else" and "a green wash on every plant" can't both be followed, and each builder would settle it in its own way. Change one, send the owners to `enough` again, and go on. If only the person can say which one gives way, ask them in one line.

1. Write at least ten, quickly, in a list only you see. Change which need leads, what you see first, and how the person moves through it. A new color on the same layout isn't another recipe.
2. Exactly one is `familiar`: it follows the products people already use for this. It is what the others are measured against.
3. Picture the first screen of each. If two would be described in the same sentence, or the same thing is the biggest on both, drop one.
4. Keep what is left, usually three to six. Never add one to fill up. If only two really differ, send two and say why in `few`.

```json
{ "size": "phone",
  "content": "Porthmeor Beach. High water 14:32, 4.1 m. Now 2.8 m, rising. Next low 20:47, 1.2 m. Best swim 13:00 to 15:30.",
  "recipes": [
    { "name": "The water line",
      "first": "The water itself, as high on the screen as the tide is now",
      "weights": { "first": "lead", "type": "quiet", "color": "strong" },
      "parts": [
        { "id": "level", "name": "The water as the clock", "does": "The water fills the screen up to the height of the tide now" },
        { "id": "marks", "name": "Hours on the edge", "does": "The times stand along the side like marks on a harbor wall" },
        { "id": "one", "name": "One strong color", "does": "Only the best time to swim is in color" } ] } ] }
```

- `weights` has every need that is settled. The script takes the reference and its `take` from the owners.
- `parts` are three to five things the person can point at, like or dislike. Say what is there in plain words, without praise and without design words. Each has to be something you could move to another screen. `name` has at most 40 characters and `does` at most 120.
- `name` is for the person. `familiar` is a sentence: which products, and how they lay out this screen.

Run `prototype recipes.json`. It checks them, gives each a number, and writes a `BRIEF.md` for each.

## 3. Have each one built by a fresh copy

Start one fresh copy of yourself for each, **all at the same time**, with only this: "Read <path to its BRIEF.md> and do what it says." Don't tell it about the others or what you hope for, because one mind building them all makes one idea with small changes.

If you can't start fresh copies, build them yourself one after the other. Finish one before you read the next brief, and share no code between them.

Before you start them, run `say "Building four screens"`, so the page doesn't look stuck. If your tool lets them work in the background, run it again when one is done: "Two of four are built".

## 4. Look, then show

Run `prototype` without a file. It takes a picture of each, and writes the step by itself, so there is nothing to `--check`. Open **all** of them, next to each other, and check three things:

| Check | If not |
| --- | --- |
| Does it work? Nothing cut off, overlapping or unreadable, no error | Send it back to its builder with what is wrong. If you can't reach that one again, start a fresh copy with its `BRIEF.md` and what is wrong |
| Is everything in its brief there, is what leads really the first thing you see, and is there nothing its brief doesn't ask for? | Same |
| Would you describe any two in the same sentence? | Change the recipe of the less clear one, run `prototype` with all of them, and have that one built again. The rest keep their number |

Take one out only because it is broken. **Never because you like it less, and never say which one you'd choose.** Then run `open prototypes`.

## 5. What came back

| They | You |
| --- | --- |
| Chose one ("This is the one") | It is locked. Back to [explore.md](explore.md), step 10: look for one tip, then `open finish` |
| Kept one and want closer ones | Two or three recipes with the same lead and the same first thing in spirit. Change only what they named. If they named nothing, change what they neither liked nor kept |
| Kept several, or liked parts of several | One to four mixes. In `weights`, let a different need lead in each. Not everything they liked fits on one screen, so spread it out |
| Turned all down: how it looks | The references are off. New ones, as sets or as gaps for the need that failed, then new recipes |
| Turned all down: what is on it | One question if they didn't say, then new `content`, same references |
| Turned all down twice in a row | [away.md](away.md) |
| Left it to you | Go by what they liked and kept from the start, not by your own taste. `lock <number>`, and say which and why in one line |

A part that comes back has `"from"` with the full id that `open` printed, so what they said about it stays: `{ "id": "marks", "from": "prototype-2-marks", "name": "Hours on the edge", "does": "…" }`. Its builder then gets the page they liked it on, and keeps it as it was. You can reword `does` to fit the new screen. The script refuses recipes that leave out a part they liked or bring back one they disliked. What they kept is shown again by itself, so don't build it again. `content` and `size` stay unless you send new ones.

Build fewer new ones each round than in the one before. After the third round, tell them in one line that they can take the closest one and change it afterwards, because the last details are easier to judge on the real thing.

## 6. After the lock

`DIRECTION.md` now starts with the chosen screen: its page, its picture, and its colors, sizes and spacing. When they press "Start building", the other prototypes are deleted, so no agent finds one later and copies it.

Build the real thing from that page, in the project's own framework. **The first screen should look the same as the one they chose.** Put its variables where the project keeps such things, and take every later screen from them. The page has one fixed example in it. Decide how the layout works with other content before you copy it. If its typeface comes from Google Fonts, put the font files in the project when its license allows it.

Then finish it in this order, one at a time, and look at the result after each. `shot` only sees the first state, so press and type with your browser tool. If you have none, make the state show by itself for a moment, and take that out again. Say what you couldn't see.


1. **Polish.** Alignment, spacing, one size for the same thing everywhere.
2. **States.** Empty, loading, something went wrong, pressed, selected, as far as they can happen here. An empty screen never has a button that leads nowhere: if the next screen doesn't exist yet, say so to the person and leave the button out.
3. **Messy content.** A very long name, one item, two hundred items, a missing picture.
4. **The other size.** Phone if it was made for a computer, and the reverse. Rearrange it, don't shrink it. For a phone, also a short one: a real browser leaves about 660 of the 844, so what they came to do has to fit in that.
5. **Movement.** Last, and only where it explains what changed. It respects reduced motion.

If the skills `easy-finish`, `easy-fix` or `easy-animate` are installed, use them for this. Then follow [check.md](check.md).
