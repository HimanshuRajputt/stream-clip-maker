# Stream Clip Maker

This turns your own gaming stream into short, funny, vertical clips. You do it by talking to Claude, an AI assistant, on your computer.

| What goes in | What comes out |
|---|---|
| A recording of your stream (a video file), or a link to your own YouTube video | Vertical clips (1080x1920, MP4), about 7 to 14 seconds each |
| Your choice of moments | A short title box at the start, lines for the characters, freeze frames, captions, sounds |
| Your face camera, if you have one | Your camera on top, the game below |

**Please know this first.** The tools give the same look for everyone. The jokes, and how good the moments are, depend on your stream and on Claude. Nobody can promise views.

## Contents

1. [How it works](#how-it-works)
2. [What you need](#what-you-need)
3. [Install](#install)
4. [Your first test clip](#your-first-test-clip)
5. [Your first real clip](#your-first-real-clip)
6. [How to get good clips](#how-to-get-good-clips)
7. [Settings, commands and files](#settings-commands-and-files)
8. [Problems and fixes](#problems-and-fixes)
9. [Privacy](#privacy)
10. [Rules](#rules)
11. [Update and remove](#update-and-remove)
12. [What is tested](#what-is-tested)
13. [Licence and thanks](#licence-and-thanks)

## How it works

```mermaid
flowchart TD
    A[Your stream recording] --> B[Claude adds the video]
    B --> C[Mark where your face camera is]
    C --> D[Listen: loud parts and spoken words]
    D --> E[Make pictures of the whole stream]
    E --> F{You pick the moments}
    F --> G[Claude looks closely at each one]
    G --> H[Claude writes the plan for the clip]
    H --> I[The computer builds the clip]
    I --> J{Claude checks the pictures}
    J -->|Something is wrong| H
    J -->|Looks right| K{You watch it with sound}
    K -->|No| H
    K -->|Yes| L[You post it yourself]
```

If you do not see a picture above, here is the same thing as a list.

1. You give Claude your stream recording.
2. You mark where your face camera is. You do this for each new stream. If your screen layout is the same as last time, the tool tells you the old numbers, and you only say yes.
3. The computer finds the loud parts. It can also write down the words.
4. The computer makes sheets of small pictures from the whole stream.
5. Claude reads them and offers 5 to 8 moments. **You pick.**
6. Claude looks closely at each moment you picked.
7. Claude writes the plan for the clip: the cuts, the text, the sounds.
8. The computer builds the clip.
9. Claude checks the pictures of the clip and fixes mistakes.
10. **You watch with sound** and say yes or no.
11. You post it yourself. This tool never posts anything.

## What you need

| What | Cost | Why |
|---|---|---|
| A paid Claude plan that includes Claude Code (Pro or higher) | Money, every month. The free plan does not work. | Claude is the one that picks moments and writes the jokes. |
| The Claude app (or Claude Code in a terminal) | Free with the plan | Where you talk to Claude. |
| Node.js, version 24 or newer | Free | Runs the scripts of this tool. |
| ffmpeg, the full version | Free | Cuts and draws the video. |
| Free disk space: keep at least 15 GB | Your disk | Streams and clips are big files. |
| Optional: whisper.cpp and a speech model (575 MB or 875 MB) | Free | Writes down what you say. |
| Optional: yt-dlp | Free | Downloads your own stream from YouTube. |

Claude also has **usage limits** in your plan. Reading pictures uses them. For a long stream, one full look is up to about 25 sheets of pictures, and each sheet is about 2,700 tokens (an estimate). A token is a small piece of text or picture that Claude reads. Claude tells you the number of sheets and asks before it reads them.

Your computer: **Mac** is tested on a real computer. **Windows** and **Linux** passed automatic tests on GitHub's computers, but nobody has followed the install steps there yet. See [What is tested](#what-is-tested).

## Install

Open only the part for your computer. Click the line to open it.

A **terminal** is a window where you type commands. On Windows it is called **PowerShell**. For every box of grey text below: copy it, paste it into that window, press Enter (Return), and wait until it stops.

<details>
<summary><b>Mac: install steps</b></summary>

**Step 1. Install the Claude app.**
Go to <https://claude.com/download>. Download it, install it, open it, and sign in.

**Step 2. Open the Code tab.**
Click **Code** at the top of the side bar.
You should see a box where you can type. If it asks you to upgrade, you need a paid plan.

**Step 3. Open Terminal.**
Press `Command` and the space bar together. Type `Terminal`. Press Return.
You should see a window with a blinking cursor.

**Step 4. Check for Homebrew.** Homebrew is a free helper that installs other free programs.

```bash
brew --version
```

If you see a line that starts with `Homebrew`, go to step 6.
If you see `command not found`, do step 5.

**Step 5. Install Homebrew.** This line comes from <https://brew.sh>.

```bash
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
```

- It asks for your Mac password. You see nothing while you type. That is normal. Press Return.
- At the end it may show **Next steps**, with one to three lines. Copy them, paste them into Terminal, and press Return.
- Then do step 4 again. You should see a line that starts with `Homebrew`.

**Step 6. Install Node.js and ffmpeg.**

```bash
brew install node ffmpeg-full
```

This can take many minutes. It is done when you can type again.

**Step 7. Check Node.js.**

```bash
node --version
```

You should see `v24` or a higher number. If the number is lower, run `brew upgrade node`.

**Step 8. Download Stream Clip Maker.**

```bash
git clone https://github.com/HimanshuRajputt/stream-clip-maker "$HOME/.claude/skills/stream-clip-maker"
```

You should see `Cloning into` and then no error.
If a window asks you to install developer tools, click **Install**, wait, and paste the line again.

**Step 9. Check the computer.** "doctor" is a command that checks that everything is there.

```bash
node "$HOME/.claude/skills/stream-clip-maker/skills/make-clips/scripts/clip.mjs" doctor
```

You should see lines that start with `ok`, and near the end: `You can make clips now.`
Lines that start with `optional` are extras. They are not a problem.
If you see `MISSING`, do what the last lines say, then run doctor again.

**Step 10. Close and open Claude.**
In the Claude app press `Command` and `Q`. Then open the app again.

**Optional: the extras.** Do this if you want the words written for you, or want to use YouTube links.

```bash
brew install whisper.cpp yt-dlp
```

</details>

<details>
<summary><b>Windows: install steps</b></summary>

The tool passed automatic tests on Windows, but nobody has followed these install steps on a real Windows computer yet. If a step fails, the doctor command and [Problems and fixes](#problems-and-fixes) can help.

**Step 1. Install the Claude app.**
Go to <https://claude.com/download>. Download it, run it, and sign in.

**Step 2. Open the Code tab.**
Click **Code** at the top of the side bar.
You should see a box where you can type. If it asks you to upgrade, you need a paid plan.

**Step 3. Open PowerShell.**
Press the Windows key. Type `PowerShell`. Press Enter. Do not pick the one with `(x86)` in its name.
You should see a window where each line starts with `PS`.

**Step 4. Install Node.js.**

```powershell
winget install OpenJS.NodeJS.LTS
```

If it asks you to agree to terms, type `Y` and press Enter. If Windows asks to allow changes, click **Yes**.
You should see `Successfully installed`.
If you see `'winget' is not recognized`, open the Microsoft Store, update **App Installer**, and try again.

**Step 5. Install ffmpeg.**

```powershell
winget install Gyan.FFmpeg
```

You should see `Successfully installed`.

**Step 6. Install Git.** Git is a free program that downloads this tool and updates it.

```powershell
winget install Git.Git
```

You should see `Successfully installed`.

**Step 7. Close PowerShell and open it again.** (New programs are only seen by a new window.)

**Step 8. Check Node.js.**

```powershell
node --version
```

You should see `v24` or a higher number.

**Step 9. Download Stream Clip Maker.**

```powershell
git clone https://github.com/HimanshuRajputt/stream-clip-maker "$HOME/.claude/skills/stream-clip-maker"
```

You should see `Cloning into` and then no error.

**Step 10. Check the computer.** "doctor" is a command that checks that everything is there.

```powershell
node "$HOME/.claude/skills/stream-clip-maker/skills/make-clips/scripts/clip.mjs" doctor
```

You should see lines that start with `ok`, and near the end: `You can make clips now.`
Lines that start with `optional` are extras. If you see `MISSING`, do what the last lines say.

**Step 11. Close Claude completely and open it again.**
Closing the window may not be enough. Right-click the Claude icon near the clock, then click **Quit**. Open it again.

**Optional: YouTube links.**

```powershell
winget install yt-dlp.yt-dlp
```

**Optional: the words written for you.** This is harder on Windows.
Download the Windows zip from <https://github.com/ggml-org/whisper.cpp/releases> and unzip it, for example to `C:\whisper`. Then tell the tool where the two programs are. Change the folder if yours is different.

```powershell
setx CLIPMAKER_WHISPER_CLI "C:\whisper\whisper-cli.exe"
setx CLIPMAKER_WHISPER_VAD "C:\whisper\whisper-vad-speech-segments.exe"
```

Then quit Claude and open it again. We have not checked that the zip has both programs. Without them everything else still works.

</details>

<details>
<summary><b>Linux: install steps</b></summary>

The tool passed automatic tests on Ubuntu Linux, but nobody has followed these install steps on a real Linux computer yet. They are for **Ubuntu 24.04 or newer**. Older versions have an ffmpeg that may be too old.

**Step 1. Install Claude.**
The Claude app for Linux is a beta version. Follow <https://code.claude.com/docs/en/desktop-linux>. Or use Claude Code in the terminal: see "The terminal way" below.

**Step 2. Open a terminal.**
Press `Ctrl`, `Alt` and `T` together.

**Step 3. Refresh the list of programs.** It asks for your password. You see nothing while you type.

```bash
sudo apt update
```

**Step 4. Install ffmpeg, Git and curl.**

```bash
sudo apt install -y ffmpeg git curl
```

**Step 5. Get the Node.js setup file.** It comes from NodeSource, which makes Node.js packages for Ubuntu.

```bash
curl -fsSL https://deb.nodesource.com/setup_24.x -o nodesource_setup.sh
```

**Step 6. Run that file.**

```bash
sudo -E bash nodesource_setup.sh
```

**Step 7. Install Node.js.**

```bash
sudo apt install -y nodejs
```

**Step 8. Check Node.js.**

```bash
node --version
```

You should see `v24` or a higher number.

**Step 9. Download Stream Clip Maker.**

```bash
git clone https://github.com/HimanshuRajputt/stream-clip-maker "$HOME/.claude/skills/stream-clip-maker"
```

**Step 10. Check the computer.**

```bash
node "$HOME/.claude/skills/stream-clip-maker/skills/make-clips/scripts/clip.mjs" doctor
```

You should see lines that start with `ok`, and near the end: `You can make clips now.`

**Step 11. Close Claude and open it again.**

**Optional extras.** For YouTube links, get yt-dlp from <https://github.com/yt-dlp/yt-dlp/releases> and put it on your PATH (the list of folders where the computer looks for programs). For the words, you must build whisper.cpp yourself from <https://github.com/ggml-org/whisper.cpp>. Everything else works without them.

</details>

### No Git? Download a ZIP file

Use this only if the `git clone` step does not work for you.

1. Open <https://github.com/HimanshuRajputt/stream-clip-maker>.
2. Click the green **Code** button, then **Download ZIP**.
3. Unzip the file. You get a folder called `stream-clip-maker-main`.
4. Rename that folder to `stream-clip-maker`.
5. In Terminal or PowerShell, make the folder where it must go, and open it.

   Mac:

   ```bash
   mkdir -p "$HOME/.claude/skills" && open "$HOME/.claude/skills"
   ```

   Windows:

   ```powershell
   mkdir "$HOME\.claude\skills" -Force; explorer "$HOME\.claude\skills"
   ```

   Linux:

   ```bash
   mkdir -p "$HOME/.claude/skills" && xdg-open "$HOME/.claude/skills"
   ```

6. Drag the `stream-clip-maker` folder into the window that opened.
7. Check it. The folder you moved must directly contain `.claude-plugin`.

   ```bash
   ls "$HOME/.claude/skills/stream-clip-maker/.claude-plugin"
   ```

   You should see `marketplace.json` and `plugin.json`. If you see "No such file", there may be one folder too many inside. Move the inner folder up.

8. Close Claude completely and open it again.

### The terminal way (instead of the folder)

Only for people who use Claude Code in a terminal. **Use one way, not both.** You need Git.

1. Do the install steps above for your system, but **skip** the `git clone` step and the doctor step.
2. Start Claude Code: type `claude` and press Enter. If you do not have it yet, see <https://code.claude.com/docs/en/setup>.
3. Type this and press Enter:

   ```text
   /plugin marketplace add HimanshuRajputt/stream-clip-maker
   ```

4. Type this and press Enter:

   ```text
   /plugin install stream-clip-maker@stream-clip-maker
   ```

5. If it says to run `/reload-plugins`, type that and press Enter.
6. Type `Run doctor with the make-clips skill` and press Enter.

## Your first test clip

This test needs no stream. It makes a small fake game video and builds one clip from it. It shows that your computer can do the job.

**Step 1. Make an empty folder for your clips.** In Terminal or PowerShell:

```bash
mkdir "$HOME/my-clips"
```

On Mac and Linux it prints nothing. On Windows it prints a few lines about the new folder. Both are fine. If it says the folder already exists, use that one.
The folder is in your home folder (the folder with your name).

**Step 2. Open that folder in Claude.**

1. Open the Claude app and click **Code**.
2. Start a new session.
3. In the row under the message box, pick **Local** (not Cloud).
4. Click the folder button next to it, then **Open folder…**.
5. Choose `my-clips`.

If you use Claude Code in a terminal instead, type `cd "$HOME/my-clips"`, press Enter, then type `claude` and press Enter.

**Step 3. Check that Claude can see the tool.** Type `/` in the message box. You should see `make-clips` in the list. Delete the `/` again.
If it is not there, see [Problems and fixes](#problems-and-fixes).

**Step 4. Ask for the test.** Type this and send it:

```text
Use the make-clips skill. Run doctor, then run demo.
```

Claude may ask if it can run a command. Read it, then allow it.

**Step 5. Open the clip.** Claude tells you where it is. It is `my-clips/streams/demo/out/demo.mp4`. Open it with your video player and turn the sound on.

**A good result looks like this.**

- The clip is upright and about 7.6 seconds long.
- At the top is a small drawn face. This stands for your face camera.
- Below it is a simple game picture: a sky, a ledge, and a red ball.
- A title box says "ONE SIMPLE JOB". Under it the words "Almost there" light up, one after the other.
- The ball rolls off the ledge. The picture stops and turns grey, with the text "Floor: oh no, not again".
- The ball falls and lands. The text says "Ball: I meant to do that".
- You hear a short ding with each text box, a low boom when the ball lands, and a sad two-note "womp" sound.
- Claude reports a number like `-14.0 LUFS`. LUFS is how loud the clip is. Between -16 and -13 is good.
- There are no lines that start with `warning`.

## Your first real clip

Before you start, record your stream on your computer. In OBS, look in **Settings, Output, Recording** to find the folder. A recording file is better than a YouTube link.

**Do not use `.ts` or `.flv` files.** They cannot be cut at the exact spot. In OBS, choose **File**, then **Remux Recordings**, and use the new MP4 or MKV file.

To copy the place of a file:

- **Mac:** right-click the file, hold the `Option` key, click **Copy … as Pathname**.
- **Windows:** right-click the file, click **Copy as path**. (On Windows 10, hold `Shift` while you right-click.)

Open your `my-clips` folder in Claude as above. Then just talk. This is an example. The game, the file and the jokes are made up.

> **You:** Make clips from my stream. The file is ~/Movies/friday.mkv
>
> **Claude:** I will check your computer first. *(runs doctor)* All good. Some questions, one at a time. Is this your own stream?
>
> **You:** Yes.
>
> **Claude:** What language do you speak on stream?
>
> **You:** English.
>
> **Claude:** Do you have a face camera on screen? Does it ever move?
>
> **You:** Yes, bottom right. It never moves.
>
> **Claude:** May I look at pictures from the stream? What I look at is sent to Anthropic, chat on screen too. Your camera can be blacked out.
>
> **You:** Yes, keep my camera black.
>
> **Claude:** *(adds the video)* It is 48 minutes long, with two sound tracks. Now I need the place of your camera. I can make a picture with a grid. It shows your face. May I open it, or will you read me the numbers?
>
> **You:** You can open it.
>
> **Claude:** *(saves the camera box)* Please open `camera-check.jpg`. The red line must go around your whole camera.
>
> **You:** It does.
>
> **Claude:** *(listens)* This makes about 20 sheets of pictures, about 2,700 tokens each. Shall I read them?
>
> **You:** Yes.
>
> **Claude:** Here are 6 moments:
> 1. 0:07:12 You open a door and walk into a lake.
> 2. 0:15:40 A goat pushes you off a bridge.
> 3. 0:22:05 Your cart rolls away without you.
> 4. ...
>
> Which ones do you want?
>
> **You:** 2 and 3.
>
> **Claude:** *(looks closely)* At 0:15:38 I think you say "easy, easy". Is that right?
>
> **You:** Yes.
>
> **Claude:** *(writes the plan, builds the clip, checks it)* Clip 1 is ready: `streams/friday/out/goat.mp4`. It opens with "the safe bridge crossing" and ends on "Goat: toll was one snack". Please watch it with sound.
>
> **You:** Good, but the freeze is too long.
>
> **Claude:** *(makes the freeze shorter and builds it again)* Done. Yes or no?
>
> **You:** Yes.
>
> **Claude:** *(writes what you liked in `TASTE.md`)*

You do not have to type any commands. Claude runs them.

## How to get good clips

1. Pick a moment with one strong thing you can **see**: a crash, a fall, an animal, a surprise.
2. One idea in each clip. 7 to 14 seconds. A person who never saw your stream must understand it.
3. The first title box has 3 to 5 words. It says what goes wrong, not what happens next.
4. The joke is a short line from someone in the scene, such as `Goat:` or `Me:`. Never explain the joke.
5. Cut every second where nothing new happens.
6. End on the joke. Stop right after it can be read. A last line that answers the first one works best.
7. Do not put two text boxes on screen at once. Do not cover what people need to see.
8. Captions show only what you really said. If Claude is not sure, it asks you.
9. Tell Claude what you remember: "I laughed a lot near the end when the cart rolled away." This helps more than anything.

**How Claude learns your taste.** Say yes or no to each clip, and say why. Claude writes it in a file called `TASTE.md` in your clips folder. It reads that file first next time. You can open the file and change it. Keep using the same folder, so Claude finds it.

Claude cannot hear sound. **You** must watch every clip with sound before you post it.

The tools give the same look for everyone. The quality of the moments and jokes depends on your stream and on Claude.

## Settings, commands and files

### Settings

You do not need to change anything. You can also ask Claude to change a setting for you.

The file `clipmaker.json` in your clips folder is made when you add your first stream.

| Setting | Normal value | What it does |
|---|---|---|
| `coverCamera` | `true` | Blacks out your face camera in the pictures Claude reads. `false` shows your face to Claude. |
| `keepClear` | `[]` | Areas where your game shows its own messages, so text is kept away. Each is `[top, bottom]`, from 0 to 1920 (the height of the clip). |
| `language` | `"auto"` | The language you speak: `"auto"`, or a short code like `"en"` or `"hi"`. |
| `model` | `"multilingual"` | The speech model: `"multilingual"`, or `"hinglish"` for Hindi mixed with English. |

There is an example in [`clipmaker.example.json`](skills/make-clips/examples/clipmaker.example.json).

Set for each stream:

- **Face camera:** `ruler <name> --set x,y,w,h`, or `ruler <name> --none` if you have none.
- **Sound tracks:** `get <file> --name <name> --clip-track 1 --voice-track 2`. Track numbers start at 1, as in OBS.

Extra settings for experts, set as environment variables (values your system gives to every program): `CLIPMAKER_FFMPEG`, `CLIPMAKER_FFPROBE`, `CLIPMAKER_WHISPER_CLI`, `CLIPMAKER_WHISPER_VAD`, `CLIPMAKER_YT_DLP`, `CLIPMAKER_DENO` (full path to a program), `CLIPMAKER_MODELS_DIR` (folder for speech models), `CLIPMAKER_ENCODER` (`libx264` or `h264_videotoolbox`), `CLIPMAKER_DEBUG=1` (more detail in errors).

### The ten commands

Claude runs these for you. To run one yourself, open a terminal **in your clips folder** and put the command at the end of this line:

```bash
node "$HOME/.claude/skills/stream-clip-maker/skills/make-clips/scripts/clip.mjs" doctor
```

(This path is for the folder install.)

| Command | What it does |
|---|---|
| `doctor` | Checks that everything needed is installed. |
| `setup [--model multilingual\|hinglish] [--download]` | Lists the speech models. Downloads them only with `--download`. |
| `get <file or link> --name <name> [--clip-track N] [--voice-track N] [--download]` | Adds a stream. A link is downloaded only with `--download`. |
| `listen <name>` | Writes down loudness and, if set up, the spoken words. |
| `sheets <name> [--from seconds] [--to seconds]` | Makes pictures of the whole stream, or of one part. |
| `ruler <name> [--at seconds] [--zoom x,y,w,h]`, `--set x,y,w,h`, `--none` | Finds and saves the face camera box. |
| `peek <name> <in> <out> [fps] [--show-camera]` | Looks closely at a few seconds (at most 120). |
| `make <name> [id ...]` | Builds clips from their plan files. |
| `look <name> <id> [fps] [--show-camera]` | Makes pictures of a finished clip to check it. |
| `demo` | Makes a test video and builds a clip from it. |

`<name>` is the short name you give a stream, such as `friday`. Words in `[ ]` are optional.

### Where your files are

```text
my-clips/                  your folder
  clipmaker.json           settings
  TASTE.md                 what you liked and did not like
  streams/friday/
    stream.json            facts about this video, and the camera box
    words.json             loudness and words
    sheets/  peek/  look/  pictures that Claude reads
    edits/                 the plan for each clip
    out/                   YOUR FINISHED CLIPS
```

- Your own recording is never copied, moved or changed.
- A video downloaded from YouTube is saved as `streams/<name>/source.mkv`.
- Speech models are in a folder called `.stream-clip-maker` in your home folder.
- You can delete the `streams/<name>` folder when you are done. Save your clips from `out` first.

## Problems and fixes

| What you see | What to do |
|---|---|
| `command not found: node` or `'node' is not recognized` | Install Node.js (see [Install](#install)). Then close and open Terminal and Claude. |
| `This needs Node 24 or newer. You have …` | Update Node.js. Mac: `brew upgrade node`. Windows: `winget upgrade OpenJS.NodeJS.LTS`. |
| `git` is `not found` or `not recognized` | Install Git, or use [the ZIP file](#no-git-download-a-zip-file). |
| `destination path … already exists and is not an empty directory` | It is downloaded already. See [Update](#update-and-remove). |
| `make-clips` is not in the `/` list | Run the `ls` check in [the ZIP part](#no-git-download-a-zip-file), step 7. Then quit Claude completely and open it again. Use a **Local** session. A work computer may block this. |
| Claude says it cannot find Node, but Terminal can | Quit Claude completely and open it again. |
| `MISSING   ffmpeg` | Do the line that doctor prints at the end. |
| `found …, but it cannot draw text` | You have a small ffmpeg. Mac: `brew install ffmpeg-full`. Windows: `winget install Gyan.FFmpeg`. |
| `the test render failed:` | Your ffmpeg is too old or not full. Install a newer one with the line doctor prints. |
| `… is your home folder. Open Claude in a new empty folder for your clips.` | Make a new folder, such as `my-clips`, and open that in Claude. The same fix works for "a whole drive" and "inside the plugin". |
| `I cannot find the file …` | Copy the place of the file again. Put it in quotes. |
| `I cannot find … Is the disk connected?` | Your recording was moved. Plug in the disk, or move the file back. |
| `This video is upright` or `almost square` | Use a wide (landscape) recording of your stream. |
| `This video is only … pixels high` | The video must be at least 480 pixels high. |
| `this video is HDR` | The clip may look pale. Record in SDR next time. |
| `The name "…" is already used` | Pick another name. |
| `This kind of file cannot be cut exactly` | You gave a `.ts` or `.flv` file. In OBS, choose **File**, then **Remux Recordings**, and use the new file. |
| `The video has changed since it was added` | Ask Claude to add it again with `get`, using the same name. Then check where your camera is. |
| `… has the box …. If the camera is in the same place, run: …` | Not an error. Tell Claude if your camera is still in the same place. |
| `… is a link to another place, so nothing was done` | A folder inside `streams` is a shortcut to somewhere else. Use a real folder. Your video itself can be anywhere. |
| `The face camera of "…" is not set yet` | Tell Claude where your camera is, or that you have none. |
| `The stream was not listened to yet` | Ask Claude to run `listen` first. |
| `No transcript, because this is missing: …` | Not an error. Everything works without it. Install the extras, or type your words for Claude. |
| `Not enough room` | Delete old files. Then try again. |
| `This stream is still live` or `YouTube is still preparing this stream` | Wait, then try again. |
| `YouTube asked for a robot check`, `This video is private`, or members or age limit | Download the video yourself in YouTube Studio, and give Claude that file. |
| `yt-dlp is too old for YouTube` | Mac: `brew upgrade yt-dlp`. Windows: `winget upgrade yt-dlp.yt-dlp`. |
| `There is no picture in this range` | The picture of the recording ends before that time. Use an earlier time. |
| `the picture ends before this time; use an earlier one` | Ask Claude to use an earlier time in the clip. |
| `warning: … shows for … s; … words need about … s` | A text box is too short to read. Ask Claude to fix it. |
| `the face camera is inside the game picture; change gameX` | Ask Claude to move the game picture sideways. |
| `I do not know where the face camera is in this clip` or `The camera box has changed` | Ask Claude to run `make` again. |
| Text covers a message of your game | Tell Claude where the message shows. It can keep that area clear. |
| Something else | Copy the whole message to Claude and ask what it means. |

## Privacy

**Stays on your computer**

- Your video and its sound. This tool never uploads them.
- The speech-to-words step. It runs on your computer.
- Your finished clips.

**Is sent to Anthropic** (the company that makes Claude), because Claude reads it

- What you type to Claude.
- The pictures Claude opens: the sheets, close looks, and checks of clips. Game chat and anything else on screen is in them.
- The words written down from your stream, and the hint list.
- What the commands print. This can include file names, folder names (often your computer user name), and your YouTube title and channel name.

Anthropic's privacy rules for your plan apply to this.

**Your face**

- Normally your face camera is a black box in the pictures Claude reads.
- A box from another stream or an older file is never used by itself. Claude asks you first.
- When you change the box, the old pictures of that stream are deleted. Pictures that showed your face are deleted the next time a covered one is made.
- The box does not move. If your camera moves, gets bigger, or fills the screen, your face shows at those moments. Tell Claude, or say that it may not look at pictures.
- The camera setup pictures (`ruler.jpg`, `camera-check.jpg`) **do** show your face. Claude asks before it opens them. You can read the numbers to Claude instead.
- With `coverCamera: false`, or `--show-camera`, Claude sees your face.
- Your finished clip shows your face. Claude's checks cover it.

**The internet**

The scripts of this tool use the internet only in two cases, and only after you agree:

- to download your video from YouTube (yt-dlp), and to ask YouTube about its title and size;
- to download a speech model from Hugging Face (a website that hosts models).

**Nothing is posted.** The tool cannot post.

**No connection to the author.** The tool has no account, no server and no tracking. The person who wrote it cannot see your computer, your streams or your clips. The code is in this folder, and you can read it.

## Rules

- **Only your own streams.** Do not clip other people's videos.
- **Music.** A song in your recording can get your clip blocked. The tool adds no music. Add a song inside YouTube, TikTok or Instagram, from their own list, when you post.
- **Films and TV.** Do not put clips of films, shows or other people's videos in your clips.
- **Other people.** Ask friends before you post their voice or face.
- **Jokes.** No jokes about real people, religion, caste, race, gender, bodies, or bystanders being hurt.

You are responsible for what you post.

## Update and remove

### Update

**Folder install with Git:**

```bash
git -C "$HOME/.claude/skills/stream-clip-maker" pull
```

You should see new files listed, or `Already up to date.` Then close and open Claude.

**ZIP install:** delete the old `stream-clip-maker` folder and do the ZIP steps again.

**Terminal way:** in Claude Code type `/plugin`, open **Marketplaces**, choose `stream-clip-maker`, then **Update marketplace**.

Your clips folder is not touched by an update.

### Remove

**Folder install (Git or ZIP):** open the skills folder, then move `stream-clip-maker` to the Trash.

Mac:

```bash
open "$HOME/.claude/skills"
```

Windows:

```powershell
explorer "$HOME\.claude\skills"
```

Linux:

```bash
xdg-open "$HOME/.claude/skills"
```

**Terminal way:** in Claude Code, type these two lines, one at a time:

```text
/plugin uninstall stream-clip-maker@stream-clip-maker
```

```text
/plugin marketplace remove stream-clip-maker
```

To remove everything, also delete the folder `.stream-clip-maker` in your home folder (speech models) and your clips folders.

## What is tested

This table says what is really checked (1 January 2027). "Made-up video" means a fake test video, not a real stream.

| What | Mac | Windows | Linux |
|---|---|---|---|
| Automatic tests with made-up video | Passed on one Mac (Apple chip, macOS 15, Node 24, ffmpeg 9.1), and on GitHub's Mac | Passed on GitHub's Windows computer. A few tests that need fake programs are skipped there | Passed on GitHub's Ubuntu computer |
| `doctor` and the `demo` clip | Passed on both | Passed on GitHub's computer | Passed on GitHub's computer |
| Three clips from one real stream (48 minutes, 1080p, 60 frames a second) | Built. Same picture and sound as clips the streamer had approved before | Not tested yet | Not tested yet |
| Both ways to install from GitHub | Worked in a clean test folder, with Node.js and ffmpeg already installed | Not tested yet | Not tested yet |
| Install on a brand-new computer, following this page | Not done yet | Not done yet | Not done yet |

Not tested on any system yet:

- Finding moments in a new real stream with this version, from start to end.
- A full session, from a new install to a finished clip, by a new user.
- Whether the permission settings of the skill save you questions.
- The multilingual speech model.
- Downloading a real video from YouTube with this version.
- The Windows zip of whisper.cpp.
- Recordings that are not 1080p at 60 frames a second were tried only with made-up video, or not at all. 4K speed and HDR video are not tried.
- Streams longer than about 50 minutes.
- The look without a face camera, and a 4:3 webcam: no streamer has judged them.
- The oldest ffmpeg version that works. We think it is 5.1.

## Licence and thanks

The code is under the [MIT licence](LICENSE). You can use, change and share it.

The font is **Anton**, under the SIL Open Font License. Speech models and programs have their own licences. See [THIRD_PARTY.md](THIRD_PARTY.md).

Thanks to the people who make ffmpeg, libass, FreeType, whisper.cpp, Silero VAD, yt-dlp, Deno, Node.js and the Anton font.
