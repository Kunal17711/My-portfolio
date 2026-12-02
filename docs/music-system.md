# Continuous music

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

The player reads the native audio clock on `timeupdate`/seek. Binary search
selects a cue. At most two word elements are reused behind the project cards;
text changes only at cue changes. The owner's later caption request uses a
readable shaded caption treatment above the floating canvas, with pointer events
disabled so dragging and pinch gestures pass through. No animation loop or audio analyser is used.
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
