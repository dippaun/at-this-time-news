# AI anchor reel (optional)

Two modes: a **daily bulletin** (several stories, 70-100 s) and a **single-story reel**.

## Daily bulletin (`--bulletin`)

**Default (v3, Kalavad daily):** with no `--stories`, the bulletin covers the latest strict-Kalavad stories (Kalavad-primary, 300+ chars of
article text, real photos only: no AI covers, no site banners), 4-6 of them, from the latest day and then older days until there are `--count`.
Layout = design v3 (`DESIGN-V3.md`): crimson shard background, yellow kicker + white hook header per story, the story's photos with Ken Burns
and crossfades in the rounded white frame, `n/N` chip, and the AI reporter (Wav2Lip + GFPGAN, matte cut-out) as a picture-in-picture presenter
in the bottom-left, standing on the frame's bottom edge with an "AI રિપોર્ટર" name strip. The bottom 360 px stay empty for the Instagram UI.
Opener / closer: "કાલાવડ ના આજના સમાચાર" + date, CTA to follow @at_this_time_kalavad. `BULLETIN_STYLE=v2` and `BULLETIN_MODE=top` restore the old look and the old mixed story pick.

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

## Broadcast style (default since reel-broadcast-style)
Modelled on Gujarati TV news pacing. It uses none of any channel's audio or visuals. All of this is on by default, so scheduled runs and admin requests get it with no overrides:
* **Pauses:** the voice is unchanged (Dhwani +22%, +8Hz). Pauses inside a part are cut by type: ~0.08 s at commas and clauses (`EDGE_PAUSE_CLAUSE`) and ~0.20 s at sentence ends (`EDGE_PAUSE_SENTENCE`, from edge-tts sentence boundaries). Story breaks are 0.8 s (`REEL_GAP`), and the sting and wipe play there. `EDGE_PAUSE=0.13 REEL_GAP=0.2` restores the old uniform squeeze.
* **Music:** `music.py mix` plays one of 4 self-synthesised CC0 news beds (`assets/music`). The bed is picked by a hash of the story ids and the date, or by `REEL_MUSIC_BED=1..4`. It loops under the whole reel and is ducked about 18 dB under speech (`REEL_MUSIC_DUCK_DB`) and about 10 dB in gaps. It rises in the intro and the outro tail. It plays an intro hit, a whoosh/metal sting at every story break and an end button. The mix gets two-pass loudnorm to -14 LUFS, TP -1.5 dBFS (≤ -1 dBTP after AAC).
* **Visuals (v3):** each story is cut into shots of about 4 s (`shot_sec`). Shots rotate through the story's photos and framings (push-in, pan L/R, fit-on-blur, detail push, pull-out). Every story break gets a yellow/red/blue/white band wipe with a logo flash. A slide-in lower third (blue headline block plus a yellow place · date sub-line) and a scrolling "તાજા સમાચાર" ticker of the other headlines and the handle sit right of the anchor, so she never covers them. The greeting is an animated headline rundown (story count plus numbered headlines), and the bumper adds a band sweep and an "N મુખ્ય સમાચાર" chip.

## Reporter v2 (default for bulletins)
`REPORTER=v2` (default when `assets/presenter-v2/meta.json` exists; `REPORTER=v1` = old still portrait):
* **Base:** `assets/presenter-v2/base.mp4`, a 10 s seamless idle loop of the same fictional presenter (generated footage, not a real person)
  with natural blinks, small head moves and breathing, mouth closed. `prep_presenter.py raw.mp4` makes it: 25 fps loop, per-frame person alpha
  (`matte.mp4`, rembg u2net_human_seg, temporally smoothed) and per-frame landmarks + Wav2Lip face boxes (`meta.json`).
* **Lip-sync** (`lipsync_v2.py`): Wav2Lip GAN on the loop's frames (frame i uses base frame i mod N), with the mel window shifted 2 frames
  (`MEL_SHIFT`) so the mouth lands on the sound (measured lag 0 frames vs. 80 ms early before). Only a feathered lower-face region is
  kept; GFPGAN 1.4 re-details it on the aligned 512 px crop and it is colour-matched and blended onto the pristine filmed frame, so eyes, skin,
  hair and blinks stay real footage. Output: `anchor_talk.mp4` + `anchor_talk-matte.mp4` (same frames).
* The compositor uses the per-frame alpha and skips the procedural blink/head-motion (the footage has its own).
* Evaluated and not used: MuseTalk (CPU-only box and 4-core Actions runners: ~1-1.5 s/frame for the UNet+VAE, i.e. 1-2 h per bulletin, and
  its mmcv/mmpose stack does not install on Python 3.13), LatentSync (diffusion, GPU only), SadTalker (3DMM warping of a still: softer, rubbery face).

## Script accuracy
Per story, Gemini (Claude fallback when `ANTHROPIC_API_KEY` is set, then extractive) writes 2-4 natural spoken-Gujarati lines. Each line must
carry a verbatim quote from the article; a line is dropped unless its quote is found in the article, every number it says appears in its quote
digit-for-digit, and at least 45% of its words come from the quote. Numbers stay as digits on screen and in the fact-check, and are turned
into Gujarati words only for the voice (`speakable()`: Indian grouping, dates, ₹, decimals).

## Post-render hooks: footer ad band and end card
The bulletin frame (photo window + AI reporter) ends at y=1560, so the bottom of the 1080x1920 canvas is free for overlays.
anchor-reel.yml runs these on `out/reel.mp4` after the render and before the release, in this order; each one never fails the reel:
1. **Ad footer** - `node scripts/ad-reel.mjs claim <tag>` (Ads module) pastes the advertiser's 1080x230 band at y=1600 and counts it
   after the release is published (`confirm ok|fail`).
2. **End card** - `scripts/mandi-endcard.mjs --append out/reel.mp4` appends the mandi-rates card (input `mandi_endcard`, per admin
   request via `reel_requests.mandi_endcard`). Any other end card can be appended the same way: write `out/reel.mp4` in place,
   keep 1080x1920 / 30 fps / AAC; the ready report reads the final duration with ffprobe.

In-render alternative: `REEL_FOOTER_IMAGE=<path or https URL>` (optional `REEL_FOOTER_Y`) draws a band on every frame inside
`bulletin_compose.py` (`job['footer']`, scaled to 1080 wide, bottom-anchored). Not wired in CI, so the Ads step stays the single source.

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

## Reporter v3: desk studio anchor + news-anchor voice flow
- **Look** (`REPORTER=v3`, repo variable `REEL_REPORTER=v3` in Actions): an original, fictional Gujarati woman anchor seated at a glossy desk behind a laptop
  whose lid carries the AT THIS TIME KALAVAD logo, crimson studio backdrop (generated still → generated 12 s idle loop with real blinks / head moves).
  `assets/presenter-v3/` was made with `PRESENTER_FRAME=box prep_presenter.py idle.mp4 assets/presenter-v3`: no cut-out, it is shown as a rounded
  "studio window" (white rim + shadow) bottom-left of the v3 frame. Lip-sync = the v2 path (`lipsync_v2.py`: Wav2Lip GAN on the loop, mouth-region
  blend + GFPGAN, 80 ms mel shift).
- **Voice flow** (`ANCHOR_FLOW=1`, default): spoken bridges before each story (`સૌથી પહેલા, …ના સમાચાર.` / `હવે વાત કરીએ …ની.`), 0.75 s story
  pauses, 0.45 s after the opening line, 0.34 s between sentences, script-writer pause markers `‖` (0.24 s). edge-tts voices every sentence on its
  own with a per-role rate/pitch (`tts.EDGE_PROSODY`: energetic greet, measured number lines, steady lower close); Gemini TTS gets a role direction
  per part (`tts.GEMINI_ROLE`: "read as a Gujarati TV news anchor …, stress numbers and place names …"). `ANCHOR_FLOW=0` = old flat read.

### v4 (cut-out reporter, plain anchor voice)
- Reporter: `PRESENTER_FRAME=cutout prep_presenter.py` (rembg `u2net`, static laptop + desk-ledge union, 5-frame temporal smoothing, soft edge) -> person + laptop + desk on a transparent
  matte, drawn small (440 px tall, about a third of the frame width) in the bottom-left corner of the media area with a soft shadow; captions stay at the top of the media area, the intro/outro
  cards are lifted above her (`lift_cards`). v2 and the box variant are still available (`REEL_REPORTER=v2`).
- Voice: edge-tts gu-IN-DhwaniNeural, one voice, `EDGE_RATE` (default +12%), every sentence voiced on its own, 0.30 s between sentences, 0.6 s between stories, no pitch tricks.
  `TTS_PROVIDER=gemini` opts into the free Gemini TTS (role-directed). Latin acronyms (SOG, PSI ...) are spoken as Gujarati letters (`ACRONYMS`).

### v5 (first-reel voice flow, no name strip)
- Voice = the very first anchor reel's recipe (edge-tts gu-IN-DhwaniNeural, +12%, ONE call per bulletin part so sentences flow), plus a small thinning/brightening: `EDGE_PITCH` (+8Hz) and a light treble shelf.
  The engine pads sentences with up to 4-5 s of dead air; every silence > 0.4 s is squeezed to 0.28 s (`seg_audio`) and edge's own sentence marks are remapped for caption timing. Gap between stories 0.35 s.
- Fused Gujarati acronyms (એસઓજી ...) are spelled out (`GU_ACRONYMS`) - the voice goes silent on them otherwise.
- Script lines: <= 17 words, no named individuals, first line = the main news. The AI રિપોર્ટર name strip is removed for the cut-out reporter (the KALAVAD laptop logo stays).
