# CU Simulator

A fan-made 3D version of the Carleton University campus in Ottawa that runs in your browser. Walk it, drive it, or ride the bus and the train on a fall afternoon. Not affiliated with Carleton University.

**Play:** https://tobiasr247.github.io/carleton-campus/

![The quad by MacOdrum Library](docs/img/quad.jpg)

## Controls

| Key | Action |
|---|---|
| Click Play | Start (captures the mouse; if it can't, drag to look) |
| E | Get in or out of a vehicle, bus or train |
| W A S D | Move |
| Mouse / arrow keys | Look / turn |
| Shift | Sprint |
| Space | Jump, or handbrake while driving |
| F | Drive the bus you are standing beside or riding |
| C / R / N | While driving: change camera / reset / sound |
| L | FED truck: light bar |
| Esc | Menu, with Low, Medium and High graphics |
| M | Campus map: search for a building or click to teleport |
| H | Help |

## What's in it

- Eleven vehicles to drive, from an e-scooter to a hypercar, plus the engineering faculty's FED truck.
- Campus buses you can ride or drive, and trains that loop through tunnels at the edges of the map.
- The real levels of the campus: the raised quad, its stairs, and the walkway from Herzberg to Steacie and Richcraft.
- A detailed train station, and about 12,600 trees placed from lidar and city tree data.
- Real building heights from the City of Ottawa's 2020 LiDAR survey.
- The real campus layout from OpenStreetMap: about 880 buildings, roads and paths, the Rideau River, the canal, the O-Train line and real tree positions.
- Detailed landmarks: Dunton Tower, MacOdrum Library and the quad, Nicol, Richcraft, Canal, Nideyinàn (the old Unicentre), Mackenzie and Minto CASE.
- A minimap, compass and building labels.

The tunnels are planned for a later version.

## Run it locally

No build step and no dependencies. Three.js loads from a CDN.

```
python tools/serve.py
```

Then open http://localhost:8173. To rebuild the map data from OpenStreetMap, see `CLAUDE.md`.

## Credits

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), under the ODbL.

Building heights: contains information licensed under the [Open Government Licence – City of Ottawa](https://ottawa.ca/en/city-hall/open-transparent-and-accountable-government/open-data/open-data-licence-version-20) (3D Buildings LOD1, 2020 LiDAR; Street Lights). Terrain and bridge-deck heights: contains information licensed under the [Open Government Licence – Canada](https://open.canada.ca/en/open-government-licence-canada) (NRCan HRDEM 1 m lidar DTM/DSM, City of Ottawa 2020 lidar). Rendering with [three.js](https://threejs.org).

This is a fan project. It is not affiliated with or endorsed by Carleton University.

Code: MIT licence (see `LICENSE`).
