# Web Runner NYC

**Unofficial fan project** — not affiliated with Marvel, Sony, or Insomniac Games.

A browser-based, open-world New York City web-swinging game inspired by the feel of Insomniac’s Spider-Man traversal. Swing through a procedural Manhattan grid with physics-based webs, wall-runs, zips, and dive FOV kicks — built with Vite + Three.js and hosted on GitHub Pages.

**Live:** [https://aditano.github.io/spider-man-nyc/](https://aditano.github.io/spider-man-nyc/)

Owner: **Anthony DiTano** ([@aditano](https://github.com/aditano))

## Screenshots

| Title screen | Swinging above the city |
| --- | --- |
| ![Title screen](docs/screenshots/title-screen.png) | ![Gameplay swinging](docs/screenshots/gameplay-swinging.png) |

## Controls (MacBook-friendly)

| Input | Action |
| --- | --- |
| `WASD` | Move / steer mid-air and while swinging |
| `Space` | Jump; **hold** to swing (auto-aims at buildings) |
| Click | Shoot a web to the building under the cursor (click again to release) |
| Drag / `↑↓←→` | Temporary look offset; chase cam recenters behind your facing |
| `Shift` | Sprint on ground · dive in air |
| `E` | Web-zip to a point |
| `F` | Point-launch off a ledge / rooftop |
| Trackpad | Mac-tuned smoothing, dead zones, and spike clamps (pointer lock not required) |
| `H` | Toggle controls overlay |
| `Q` | Cycle quality (Low / Medium / High) |
| Gamepad | Supported (A jump/swing, B zip, X launch, sticks move/look) |

## Mobile controls

Phones and tablets get on-screen multi-touch controls (landscape recommended; portrait shows a soft hint):

| Control | Action |
| --- | --- |
| Left virtual stick | Move / steer |
| Hold **SWING** | Jump + web swing (auto-aim) |
| **JUMP** / **ZIP** / **LAUNCH** / **DIVE** | Traversal actions |
| Drag on the right half of the screen | Look (auto-follow camera still works) |

Mobile defaults to **Low** quality (DPR capped ~1.5, fewer cars/peds, shorter draw distance) and auto-drops to Low if FPS stays under 30. Fullscreen is offered only where the element Fullscreen API works (skipped on iPhone Safari).

![Mobile iPhone gameplay](docs/screenshots/mobile-iphone.png)

## Features

- Procedural Manhattan-style open world: street grid, avenues, varied towers, Central Park–style green, a Sky Needle landmark, water edges, cars & pedestrians (quality-dependent)
- Physics pendulum web swinging with soft catch, reel-in, release boost, and forgiving auto-aim
- Wall run / wall crawl, web-zip, point launch, dive with speed lines + FOV kick
- Day/night lighting cycle, style combo score, backpack collectibles, ring race
- Minimap, on-screen controls, quality presets, FPS readout
- Original stylized hero from primitives + procedural Web Audio SFX (no ripped Marvel/Insomniac assets)

## Develop

```bash
npm install
npm run dev
```

```bash
npm run build      # must exit 0
npm run preview
npm run test:unit  # Node unit tests (pointer filter + chase camera)
npm run test:smoke # Playwright matrix: chromium, webkit, iPhone 15, Pixel 7
```

## Deploy

Pushes to `main` run `.github/workflows/deploy.yml`: build → Playwright smoke → `actions/upload-pages-artifact` → `actions/deploy-pages`.

Site base path: `/spider-man-nyc/`

## Physics notes

Swinging uses a tether constraint (project onto a sphere and kill outward velocity) with a short soft-spring catch, travel-biased auto-aim ray fans against real building AABBs, and a release boost when you let go — patterns described in classic Spider-Man 2 / Energy Hook swing writeups and modern Three.js swing prototypes.

## License

MIT for original code and procedural content in this repository. Marvel characters and Insomniac assets are **not** included and remain property of their owners. This is a non-commercial fan experiment.
