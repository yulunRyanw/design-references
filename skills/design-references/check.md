# Check

Put a finished screen beside the references that own its parts, and name what is different. General design advice can't do this, because it doesn't know what this person chose.

You need the project's `DIRECTION.md` and its pictures in `.taste/`. If there is no `DIRECTION.md`, say so and offer to run [explore.md](explore.md). If only the pictures are missing, open the links in `DIRECTION.md` and do this in the chat.

## 1. Take the screenshot

Use the real build with real content, after everything has loaded, at the size most people will see it. `shot http://localhost:3000` takes it, with `--phone` for a phone. If two sizes matter, check them one at a time. Open the screenshot and look at it before you go on.

If you can't run the build or a browser, ask the person for a screenshot at the size you name, saved in the project folder. If they can only paste it in the chat, do the whole comparison there. Never compare from the code alone, because the code says what you meant and not what they see.

## 2. Compare part by part

**If `DIRECTION.md` has a chosen screen, compare with its picture first**, because that is what they said yes to. Its id is `prototype-<number>`. The references are only for what that screen doesn't show.

For each reference in `DIRECTION.md`:

1. Open its picture again. Don't work from memory or from the "take" line alone.
2. Look only at the part it owns. A reference for color says nothing about layout.
3. Look at the same part of your screen.
4. Write the `gap` with both sides in it, and something you can count, measure or point at. "Theirs is about 4 times the body text. Ours is 2." "Ours feels less calm" is not a gap.
5. Write the `fix` as one change someone could make now, with the value.

Read your own values from the code. For the reference, estimate a ratio: times the body text, share of the screen, number of colors.

If a part already matches, leave it out. If you see no gaps at all, look once more at the biggest thing on both, then say so in the chat and stop.

Then check the screen against every Include and Avoid line in `DIRECTION.md`, and the Never lines in `~/.taste/TASTE.md`. Their own words under Include can be a ban too, such as "no prices". Each one that is missing or broken is a gap. If no picture goes with it, say it in the chat instead.

## 3. Put the biggest first

Ask: "If they fixed only one, which would change the screen the most?" That one goes first. Ask again for the rest. Layout, light and color usually come before spacing and corners. Eight at most.

No score, and no list of what went well. They came for the differences.

## 4. Show it

```json
{ "step": "compare", "shot": "/tmp/taste/tide-home.png", "parts": [
  { "id": "numbers", "name": "The small numbers", "picture": "chart-estuary",
    "gap": "Theirs sit straight on the water. Ours are in 12 grey boxes.",
    "fix": "Remove the boxes and set the numbers on the blue" },
  { "id": "accent", "name": "The one strong color", "picture": "chart-lighthouse", "ours": "/tmp/taste/tide-buttons.png",
    "gap": "Theirs uses magenta once. Ours uses it on 5 things.",
    "fix": "Keep magenta for the next high tide only" } ] }
```

`picture` is the reference's id. `ours` is an optional crop, for a part that is hard to find on the whole screen. Run `open compare.json`. It works without an open session.

## 5. Fix and save

1. If they said anything, on the page or in the chat, save it with `note` as `finished`, with a `build` name. The fields, and the test for `about`, are under "Note" in [SKILL.md](SKILL.md). You have just made the comparison that test needs.
2. Do what they asked for in words. Of your own fixes, make only the ones they ticked. Ticks are not reactions, so don't save them.
3. If they object to something no reference covers, say so in `reading`: "No reference covered this". It means the search stopped too early.
4. If one of those notes is about `taste`, follow [curate.md](curate.md).

If the fixes changed a lot, take a new screenshot and look at it yourself. Offer another comparison, but don't open one unasked.
