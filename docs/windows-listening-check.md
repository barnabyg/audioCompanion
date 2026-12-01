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

- **2026-12-01, Windows 11 Pro 26H2 x64 (26300.9974).** The installed player was built from application commit `f1a6762` using Node.js 24.13.0, Electron 45.5.0 and Inno Setup 7.1.1. The tested `audioCompanion-Setup-x64.exe` was 143,768,386 bytes, SHA-256 `A80F462D0147D3CE953B8BBEB80A14D59B4091786966319D8355B0E36BABD9DA`. This hash identifies the installer used for this listening run.
- Discover retrieved and downloaded LibriVox recording 55, *This Side of Paradise*, in an isolated listener profile. The recording occupied 257,573,685 bytes across 22 MP3s. Normal-speed playback began in **1. Bk1 Ch1 Pt 1** at 18:46:40 UTC.
- **Clean OS check pending.** The local run used a fresh per-user install on an existing Windows workstation. Windows Sandbox was unavailable and this account could not access Hyper-V guests. The Windows workflow includes a separate installation job on a fresh runner. No CI run was triggered for this local build.
