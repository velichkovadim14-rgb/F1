# APEX GP — 3D Formula Racing

A 3D open-wheel racing game that runs in the browser. It's built with Three.js, and all of its teams, circuits and sponsors are fictional.

## Running it

The game uses ES modules and an import map, so you need to serve it over HTTP. Opening `index.html` straight from disk won't work. From the repository folder, run one of these:

```bash
npx http-server -p 8080 -c-1 .
```

```bash
python3 -m http.server 8080
```

Then open <http://localhost:8080>. Three.js is vendored in `vendor/`, so no build step or install is needed.

## Features

- **6 circuits, each in its own setting**
  - Velocity Park: grand prix circuit, temperate
  - Azure Harbour: street circuit, coastal, with water and yachts
  - Sakura Ring: cherry blossoms and pagodas
  - Dune Raceway: desert
  - Neon City: night street circuit
  - Alpine Pass: mountains
- **10 fictional teams.** Each car has its own livery and performance stats.
- **Modes:** Quick Race, Time Trial (best laps are saved) and Practice.
- **Race conditions:**
  - Time of day: day, sunset or night (night has floodlights)
  - Weather: clear, cloudy or rain (rain brings spray and less grip)
- **Race options:** lap count, AI difficulty, grid position and number of opponents.
- **Car physics:** tyre model, downforce, 8-speed gearbox, DRS zones, ERS boost, traction control, ABS and steering assists.
- **AI opponents:** they follow a racing line, fight for position and overtake.
- **Cameras:** chase, far chase, T-cam, cockpit and nose cam. You can also look back.
- **HUD:** timing tower, sector times, rev ring with shift lights, minimap, start lights and track-limit penalties.
- **Main menu:** a car on a turntable in a studio scene, plus a garage for browsing teams.
- **Settings:**
  - Graphics: presets, resolution scale, shadows, bloom, anti-aliasing and FOV
  - Audio: volume levels
  - Gameplay: assists and units
  - Controls: rebind any key, with a primary and a secondary binding per action
- **Gamepad support.**
- **Audio:** engine, ambience and music are all synthesised in the browser.

## Default controls

| Action | Keys |
|---|---|
| Accelerate / Brake | W / S or ↑ / ↓ |
| Steer | A / D or ← / → |
| Handbrake | Space |
| Shift up / down (manual gearbox) | E / Q |
| DRS | F |
| ERS boost | Left Shift |
| Change camera | C |
| Look back | B |
| Toggle HUD | H |
| Reset car to track | R |
| Pause | Esc / P |

Menus work with the mouse, or with the arrow keys plus Enter and Esc. Q and E switch tabs. To rebind keys, go to **Settings → Controls**.

All settings are saved in your browser's localStorage.
