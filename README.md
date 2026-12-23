# RiffMaster

A guitar and bass practice app that runs in the browser. Open a Guitar Pro tab, play it
back at any speed, loop the hard bars, and practise along: the app listens through the
microphone and scores which notes you played and how well you kept time.

It works on a desktop and on a phone, can be installed as an app, and keeps working
offline once a song has been opened.

## Features

- **Playback:** tab and standard notation, tempo control, looping a selection of bars,
  a metronome, and a count-in of clicks or, for selected bars, of the bar before them
  (a click on another bar while playing starts again from there, counted in again),
  section markers, a mixer with master and per-track volume, and muting tracks; each track
  shows its instrument as an icon. The **Mix**
  menu above the track list sets it all in one click: Full band, Without my part, My part alone,
  Drums and bass, Click only and, with the song's recording, Recording, Recording without
  guitar and Recording and my part; the mix you have can be saved under a name with the song.
  The tab can
  be drawn bigger or smaller from its corner, with Ctrl and the scroll wheel, or with a pinch.
  Pressing the tempo offers **Faster on each loop**: with Loop on, plain Play speeds up a
  little each time round, up to a chosen tempo. The panel
  beside the tab (sound, sections, tracks) folds part by part, and ☰ puts it away to give
  the tab the whole width. On a phone it slides over the tab: swipe right on the tab to open
  it, left to close it.
- **Play along with the recording:** add an audio file of the song (MP3, M4A, WAV…) in
  Sound and tuning. The app lines it up with the tab bar by bar on its own, and it then
  plays in place of the tab's instruments: it follows the speed (without changing pitch),
  loops, jumps and practice takes, and the metronome and count-in still work. Where the
  line-up is off, move the whole recording by 20 ms steps, or tap the first beat of each
  bar from any point. The file stays on the device; how it lines up syncs, and is used
  wherever the same file is added.
- **Without guitar:** add a version of the recording with the guitar taken out, and play
  the part yourself over the band. It reuses the recording's line-up; the app finds by
  itself how the two files line up, so a backing track that starts sooner or later works
  too. `npm run separate -- song.mp3` makes one on your computer (see below).
- **Tuning:** play a song on a guitar tuned differently from the tab, such as an
  E♭-standard song in E standard. The song sounds, is scored and is tuned for that many
  semitones up or down, while the frets in the tab stay the same.
- **Practice scoring:** play along and get a score per note, chord and bar, with live
  marks for on time, early, late and missed. A chord counts when each of its notes is
  heard at an octave the tab writes it in, so a different chord is caught. Takes are kept as a history per song, with the
  bars that go wrong most.
- **Timing only:** a practice setting that scores the rhythm and ignores the pitch, for
  strumming parts and muted chugs. Any note on the beat counts, and muted notes in the tab
  are expected too. These takes do not count towards a song's progress or the daily plan.
- **Practise my mistakes:** one button, in the history and under a result, takes the bars
  that went wrong most in your last takes and repeats each with the speed trainer. Each
  passage starts at the tempo it last went cleanly (or below the one it went wrong at), and
  the next one follows when it passes at the written tempo.
- **Keyboard shortcuts:** Space plays, Home goes back to the start, the arrows move by bar
  (with Shift, by section), − and + change the tempo, L, M and C switch Loop, the metronome
  and the count-in; `?` lists them all.
- **One Play button:** with Practice on, Play (and Space, and a foot pedal) starts and stops what
  is chosen above it: playing along, the speed trainer or wait mode. The settings are behind a
  button.
- **Speed trainer:** repeats a selection, raising the tempo each time you pass it.
- **Tuner** for the strings of the track on screen, including basses and alternate tunings.
- **Fretboard view** that follows playback.
- **Chord diagrams** above the tab (the Chords button): the chords of the shown track, the
  one being played and the next one picked out. They come from the file when it names its
  chords; otherwise they are worked out from the notes, from every beat that sounds two or
  more strings together as a chord with a name. Chords played one string at a time are not
  found. Clicking one goes to where it is played next.
- **Suggested fingering** for the fretting hand, shown in the tab and on the fretboard.
- **Tab editor:** edit tracks or write a new tab from scratch, with undo, and download the
  result as a `.gp` file.
- **Built-in exercises:** scales in five positions and any key, spider and other finger
  exercises, arpeggios and chord changes.
- **Chord swap:** choose two chords and a time, and change between them as often as you can.
  The microphone counts a swap when every note of the other chord rings. Each pair keeps its
  results, compared as swaps per minute. They stay in the browser they were played in, and
  are included in backups.
- **Find online:** opens the search of a tab site; what is downloaded there is added to the
  library by hand. The app never contacts the sites itself.
- **Opening and sharing files:** once installed, the app can open tab files on a computer
  (Chrome, Edge) and receive files shared to it on Android. Sharing starts the app afresh, so
  stop a take and save edits first. Both need the app to have been opened once and to have
  stored itself for offline use.
- **Library:** songs are stored in the browser (IndexedDB), with their settings and
  practice history, and work offline.
- **Back up and restore:** download the whole library (tabs, settings, lists, practice
  history, routines and, if chosen, the songs' recordings and the recordings of takes) as one `.zip` file, and restore
  it in any browser. Restoring only adds what is missing and never replaces what is there.
  The tabs inside the file can also be unzipped and opened on their own.
- **Sync (optional):** sign in to keep the library the same on several devices, through
  your own Supabase project. Without it nothing is sent to a server.

Accepted files: Guitar Pro 3 to 8 (`.gp3`, `.gp4`, `.gp5`, `.gpx`, `.gp`), MusicXML
(`.xml`, `.musicxml`, compressed `.mxl`) and Capella (`.capx`). Tracks without strings,
such as voice, piano or drums, are shown in standard notation only.

## Getting started

Needs Node.js 20.19 or 22.12 or later.

```sh
npm install
npm run dev
```

Then open http://localhost:5173 and use **Open** to load a tab file, or **Exercises** to
start without one.

### Better instrument sounds (optional)

By default playback uses the small sound bank that comes with alphaTab. For fuller
sounds, download GeneralUser GS (32 MB) once, then restart the dev server:

```sh
npm run sounds:setup
```

To go back to the small bank, delete `public/sounds/` and restart.

### On a phone

Browsers only allow the microphone on HTTPS pages, so practice and the tuner need the
dev server to run over HTTPS with a local certificate the phone trusts:

```sh
npm run phone:setup   # once: creates the certificates and walks the phone through trusting them
npm run dev:phone     # every time: serves the app over HTTPS on port 5180
```

`npm run phone:setup` prints an address to open on the phone, with the steps to install
and trust the certificate. Then open `https://<computer's address>:5180`.

### Sync between devices (optional)

Sync uses a Supabase project of your own. Each device keeps its full library and works
offline; changes are exchanged whenever it is signed in and online.

1. In the Supabase dashboard, run [`supabase/schema.sql`](supabase/schema.sql) in the
   SQL Editor. It makes the tables, the access rules and a private `tabs` bucket.
2. Under **Authentication → Users**, add a user with **Auto Confirm User** ticked, then
   turn off **Allow new users to sign up**.
3. Put the project URL and its publishable key in `.env.local`, and restart the dev server:
   ```
   NEXT_PUBLIC_SUPABASE_URL=https://<project>.supabase.co
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
   ```
   Never the secret or service_role key: these values end up in the app.
4. Sign in with the cloud button in the top bar, on each device.

Builds without these values have no sync button.

### Asking Claude about your practice (MCP)

`mcp/` is an MCP server that reads the synced library and practice history from Supabase,
so Claude can review results, read the tab and see today's plan, and make **practice
routines**. Routines are the only thing it changes. It sees what the devices have synced,
and works it out with the app's own code, so the figures match the app. Bars and tracks
are numbered from 1, as the app shows them.

1. Sync must be set up as above, with each device signed in at least once. A project set
   up before routines existed needs `supabase/schema.sql` run once more (it is safe to
   run again); until then sync carries on without routines.
2. Sign the server in once with the same account: `npm run mcp:login`. Only the session
   is kept (in `~/.config/riffmaster/mcp-session.json`), never the password. Tab files it
   reads are cached in `~/.cache/riffmaster/tabs/`.
3. Register it with Claude Code. Node must be named by its full path, since Claude
   starts the server without your shell's `PATH`:
   ```
   claude mcp add --scope user riffmaster -- "$(command -v node)" \
     --import "$PWD/mcp/register.mjs" "$PWD/mcp/server.ts"
   ```

Review tools: `get_overview`, `list_songs`, `get_song`, `get_song_progress`,
`get_practice_history`, `get_take`, `get_today_plan`, `get_bars`. Routine tools:
`list_routines`, `get_routine`, `list_exercises`, `create_routine`, `update_routine`,
`delete_routine`. It needs Node 23.6 or later, which runs the TypeScript directly.

A routine is a list of steps: a passage of a song (track, bars, tempo) or a built-in
exercise, each for some minutes, with a note on what to work on. It reaches the devices
with their next sync. In the app, pick it from the menu at the top of the practice card,
in place of today's plan; each device keeps its own choice. It is followed just like the
plan: a take that covers a step's bars ticks it off for the day, and the routine can be
deleted from the card.

### Taking the guitar out of a recording (optional)

To play the guitar part over the band, RiffMaster can play a version of the song's
recording with the guitar taken out. A script makes one on your computer with
[Demucs](https://github.com/facebookresearch/demucs) (the six-part `htdemucs_6s` model,
which has a guitar part):

```bash
npm run separate:setup                  # once: Python environment in .demucs/
npm run separate -- "Californication.mp3"
```

It writes `Californication (no guitar).mp3` beside the file, of the same length and timing.
With an NVIDIA graphics card, the setup installs PyTorch for it (about 6 GB with the CUDA
libraries; cards from the GTX 900 series on) and a song takes about 0.12 s per second of
music on a GTX 1050; without one it runs on the processor (about 1 GB), at about 0.6 s per
second on 8 threads. `--cpu` uses the processor anyway; if the card runs out of memory, it
carries on with the processor by itself. The model, about 55 MB, downloads on the first run.
In the app, open the song with its recording and choose **Add a version without guitar…**
under Sound and tuning, then switch **Without guitar** on or off. The separation is not
perfect: some guitar may remain, and other instruments in the guitar's range can lose a little.
Needs Python 3 and ffmpeg.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm run build` | Type check and production build into `out/` (plain static files) |
| `npm run preview` | Serves the built app |
| `npm test` | Unit tests (Vitest) |
| `npm run e2e` | Browser checks, with servers of their own; see [e2e/](e2e/README.md) |
| `npm run lint` | Lint (oxlint) |
| `npm run sounds:setup` | Downloads the larger sound bank |
| `npm run phone:setup` | Creates certificates for HTTPS on the local network |
| `npm run separate:setup` | Once: a Python environment with Demucs in `.demucs/`, for the NVIDIA card if there is one (`--cpu` for the processor); needs Python 3 and ffmpeg |
| `npm run separate -- <files>` | Takes the guitar out of recordings: writes `<name> (no guitar).mp3` beside each. `--format m4a\|flac\|wav\|ogg`, `--out <file>`, `--guitar` also writes the guitar alone, `--best` is slower and a little cleaner, `--cpu` skips the graphics card |
| `npm run mcp:login`, `npm run mcp` | Signs the MCP server in; runs it (Claude starts it itself) |
| `npm run dev:phone`, `npm run preview:phone` | The two servers above, over HTTPS for a phone |

Browser checks that drive the app in a real browser are in [e2e/](e2e/README.md). They
are run by hand, not by GitHub Actions.

## Built with

- [alphaTab](https://www.alphatab.net/) (MPL-2.0) for rendering, playback and reading
  Guitar Pro files
- [React](https://react.dev/) and [Next.js](https://nextjs.org/), built as static files;
  [Workbox](https://developer.chrome.com/docs/workbox) for offline use
- [pitchy](https://github.com/ianprime0509/pitchy) for pitch detection
- [idb](https://github.com/jakearchibald/idb) for the library storage
- [GeneralUser GS](https://github.com/mrbumpy409/GeneralUser-GS) by S. Christian Collins,
  the optional sound bank (downloaded, not included)

No tab files are included in this repository.
