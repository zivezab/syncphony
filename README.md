# SYNCphony — the room is the orchestra

A browser-based distributed musical ensemble. One conductor controls the performance; connected phones act as individually assigned speakers. No app install is required. Working title: SYNCphony.

## Start the prototype (Node.js 22+)

There are no package dependencies.
```sh
npm start
# Open http://localhost:3000
```

For other devices on the same Wi-Fi, open http://<your-computer-LAN-IP>:3000, create an orchestra, copy its invitation, and join on each phone. Keep the hosting computer awake. On a public deployment use HTTPS.

## How to perform

1. The person who creates a new room is the conductor. Anyone joining that room becomes a speaker. Each room has its own invitation code.
2. The starting mode is a **silent visual rehearsal**: Strings, Brass, Keys, Percussion. This mode is intentionally silent and tests timing and assignment.
3. Import an existing authorized arrangement in one of these ways:
   - **Audio or a cappella:** upload up to eight separate MP3, WAV, M4A, FLAC, Ogg or browser-decodable audio recordings. Name choir parts Soprano, Alto, Tenor, Bass, etc. Every file should start at the same point, including any leading silence.
   - **MIDI:** select a Standard MIDI File (.mid/.midi, format 0/1, PPQ timing, up to 1 MiB). Active MIDI channels are distributed as independent parts, preserving existing events and tempo changes. If more channels are present than available slots, remaining channels are grouped into one part rather than discarded. Each speaker renders its assigned MIDI using a bundled General MIDI soundfont locally before becoming Ready (approximately 6 MiB first-time soundbank download). Instrument sound may differ from the original hardware, soundbank or DAW.
   - **MP4:** the conductor's browser attempts to decode video audio and extract a mono WAV. The video itself is never uploaded. MP4 decoding depends on browser/codec support; if it fails, convert your authorized MP4 to MP3/WAV first. This does not separate instruments.
   - One mixed song is one part, not individually separated instruments or voices. Upload aligned stems or an existing multichannel MIDI for an orchestral distribution. No bundled songs, source fetching, automatic music composition or source separation are included.
4. Automatically distribute the parts with **Auto-assign parts**. The conductor can manually assign a phone, mute individual sections, adjust master/part/device volume and set visual beat BPM. More devices than parts repeat a section. With fewer devices than parts, uncovered sections remain silent and the conductor can see how many parts have ready speakers.
5. Each speaker taps **Enable playback**, permits browser audio, and waits until Ready. Use device volume and keep the page foregrounded. Speaker controls do not include transport or assignment.
6. The conductor clicks **Start performance**. Browsers use the same server-provided start time; they preload assigned audio and schedule playback via Web Audio. Pause, stop, seek and volume changes are conductor-controlled. Late joiners load their assigned part and start at the current position.
7. For real-world rehearsals, avoid Bluetooth when possible. Browsers and speakers have differing hardware/buffer latency; use the per-device timing correction and test with physical devices. Precise acoustic sync is **not guaranteed** by synchronized server clocks. Background and locked-screen audio varies by browser. The BPM setting is a visual indication, not tempo stretching.

## DJ Studio and live PA

Choose a conductor preset: **Orchestra** distributes separate channels; **Party speakers** assigns the selected part to every phone; **Live PA** pauses the music and sends the conductor’s explicitly enabled microphone to listeners. The DJ-style virtual deck follows the real playback clock, while the master and channel faders control actual playback. Music routing changes while stopped or paused; the current split mode assigns one part per device, so fewer speakers than parts still means uncovered parts.

In PA mode each listener taps **Enable live speaker** (no listener microphone is requested). The conductor can mute/stop live capture and control PA master volume; listeners can mute/dim audio individually. Audio travels over encrypted WebRTC peer-to-peer connections, not stored on the server. A public STUN service helps negotiate direct connections. If a direct connection fails, choose **Compatibility relay**, which supports up to 12 listeners by passing short 16 kHz mono voice frames through the existing server. Relay is not recorded, adds roughly several hundred milliseconds of buffering plus network/device delay, and uses Render bandwidth. Direct mode is preferable for low latency. Use the same Wi-Fi without client isolation when possible. A 40-device peer mesh may exceed a conductor phone’s resources; begin with a small group and use a computer for larger sessions. PA audio is low-latency, not sample-synchronized. Browser echo cancellation, noise suppression and automatic gain control are requested, but no app can eliminate real-room feedback: start quietly, keep the microphone away from acoustic output, and do not monitor the mic on the conductor device.

## Starter music and balancing

Three original, bundled MIDI miniatures can be loaded without files: Snowlight Stroll, Winter Lanterns and Midnight Sparkle. Orchestra mode assigns their instrument channels independently; Party mode turns each into a full ensemble mix so even one phone can play the whole arrangement. Original samples are authored in sample-library.js. Conductor can enable **Auto-balance duplicate speakers** to normalize the combined digital gain of repeated channels using reported in-app levels; this does not detect hardware volume, speaker loudness, or room acoustics, and leaves assignments unchanged.

## Concert lighting

The conductor can enable **Concert lights** before or during a performance. Choose steady glow, slow beat breathing, or flowing colors, and adjust the palette (including instrument-section colors or a custom color) and light intensity. Each ready speaker's screen becomes a full-page ambient light at the shared playback start, follows the existing timeline and visual BPM, and returns to its normal screen when paused or stopped. Choose the Christmas palette or gentle, non-strobing blink. The effect is time-based, not audio-reactive beat detection, and does not control the phone's system brightness or flashlight. There is no strobe effect; reduced-motion preferences select a static glow. A speaker can dim or hide lighting locally without changing their audio or the rest of the room.

## Architecture and limits

- Node.js HTTP server, Server-Sent Events for room state, authenticated POST control commands. No database or runtime npm dependencies. MIDI input uses bundled midi-file; the client uses FluidSynth WebAssembly and TimGM6mb General MIDI soundbank. See [MIDI third-party licenses](public/MIDI-LICENSES.txt).
- Server-authoritative conductor role, room code, random session tokens, ready states and a scheduled common transport timestamp.
- Client clock offset estimated from four HTTP round-trip samples and refreshed; Web Audio preloads the actual uploaded stem, schedules buffer playback, compensates reported output latency and attempts drift correction.
- Prototype limit 40 speaker devices per room plus conductor, 8 parts, 12 MiB per stem, MIDI source ≤1 MiB and up to 10 minutes, MP4 input ≤64 MiB with resulting WAV ≤12 MiB, 48 MiB audio per room, 128 MiB retained audio globally. Audio lives only in server memory, never permanent storage; empty rooms expire after 30 minutes and a server restart clears everything. Invite codes grant access to join, so keep them private.
- Host-only upload and controls; speaker downloads are restricted to assigned audio, authenticated by the room session token. This is not DRM; recipients who receive audio may be able to save it, so upload only authorized shareable material.
- No accounts or durable profiles, no host handover (the first creator remains conductor). A browser refresh can restore the session; users must enable audio again. 
- Room state uses SSE over HTTPS and no continuous audio streaming: each device downloads a single audio part, then plays it locally. Public hosting must support persistent connections.

## Test

```sh
npm test
```
Includes integration coverage for conductor permissions, two isolated rooms, 12 connected speaker assignments and a 40-seat capacity test, shared start timestamp, pause/reassignment, restricted uploads/file access, and deterministic synchronization calculations. The tests use **no songs or audible music**, dummy non-audio upload bytes, and a two-channel isolated MIDI test fixture to check splitting, original timing and access controls. Physical speaker calibration and valid audio-stem playback still require a real authorized set of recordings and a device/browser test.

## Deployment

This is a standalone project, not a modification of Balls Out. Use a new Node.js web service or Docker service. 
```sh
docker build -t syncphony .
docker run --rm -p 3000:3000 syncphony
```
For Render: create a separate Web Service connected to a new GitHub repo, select Docker, use the supplied Dockerfile, and set health check path to /health. The server listens on the PORT supplied by the host. For quiet rehearsals the first iteration can run on your LAN without any public hosting.
