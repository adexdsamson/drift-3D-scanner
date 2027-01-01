# Drift

A 3D mine scan viewer for pinning comments to the rock and resolving them, meant for a team.
Sharing is not built yet: comments are saved only in your own browser (localStorage), and
nobody else sees them.
This is a personal project. AI tools were used to build it.

## Scan credit

The demo is built for "UWB Measurements and 3D Model of a Mine Tunnel",
[zenodo.org/records/18835599](https://zenodo.org/records/18835599), CC BY 4.0.

`web/public/sample.ply` is **not** that scan yet. It is a synthetic tunnel from
`scripts/make_synthetic_tunnel.py`, used until the real scan is added.

## Run it

Needs Node 22.22 or later (the tests need 22.22.2+, 24.15+ or 26+).

```sh
cd web
npm ci
npm run dev
```

Checks: `npm test`, `npm run lint` and `npm run build`. The workflow in
`.github/workflows/web.yml` runs them, and the script tests, on every push and pull request.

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

## Deploy

A push to `main` that passes the checks asks the static host to deploy that commit. Until the
secret below exists, nothing is deployed and the workflow still passes.

1. Create the static site on the host, from this repository and the `main` branch:
   - root folder `web`
   - build command `npm ci && npm run build`
   - publish folder `dist` (that is `web/dist`)
   - environment variable `NODE_VERSION` set to `22.22.2`
   - automatic deploys off, so that only checked commits go out
2. Copy the site's deploy hook URL.
3. Save it as a repository secret named `DEPLOY_HOOK_URL`. Never commit it.

The workflow adds `&ref=<commit>` to the URL, so the host must give a hook URL that already
has a query string and accepts `ref`.
A green deploy step only means that the host accepted the request. Check on the host that the
build finished.
