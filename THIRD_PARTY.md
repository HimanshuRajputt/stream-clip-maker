# Third-party material

The code of this project is under the [MIT licence](LICENSE). The things below belong to other people
and keep their own licences.

## Shipped in this repository

| What | Where | Licence |
|---|---|---|
| Anton font. Copyright 2020 The Anton Project Authors (https://github.com/googlefonts/AntonFont) | `skills/make-clips/assets/fonts/Anton-Regular.ttf` | SIL Open Font License 1.1, in [`Anton-OFL.txt`](skills/make-clips/assets/fonts/Anton-OFL.txt) |

## Downloaded only if you ask for it

These speech models are **not** part of this repository. `setup --download` fetches them from
Hugging Face, from a fixed version of each repository, and checks the file.

| File | From | Licence |
|---|---|---|
| `ggml-large-v3-turbo-q5_0.bin` | [ggerganov/whisper.cpp](https://huggingface.co/ggerganov/whisper.cpp) (OpenAI Whisper large-v3-turbo) | MIT |
| `ggml-apex-hinglish-q8_0.bin` | [gouravg8/gtm-hi2hing-ggml](https://huggingface.co/gouravg8/gtm-hi2hing-ggml), made from [Oriserve/Whisper-Hindi2Hinglish-Apex](https://huggingface.co/Oriserve/Whisper-Hindi2Hinglish-Apex) | Apache-2.0 |
| `ggml-silero-v6.2.0.bin` (Silero VAD) | [ggml-org/whisper-vad](https://huggingface.co/ggml-org/whisper-vad) | MIT |

## Programs you install yourself

The scripts run these programs. None of them is shipped here.

| Program | Licence |
|---|---|
| [Node.js](https://nodejs.org) | MIT |
| [ffmpeg](https://ffmpeg.org), with libass and FreeType | LGPL or GPL, depending on how it was built |
| [whisper.cpp](https://github.com/ggml-org/whisper.cpp) | MIT |
| [yt-dlp](https://github.com/yt-dlp/yt-dlp) | Unlicense |
| [Deno](https://deno.com) | MIT |
