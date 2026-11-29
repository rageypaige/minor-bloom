# Minor Bloom

*music, rendered in light.*

Minor Bloom listens to a song and draws it as a single flowing line of light
on a deep aubergine ground. The line follows the music as it plays, and you
can keep a still of any moment.

Live at [paigelatimer.ca/minor-bloom](https://paigelatimer.ca/minor-bloom/).

## How to use it

1. Open the page in a recent browser (Chrome, Edge, Safari or Firefox).
2. Choose how it should listen:
   - **listen to a tab** (computers, Chrome or Edge). Play your song in
     another tab (YouTube, or the Spotify web player at open.spotify.com),
     click this, pick that tab and switch on **Share tab audio**. On Windows
     you can share your **entire screen** with **Share system audio** on
     instead, which works with desktop apps.
   - **microphone**, to listen to music playing in the room.
   - **audio file**, to play a song saved on your device.

   Not sure what to play? The start screen suggests one of Paige's favourite
   songs, picked at random each visit. Clicking it opens the song on YouTube
   in a new tab; play it there, come back and choose **listen to a tab**.
3. Keep the Minor Bloom window visible while you listen. Browsers pause
   pages hidden in background tabs, so put the windows side by side or start
   the song and switch back.
4. **save** keeps the moment you tap it, then asks what you're listening to
   (optional, and filled in already if Minor Bloom knows it). Press Enter or
   **save** to download the still. The music keeps playing.
5. When the song ends (or you click **finish**, or stop sharing), you get
   the last moment to name and save.

**On a phone:** phones don't let websites hear other apps, so Minor Bloom
can't listen to music playing on the same phone. Play the song on another
speaker or computer and choose **microphone**, or pick a song saved on the
phone with **audio file**.

## What you'll see

- **Silky threads of light.** Each wave is a sheet of many fine threads,
  made of tens of thousands of particles streaming along it, with a
  brighter core strand running through it and a soft veil of light around
  it. Its colour shifts gently along its length, and high frequencies
  sparkle as tiny twinkling specks of dust drifting off it.
- **It moves like a drawn line.** Its backbone rises and falls freely along
  its length, like a string, so it keeps finding new shapes. Calm, sparse
  music lets it relax toward a gentle, nearly straight line; energetic,
  changing music swings and folds it, turns it and moves it around the
  screen. Strong beats send a gentle swell along it. Every change eases in
  over seconds, so it never jumps.
- **One line becomes two.** Every song starts as a single line. When the
  music grows more intense, a second current gradually parts from the
  first and runs alongside it, in its own colour, and merges back after a
  long calm passage.
- **The two currents intertwine with the music.** While the music is calm
  they flow independently with generous space between them. As it becomes
  active, layered and rich, they draw together, cross, wind around each
  other and partly overlap, their colours mixing where they meet; as it
  softens they gently part again. How engaged they are comes only from the
  music: sustained energy (against the song's own peak), rhythmic density,
  spectral richness and change in intensity, with a calm threshold so they
  don't flicker between states.
- **Colour follows the harmony**, on Paige's ink palette: minor-leaning
  music sits in petrol ink and storm blue, in-between harmony in bruised
  plum and black cherry, major-leaning music in copper rose and tarnished
  gold. Chords move the colour along the palette. (Minor is not darker,
  major is not brighter: harmony changes the colour, never the light.)
- **Quiet music stays quiet.** In silence the line thins to a faint thread
  that keeps slowly bobbing, and fills back out when the music returns.

`?look=classic` shows the earlier look (coarser strands, no colour
gradient or sparkle).

## How it reads the music

The analysis (`js/listener.js`) measures loudness, bass, mid and high
frequencies, brightness, key, chords, tempo, beats and melody, each against
the song's own levels so differently mastered songs behave alike. From
these, six sustained dimensions are smoothed over seconds, with a share of
each song's running average so every song settles into a recognisable
landscape of its own:

| Dimension | What it shapes |
| --- | --- |
| Harmonic character (major/minor, tonal brightness) | Colour |
| Energy (loudness against the song, drive, fullness) | How far the line swings, how bright it is, how far it spreads |
| Rhythmic activity | How often beats pluck it; how quickly its shape moves |
| Harmonic tension (poor chord fit, distant chords) | How deeply it folds |
| Texture (fullness, shimmer) | How full and layered the light is |
| Dynamic variation (how much the music is changing) | How quickly the composition transforms and turns |

The mood words and key in the corner are a poetic reading of the same
dimensions; they don't choose anything visual. Key and tempo are estimates:
they are usually close, but can mix up relative keys (C major and A minor),
and tempo is folded into 72-144 bpm.

## Experiment panel

Add `?dev` to the address
([paigelatimer.ca/minor-bloom/?dev](https://paigelatimer.ca/minor-bloom/?dev))
for a panel of plain-language sliders:

- **Look:** silky threads on/off, thread length (how long each thread
  lingers: longer is silkier but floatier).
- **Two currents and intertwining:** whether there's a second current, how
  much intensity it takes to appear, how many particles it has, the calm
  gap, and the intertwining strength, threshold, amplitude, and convergence
  and release speeds. A live readout shows the music's activity, the second
  current's presence and the intertwining, and why.
- **Shape and movement:** number of waves, thickness, size, curves, folds,
  wiggles, roughness, turbulence, dust, curls, how much the music reshapes,
  turns and moves the wave, the free-drawn line, flow speed, tilting and
  beat ripples.
- **Strands:** how many, how fine, and the core strand.
- **Side waves** (off by default), **light and texture**, and **colour**.

Hover a slider to see what it does. Changes are live and are remembered in
your browser on the `?dev` link only; **copy settings** copies them so they
can be pasted into a message, **reset** restores the defaults and **T**
hides the panel. The normal link is never affected.

## Project layout

- `index.html`, `css/style.css`: the page
- `js/listener.js`: audio capture and analysis
- `js/waves.js`: the line of light (WebGL2): the particle simulation, the
  music-driven shape, the silk material, colour and the experiment panel.
  Its main settings are the `GUIDE` table (shape and movement), `this.tw`
  (the panel's overall adjustments) and `RENDER` (how the light is drawn).
- `js/shared.js`: noise, palettes and mood words
- `js/app.js`: ties it together: start screen, listening, saving, the song
  suggestions (`SUGGESTIONS`)

No build step and nothing to install. It's plain HTML, CSS and JavaScript.
Earlier styles (paint, the night sky, and the experiments along the way) are
in the git history.
