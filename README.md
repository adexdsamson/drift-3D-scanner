# Drift

A 3D mine scan viewer where a team pins comments to the rock and resolves them.
"Start a room" makes a shared room, and its lead invites others with a link as viewer or reviewer.
Without a room, comments are saved only in your own browser (localStorage), and nobody else sees
them. They stay there when you start a room, and "Leave room" shows them again.
A browser keeps one room at a time. Only the browser that started a room can open it as lead, so a
lead who leaves, or who goes to another room, can't come back as lead. The app asks first.
This is a personal project. AI tools were used to build it.

## Scan credit

The demo is built for "UWB Measurements and 3D Model of a Mine Tunnel",
[zenodo.org/records/18835599](https://zenodo.org/records/18835599),
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

`web/public/sample.ply` is the point cloud of that record, `Cave_Segment1.ply`, with fewer points:
`scripts/prepare_sample.py` kept 925,919 of the 22,375,755 points, spread evenly over the file, to
stay under 25 MB. Nothing else changed.

- Coordinates: x, y and z as doubles, in metres. They are local, not on a mine or map grid, and the
  record does not say which way is north. In the full scan x is -9.0 to 51.9, y -92.9 to 2.7 and
  height 268.5 to 300.1. In the sample y ends at -1.9 and height at 299.9.
- Colour: red, green and blue, 8 bits each. The viewer colours by height and does not show them yet.

The comments in a new room are examples. They are not from the people who made the scan.

## Run it

Needs Node 22.22 or later (the tests need 22.22.2+, 24.15+ or 26+).

```sh
cd web
npm ci
npm run dev
```

Checks: `npm test`, `npm run lint` and `npm run build`. The workflow in
`.github/workflows/ci.yml` runs them, and the script tests, on every push and pull request.

`npm ci` also downloads the Cypress program, which only the browser test below needs. To skip it,
set the environment variable `CYPRESS_INSTALL_BINARY=0`.

## Run the API

The shared rooms need the API. It needs the .NET 10 SDK and a PostgreSQL 16 server.

```sh
dotnet run --project api      # http://localhost:5080/health
dotnet test                   # from the root folder
```

Both use the server on `localhost` as the user `postgres` without a password. To use another
one, set the environment variable `ConnectionStrings__Drift`, for example
`Host=localhost;Database=drift;Username=me;Password=...`. The tests make their own databases
on that server, named `drift_test_...`, and drop them at the end.

To use it in the web app, give its address when you start or build the web app:

```sh
cd web
VITE_API_URL=http://localhost:5080 npm run dev   # open http://localhost:5173
```

Without `VITE_API_URL` there are no rooms, and the rest works as before. It is part of the built
files, so it is public: never put a secret in it. The API accepts only the page address in its
`SiteUrl` setting, which is `http://localhost:5173` here, so `127.0.0.1` or another port does not
work.

Every new room starts with three comments from `api/Rooms/SampleComments.cs`. Their positions are
on `web/public/sample.ply`, so choose new ones when that file changes. A test checks this.

The API creates and updates its tables when it starts. After a change to `api/Data/`, add a
migration:

```sh
dotnet tool restore
dotnet ef migrations add NameOfTheChange --project api
```

Rooms close after 7 days without activity. The API deletes them when it starts and once a day.

Limits, to keep a public demo small:

| What | Most |
|---|---|
| Requests from one address | 60 a minute |
| New rooms from one address | 10 a day (UTC) |
| New rooms from everybody | 200 a day (UTC) |
| Guests and invites in a room | 100 of each |
| Comments in a room, replies to a comment | 100, 50 |
| History of a room | the newest 500 lines are kept, and the app shows 100 |

An IPv6 network (/64) counts as one address. For the limit on new rooms, each room has a hash of
the address that started it, made with `TokenKey` and the date. The address itself is not stored.
The hash is kept as long as the room and deleted with it, after 7 days without activity. A room that
stays in use has no end date, so its hash has none either.

## Test it in a browser

`web/cypress/e2e/shared-review.cy.ts` plays a lead, a reviewer and a viewer in one room. It needs
Chrome and PostgreSQL. Start the API and the web app as above, with `VITE_API_URL`, then:

```sh
cd web
npm run e2e
```

It makes one new room in the API's database each time, so it can run 10 times a day against one
API. If you start the API again without a `TokenKey`, as above, it counts from 0. If you run the
test again at once, it can reach the limit of 60 requests a minute, so wait a minute first.

The workflow in `.github/workflows/ci.yml` runs `dotnet test` and this test on every push and
pull request, with its own PostgreSQL, the built web app and the API in production mode.

## Search the comments

"Search comments" puts the comments that are closest in meaning to your words first, whether or not
they use the same words. It shows all of them, and the pins on the scan do not change.

- The small model does not know mine terms, so a small list helps it:
  `web/src/lib/search/mineTerms.ts` gives it plain words for terms such as "seepage" (water leak).
  The comments on screen and saved comments do not change, and terms that are not on the list stay
  weak. Someone who knows mining should review the list.
- The search runs in your browser. The comments and the search text are not sent anywhere.
- The first search downloads a small model (`Xenova/all-MiniLM-L6-v2`, about 23 MB) from
  huggingface.co, which sends the browser to its file host (such as `us.aws.cdn.hf.co`), and the program that runs it (about 15 MB, or 4 MB if the host compresses it) from
  this site. Without a search, neither is downloaded. The browser normally keeps both.
- Until the model is ready, and when it can't be loaded, search shows only the comments that have all
  of your words in their text or replies. A download that brings nothing for a minute counts as
  failed. A slow one may go on.

The model's version is fixed in `web/src/lib/search/embed.worker.ts`. The automatic tests use a
stand-in for the model, so check the real one by hand after a change to it:

1. Open the app on a computer with internet access. Post these comments in this order: "Loose rock in
   the roof", "Rubble on the floor", "Seepage on the east wall".
2. Search for "water leaking" and wait for "Closest in meaning first."
3. "Seepage on the east wall" should be first.

With the mine-term list the check passes: the seepage scores 0.51 and "Loose rock in the roof" 0.22.
This is because the list says that seepage is a water leak, not because the model knows the word.

If the app says that search by meaning isn't available, look at the requests to huggingface.co and
its file host in the browser's network tools.

In `web/package.json`, `overrides` replaces `onnxruntime-node` with a small package. Only Node needs
the real one, and on Linux its install script downloads large graphics card files. Its version must be
the one that `@huggingface/transformers` asks for. A test fails if an update makes them different.

## Open your own scan

"Open file" reads LAS and LAZ files up to version 1.4 and 500 MB. The file stays on your
computer. Files with more than 2,000,000 points are thinned. Comments are only for the sample.

COPC files are LAZ files with blocks of different sizes, which the decoder can't follow. The app
says so and asks for plain LAS or LAZ.

Tried by hand in Chromium on Linux on 2027-01-02, with invented points:

| File | Result |
|---|---|
| LAS 1.2, 280 MB, 8.2 million points | opens in about 2 s |
| LAS 1.4 without compression, 489 MB, 16.3 million points | opens in about 2 s |
| LAZ 1.4, 390 MB, 42 million points | opens in about 27 s |
| LAS and LAZ 1.4 with 1,512 extra bytes in each point | both open |
| COPC, 3 million points in 9 blocks, made with lazrs | the message above |

Not tried: a COPC file from another program, other browsers, and a computer with little memory.

The small test files come from `scripts/make_las_fixtures.py` (needs numpy, laspy and lazrs).

## Prepare a scan

Needs Python 3 with numpy, and pytest for the tests.

```sh
python3 scripts/prepare_sample.py scan.ply web/public/sample.ply --max-points 2000000 --max-mb 25
python3 -m pytest scripts
```

## Deploy

A push to `main` runs the checks in `.github/workflows/ci.yml`, and then asks the hosts to deploy that
commit. Both deploys wait for the browser test. The web app also waits for its own checks, and the API
for `dotnet test`. The two deploys don't wait for each other. A pull request never deploys. Until the
secrets below exist, nothing is deployed and the workflow still passes.

### The first time

The site needs the address of the API, and the API needs the address of the site. This order works:

1. **Create the site** on the static host, from this repository and the `main` branch. Leave out
   `VITE_API_URL` for now: the site then works without shared rooms. Note its address.
   - root folder `web`
   - build command `npm ci && npm run build`
   - publish folder `dist` (that is `web/dist`)
   - environment variable `NODE_VERSION` set to `22.22.2`
   - environment variable `CYPRESS_INSTALL_BINARY` set to `0`, as the site does not need Cypress
   - automatic deploys off, so that only checked commits go out
2. **Create the API** with an empty PostgreSQL 16 database, as in "API" below. Give it the address
   of step 1 as `SiteUrl`. Wait until `https://YOUR-API/health` answers 200, and note the address.
3. **Connect the site**: set its environment variable `VITE_API_URL` to the address of the API,
   without a path or a `/` at the end.
4. **Build the site again** by hand on the host. The address is part of the built files, so the
   setting does nothing before that. "Start a room" then shows on the site. Start one.
5. **Check the request limit**, as in "API" below. If it is wrong, all visitors can share the limits
   of one address.
6. **Turn on the deploys**: copy the deploy hook URL of each service, and save them as the
   repository secrets `DEPLOY_HOOK_URL` (the site) and `API_DEPLOY_HOOK_URL` (the API). Never commit
   them. From the next push to `main`, the workflow starts the deploys.

If the address of the site changes, change `SiteUrl`. If the address of the API changes, do steps 3
and 4 again.

The workflow adds `&ref=<commit>` to its URL, so the host must give a hook URL that already
has a query string and accepts `ref`.
A green deploy step only means that the host accepted the request. Check on the host that the
build finished.

### API

`render.yaml` describes the API for Render's free plan. Create it there as a Blueprint. Render
asks for two values, which are never saved in this repository:

- `ConnectionStrings__Drift`: the PostgreSQL connection string in the .NET form
  (`Host=...;Database=...;Username=...;Password=...;SSL Mode=VerifyFull`), not the
  `postgresql://` form.
- `SiteUrl`: the address of the web app, such as `https://example.com`. The API refuses requests
  from pages on any other site.

Render makes the third one, `TokenKey`, itself. It signs the session tokens and has 32 characters
or more. If it leaks, change it: old tokens stop working and the web app asks for new ones. On your
own machine the API makes a new key at each start. A new key also starts the count of new rooms
from one address again.

The API limits requests and new rooms by address. It reads that address from the end of the
`X-Forwarded-For` header, and `ProxyHops` in `render.yaml` says how many proxies add to it. Render
does not document the number, so check it after the first deploy:

```sh
for i in $(seq 61); do
  curl -s -o /dev/null -w '%{http_code}\n' -H "X-Forwarded-For: 198.51.100.$i" https://YOUR-API/health
done
```

- The last answer must be 429. If all are 200, clients can invent an address: lower `ProxyHops`.
- Right after that, open `/health` on a phone without Wi-Fi. It must work. If it gives 429, people
  share one limit: raise `ProxyHops` by one and do both checks again.

Render's automatic deploys are off, so that only checked commits go out. Without the secret
`API_DEPLOY_HOOK_URL`, start each deploy on Render by hand.
