# Windows listening check

## Repeat on clean Windows

Start with a fresh Windows 11 x64 installation or VM. Copy the installer into an empty folder, open that folder in PowerShell 7, and run:

```powershell
.\audioCompanion-Setup-x64.exe
```

1. Complete setup and choose **Launch audioCompanion**. Confirm the library opens. Open **Discover**, search by title for *This Side of Paradise* and select recording **55** by F. Scott Fitzgerald.
2. Choose **Download**, wait for **Available offline**, then return to **Library**. Select the downloaded recording and press **Play**. Keep the PC awake and listen for at least one hour at normal speed without seeking. Record elapsed playback and the chapters that played.
3. Pause and note the chapter and position. Close the player and disconnect the VM’s network adapter. Reopen the installed player from Start. Confirm the same recording and chapter are selected. Press **Play** once and check playback continues from the saved sentence, within one second.
4. Record the OS build, installer filename and SHA-256, recording ID, playback duration, chapter transition and offline resume result. Obtain the installer hash with `Get-FileHash .\audioCompanion-Setup-x64.exe`.

## Release evidence

The 2026-12-01 check used a fresh per-user installation and listener profile on Windows 11 Pro 26H2 x64 (26300.9974). A clean checkout of `b9bf23f7174fed1eb3794ce7db3544e3ea7b3f2d` produced the tested installer with Node.js 24.13.0, Electron 45.5.0 and Inno Setup 7.1.1. `audioCompanion-Setup-x64.exe` was 143,773,008 bytes. Its SHA-256 was `C1F640A26C6900106CAEB61AE03FFCDF91F3BE2933B10818F725A6B144FE7982`.

| Check | Observed result |
| --- | --- |
| Discover and download | The installed app found *This Side of Paradise*, LibriVox recording 55. Download completed with 22 MP3 files totalling 257,573,685 bytes. |
| One hour of playback | Play started at 19:09:27 UTC. The book reached 1:00:02.1 at 20:09:29 UTC. All 120 half-minute samples showed playback at 1× and a progressing book clock. The player advanced automatically from **Bk1 Ch1 Pt 1** to **Pt 2** at about 29:00, then to **Pt 3** at about 53:39. The decoder reported audio from each successive local MP3. |
| Relaunch offline | Pause saved 1:00:04.0 in **Bk1 Ch1 Pt 3**, 384.547441 seconds into the third file. The new process disabled proxy use and hostname resolution. Its uncached LibriVox catalogue request failed with `net::ERR_NAME_NOT_RESOLVED`. |
| One-action resume | The installed app reopened on the same recording and chapter at 1:00:04.0. The saved and restored file offsets matched. One press of **Play** advanced the book to 1:00:06.4 and the decoder reported 21,942 bytes of local audio. |
| Repeatable desktop checks | The clean checkout passed 14 source tests and 14 installed-player tests using controlled recordings, including a chapter transition and offline resume. |

The [Windows workflow for `b8914f8`](https://github.com/barnabyg/audioCompanion/actions/runs/46745095880) passed `npm.cmd run verify` from a clean checkout and uploaded [the installer](https://github.com/barnabyg/audioCompanion/actions/runs/46745095880/artifacts/15538659766). The separate [clean-install job](https://github.com/barnabyg/audioCompanion/actions/runs/46745095880/job/142994274999) installed it on a fresh Windows Server 2025 Datacenter runner (build 26100), confirmed the Start menu shortcut and player window, and uninstalled it successfully.

**A combined run on a fresh Windows 11 installation remains pending.** The real LibriVox listening and offline resume check above used an existing Windows 11 workstation with a fresh app installation and listener profile. Windows Sandbox was unavailable and this account could not access Hyper-V guests.
