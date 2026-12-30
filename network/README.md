# RailLock timetable and source credits

RailLock uses the TrainRadar railway databases by Sarthak Aggarwal, pinned to [commit 02039de](https://github.com/CodeSarthak/trainradar/tree/02039de52b7284073e050e271381ea0141d042b9/public/data). See [the original data notes](TRAINRADAR.txt), [regional licence](mumbai-licence.txt), [snapshot metadata](snapshot.json) and [upstream notice](https://github.com/CodeSarthak/trainradar/blob/02039de52b7284073e050e271381ea0141d042b9/NOTICE.md). No TrainRadar artwork, branding, site code or 3D models are included.

- The railway databases, including the modified timetable, track files and corresponding seed data, are made available under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Station locations and inferred railway alignments include © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) via Geofabrik. The source databases accompany this distribution as services.bin and alignments.bin.
- Timetable data is derived from [pjay-in, Indian Railways Delays](https://huggingface.co/datasets/pjay-in/indian-railways-delays) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) and regional sources. These include India GTFS by reclaim.city, Chennai suburban rail and MRTS under ODbL, Mumbai regional feed © 2026 Amogh Lele under MIT and Western Railway suburban schedules. See the included original notes for full source details.
- The small basemap derives from the Natural Earth public domain world data bundled with QGIS. It provides geographical context only. The train illustration and interactive client are RailLock work.
- App source is licensed separately under [MIT](../LICENSE). Keep these data notices with the data when sharing the project.

## Reproducing the import

Run `python network/generate.py` with Python 3.11+ from the project root. It uses only the standard library. It checks the two input files against their upstream Git blob IDs. The compiled database seed, station and timetable JSON, and multi-resolution track JSON are already included. The optional basemap rebuild requires GDAL with Python bindings and the QGIS world GeoPackage. Run `python network/coast.py /path/to/world_map.gpkg`.

The pinned input covers 16 November through 20 December 2026. It contains 8,411 stations and 12,352 service numbers. RailLock retains weekly masks, full stop order, overnight offsets, dwell times and leading zeros. The importer moves 92 non-increasing arrivals to at least one minute after the preceding departure and raises their departures if necessary. It keeps 86,278 shared railway shapes, indexes them in one-degree geographic tiles and reconstructs 15,499 station-to-station paths using signed references. The selected service, interpolated train positions and local track view use the original points. The background network has two lighter versions for national and regional views. The importer estimates distance using the original paths. A missing leg uses a straight line. Some service labels are expanded for readability. The inferred track or distance may differ from a real journey.

## How playback works

The fleet shows the latest departed instance of each running service number. It estimates distance by elapsed travel time between calls, including stationary time at scheduled stops. It does not fetch live telemetry, delays, exceptions, or cancellations. The SVG renderer reserves space for station labels and reduces overlapping markers. Zooming in reveals more of the local network. The running count includes services hidden by this spacing rule. The selected service follows the chosen origin date and journey day. The route list can jump to an individual call. Times use IST, and +1 means one calendar day after departure. A day selector appears on overnight trains.

The planner indexes calls by station, searches direct services and falls back to earliest arrival for a connection, allowing 15 minutes between legs. Transfers must be booked separately and are educational suggestions. No fares, platform or transfer guarantees are provided. Do not rely on this simulation to travel.

## Database boundary

Internal train IDs 101–103 keep the historical seven-stop lab fixtures reproducible. Public radar services use internal IDs 104 and above, while the original string remains the displayed train number. A scheduled run uses 100000000 + 20000 × days since 1 January 2000 + internal train ID. Lab runs use their own serial sequence. At most 14 origin dates are offered. Weekly masks determine which of those dates exist. Calendar refresh extends the window without deleting older reservations. The importer, web assets and database must be deployed together.

Each simulated passenger service offers three coaches with 24 seats. The opening fixtures use a small set of sample reservations. Other runs read the same seat template and materialise their own run-seat rows on first hold in the reservation transaction. PostgreSQL validates the selected stop indices and enforces non-overlap across the resulting intervals.
