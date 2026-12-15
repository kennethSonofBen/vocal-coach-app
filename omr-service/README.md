# OMR service

A small, optional HTTP service that turns a PDF, PNG or JPEG of printed sheet music into MusicXML, so the app's "Scan sheet music" button can load it. It runs [Audiveris](https://github.com/Audiveris/audiveris), a free open-source optical music recognition (OMR) engine, as a separate process. `server.mjs` uses Node built-ins only, so there is nothing to install apart from Node 22 and the converter.

Recognition is not perfect: it works best on clean printed scores and PDFs, and is weaker on phone photos, lyrics and dense choral pages. The app marks scanned scores as possibly inaccurate.

## Run with Docker

```sh
cd omr-service
docker build -t vocal-coach-omr .
docker run --rm -p 127.0.0.1:4319:4319 vocal-coach-omr
curl http://localhost:4319/health   # {"ok":true}
```

The image installs a pinned Audiveris release (`AUDIVERIS_VERSION` build argument). Audiveris 5.11.0 (`Audiveris-5.11.0-ubuntu24.04-x86_64.deb`, installed to `/opt/audiveris/bin/Audiveris`, with its own Java) was installed and tested on Ubuntu with `node server.mjs`; the Docker image itself has still not been built. It is not built in CI; if the download fails, check the `.deb` asset name on the [releases page](https://github.com/Audiveris/audiveris/releases) and pass `--build-arg AUDIVERIS_DEB=<name>`.

## Run locally

Install Audiveris from its releases page so that `audiveris` is on your `PATH` (or set `OMR_COMMAND`), then:

```sh
node omr-service/server.mjs
```

## Settings

| Variable           | Default                                                                                                        | Meaning                                                   |
| ------------------ | -------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| `PORT`             | `4319`                                                                                                         | Port to listen on                                         |
| `OMR_HOST`         | `127.0.0.1`                                                                                                    | Address to listen on (`0.0.0.0` in the Docker image)      |
| `OMR_COMMAND`      | `audiveris -batch -constant org.audiveris.omr.image.ImageLoading.pdfResolution=400 -export -output {out} {in}` | Converter command, split on spaces (no shell)             |
| `OMR_MAX_MB`       | `20`                                                                                                           | Largest upload, in MB (413 above it)                      |
| `OMR_TIMEOUT_SEC`  | `180`                                                                                                          | The converter is killed after this many seconds (504)     |
| `OMR_ALLOW_ORIGIN` | `*`                                                                                                            | `Access-Control-Allow-Origin`; set it to the app's origin |

`{in}` and `{out}` are replaced by an input file and an output directory that the service creates in a fresh temp directory (removed after each request). The first `.mxl` written under `{out}` is returned, else the first `.musicxml`/`.xml`. One conversion runs at a time; others get 503.

The default command makes Audiveris read PDFs at 400 dpi instead of its default 300 (the setting affects PDFs only, not PNG or JPEG): at 300 dpi Audiveris misread a tempo crotchet as a whole note, 400 dpi fixed it and takes about twice as long, and 500 dpi and above exceed Audiveris's 20 Mpx image limit.

## Staff labels

Audiveris keeps only the lowest line of a staff label written on two lines, so a hymn-style score labelled "S. A." and "T. B." comes out with parts named "A." and "B.". When the converter also writes its project file `{out}/input.omr` (Audiveris does), the service reads the label lines of each part in the first system of the first page and writes the full label (e.g. "S. A.") into the MusicXML `part-name` and `part-abbreviation` of parts whose label has two or more lines; the app then splits them into Soprano, Alto, Tenor and Bass. Nothing else in the score changes. If there is no `.omr`, nothing to change, or anything in it can't be read, the service returns Audiveris's output unchanged.

## Security

The service has no authentication. `node server.mjs` listens on `127.0.0.1` only, so other machines can't reach it unless you set `OMR_HOST=0.0.0.0` (the Docker image does, so publish its port only to `127.0.0.1`, e.g. `-p 127.0.0.1:4319:4319`). With the default `OMR_ALLOW_ORIGIN=*`, any website you visit can also send it files to convert (it stores nothing, but it can use your CPU). Set `OMR_ALLOW_ORIGIN` to the app's origin, and run it only on a machine or network you trust.

## API

- `GET /health` → `{"ok":true}`
- `POST /convert` with the raw file as the body (PDF, PNG or JPEG, detected from the bytes) → the MusicXML file, or a JSON `{"error": "..."}` with 413, 415, 422, 500, 503 or 504.

## Connect the app

Build or run the app with `VITE_OMR_URL` set to the service's base URL:

```sh
VITE_OMR_URL=http://localhost:4319 npm run dev
```

Without `VITE_OMR_URL`, the scan button is disabled and the app suggests converting the file to `.mxl` with Audiveris or MuseScore and opening it with "Open score".

## Alternative engine: oemer

[oemer](https://github.com/BreezeWhite/oemer) (or homr) uses deep learning and copes better with skewed phone photos, but is slower without a GPU and weaker on multi-page PDFs. To use it, install it next to the service and change the command, for example:

```sh
OMR_COMMAND="oemer -o {out} {in}" node omr-service/server.mjs
```

It writes `.musicxml`, which the service also returns.

## Licence

Audiveris is licensed under the AGPL-3.0. The service only runs it as an external process through its command line and neither links to nor modifies it, so the app's and this wrapper's licences are unaffected. If you publish the Docker image, you distribute unmodified Audiveris and must point to its source: <https://github.com/Audiveris/audiveris>.
