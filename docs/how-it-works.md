# How it works

The longer version of the [README](../README.md): every step, how it learns, and what it keeps.

## Start it

| Agent | Type this | Or just ask |
| --- | --- | --- |
| Claude Code | `/design-references` | It starts by itself when what you ask fits |
| Cursor | `/design-references` | Same |
| Codex | `$design-references` | Same, but naming it is surer |
| Gemini CLI | Nothing to type | It starts by itself, after asking you |

## How it goes

1. **You describe a feeling.** One sentence is enough. If you have no idea at all, say that.
2. **Your agent searches, then sorts what it found into sets.** What turns up decides how many there are. If you are making a website or an app, about half are live websites and apps, photographed as they look today.
3. **You keep the sets that feel right.** If one picture stands out, like or dislike it. You can pick from three reasons written for that picture, say it your own way, or skip it.
4. **It says what it thinks you mean,** with new pictures to test it. You agree, or take out what is wrong.
5. **It looks for what is still missing.** If nothing you chose shows how the type should look, it searches for that and nothing else. For each open question you pick a picture, say it in your own words, ask for new pictures, or leave it to your agent.
6. **It builds a few first screens.** For a website or an app, separate agents build three to six real, working screens with the same words on them. Each lets another reference lead. You try them, keep one, or like and dislike their parts. Then it mixes what you liked, until one is right. It is also fine to say none of them, or to let your agent choose.
7. **It asks a few quick questions,** only about choices you didn't explain. Skip any you like.
8. **You see what your agent gets, and close the tab.** If one detail matters that you never mentioned, it shows you that too. Your agent builds the real thing from the screen you chose, and deletes the other ones.

You can also answer in the chat at any point, or change your mind there. The page follows.

Then ask it to check the first version against your references. You get a list of fixes, not a score.

### When nothing feels right

Press **Find new ones**, and say what is wrong if you know. If you don't, your agent works out what those pictures share, leaves it out, and tells you what it left out. Then a fresh agent takes over the search. It knows what you asked for, what you turned down and what all of it had in common, and it hasn't seen the first search. One of the new sets comes from further away: something real where one of those shared things is the other way round.

### When it stops

The agent that is searching doesn't decide when there is enough. For a website or an app, every open question needs an answer from you first, and then the first screens show what is still missing. For anything else, a fresh agent that hasn't seen the search tries to plan the first screen from the references alone. Whatever it would have to make up, and you would notice, is still missing. This happens at most twice, and you can stop at any time.

## What your agent gets

A file called `DIRECTION.md` in your project. It holds the screen you chose, with its colors, sizes and spacing, the references, each with one job, and your reasons:

```markdown
# A tide table, calm and a bit strange

## The chosen screen
**The water line.** You see first: the water itself, as high as the tide is now
- Page: `.taste/session-001/prototypes/2/index.html`

## References

### harbor-gauge
- For **Layout**: One tall scale, with the water line moving up it
- Picture: `.taste/session-001/img/harbor-gauge.jpg`

## Include
- "you can read it from across the room" (your words, about Harbor gauges)

## Avoid
- Every number is the same size (you picked this, about the picture "A gauge with a dozen small dials")
```

## How it gets easier

Your agent can't tell from a picture why you like it. We tested that: guides written from how critics and designers look at pictures didn't make its guesses any better. So it learns from you instead.

1. **At first it asks.** Every reason you can pick is about one kind of thing: how much there is, the light, the letters, the feeling and so on. Before you answer, your agent writes down in secret which one it expects.
2. **It counts.** Over time it sees what you give as a reason more often than luck, and how often its guess was right.
3. **Then it asks less.** Once its guesses about one kind of reason keep being right, it shows you that guess first ("Is it this?"), and stops asking about choices it can explain. One in four it still asks openly, so it notices when you change.

Pressing the guess it showed you never counts as proof, because people tend to agree. A guess is never saved as your words.

**This takes a while.** In a simulation, one strong preference was found after 25 reasons in about 1 case in 4, and after 50 in more than half. A session gives perhaps 5 to 10. In return, it hardly ever invents a preference you don't have: 2 or 3 times in 100.

It also does two things you didn't ask for:

- **New to you.** One set comes from a field you haven't been shown, but has the thing you keep choosing. The page says so.
- **Worth noticing.** People only ask for what they already notice. If a detail you never mentioned matters for what you're building, it shows you the difference in two pictures, says why in a sentence or two, and gives you a word to look up. One at most, and you can say no.

Ask "what do I look for?" to see all of this.

## How it learns your rules

A choice in one project starts as a guess, and your agents never build from guesses. It becomes a rule when you say so in plain words ("I never want anything to play by itself"), or when it holds again in another project.

Rules can also leave:

- **You changed your mind.** What you said last wins, and the old rule goes.
- **It was wrong.** A guess is tested on the next sets you see. If you keep choosing against it, it is dropped.
- **It isn't true everywhere.** Crowded tables in an accounting tool and empty pages in a portfolio can both be right, so each rule says where it applies.
- **It doesn't matter.** There is room for 25 rules, so small ones make way.

Ask "what do you know about my taste?" to see every rule with the words and pictures behind it, and to say which are wrong. "Undo that" takes back the last change.

## Where things are kept

| Place | What is in it |
| --- | --- |
| `~/.taste` | Your taste: the rules, the history and copies of the pictures behind them |
| `.taste` in each project | The session: pictures, steps and your choices. Git ignores it |
| `DIRECTION.md` in each project | What to build from. When you explore something else in the same project, the older one stays beside it under its own name |

Everything is a plain file on your computer. Two things to know:

- Your agent reads these files, so they reach its AI provider like any other file it reads.
- The pictures belong to the people who made them. They are saved with their source so you can study them. Don't publish them.

For client or confidential work, say so, best at the start. From then on nothing from that project reaches `~/.taste`.

## What it costs

There is nothing to pay for, but it uses your agent's allowance. The first screens cost the most: one agent for each, in each round. Say "just build one" to skip them.

## Status

This is the first version. It has been tested on a Mac, with Node's own test runner and by hand in Chromium, using Claude Code. It has been used for two real projects: its own landing page, and a set of interface parts for AI answers. Only the second one included choosing between first screens. The part that learns has only been tested with made-up people. It hasn't been tried in Codex, Cursor or Gemini CLI, on Windows, on a real phone, or in Safari or Firefox.

To run the tests:

```sh
node --test
```

There are no packages to install. The skill is plain text in [skills/design-references](../skills/design-references), so you can read every rule it follows and change the ones you don't like.

