# Kerch Dragon

First-person dragon flight over the real Kerch Strait: 51 x 41 km of terrain and sea, and the Crimean Bridge with its road and railway, which can be destroyed. Runs in the browser, served from this folder only.

## Run

Double-click `start.bat` (needs Node.js), or run `node server.mjs 8779` and open http://localhost:8779/. Use Chrome or Edge with hardware acceleration on.

## Modes

- Free Flight: 18 landmarks to find, movable clock (`T`), zoomable map with search and fast travel (`M`). The bridge can be broken here too and repaired from the pause menu. The air defence holds its fire until the first strike.
- Break the Bridge: seven minutes, points for every metre in the water, for vehicles and for air defence, with chains.
- Night Raid: at 23:12 against the clock, both arches have to fall.

Air defence: Off, Light or Full. Guns, missile launchers, radars and searchlights can all be destroyed.

## Controls

Mouse steers. `W` faster, `Shift` sprint, `S` brake, `Space` climb, left button fire breath, right button fireball (hold it for a larger one), `N` night vision and thermal imager, `B` thermal palette, left `Alt` or `E` look around, `Q` look back, `R` roar, `C` view, `M` map, `H` hide instruments, `Esc` pause. Gamepads work too.

## What is real and what is not

- Real: relief, sea depth, coastline, streets, tracks, railway, building outlines and positions, tree positions and heights, field borders, power lines, churches, the line and length of the bridge as mapped before the strikes of November 2026.
- Read from satellite images: what grows in each field.
- Filled in: house colours, roof shapes, fences, garden beds, most building heights, traffic, ships, the shape of bridge parts.
- Invented: every air defence position, how strong each part of the bridge is, the dragon.

## Layout

- `js/`: game code (three.js is vendored in `vendor/`), `css/`: styles and fonts. `js/bridge.js` builds and breaks the bridge, `js/airdef.js` runs the air defence.
- `data/`: baked world (`t/` holds the streamed tiles of 2.56 km) and the dragon.
- The Python scripts that produced `data/` are not part of the public repository.
- Progress and settings live in the browser's localStorage.

## Data and licences

- Streets, tracks, coastline, land use, buildings, bridge line, power lines, names: (c) OpenStreetMap contributors, ODbL, https://www.openstreetmap.org/copyright
- Buildings missing from OpenStreetMap: Microsoft Global ML Building Footprints, ODbL
- Land colours and fields: contains modified Copernicus Sentinel data 2025
- Trees: High Resolution Canopy Height Maps, Meta and World Resources Institute, CC BY 4.0
- Land cover: ESA WorldCover 2021, CC BY 4.0
- Elevation: Copernicus DEM GLO-30, (c) DLR e.V. 2010-2014 and (c) Airbus Defence and Space GmbH 2014-2018, provided under Copernicus by the European Union and ESA
- Sea floor: EMODnet Digital Bathymetry, EMODnet Bathymetry Consortium, CC BY 4.0
- three.js: MIT. Fonts Marcellus and Barlow Condensed: SIL Open Font License
