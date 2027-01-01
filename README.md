# Drift

A 3D mine scan viewer where a team pins comments to the rock and resolves them.
This is a personal project. AI tools were used to build it.

## Scan credit

The demo is built for "UWB Measurements and 3D Model of a Mine Tunnel",
[zenodo.org/records/18835599](https://zenodo.org/records/18835599), CC BY 4.0.

`web/public/sample.ply` is **not** that scan yet. It is a synthetic tunnel from
`scripts/make_synthetic_tunnel.py`, used until the real scan is added.

## Run it

Needs Node 22.22 or later.

```sh
cd web
npm install
npm run dev
```

Checks: `npm test`, `npm run lint` and `npm run build`.

## Open your own scan

"Open file" reads LAS and LAZ files up to version 1.4 and 500 MB. The file stays on your
computer. Files with more than 2,000,000 points are thinned. Comments are only for the sample.

The small test files come from `scripts/make_las_fixtures.py` (needs numpy, laspy and lazrs).

## Prepare a scan

Needs Python 3 with numpy, and pytest for the tests.

```sh
python3 scripts/prepare_sample.py scan.ply web/public/sample.ply --max-points 2000000 --max-mb 25
python3 -m pytest scripts
```
