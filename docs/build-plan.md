# audioCompanion build plan

Build for the Windows PC listener who sits down for an hour or two and usually wants to carry on with yesterday's story. The first milestone succeeds when reopening the app and pressing Play resumes the right recording at the right moment. The second everyday journey starts with someone who has no title in mind and ends with a downloaded book ready to play. Use the [listener profile and problem statement](listener-and-problem.md) to settle product trade-offs. Track implementation specifications and tickets in [GitHub Issues](https://github.com/barnabyg/audioCompanion/issues).

## Proposed technical approach

Use strict TypeScript and Electron for a Windows desktop app, with SQLite for library records and ordinary files in the user's app-data folder for downloaded audio. This keeps the desktop UI and catalogue integration in one language. Electron adds installer size, so package a working player in the first milestone and check seeking and audio format support on Windows before committing to the playback engine.

Keep three decisions independent:

- **Where the recording comes from.** A source supplies browsable listings, search results and the ordered audio for one recording. Identify recordings by source and recording ID so two readings of the same title can coexist. Start with LibriVox and exercise the same interface with a fixture source in tests.
- **How the recording is packaged.** Represent a chapter as a label, a local audio file and a start position within that file. This handles separate tracks and several chapters sharing one file. A recording without markers plays as one continuous item.
- **Where the listener stopped.** Keep the playback position per recording, including the file and offset, separately from which book the home screen offers to resume. Browsing or downloading another book must leave the current listening choice intact.

## Build sequence

| Milestone | What to build | Acceptance check |
| --- | --- | --- |
| 1. Open and press Play | Build a Windows desktop window with a prominent Play action. Use two short, distinguishable local test recordings. Save progress on pause, seek, book switch and clean exit, with a periodic save during playback. | Pause A mid-sentence, play B, then quit while B is playing. Reopen and press Play once to resume B. Select A and hear it resume at its own saved position. Proposed tolerances are one second after a clean exit and five seconds after forced termination. |
| 2. Follow the chapters | Show the chapter list beside the player, highlight the current chapter, support seeking and chapter selection, and advance automatically. Validate the packaged player with a multi-file MP3 recording, a single M4B with embedded markers and an unchaptered recording. | Start near the end of a chapter and listen across the boundary. Jump back, pause and reopen. The chapter label and audible position agree for both chapter formats. The final chapter ends playback and marks the book finished. |
| 3. Find and download a real book | Add Discover with browsable results before typing, title and author search, and recording details including reader and duration when available. Fetch LibriVox catalogue and section metadata on demand. Download the ordered audio to a staging area and add the book to the playable library only after every required file is present. Show progress, cancellation and retry. | From an empty library, browse to a recording and download it. Disconnect the network and play across two chapters. Interrupt a second download, reopen and retry. The incomplete book never appears ready, the retry creates one library entry, and the first book still plays. |
| 4. Make the shelf easy to live with | Open on Library with the last-played book first, other in-progress books directly selectable, and downloaded titles easy to scan. An empty shelf leads directly to Discover. Give finished and abandoned books a reversible Archive action. Keep removing downloaded audio a separate choice. | Archive a half-listened book and a finished book. Both leave the main shelf. Restore the unfinished book and resume at its saved position. If the last-played book is archived, the home screen offers another available book or a clear empty state. |
| 5. Package and verify the release | Produce a Windows installer and a documented launch command for manual testing from a clean checkout. Run the critical journeys through the desktop UI, real playback and persistent storage. Use local fixtures for repeatable CI and a real LibriVox download for the release check. | On a clean Windows installation, install, discover, download, play and quit. Relaunch offline and resume with one action. Complete a listening session of at least an hour, including a chapter transition, and check the saved position after relaunch. |

Start with milestone 1. Its packaged player and saved library are prerequisites for the chapter and download work. Catalogue exploration can proceed once the recording and chapter representation is established. Complete the shelf using books acquired through the real download flow, then run the installer checks against that integrated build.

## First implementation ticket

**Resume either of two local recordings after relaunching the Windows app.** Deliver the smallest usable desktop player, two short fixture recordings, persistent per-recording progress, a UI-level relaunch test and one PowerShell launch command for manual listening. The first review should include actually hearing the expected passage after pressing Play. A progress slider alone cannot establish that the audio resumed correctly.

## Source integration reference

LibriVox documents catalogue pagination, title and author queries, recording IDs, optional section metadata, cover art, podcast feeds and whole-book ZIP links. During milestone 3, check a solo recording and a multi-reader recording against the live service, confirm track order from source metadata, and save representative responses as fixtures. [LibriVox API documentation](https://librivox.org/api/info)
