# SONIQ

SONIQ is a Windows desktop sound sampler. The computer stores the audio library and plays every sound; a phone on the same Wi-Fi network acts as a remote control.

## Features in this first build
- Independent simultaneous playback channels
- Per-sound stop by tapping a playing pad again
- STOP ALL and master volume
- Local audio library stored under the user's home folder in `SONIQ/audio`
- Categories, search, grid/list views, rename and delete
- Phone remote at `http://COMPUTER-LAN-IP:3180/?remote=1`

## Run from source
1. Install Node.js 20 or newer.
2. Run `npm install`.
3. Run `npm start`.

## Windows build
GitHub Actions builds the Windows x64 installer and portable executable on pushes to `main`. Download the `SONIQ-Windows-x64` artifact from the Actions run.

## Network
Allow SONIQ through Windows Defender Firewall on Private networks. Keep the phone and computer on the same Wi-Fi network. Audio is played on the computer, not the phone.

## Current limitations
This is the initial functional foundation. The remote interface sends commands over the local network; the library is stored centrally on the computer. The current version does not yet provide remote upload, cloud sync, audio waveform editing, per-pad gain, or automatic QR pairing.
