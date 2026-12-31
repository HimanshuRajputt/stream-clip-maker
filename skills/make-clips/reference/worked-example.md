# A worked example: the demo

The demo is a made-up video: a red ball rolls along a platform, falls off and lands. A drawn face sits in
the bottom right corner as the "camera". Use it to see how a clip is put together, and to test the
computer. In an empty folder, with `${CLAUDE_SKILL_DIR}` meaning the folder that holds `SKILL.md`:

    node "${CLAUDE_SKILL_DIR}/scripts/clip.mjs" demo

It writes `streams/demo/out/demo.mp4`: 7.60 seconds (456 frames), about -14 LUFS, no warnings.

## Finding the peak

The sheet of this 16 s video has only three pictures. In the first two the ball is on the platform. In the
third it is on the ground. Something happened in between, so look there:

    node "${CLAUDE_SKILL_DIR}/scripts/clip.mjs" peek demo 7 8 8

(To make the sheet yourself, run `listen demo` and then `sheets demo`. The demo has already set the camera
box.)

The pictures show: at 7.00 the ball is at the end of the platform. At 7.25 to 7.38 it drops past the edge.
At 7.75 it is on the ground. So the trouble is clear at **7.30** and the hit is at about **7.80**.

## The edit

This is `streams/demo/edits/demo.json`:

```json
{
  "id": "demo",
  "segments": [
    { "in": 4.2, "out": 7.0 },
    { "in": 7.0, "out": 7.3 },
    { "freeze": 7.3, "dur": 2, "grey": true },
    { "in": 7.3, "out": 9.8 }
  ],
  "cam": { "mode": "box" },
  "hook": { "text": "one simple job", "dur": 2 },
  "strips": [
    { "text": "Floor: oh no, not again", "from": 7.25, "to": 7.32 },
    { "text": "Ball: I meant to do that", "from": 8.0, "to": 9.8 }
  ],
  "captions": { "from": "none", "fix": [{ "t0": 4.6, "t1": 5.4, "text": "Almost there" }] },
  "sfx": [
    { "kind": "boom", "at": 7.8, "db": -9 },
    { "kind": "womp", "at": 8.6, "db": -12 }
  ]
}
```

## Piece by piece

| Piece | Stream time | Clip time | What it does |
|---|---|---|---|
| 1 | 4.2 to 7.0 | 0.0 to 2.8 | Set-up. The ball is rolling. The hook is up for the first 2 s. |
| 2 | 7.0 to 7.3 | 2.8 to 3.1 | The ball reaches the edge. It follows piece 1 with no jump, so it looks like one shot. |
| 3 | freeze at 7.3 | 3.1 to 5.1 | The ball has just left the platform. The picture stops, in grey. |
| 4 | 7.3 to 9.8 | 5.1 to 7.6 | The fall, the landing, the reaction. |

A real clip from a stream usually has 5 to 9 pieces and jumps over dull seconds. The demo is small.

## The text

- **Hook** `one simple job`: 3 words. It says there is a job, and hints it will go wrong. It does not say
  the ball falls.
- **Caption** `Almost there`: nobody speaks in the demo. The words are made up to show how a caption looks.
  In a real clip, type only what the streamer said. It sits under the hook.
- **First line** `Floor: oh no, not again`: someone in the scene, saying what they would think. It starts
  just before the freeze (`from` 7.25) and lasts as long as the freeze. It arrives **before** the hit. It
  is 5 words, so it needs 1.55 s, and it gets about 2.1 s.
- **Reaction** `Ball: I meant to do that`: 6 words, so 1.8 s. It is up from clip time 5.8 to 7.6, and the
  clip stops there.

## The sounds

- Each box gets the ding by itself: the hook, and both lines. Nothing about it is in the file.
- `boom` at 7.8, the landing (clip 5.6).
- `womp` at 8.6 (clip 6.4), under the reaction.

## Checking it

    node "${CLAUDE_SKILL_DIR}/scripts/clip.mjs" look demo demo 2

The times on these pictures are **clip** times. Compare them with the table:

- 0.00: the hook, still growing as it pops in. This is normal.
- 0.50 to 1.00: hook and caption, not touching. 1.50: hook alone. 2.00 to 3.00: no text.
- 3.50 to 5.00: grey freeze with the first line. The ball and the edge are clear of the box.
- 5.50: the ball is about to land. No text covers it.
- 6.00 to 7.50: the reaction line.

The top is black because `look` covers the camera.

## Try changing it

Change a line in the demo's edit file and run `make` again. `demo` keeps your changed file.

    node "${CLAUDE_SKILL_DIR}/scripts/clip.mjs" make demo demo
