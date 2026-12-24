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
3. To use real music, the conductor uploads up to 8 individual audio stems that they own or are authorized to share. Export each stem at the same start time (including leading silence). The conductor should upload the sections from a single aligned arrangement, not unrelated recordings. No bundled music, generation, source fetching, or reconstruction is included.
4. Automatically distribute the parts with **Auto-assign parts**. The conductor can manually assign a phone, mute individual sections, adjust master/part/device volume and set visual beat BPM. More devices than parts repeat a section. With fewer devices than parts, uncovered sections remain silent and the conductor can see how many parts have ready speakers.
5. Each speaker taps **Enable playback**, permits browser audio, and waits until Ready. Use device volume and keep the page foregrounded. Speaker controls do not include transport or assignment.
6. The conductor clicks **Start performance**. Browsers use the same server-provided start time; they preload assigned audio and schedule playback via Web Audio. Pause, stop, seek and volume changes are conductor-controlled. Late joiners load their assigned part and start at the current position.
7. For real-world rehearsals, avoid Bluetooth when possible. Browsers and speakers have differing hardware/buffer latency; use the per-device timing correction and test with physical devices. Precise acoustic sync is **not guaranteed** by synchronized server clocks. Background and locked-screen audio varies by browser. The BPM setting is a visual indication, not tempo stretching.

## Architecture and limits

- Node.js HTTP server, Server-Sent Events for room state, authenticated POST control commands. No database or dependencies.
- Server-authoritative conductor role, room code, random session tokens, ready states and a scheduled common transport timestamp.
- Client clock offset estimated from four HTTP round-trip samples and refreshed; Web Audio preloads the actual uploaded stem, schedules buffer playback, compensates reported output latency and attempts drift correction.
- Prototype limit 40 speaker devices per room plus conductor, 8 stems, 12 MiB per stem, 48 MiB audio per room, 128 MiB retained audio globally. Audio lives only in server memory, never permanent storage; empty rooms expire after 30 minutes and a server restart clears everything. Invite codes grant access to join, so keep them private.
- Host-only upload and controls; speaker downloads are restricted to assigned audio, authenticated by the room session token. This is not DRM; recipients who receive audio may be able to save it, so upload only authorized shareable material.
- No accounts or durable profiles, no host handover (the first creator remains conductor). A browser refresh can restore the session; users must enable audio again. 
- Room state uses SSE over HTTPS and no continuous audio streaming: each device downloads a single audio part, then plays it locally. Public hosting must support persistent connections.

## Test

```sh
npm test
```
Includes integration coverage for conductor permissions, two isolated rooms, 12 connected speaker assignments and a 40-seat capacity test, shared start timestamp, pause/reassignment, restricted uploads/file access, and deterministic synchronization calculations. The tests use **no audible music** and dummy non-audio payloads for upload authorization checks. Physical speaker calibration and valid audio-stem playback still require a real authorized set of recordings and a device/browser test.

## Deployment

This is a standalone project, not a modification of Balls Out. Use a new Node.js web service or Docker service. 
```sh
docker build -t syncphony .
docker run --rm -p 3000:3000 syncphony
```
For Render: create a separate Web Service connected to a new GitHub repo, select Docker, use the supplied Dockerfile, and set health check path to /health. The server listens on the PORT supplied by the host. For quiet rehearsals the first iteration can run on your LAN without any public hosting.
