# audioCompanion

audioCompanion is a Windows desktop audiobook player. The first playable build includes two short spoken recordings, *The Lantern Keeper* and *The Winter Orchard*. Open the app and press **Play** to continue the recording you last played. Choosing another title on the shelf lets you look at its saved position before playing it.

## Run on Windows

Install 64-bit Node.js 24 LTS (24.13 or newer within the 24.x series), then double-click **run.bat** in the repository folder. On first launch it installs the dependencies. On later launches it reuses them, builds the current source and opens the player. You can also launch it from PowerShell in the repository root:

```powershell
.\run.bat
```

The player stores progress in a local SQLite database under the current Windows user's application data.

## Check resume by ear

1. Play *The Lantern Keeper*. Pause in the middle of a sentence and note the words you heard.
2. Select *The Winter Orchard*, press **Play**, and close the window partway through the story while it is playing.
3. Launch again. *The Winter Orchard* should be selected and paused. Press **Play** once. It should continue from the words you last heard, within one second.
4. Select *The Lantern Keeper* and press **Play**. It should continue from its own sentence. To check recovery, let playback continue for ten seconds, end the app's process tree using Task Manager, then reopen it. At most five seconds of listening should repeat.

## Verify and package

Run `npm.cmd run verify` on Windows for the repository checks, desktop tests and packaged-player checks. After `npm.cmd run package`, launch `out/audioCompanion-win32-x64/audioCompanion.exe` directly. The package is a directory; keep the executable and its supporting files together.
