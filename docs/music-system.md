# Continuous music and cinematic background lyrics

The owner confirmed publication/streaming rights for the three supplied tracks
and display rights on 2 December 2026. The owner then requested automatic song
captions and restored the original paragraph before the music invitation.
The supplied songs were transcribed in a one-time server-side preparation step,
with independent decoding windows used to check word/timing agreement. V3 also
uses offline small.en and a local vocal-isolation analysis pass. Low-confidence
and instrumental hallucinations are omitted. These remain partial automatic
captions, not an official or human-verified lyric transcript. Nothing is transcribed
in the visitor's browser, and the site's AI backend is unchanged.

For Dancin, the owner additionally authorized a web search for corrected text.
Wording was cross-checked against the explicitly LyricFind-licensed
[reference](https://www.paroles-musique.com/paroles-Aaron-Smith-Dancin-lyrics,p8597300),
then forced-aligned independently against the supplied mix and the offline vocal
stem. No web LRC timestamps or replacement audio were used: this file has a long
video intro and its vocal sequence differs from ordinary release timestamps.
The resulting file has 73 aligned vocal lines / 375 words. These are automatic
audio-conditioned timing estimates, with dual-source differences in the audit,
rather than a claim of perfect human-certified word alignment.

`music-controller.js` owns the sole persistent `#audio` element. Its fixed order
is `audiio1.mp3`, `audiio2.mp3`, `audio3.mp3`, then the first track again. The
original green CRT paragraph types using one Text node, then fades into the
headphones invitation. Escape skips the paragraph; a second Escape chooses NO.
YES
invokes native play inside the visitor's click; NO leaves the element without a
source. A saved volume is restored, but a saved preference never bypasses consent.
Native buffering downloads only the current song. On a known fast connection,
one optional 64 KiB range request prepares the next file in its final 12 seconds.
This work is cancelled when paused, disabled or switched. No extra Audio element
or decoded application buffers are created. Native MP3 transitions are not
guaranteed sample-accurate; the recordings' original silence/fades are retained.

Delivery assets contain the same decoded PCM as the supplied files. Only
embedded artwork/metadata was removed by FFmpeg stream copy. The supplied files
remain intact in the original `E:\Kunal-Builds\assets\audio` directory.

## Supplying timed text

Edit the corresponding `assets/lyrics/audio1.json`, `audio2.json` or `audio3.json`.
V3 has `version:3`, the exact `trackId`, `approved:true`, actual `duration`, the
SHA256 of the matching delivery MP3, and sorted nonoverlapping `segments` in
seconds. Segment types are `vocal`, `instrumental` and `unknown`. Vocals include
authorized `text` and optional `words`. Instrumental segments require explicit
`evidence.method` and `evidence.verified:true`; missing words never prove that a
section is instrumental. Unknown intervals contain no invented text or dots.
Endpoints are exclusive and cannot exceed the audio duration. Mismatched track,
audio hash, duration or invalid intervals fail closed while music keeps playing.
Every lyric is inserted as Text-node data, never HTML. Legacy cue files still
parse but never infer instrumental sections from their gaps.

Optional `words` entries contain independently prepared automatic timing
estimates. Their text must reconstruct the phrase and bounds must validate.
One to four words share a composition, based on actual duration, gaps and text
length; no word timings are interpolated. The final visible word can hold across
a gap up to 320ms to prevent flicker. Longer unclassified gaps remain blank.
Offline full-mix RMS percentiles are decorative intensity hints. Section IDs
are explicitly 32-second indexing blocks, not asserted chorus/emotion labels.
No beat timings are invented. Human certification of transcription/timing is
separate from browser audio-clock synchronization.

The player reads the native audio clock on `timeupdate`/seek. Binary search
selects a cue. One bounded timeout near a cue boundary supplements native media
events; every callback rereads `audio.currentTime`. Waiting/buffering, pause,
hidden tabs and inactive screens cancel that scheduling. A stalled clock never
spins an independent timer.

The presentation module and its stylesheet are dynamically loaded only after
music consent and approved timing data. Archivo Black is hosted as WOFF2,
exclusively under the `CinematicDisplay` family. Its SIL OFL license accompanies
the font in `assets/fonts/Archivo-Black-OFL.txt`; the source is the
[Google Fonts Archivo Black package](https://github.com/google/fonts/tree/main/ofl/archivoblack).
Silent visits request neither this module/stylesheet nor its font.

`#cinematicLyricsLayer` is a direct child of the isolated CRT `#screen`, outside
the draggable `#world`. Existing pointer illumination is at z=2; lyrics use z=3
and the complete project viewport uses z=4. The existing glass/scanline/vignette
layers remain at 20–23, branding/navigation at 30/35, music at 46, and the AI root
outside the scene at 180. Cards and video therefore always occlude the lettering.

Two reused phrase containers each allocate at most twelve reusable text pieces.
The twelve presets are impact, outline, echo, sliced, vertical, mixed scale,
extended, skewed, gradient, editorial, character reveal and masked reveal. Echo
and slicing use at most three pieces; short character reveals use at most twelve.
Transforms and opacity animate through finite native Web Animations. Masks are
static, gradients never animate, completed animations are cancelled and removed
from the active set. Font-derived advance widths fit phrases without a per-frame
layout measurement. At the owner's visual refinement request, all phrase words
stay on one baseline at a smaller size. The whole line fits the safe width around
its anchor; mixed-scale and editorial tokens are arranged in a row. Existing
entrance, slicing, echo, outline, rotation and character animations remain.

Instrumentals have three background dots, with CSS-only 1500ms sequential scale
and opacity pulses. They hide immediately at vocals and stop on pause, unknown
state, inactive home, hidden tabs and AI expansion. Buffering is a separate
inactive state and never pretends to be an instrumental. There is no caption
box, heavy framework, blur, audio analyser or additional WebGL context. The layer
has `pointer-events:none` and `aria-hidden:true`. Compositions update at cue/state
changes, never on every frame.

The high/balanced/low quality governor measures bounded 1.2-second frame bursts
(at most 72 callbacks, at least 12 seconds apart). Two sustained slow samples
lower quality; recovery needs four good samples and a 45-second cooldown.
Balanced mode reduces echo/slice pieces; low mode uses a single piece with simple
fades. Reduced motion removes entrance motion and dot pulsing. Measurements stop
with inactive visuals; no permanent profiling loop runs. Audio timing and audio
quality are never changed by this governor. Native animation instances, resize
observers, media-query listeners and scheduling are cleaned up on disposal.

The reference study used public MIT Codrops sources (TextCharacterAnimations,
RepetitiveTypography, SlicedTextEffect, TextClipScroll and
OnScrollTypographyAnimations), isolated outside this repository. Suitable
techniques were implemented independently; none of their GSAP, SplitText,
Lenis, WebGL code or dependencies is shipped. Study evidence and source licenses
are recorded with the release report on E:.
Internal pages, the assistant and hidden tabs suspend text selection. Returning
resynchronizes with the current media position. The build hashes cue files and
all three audio assets with their final bytes.
Aborted requests also carry a track-generation guard, so a late old-track
response cannot overwrite a new timeline even if transport cancellation races.

## Controls and lifecycle

All controls delegate to `window.KB_MUSIC`: `play`, `pause`, `disable`, `next`,
`previous`, `seek`, `setVolume`, `suspend`, `resume`, `getState`, `subscribe`,
and `dispose`. Subscriptions return a cleanup function. The music panel invokes
it on close/replacement. Track changes register no new listeners. Video sound
and TV power use named holds; a visitor pause cancels any automatic resumption.
Unavailable files are each attempted once per explicit attempt, then the player
stops with a retry message. Browser autoplay denial requires another visitor tap.

The persistent home router reuses the existing Contact HTML in an isolated
shadow-root view. This avoids a full document navigation without changing its
standalone SEO route. Audio is unaffected by any internal view or assistant.

## Validation

Run `npm run test:music`, `npm run test:build`, `npm run test:ai`, then
`KB_PUBLIC_URL=https://heyitskunal.vercel.app npm run build` using the shell's
environment-variable syntax. Real browser playback, natural complete-cycle,
mobile interaction profiling and cold-cache Lighthouse evidence accompany the
release report outside the public output. Unit tests do not substitute for
native media decoding and actual playback tests.
