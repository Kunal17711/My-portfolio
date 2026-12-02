# Continuous music and cinematic background lyrics

The owner confirmed publication/streaming rights for the three supplied tracks
and display rights on 2 December 2026. The owner then requested automatic song
captions and restored the original paragraph before the music invitation.
The supplied songs were transcribed in a one-time server-side preparation step,
with a second transcription used to check word/timing agreement. Low-confidence
and instrumental hallucinations are omitted; high-confidence primary words can
be retained despite a second-pass disagreement. These are partial automatic
captions, not an official or human-verified lyric transcript. Nothing is transcribed
in the visitor's browser, and the site's AI backend is unchanged.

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

Edit the corresponding `assets/lyrics/audio1.json`, `audio2.json` or
`audio3.json`. Use its exact track ID, `approved: true`, and sorted,
nonoverlapping cues with `start` and `end` in seconds and `text` containing only
material approved for display. Cues must satisfy `0 <= start < end`; endpoints
are exclusive. Text is rendered with `textContent`, never HTML. Empty,
unapproved, malformed or mismatched configurations stay inactive.

Optional `words` entries retain the existing transcription's word timestamp
estimates. Their text must reconstruct the original line, and their bounds must
validate. The original line text and line intervals are preserved. Valid word
estimates produce one- or two-word visual groups; lines without usable word data
remain line-synchronized. No word timings are interpolated or invented.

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

Two reused text elements use deterministic center, left, right, full-width and
occasional rotated editorial compositions. Static grey-beige gradient lettering,
60–260px responsive type and bounded opacity/transform animations replace the
foreground caption strip. There is no text background box, padding, border,
shadow, blur, per-frame script, audio analyser or new WebGL context. The layer
has `pointer-events:none` and `aria-hidden:true`. Text mutates only on cue changes.
Internal pages, the assistant and hidden tabs suspend text selection. Returning
resynchronizes with the current media position. The build hashes cue files and
all three audio assets with their final bytes.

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
