# Style guide

The rules are in `SKILL.md`. This file says why, and how to carry them out.

## The shape of a clip

    0 s           hook box: what goes wrong          (2 s, over the first shot)
    then          the set-up: what they are trying   (short)
    then          the build: it starts to go wrong
    peak          freeze, one line from someone      (1 to 2 s)
    hit           the crash, with one boom
    end           the reaction line, then stop       (one womp at most)

Why it is built like this:

- A viewer decides in the first second. The hook gives them a reason to wait.
- The hook names the trouble, not the result. "THE LADDER LOOKS SAFE" keeps them watching. "HE FALLS OFF
  THE LADDER" gives the end away.
- Short pieces keep the eye busy. If a second shows nothing new, people swipe.
- The freeze gives time to read, and tells the eye "look here".
- Ending right on the punchline makes people watch again. A tail after it kills the joke.
- The same small ding on each box makes people look up and read.

## Cutting

- Start where they are already doing the thing, 2 to 4 seconds before it goes wrong.
- Pieces are usually 1 to 3 seconds. For each second ask "what is new here?" Cut it if nothing is.
- After a freeze at time T, play on from `"in": T`, so nothing is lost.
- After the hit keep the landing and the reaction. Cut the walk back, the menu and the loading.
- For a second try, jump from the first failure straight to the moment the second one starts to go wrong.
- Cut between words. `peek` prints the start and end of each word. With no transcript you cannot know where
  words are, so ask the streamer to listen for chopped ones.

## Writing the hook

3 to 5 words. It is shown in capitals. It says what goes wrong. Write it last, when you know the clip.

## Writing the lines

1. Stop at the peak frame. List who and what is there: a character, a passer-by, an animal, a boss, the
   thing that was hit, the vehicle, the streamer.
2. Choose the one who would have the funniest honest thought.
3. Write that thought as they would say it, after their label. Keep it to 2 to 6 words after the label.
4. Write three. Keep the shortest one that still works.

What makes a line land:

- **A calm voice in a disaster.** A polite official, a machine or a shopkeeper who treats the crash as a small
  problem is often funnier than someone who shouts.
- **A line that answers an earlier one.** If the first box makes a small promise, let the last box come back to
  it after everything went wrong.
- **One voice that grows more tired.** The same speaker reacts to the first failure, then gives up at the second.
- **Things from daily life where the streamer lives**: work, traffic, parking, relatives, waiting in a queue.

Do not describe what the viewer already sees. Do not explain. Do not add "lol" or emoji (the font cannot
draw emoji). Use the same label for the same character all through a clip.

Four examples, each a thought rather than a description:

| Scene | Line |
|---|---|
| A car parks on top of a fruit stall | `Shopkeeper: we open at nine` |
| He jumps to a ledge and misses by a mile | `Ledge: I did not even move` |
| He walks into the boss room with no weapon | `Boss: did you bring snacks?` |
| A wall he built falls on him | `Me: the plan was solid` |

Language: write how the streamer talks every day, in Latin letters. If they mix two languages, mix them
the same way. Use their spelling of words and names, from `TASTE.md`. Ask when you do not know it.

If you have doubts about a line, show two and let the streamer pick.

## Timing a box

- The line about the hit must be up **at or before** the hit, or it is too late. The reaction line comes after.
- Read time is 0.3 s plus 0.25 s per word, and the label counts as a word. `Me: the plan was solid` is 5
  words, so at least 1.55 s. `make` warns when a box is too short.
- To hold a box exactly on a freeze at time T, give it `"from": T, "to": T + 0.02`.
- Give the last box a little more than its read time, then end the clip.

## Captions

Captions are the streamer's real words. Use them for a shout or a promise that the picture then breaks.
Leave the rest out. A speech tool gets words and names wrong, so the streamer confirms every word. Type
them as `captions.fix`. A caption may run under the hook, because it sits lower. Keep it off the screen
while a joke box is up.

A freeze is silent and shows no caption, so never freeze in the middle of a word.

## Layout

| `cam.mode` | What it looks like | When |
|---|---|---|
| `box` | camera in a framed box on top, game below | normal |
| `big` | camera across the full width on top, game below | something happens on camera: a face, a pet, a jump |
| `none` | game fills the whole screen | there is no camera, or it adds nothing |
| `tight` | like `box`, with a closer camera crop that you give | the camera shows mostly room |

`big` enlarges the camera a lot, so it looks softer. You usually cannot see the camera, so ask the streamer
what it shows. No streamer has yet judged the `none` look or an unusual camera shape, so ask them to.

Heights of the text on the 1920 high clip:

| Mode | Game picture starts | Hook | Captions | Joke boxes |
|---|---|---|---|---|
| `box`, `tight` | 520 | 600 | 740 | 900 |
| `big` | 608 | 690 | 830 | 980 |
| `none` | 0 | 330 | 470 | 630 |

`y` of a box is the middle of the box. Move a box when it covers the thing people must see, for example to
`1300`. A box without its own `y` moves down by itself to avoid other text.

To find the output height of something you see in a `peek` picture, take how far down the picture it is,
as a share from 0 to 1. Then: `box` 520 + share x 1400; `big` 608 + share x 1312; `none` share x 1920.

If the game writes messages in a fixed place, work out that band and put it in `clipmaker.json`, for
example `"keepClear": [[1080, 1240]]`. `make` then warns when text covers it.

## Keep the action in view

The clip shows only a slice of the width of the stream. `gameX` is the left edge of that slice, in pixels
of the recording. For a 1080 high recording the slice is 832 wide in `box`, 890 in `big` and 608 in `none`.
For another height, multiply by height / 1080.

- Find the thing in a `peek` picture. Its share of the way across, times the recording's width, is its x.
- `gameX` = its x minus half the slice. Keep it from 0 to width minus slice.
- Give one piece its own `gameX` when the action moves. In `box` and `tight` it stops at width minus the
  `big` slice, a little less than for the whole clip: 1030 on a 1920 x 1080 recording, not 1088.
- Check that the camera is not inside the slice. With a camera on the right, `gameX` + slice must not pass
  its left edge. With a camera on the left, `gameX` must be at or past its right edge.
- If the action and the camera cannot both be kept right, move the slice as far as the camera allows.

## Zoom, grey and bright

- `zoom` up to 1.3 brings a small thing closer. `zoomTo` pushes in slowly. `focus` chooses the point. Use
  it on one or two pieces, not all.
- `grey` on a freeze says "stop, look at this". Leave it off if colour matters.
- `bright` 1.45 to 1.7 lifts night scenes. Give it to the freeze as well as the pieces around it. A dark
  frozen picture cannot be read on a phone.

## Sound

- The voice and game sound are levelled for you.
- The ding on each box is added for you. Do not add a `ding` there.
- `boom` on the hit, `"db": -9` to `-10`. One per hit.
- `womp` at the end, `"db": -12`. One per clip, and only when something failed.
- `whoosh` for a big jump or fly-by, quietly. Most clips need none.
- You cannot hear any of it. Ask the streamer.
- A beep covers a swear word if the streamer wants it. Ask them for the exact time.

## Music

The tool adds no music. Songs, films or shows already in the recording can get a post blocked, so tell the
streamer if they say there is one. If they want a song, suggest a mood, and they add it inside the app
where they post.

## Never

- Jokes about real people, religion, caste, race, gender, bodies, or bystanders being hurt.
- Slow motion on someone being hurt.
- Copying another creator's look, text style or layout. Take only the idea of what was funny, and build it
  this way. A copied format is likely to be rejected even when the moment is good.
- Clips from a stream that is not the streamer's own.

## Faults to look for in your own clips

These all happen on a first try and only show in the frames:

- The thing that matters is outside the slice.
- A caption sits on the game's own message.
- The joke box comes after the hit.
- Two texts are up at once and neither is read.
- The frozen picture is too dark to read.
- The wrong word is beeped.
