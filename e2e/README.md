# Browser checks

Scripts that drive the app in a real browser. They are run by hand, not by `npm test`:

```sh
npm run e2e                  # all of them, about half an hour
npm run e2e -- player wait   # some of them
```

This starts the dev server, then builds and serves the app, on ports of its own, so no other
dev server may be running in this folder. A check that fails is run once more: those that
listen to live audio can fail while the computer is busy. What each one printed is in
`e2e/logs/`. `sync.mjs` runs only when named, as it sends a wrong password to your Supabase
project.

They need:

- a tab file at `samples/californication.gp` (not in the repository), or most are skipped;
- Brave at `/usr/bin/brave-browser` (any Chromium works; change `executablePath`).

To run one on its own, start the dev server on port 5199 (`npx next dev --webpack -p 5199`),
or give another address in `APP_URL`. Those that need the built app look for it on port 5198
(`npm run build && node scripts/serve.mjs --port 5198`), or at `BUILT_URL`.

| Script | Checks |
|---|---|
| `player.mjs` | Opening a file, playback, tempo, tracks, loop selection, toggles, at desktop and phone size |
| `library.mjs` | Saved songs, remembered settings, offline use, removing songs |
| `practice-button.mjs` | What Play does: the song, or with Practice on a take, the speed trainer or wait mode; Space does the same; settings hidden, one line at every width, no microphone. Fake microphone, dev server on 5199; needs no tab file |
| `more-menu.mjs` | The controls on a small screen: five with their names and the rest in the More menu, with mouse and keyboard, at every phone size; all of them on one line on a tablet. Dev server on 5199; needs no tab file |
| `sidebar.mjs` | The sidebar: sound and tuning folded with what differs said, sections one line each, the Tracks heading pinned and jumping to the list; the sections and the tracks fold (and stay folded), Volumes unfolds the tracks, and on a wide screen the ☰ button puts the panel away and brings it back. Dev server on 5199; needs the sample tab |
| `swipe.mjs` | The panel swiped open and shut on a phone: it follows the finger, a flick is enough, a short move goes back; scrolling, pinching and the sliders work as before; held sideways it opens only at the start of the tab, which otherwise scrolls. Dev server on 5199; needs the sample tab |
| `practice-sideways.mjs` | A practice take with the phone sideways: the bars and the practice panel step aside, a floating Stop and the live count replace them, and Stop brings everything back; held upright the panel stays. Fake microphone; needs the sample tab |
| `wakelock.mjs` | The screen stays on while a song is open: a wake lock is held in the player, asked for again after the page was in the background, and let go in the library. Uses a file fetched by `formats.mjs` |
| `practice-restart.mjs` | Practice takes started and stopped again, some during the count-in: every count-in is one bar of 4 clicks (also after a take stopped mid-bar), the cursor stays, a take started while the song plays counts in one bar with the cursor still, starting a take after a stop mid-bar reports no position outside its bar, Play after a count-in cut short starts the song at once, and Play with a count-in from mid-bar goes back to the bar's start (without one, it carries on). Fake microphone; needs the sample tab |
| `zoom-keys.mjs` | The tab's size from the buttons in its corner, from Ctrl and the wheel and from a pinch on a phone (stretched while the fingers move, the bars in view staying in view, remembered); the keyboard shortcuts, their list, and the tooltips that name them (the foot pedal's keys too); → while playing with a count-in counting in again; Faster on each loop going up each pass to the tempo chosen; the tempo menu on a desktop and a phone. Needs the sample tab |
| `countin-click.mjs` | A click on another bar while the song plays with a count-in starts it again from that bar's first beat, counted in again, also during a count-in and with "The bar before" (where the click drops the selection, as any click does); without a count-in it plays on from the beat clicked. Needs the sample tab |
| `chords.mjs` | Chord diagrams above the tab: worked out from the notes of the sample tab (each with a diagram), taken with their diagrams from a file that names them (the chord-changes exercise, F with a barre), the chord played and the next one picked out as the song plays, a click going to where a chord comes next, none on a bass line, the choice remembered; on a phone the strip scrolls across and keeps the chord in sight; at 700 px the toolbar still fits on one line. Needs the sample tab |
| `mistakes-rhythm.mjs` | Timing only: wrong notes in time score 0% when the notes count and 100% for timing only, counted as beats. Practise my mistakes: the history offers the bars that keep going wrong, each passage is selected at its own tempo, Stop ends the drill, a passage passed at the written tempo moves on to the next, and the drill ends when all are done (a stream of muted strums makes every round pass). Needs the sample tab and `expected.json` |
| `countin-cursor.mjs` | The cursor stays on the first beat through a practice take's count-in, and through Play's count-in with the tab drawn again meanwhile, and moves once the song starts. Fake microphone; needs the sample tab |
| `sound-level.mjs` | What reaches the speakers while an exercise and a song play, alone and one after the other, including an exercise after a song with a track soloed and one muted. Needs the sample tab |
| `worklet-scope.mjs` | The cause of silent Play on iPhones: alphaTab's worklet files must run to the end, which needs `_N_E` declared in the worklet first. Built app on port 5198 |
| `worklet-retry.mjs` | The iPhone playback fix: the first starts of alphaTab's audio worklet are made to fail as they do in Safari's engine, and playback must still start; after 3 failures the audio is set up again and plays. Built app on port 5198; uses a file fetched by `formats.mjs` |
| `audio-stuck.mjs` | The audio output gets stuck, as on an iPhone after the screen locks (simulated by a module load that never finishes): the player notices nothing is heard, sets the audio up again, and plays on from the same place. Needs the sample tab |
| `sync.mjs` | The sync button and sign-in form: nothing sent before signing in, a wrong password reported. Needs `.env.local` with a Supabase project. The exchange itself is covered by `src/sync/engine.test.ts` |
| `expected.mjs` | Writes `expected.json`: the notes the tab expects per track. Run before `practice.mjs` |
| `practice.mjs` | Practice mode: a synthesized performance is fed in as the microphone and the app's score is compared with the mistakes that were put in. `chords` practises a strummed section with a skipped, a wrong and a late chord. `node practice.mjs clean\|mistakes\|bass\|chords\|all` |
| `features.mjs` | Sections, fretboard, tuner, live practice marks, practice history and the speed trainer. `node features.mjs ui\|tuner\|trainer\|all` |
| `practice-loop.mjs` | Practice with Loop on (a pass per time round) and practice from the playback position. Run `expected.mjs` first. `node practice-loop.mjs loop\|cursor\|edge\|all` |
| `select.mjs` | Choosing bars by tapping on a phone-sized touch screen |
| `sideways.mjs` | A phone held sideways: one long line of tab, larger, controls hidden while playing |
| `wake.mjs` | Playback after the audio was suspended, as iOS does; stalled playback |
| `fingering.mjs` | Suggested fingers: numbers in the tab and on the fretboard, other tracks, the editor, phone sizes |
| `exercises.mjs` | Built-in exercises: the dialog, scales, finger exercises, chords, the library, phone size, and a practice take on an exercise with its take report (also at phone size). Needs no tab file. `node exercises.mjs ui\|practice\|all` |
| `tuning.mjs` | The Tuning list: choices named after the tuning they need, the output heard shifted (pitch read from what reaches the speakers), practice expecting and scoring the shifted notes, the tuner following, the choice kept with the song. Dev server on 5199; needs no tab file. `node tuning.mjs ui\|practice\|all` |
| `routines.mjs` | Practice routines in place of today's plan: a picker on the card once there is one, its steps, length and author shown, a step opened on its track, bars and tempo without changing what the song opens with, remembered after a reload, ticked off by a take, Continue and Skip, phone size, and deleting it (kept as a marker to sync). Dev server on 5199; needs the sample tab |
| `plan.mjs` | Today's practice plan: built from the history, each step opened on its bars at its tempo, ticked off by today's takes, skipping, the warm-up, phone size. Dev server on 5199; needs the sample tab |
| `drill.mjs` | Riff to exercise: a drill made from a plan step's bars, its parts and notes, played and scored, kept in the tuning, found again rather than added twice. Dev server on 5199; needs the sample tab |
| `leadin.mjs` | Count-in "The bar before", chosen from the Count-in menu and remembered: selected bars start one bar early, without clicks, in plain Play and in a take, on every pass of a loop, without scoring that bar; the selection comes back afterwards; without a selection it counts in with clicks, which a run-up never leaves off. Dev server on 5199; run `expected.mjs` first; needs the sample tab |
| `timing.mjs` | Timing habits: a performance late on every string change is reported, about the right size, in the result and the history. Dev server on 5199; needs the sample tab |
| `wait.mjs` | Wait mode: the tab holds at each note until it is heard, names a wrong note, skips one the microphone misses, sums up, and adds nothing to the history. Dev server on 5199; needs the sample tab |
| `pedal.mjs` | Foot pedal: page-turner keys play and stop, go back, reach the next section, start and stop a take, skip in wait mode; keys can be changed; typing, sliders and dialogs keep their keys. Dev server on 5199; needs the sample tab |
| `library-menus.mjs` | The library's two menus, Exercises and Add a tab: what each offers, on the screen from 320 px up, closed by a click beside them or Escape, the keyboard back on the button after a dialog; an empty library shows the ways to add a tab outright. Dev server on 5199; needs no tab file |
| `findnote.mjs` | Find the note: prompts follow the played notes, a wrong note is named and costs points, time runs out, a score and best are kept, only the chosen strings are asked for. Dev server on 5199 |
| `chordswap.mjs` | Chord swap: two chords and a time are chosen, each change heard counts once and a chord strummed again does not, a strum with a note missing says which, the result is kept with the pair and drawn over the runs, another pair has its own, the time and the chords are remembered; the dialog fits phones upright and sideways. Fake microphone, dev server on 5199; needs no tab file |
| `capo.mjs` | Capo and single strings: the tab is re-fretted for the player's guitar, notes below the capo move strings, practice listens for the same notes, the tuner and fretboard follow, editing waits, and the choice is kept. Dev server on 5199 |
| `progress.mjs` | Progress per song: how much of a song is learned in the library and the history, the practice streak and this week's minutes, from takes written into storage. Dev server on 5199 |
| `backup.mjs` | Backing up and restoring the library: the dialog says what a backup holds, the download is a valid ZIP with the tab, restoring in an empty browser brings back the tab, its history and a routine, restoring again adds nothing, a backup given as a file to add opens the restore, another file is turned away, phone size. Dev server on 5199; needs no tab file |
| `recording.mjs` | Playing along with a recording: a synthesized recording of the sample tab, slower than written, drifting and starting late, is added and lined up by itself (anchors checked against where the bars really are), plays in step with the tab, at half speed and after a jump, pauses and stays off when asked, moves by 20 ms steps, takes tapped bars, is kept after a reload, and is removed. A version without the lead guitar, starting 1.5 s later, is lined up with the recording by itself, plays in its place in step with the tab, switches back mid-song, and is removed alone and with the recording. Dev server on 5199; needs the sample tab and `expected.json` |
| `kind.mjs` | The library's Songs / Exercises filter: shown only when there are both, ticked boxes with counts, one always left ticked, by keyboard too, kept after opening a tab, and its message in a list with nothing to show. Dev server on 5199; needs the sample tab |
| `lists.mjs` | Lists of songs: put songs on a list, reorder them, play them through with Next and Previous, rename and delete the list; kept after a reload. Dev server on 5199 |
| `incoming.mjs` | Find online: the links, the keyboard, phone sizes, the library's buttons; files shared to the app through the service worker, or opened with it; the manifest. Built app on port 5198; uses files fetched by `formats.mjs`; never contacts the sites |
| `listen.mjs` | Listen back: a practice take keeps a recording lined up with the song, plays under the tab as the take, the original or both, and stops at the end or on Stop with the player put back. Dev server on 5199 |
| `mixer.mjs` | Master and track volumes, remembered per device and per song; the app's name |
| `sound.mjs` | Choosing the sound a track plays with, under Volumes: none for drums, the file's sound named, the synthesizer given the new one on the track's channels only while playback goes on, the song itself unchanged, remembered with the song and said beside the track, and "As written" putting it back. Needs the sample tab |
| `mixes.mjs` | The Mix menu above the track list, folded to one line that names the mix heard, with an icon for each mix: the app's own for the track shown (without it, it alone, drums and bass, click only, full band), the mix playing picked out, one saved with its volumes, kept with the song and removed; with a recording added, its mixes switch it, the version without guitar and the tab's sound; opened low in the panel the menu scrolls into sight; on a phone it fits in the track list. Also each track's instrument icon in the track list. Needs the sample tab |
| `editor.mjs` | The tab editor: typing, undo, clicks, copy and paste, bars, saving and restoring, the unsaved-changes question, new tabs, phone size. `node editor.mjs song\|new\|phone\|all` |
| `theme.mjs` | The theme switch: system, light and dark, remembered after a reload and in other tabs, the score re-coloured |
| `formats.mjs` | Every accepted format (Guitar Pro 3–8, MusicXML, compressed MusicXML, Capella) opened, drawn and played, tracks without strings shown in notation. Downloads alphaTab's test files into `formats/` on first run; needs no tab file of yours |

Screenshots, audio and `expected.json` are written next to the scripts and are ignored by git.
