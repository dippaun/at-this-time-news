# AI anchor reel (optional)

Two modes: a **daily bulletin** (several stories, 70-100 s) and a **single-story reel**.

## Daily bulletin (`--bulletin`)

**Default (v3, Kalavad daily):** with no `--stories`, the bulletin covers the latest strict-Kalavad stories (Kalavad-primary, 300+ chars of
article text, real photos only: no AI covers, no site banners), 4-6 of them, from the latest day and then older days until there are `--count`.
Layout = design v3 (`DESIGN-V3.md`): crimson shard background, yellow kicker + white hook header per story, the story's photos with Ken Burns
and crossfades in the rounded white frame, `n/N` chip, and the AI reporter (Wav2Lip + GFPGAN, matte cut-out) as a picture-in-picture presenter
in the bottom-left, standing on the frame's bottom edge with an "AI રિપોર્ટર" name strip. The bottom 360 px stay empty for the Instagram UI.
Opener / closer: "કાલાવડ ના આજના સમાચાર" + date, CTA to follow @at_this_time_jasdan. `BULLETIN_STYLE=v2` and `BULLETIN_MODE=top` restore the old look and the old mixed story pick.

```bash
# auto-pick today's top 5 (last 36 h, real publisher photos, Rajkot/agri first, one Kalavad-primary story if any)
tools/anchor-reel/venv/bin/python tools/anchor-reel/make_reel.py --bulletin --out out/bulletin.mp4
# explicit stories, in this order (ids as in /story/<id>/ on the site)
tools/anchor-reel/venv/bin/python tools/anchor-reel/make_reel.py --bulletin --stories 4487,4486,4809,4968,4909 --out out/bulletin.mp4
```

Timeline: a 3.6 s animated bumper (AT THIS TIME MEDIA – આજના મુખ્ય સમાચાર + date), the anchor greeting, then one segment per story, and an outro with the handle. Each story segment has a counter chip (n/N), a category tab, a lower third, the photo with a Ken Burns move, speech-timed Gujarati captions and a wipe transition. A ticker runs throughout. Music is a self-synthesised bed that ducks under the speech, and the final mix is loudness-normalised to -14 LUFS.

Rules (in `bulletin.py`):

* **Real photos only.** Crime, sexual-violence, suicide and accident stories are skipped, and so are videos and vlogs.
* **Kalavad-primary only.** A story is tagged and pilled કાલાવડ only when Kalavad is the primary subject: `items.kprimary=1` from the watcher, or the headline/lead heuristic. Passing mentions get their own place (for example જામનગર).
* **Every spoken line has a verbatim quote.** Gemini must return a quote copied from the original article for each spoken line. Lines whose quote is not found in the fetched article are dropped. The fallback is extractive, using verbatim article sentences. A fact-check table (`<out>-factcheck.md`) is written next to the MP4.
* **No source names.** The news source is never named. There are no accused or private names, and numbers are spoken as words.

The voice is Gemini TTS (`gemini-2.5-flash-preview-tts`, voice `GEMINI_VOICE=Kore`, free tier), rendered per segment. edge-tts is the fallback. The presenter is `assets/anchor-female-v2.png`, a fictional FLUX.1-schnell portrait and not a real person. Wav2Lip handles lip-sync and GFPGAN restores the face crop only, in parallel workers (`RESTORE_WORKERS`). Blinks, speech-driven head motion and breathing are added procedurally by `bulletin_compose.py`.

Outputs are `<out>.mp4`, `<out>-still-*.jpg`, `<out>-contact.jpg` and `<out>-factcheck.md`.

CI: run **Actions → anchor-reel** with `stories` set to explicit ids, or leave `stories` and `story_id` empty to get the auto daily bulletin. With a `tag`, the MP4 becomes the release asset `releases/download/<tag>/reel.mp4`. Every bulletin also replaces `releases/download/anchor-bulletin-latest/bulletin.mp4`, which is a fixed URL.

## Single-story reel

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
