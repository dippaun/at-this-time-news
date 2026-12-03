# AI anchor reel (optional)

A 1080x1920 (9:16), 30 fps H.264 + AAC news reel for one story. The layout is:

* the story photo in a rounded "video window" with a slow Ken Burns move;
* a fictional AI presenter, cut out and lip-synced to Gujarati speech, standing in front of a blurred studio backdrop;
* the AT THIS TIME mark, a location pill, a red lower-third headline, a scrolling ticker and burned-in Gujarati captions.

The news source is never named, neither on screen nor in the script.

## Run

```bash
tools/anchor-reel/setup.sh   # one time: CPU torch, Wav2Lip and ~0.9 GB of weights
tools/anchor-reel/venv/bin/python tools/anchor-reel/make_reel.py --story-id 4942 --out out/anchor-4942.mp4 --stills 1,8,20
```

The tool can also run in CI: **Actions → anchor-reel → Run workflow** with a story id, and the MP4 comes back as a build artifact. It is manual only, so the 15-minute Pages cycle is not affected.

## How the pipeline works

1. **Script.** Gemini (free tier) writes a 55-85-word Gujarati anchor script, a headline and ticker lines from the story and article facts only. If Gemini is unavailable, an extractive script is built from the headline and summary instead.
2. **Voice** (`tts.py`, pluggable):
   * ElevenLabs is used when `ELEVENLABS_API_KEY` is set and the account has enough characters left. The model is `eleven_v3` and the default voice is Kanika (`ELEVENLABS_VOICE_ID`). Library voices such as Kanika need a paid plan; free accounts can only use premade or designed voices.
   * Otherwise the free edge-tts voice `gu-IN-DhwaniNeural` is used. Set `EDGE_VOICE=gu-IN-NiranjanNeural` for a male voice.
   * `python tts.py audition` renders the same Gujarati line with every shortlisted ElevenLabs voice.
3. **Lip-sync.** Wav2Lip GAN runs on `assets/anchor-female.png`, a fictional presenter generated with Pollinations FLUX; it is not a real person.
4. **Face restore.** GFPGAN 1.4 (ONNX) restores the face on every frame and blends it back with a feathered mask.
5. **Composite.** `compose.py` builds the final frame using the fonts from `public/fonts`.

On 8 CPU cores, a 37-second reel takes about 1-2 min for lip-sync, 9-13 min for face restore and 3 min for the composite.
