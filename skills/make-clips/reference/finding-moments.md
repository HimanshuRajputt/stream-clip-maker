# Finding moments

This is the step that decides whether the clips are good. A well made clip of a weak moment is still weak.

In the commands below, `${CLAUDE_SKILL_DIR}` means the folder that holds `SKILL.md`. Your shell does not
set it, so write the real folder.

## Order of work

1. Read `TASTE.md` again if you have it.
2. Read `words.txt` and `hints.txt`.
3. Read **every** sheet, in order. After each sheet, note what caught your eye and when. Do not choose yet.
4. Look closer at the doubtful places.
5. Only now choose and offer.

Do not stop early because you already have eight ideas. About half of a long stream can have no words at
all, and its best moments may be there. A transcript alone will never find them.

## Reading a sheet

- A sheet has 4 pictures across and 6 down. Read left to right, then top to bottom.
- Each picture has its time, as minutes:seconds, or hours:minutes:seconds on a long stream. Edit files
  use seconds: 12:40 is 760, and 1:05:30 is 3930.
- The black rectangle in a picture covers the face camera. It is not part of the game. Empty black
  places at the end of a sheet are just unused.
- Pictures are about 6 seconds apart, at least 5.5, and further apart on a very long stream. A whole crash
  can happen between two of them. So a jump from one
  picture to the next is a clue, not the event.

## What to look for

- Something that should be upright and is not: a car on its roof, a character flat on the ground.
- Something in the air that should not be.
- A death or fail screen. The moment is in the seconds **before** it.
- A sudden change of place: the character is suddenly somewhere else, or back at the start.
- The same place in several pictures. The streamer is stuck or trying again.
- An animal, a person or a thing that does not belong in the scene.
- A very different picture between two calm ones.

## Using the hints

`hints.txt` says where to look. It does not say what is funny.

- **Sudden rises in loudness.** "no words nearby" is often the game itself: a hit, an explosion, a horn.
- **Movement in the face camera.** Something made the streamer jump, or a pet came in. It may also be
  typing or drinking. You cannot see it while the camera is covered, so ask the streamer what happened.
- **Voice-like sound with no words.** It can be laughing or shouting.

Where a picture and a hint point to the same time, look there first. Also ask the streamer whether something
happened in their room, such as a pet or a person walking in. Those make strong clips and you cannot see them.

## Look closer

For a part that might hold something, make a picture about every 1.5 seconds (at most about 15 minutes at a time,
and say how many sheets before you read them):

    node "${CLAUDE_SKILL_DIR}/scripts/clip.mjs" sheets <name> --from 700 --to 820

Then look at one moment:

    node "${CLAUDE_SKILL_DIR}/scripts/clip.mjs" peek <name> 752 772 2

`peek` shows at most 120 seconds and at most 10 pictures a second. It prints the words in that range. The
time on each picture is in seconds of the stream, so you can use it straight in an edit.

## Judge a moment

Ask these. A good moment gets yes to all of them.

1. Can I **see** it? Would it work with the sound off?
2. Can I say it in one short sentence, such as "he builds the bridge and drives off the side of it"?
3. Would a stranger get it without knowing the game or the streamer?
4. Is there a before (someone expects something), a hit (it goes wrong) and an after (someone is left there)?
5. Can it be told in 7 to 14 seconds?

Strong: a crash, then a second try that goes wrong in a new way. A character who gets hit and just lies
there. A pet that interrupts at the worst time. A surprise that comes out of nowhere.

Weak: the streamer says something clever while nothing happens. A small bump. A fight that looks like
every other fight. A moment that needs "you see, earlier he said...". Clips built on talk or mild action
tend to be rejected, even when the words are funny.

The streamer may love a moment that looks plain to you, for a reason you cannot see. If they name one,
look at it and use it.

## Find the peak frame

This helps more than anything else.

1. `peek` 15 to 20 seconds around the moment at 2 pictures a second. Find where the trouble starts and
   where it is over.
2. `peek` the 2 to 3 seconds around the hit at 5 to 9 pictures a second.
3. Pick the **peak frame**: the first touch, the highest point of the jump, the car exactly sideways, the
   face just before it lands. Write its time down. The freeze and the `boom` go by this time.
4. Note three more times: where the clip should start, where the reaction is clearest, and where nothing
   new happens any more.

If you cannot tell what happens from the pictures, peek again with a shorter range. If it is still not
clear, a viewer on a phone will not get it either.

## Offer the moments

Give 5 to 8, best first, one line each: time, what you see, and why it could work. For example:

1. 0:12:40 - The ladder tips over with him on top. Clear to see, good second try after it.
2. 0:31:05 - A goat walks into the shop and the door closes behind it. Surprise, needs no words.
3. 1:02:18 - He lands the boat on the roof. Big, but the build-up is long.

Say what you could not check, such as their face or the sound. If you found fewer than 5 good ones, say
so. Do not fill the list with weak ones. Then wait for their choice.
