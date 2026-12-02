# audioCompanion

audioCompanion is a Windows desktop audiobook player. It includes four short spoken recordings, *The Lantern Keeper*, *The Winter Orchard*, *The Ferry Crossing* and *Harbour Signals*. Open the app and press **Play** to continue the recording you last played. Choosing another title on the shelf lets you look at its saved position before playing it.

## Install on Windows

Download and extract the **audioCompanion-Windows-installer** artifact from a successful Windows player workflow. In PowerShell 7, run this command from the folder containing the installer.

```powershell
.\audioCompanion-Setup-x64.exe
```

Choose **Launch audioCompanion** on the last installer page. After installation, open **audioCompanion** from the Start menu. The installer includes the player and its runtime. **Settings → Apps → Installed apps** can uninstall it. Downloads and listening positions stay in the listener’s Windows profile.

## Run from source on Windows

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

## Check chapter playback by ear

To check chapter playback on Windows, run `.\run.bat` from the repository root and select *The Ferry Crossing*.

1. Select **2. The Parcel** and press **Play**. You should hear its title spoken. With playback running, drag the timeline back to **0:16**. **1. The Bell** should be highlighted, then **2. The Parcel** should take over at **0:19** and play automatically.
2. Close the window during the second chapter and launch again. **2. The Parcel** should be highlighted. Press **Play** to continue from the sentence where you left off.
3. Let the recording end. Its shelf entry should show **Finished**, including after reopening. Press **Play** to hear chapter one again.

## Check embedded chapters by ear

From PowerShell 7 in the repository root, build and launch the Windows package with this command.

```powershell
npm.cmd ci && npm.cmd run package && & .\out\audioCompanion-win32-x64\audioCompanion.exe
```

Select *Harbour Signals*. The recording stores both chapter markers in one M4B file.

1. Choose **2. The High Bell** and press **Play**. A high note opens the chapter at **0:12**, followed by a voice describing the headland.
2. Drag the timeline back to **0:10**. **1. The Low Bell** should be highlighted. When the high note sounds at **0:12**, the highlight should advance without a break in playback.
3. Close the player during the second chapter, reopen, and press **Play**. The second chapter should be highlighted and the same passage should continue. Select *The Lantern Keeper* to play a continuous recording without chapter controls.

## Organise the shelf

Run `.\run.bat` from the repository root. Play two books in turn. The one you played last should move to the top. Choose **Archive book** while partway through it. The previous book should be ready to play. Open **Archived books** and restore the first book, then select it and check its saved position. Archiving the last book opens Discover. Return to **Library** to restore a book, even when offline. To permanently remove a book, open **Library → Archived books**, choose **Delete** beside its title, then confirm **Delete book**. This clears its saved position and removes any downloaded audio. Reopen the app to check that the title stays off both lists.

## Browse LibriVox

From the repository root, launch the player with `.\run.bat` while connected to the internet. Play a book, pause, then open **Discover**. Browse the first page, choose **Next page**, or enter the start of a title or an author’s surname and select **Search**. Select a recording to see its reader and duration when available. Return to **Library** to continue from your saved position.

Discover uses the [LibriVox catalogue API](https://librivox.org/api/info). Its offline tests use section metadata checked against the solo [Secret Garden](https://librivox.org/api/feed/audiobooks/?id=56&extended=1&format=json) and multi-reader [This Side of Paradise](https://librivox.org/api/feed/audiobooks/?id=55&extended=1&format=json) recordings.

## Download and resume offline

From PowerShell 7 in the repository root, run `.\run.bat`. While online, pause a book, open **Discover**, select a multi-chapter recording and choose **Download**. Track progress appears in its details. When it says **Available offline**, return to **Library**. Your paused book should still be selected.

Disconnect, choose the downloaded reading and press **Play**. Move the timeline near the end of its first chapter and listen across the boundary. Close the app in the second chapter, reopen it offline using the same command and press **Play**. The same reading should resume at your saved sentence. A second edition has its own shelf entry and bookmark.

## Cancel and retry a download

From the repository root, run `.\run.bat` while online. In **Discover**, start a multi-chapter recording and open another recording or return to **Library** while it downloads. Select **Cancel download** in the active transfer row. The control stays available even if the catalogue stops responding. The recording should stay off the shelf and **Retry download** should become available. Retry, close the app during the transfer, and reopen it with the same command. Select that recording in Discover and retry again. After it says **Available offline**, the Library should contain one playable copy. A retry downloads the recording from the beginning.

## Free space and return to a recording

From the repository root, run `.\run.bat`. Download two readings of the same title from Discover. Play one into its second chapter and choose **Remove download**. Its shelf entry should say **Download needed**, and the other reading should still play offline. Reopen the app, connect to the internet and choose **Download again** on the first reading. Press **Play** to continue in its saved chapter.

## Verify and package

From a clean checkout on x64 Windows with Node.js 24 LTS (24.13 or later in the 24.x series), this PowerShell 7 command installs the build dependencies, creates the installer, and opens setup.

```powershell
npm.cmd ci && npm.cmd run package && & .\out\audioCompanion-Setup-x64.exe
```

Building downloads Electron and the checksum-pinned Inno Setup compiler. `out/audioCompanion-Setup-x64.exe` is the standalone installer. The unpacked directory build is also available in `out/audioCompanion-win32-x64`.

Run `npm.cmd run verify` for the repository checks. Desktop tests exercise the player in development and after installation using local recordings and fresh listener profiles. Windows CI also downloads the installer onto a fresh runner and checks startup and uninstallation. See the [Windows listening check](docs/windows-listening-check.md) for the real-recording procedure and release results.
