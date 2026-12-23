# Asset origins

Everything the interface needs is in this folder or drawn by code. Nothing is loaded from the internet.

| File | What it is | Origin |
|---|---|---|
| `logo.svg` | ChargeWise emblem: a folded-ribbon C with a separate lightning bolt | Original vector geometry drawn for this project, following the mark in `ChargeWise_Homepage_Reference.png` |
| `logo-lockup.svg` | Emblem with the ChargeWise wordmark | Same emblem. Letter outlines come from Segoe UI Variable Display Bold, converted to paths so the file does not depend on an installed font |
| `favicon.png` | 256 px app icon | Rendered from `logo.svg` |
| `hero-ev.webp` | Still image of the white EV, cable and charging post | Cut from the vehicle scene in the project's approved reference image, `ChargeWise_Homepage_Reference.png` |
| `hero-mask.png` | Outline of the car and charging post, used to keep effects behind them | Traced from the same scene |

## How the vehicle picture was prepared

The reference is a flattened dashboard mock-up, so only its vehicle scene was used. The pause button, waveform, sparkles and a
piece of the wordmark were removed, the wheel-centre crests were replaced with plain caps, and the crop was enlarged two times.
The car was not stretched or redrawn. The page text, buttons, charts, waveform, energy packets, floor pulses and particles are
live elements, not part of the picture.

The car in the reference resembles a production sports sedan. Replace `hero-ev.webp` and `hero-mask.png` with your own render of
the same size (1892 × 686) if the project will be used commercially.

## Drawn by code

- Navigation, KPI and control icons: `ui/core.js`
- Charts: `ui/charts.js`
- Hero motion: `ui/hero.js`
- Garage, vehicles, chargers and floor markings: `ui/garage3d.js`, with `ui/garage.js` as the low-graphics version
- Type: Segoe UI Variable or Segoe UI from Windows, with Inter and system fonts as fallbacks
