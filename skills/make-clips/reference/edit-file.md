# The edit file

One clip is one file: `streams/<name>/edits/<id>.json` in the work folder. Write it with the Write tool.
Then, with `${CLAUDE_SKILL_DIR}` meaning the folder that holds `SKILL.md`:

    node "${CLAUDE_SKILL_DIR}/scripts/clip.mjs" make <name> <id>

It is plain JSON: no comments, no commas after the last item. An unknown key is an error, and every problem
is listed at once. The finished clip is `streams/<name>/out/<id>.mp4`.

## Two kinds of time

- **Stream time**: seconds from the start of the recording. Almost every time in the file is this.
- **Clip time**: seconds from the start of the finished clip. Only `atOut`, and the labels of `look`.

Pieces play in the order you write them. Clip time is the sum of the pieces before. A box, beep or sound
given in stream time follows its moment into the clip. If you play the same moment twice, its box shows
twice. A moment that you cut away cannot carry anything.

## Examples

The shortest edit: one piece, no text. The clip must be 6 to 45 seconds.

```json
{ "id": "first", "segments": [{ "in": 100, "out": 108 }] }
```

A normal clip with the camera in a box:

```json
{
  "id": "ladder",
  "segments": [
    { "in": 754.0, "out": 756.4 },
    { "in": 761.0, "out": 762.6 },
    { "freeze": 762.6, "dur": 1.6, "grey": true },
    { "in": 762.6, "out": 764.0, "zoom": 1.1, "focus": [0.6, 0.6] },
    { "in": 766.5, "out": 768.4 }
  ],
  "cam": { "mode": "box" },
  "gameX": 600,
  "hook": { "text": "just climb the ladder", "dur": 2 },
  "strips": [
    { "text": "Ladder: not today", "from": 762.6, "to": 762.62 },
    { "text": "Me: I can explain", "from": 766.5, "to": 768.4 }
  ],
  "captions": {
    "from": "none",
    "fix": [
      { "t0": 756.0, "t1": 756.35, "text": "darn" },
      { "t0": 761.2, "t1": 762.2, "text": "watch this" }
    ]
  },
  "beeps": [[756.0, 756.35]],
  "sfx": [
    { "kind": "boom", "at": 763.2, "db": -9 },
    { "kind": "womp", "at": 767.0, "db": -12 }
  ]
}
```

A night scene with a large camera. `crop` and `face` fit a camera in the bottom right of a 1920 x 1080
recording:

```json
{
  "id": "night",
  "cam": { "mode": "big", "crop": [1494, 812, 380, 214] },
  "segments": [
    { "in": 1200, "out": 1203, "bright": 1.5, "face": [1564, 846, 240, 135] },
    { "freeze": 1203, "dur": 1.5, "grey": true, "bright": 1.5 },
    { "in": 1203, "out": 1206, "bright": 1.5, "gameX": 500, "zoomTo": 1.15 }
  ],
  "hook": { "text": "quiet night at work" },
  "strips": [{ "text": "Guard: I saw nothing", "from": 1203, "to": 1203.02, "y": 1300, "look": "black" }],
  "captions": { "fix": [{ "t0": 1201.5, "t1": 1202.5, "text": "hello?" }] },
  "captionY": 1450,
  "sfx": [
    { "kind": "whoosh", "atOut": 0, "db": -14 },
    { "kind": "womp", "at": 1204.5, "db": -12 }
  ]
}
```

A stream without a camera:

```json
{
  "id": "goat",
  "cam": { "mode": "none" },
  "gameX": 700,
  "segments": [
    { "in": 40, "out": 43 },
    { "freeze": 43, "dur": 1.5 },
    { "in": 43, "out": 46.5 }
  ],
  "hook": { "text": "the shop is closed" },
  "strips": [{ "text": "Goat: I work here", "from": 43, "to": 43.02 }]
}
```

## All keys

### Top level

| Key | Value | Meaning |
|---|---|---|
| `id` | text, required | Same as the file name without `.json`. Up to 40 letters, digits, `_` and `-`, not starting with `-`. |
| `segments` | list, required | The pieces, in playing order. |
| `cam` | object | Layout. |
| `gameX` | 0 to width minus slice | Left edge of the game slice, in recording pixels. Default: centred. |
| `hook` | object | The box at the start. |
| `strips` | list | The joke boxes. |
| `captions` | object | The spoken words. |
| `captionY` | 100 to 1800 | Height of the captions on the clip. Default by mode. |
| `beeps` | list of `[start, end]` | Stream time. |
| `sfx` | list | Extra sounds. |

The slice is, for a 1080 high recording, 832 pixels in `box` and `tight`, 890 in `big`, 608 in `none`.
Multiply by height / 1080 for other heights.

### A piece that plays: `segments`

| Key | Value | Meaning |
|---|---|---|
| `in`, `out` | stream time, inside the recording | From and to. `out` is at least one frame (1/60 s) after `in`. |
| `zoom` | 1 to 1.3 | How close. Default 1. |
| `zoomTo` | 1 to 1.3 | Push slowly from `zoom` to this over the piece. |
| `focus` | `[x, y]`, each 0 to 1 | The point of the game picture that a zoom goes to. Default `[0.5, 0.5]`. |
| `gameX` | 0 to width minus the `big` slice (`none`: the `none` slice) | Slice for this piece only. |
| `bright` | 1 to 2.5 | Lifts dark scenes in the game picture. Night: 1.45 to 1.7. |
| `face` | `[x, y, w, h]`, recording pixels, at least 32 x 32 | A closer camera crop for this piece, trimmed to the panel's shape. Not in `none`. |

### A freeze: also in `segments`

| Key | Value | Meaning |
|---|---|---|
| `freeze` | stream time | The frame that stands still. Freezes are silent. |
| `dur` | up to 10 s | How long. 1 to 2 is right. |
| `grey` | `true` or `false` | Black and white. Default `false`. |

A freeze also takes `zoom`, `focus`, `gameX`, `bright` and `face`. It takes no `zoomTo`.

### `cam`

| Key | Value | Meaning |
|---|---|---|
| `mode` | `box`, `big`, `tight`, `none` | Default `box` with a camera, `none` without. Without a camera only `none`. |
| `crop` | `[x, y, w, h]`, recording pixels | Which part of the camera to show. Required for `tight`, optional for `big`, not for `box` or `none`. |

### `hook`

| Key | Value | Meaning |
|---|---|---|
| `text` | text | Shown in capitals in a white box. |
| `dur` | 0.2 to 45 | Seconds from the start of the clip. Default 2. |

### `strips`, one box each

| Key | Value | Meaning |
|---|---|---|
| `text` | text | For example `Me: I can explain`. |
| `from`, `to` | stream time | The box shows for the kept part of this range. A freeze counts if `from` is at or before its moment and `to` is at least 0.02 after it. |
| `y` | 0 to 1920 | Middle of the box. Without it the default height is used, and the box moves down if other text is there. |
| `look` | `white`, `black`, `yellow` | Box colour. Default `white`. |

A long text gets smaller, then takes two lines. If it still does not fit, it is an error: shorten it.

### `captions`

| Key | Value | Meaning |
|---|---|---|
| `from` | `none` or `scan` | `none` (default): only your `fix` words. `scan`: the words found by `listen`. |
| `fix` | list of `{ "t0", "t1", "text" }` | Words shown from `t0` to `t1`, stream time, spread evenly. Fixes must not overlap. With `scan` they replace the words there. |
| `drop` | list of `[start, end]` | With `scan`: hide the words in these ranges. |

Prefer `none` with `fix`: you type only confirmed words. Words show a few at a time, the current one
highlighted. They show only over pieces that play.

### `beeps`

Each `[start, end]` silences the voice, plays a beep, and masks a caption word there (`darn` shows as
`d***`). The range must be in a kept part.

### `sfx`

| Key | Value | Meaning |
|---|---|---|
| `kind` | `boom`, `ding`, `whoosh`, `womp`, `message` | `message` is the ding that boxes get by themselves. Do not add it, or a `ding`, to a box. |
| `at` | stream time | When, following the moment into the clip. At a freeze's time it starts with the freeze. |
| `atOut` | clip time, 0 to 45 | When, counted in the clip. Give `at` or `atOut`, not both. |
| `db` | -60 to 0 | Loudness. Default -8. `boom` -9 to -10, `womp` -12. |

## Text that cannot be drawn

The one font has Latin letters, digits and usual signs. No emoji, no other scripts, and no `{`, `}` or `\`.

## Common messages

| Message | Do this |
|---|---|
| `the clip would be ... s long` | Add or remove time. It must be 6 to 45 s, and 7 to 14 is the aim. |
| `... is wholly in a removed part` | Its time is in a cut. Move it into a piece. |
| `... is in a removed part` | The same, for a sound. |
| `... overlap at ... s` | Change `y`, `captionY` or the times. |
| `shows for ... s; ... words need about ...` | Show it longer or use fewer words. |
| `moved down to y ...` | Look at it. Give it its own `y` if it now covers something. |
| `covers where the game shows its own messages` | Change `y` or `captionY`. |
| `the face camera is inside the game picture` | Change `gameX`. |
| `the picture ends before this time` | A piece or freeze is past the last picture. Use an earlier time. |
