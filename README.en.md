<div align="center">

# Tuval

**A digital gallery for artists and school art clubs.**
Photograph your work with your phone or in the browser; Tuval straightens it out and hangs it in your portfolio.

[Türkçe](README.md) · [Architecture](docs/ARCHITECTURE.md) · [Roadmap](docs/ROADMAP.md) · [Digitization](docs/DIGITIZATION.md) · [Live events](docs/EVENTS.md)

![Next.js](https://img.shields.io/badge/Next.js_16-000?logo=nextdotjs&logoColor=white)
![Expo](https://img.shields.io/badge/Expo_SDK_58-000020?logo=expo&logoColor=white)
![Hono](https://img.shields.io/badge/Hono-E36002?logo=hono&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white)
![Python](https://img.shields.io/badge/Python_3.12-3776AB?logo=python&logoColor=white)
![OpenCV](https://img.shields.io/badge/OpenCV-5C3EE8?logo=opencv&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)

<img src="docs/readme/web/home.webp" alt="Tuval's home page: a gallery of artworks hung at their own proportions on a deep blue wall" width="100%">

</div>

> "Tuval" (Turkish for _canvas_) is a working name; it will change once the brand is settled. The product and its interface are in Turkish.

## What is Tuval?

A student's paintings usually end up in a folder, a phone's camera roll or on the wall of a club room. Tuval gives every artist a portfolio page the moment they sign up, and gives school clubs a place to run their community, announcements and competitions.

The hard part is getting the work **into digital form**. A photo taken on a desk, under a lamp, at an angle looks poor in a portfolio. Tuval finds the work in the photo, corrects the perspective, evens out the light and brings the colour back towards the original. It does not touch the work itself: brush marks, paper texture and deliberate colour shifts are kept.

|                                 |                                                                                                   |
| ------------------------------- | ------------------------------------------------------------------------------------------------- |
| 🖼️ **Gallery and magazine**     | A home page made of publicly shared works, an explore page, club and platform news                |
| 👤 **Portfolio (`/@username`)** | Created automatically at sign-up; pick the wall colour, the hanging and the label style           |
| 📷 **Digitization**             | From a phone photo to a flat, rectangular, colour-true digital work, in the app or in the browser |
| 🏫 **Clubs**                    | Join by invite link; announcements, news and event posts; juried competitions                     |
| ⏱️ **Live events**              | A projected live drawing contest: a timer, submissions, voting from phones, a results reveal      |

---

## Screens

### Gallery and portfolio

Works are **never cropped**; the gallery hangs each one at its own aspect ratio. Every artist chooses their portfolio's wall colour, hanging (salon, eye line, grid) and label style.

<table>
  <tr>
    <td width="50%"><img src="docs/readme/web/portfolio-mert.webp" alt="An illustrator's portfolio on a Prussian blue wall, hung on an eye line"></td>
    <td width="50%"><img src="docs/readme/web/portfolio-defne.webp" alt="A watercolourist's portfolio on a sage wall, salon hanging"></td>
  </tr>
  <tr>
    <td><sub>Prussian blue wall, eye-line hanging</sub></td>
    <td><sub>Sage wall, salon hanging</sub></td>
  </tr>
  <tr>
    <td><img src="docs/readme/web/artwork.webp" alt="Artwork page: the wall takes its colour from the work, with label and tags beside it"></td>
    <td><img src="docs/readme/web/kesfet.webp" alt="Explore page with a technique filter and salon or grid view"></td>
  </tr>
  <tr>
    <td><sub>Artwork page: label, tags, likes and sharing</sub></td>
    <td><sub>Explore: filter by technique, browse as salon or grid</sub></td>
  </tr>
</table>

### From photo to digital work

Works are added from the web or from the app. Both clients use the same API and the same rules from `packages/shared`. The photo goes through the Python digitizer on the server, and the result is shown with a **before/after** comparison. If the detected corners are off, they can be moved by hand.

<table>
  <tr>
    <td width="50%"><img src="docs/readme/web/digitize-review.webp" alt="Before/after slider: a skewed, yellow-lit photo on the left, the corrected work on the right"></td>
    <td width="50%"><img src="docs/readme/web/digitize-corners.webp" alt="Corner adjustment: four draggable handles over the photo of the work on a table"></td>
  </tr>
  <tr>
    <td><sub>Before/after: perspective, light and colour correction</sub></td>
    <td><sub>Corner adjustment by mouse, touch or keyboard</sub></td>
  </tr>
  <tr>
    <td><img src="docs/readme/web/qr-dialog.webp" alt="Add artwork dialog: a QR code to scan with the phone, waiting for the phone"></td>
    <td><img src="docs/readme/web/panel-portfolyo.webp" alt="Portfolio settings: wall colour, hanging and label options"></td>
  </tr>
  <tr>
    <td><sub>QR bridge: start on the web, shoot on the phone, the web updates live</sub></td>
    <td><sub>Portfolio settings: wall, hanging, label</sub></td>
  </tr>
</table>

The digitization pipeline (`apps/digitizer`) runs each stage as its own module and records what each stage did with every result. The original photo is always kept, so a work can be reprocessed later.

```
S0 ingest → S1 detect → S2 geometry → S3 light → S4 colour → S6 detail → S7 output → S8 quality
  upright     find the     perspective +  flatten      white       texture-safe   sRGB JPEG   score and
              edge         aspect ratio   uneven light balance     sharpening                 issues
```

Edge detection combines classic image processing with a small segmentation model (ONNX). The phone's live camera also sends a corner suggestion to the server. Every change is measured against the evaluation setup in `apps/digitizer/eval` (synthetic and real phone shots).

### Android app

The Expo app uses the same API as the web. Its camera screen guides you to shoot the work face-on in soft light, or you can pick a photo from the gallery. The server's correction is reviewed on the phone as a before/after too. "Connect to web" scans the QR code on the computer, and the work shows up on the web right away.

<p align="center">
  <img src="docs/readme/mobile/02-akis.webp" alt="Feed: two columns of works on a deep blue background" width="23%">
  <img src="docs/readme/mobile/03-kesfet.webp" alt="Explore: sorting and technique filters" width="23%">
  <img src="docs/readme/mobile/13-eser.webp" alt="Artwork page: the work, its label and tags" width="23%">
  <img src="docs/readme/mobile/05-profil.webp" alt="Profile: the artist's own portfolio with editing shortcuts" width="23%">
</p>
<p align="center">
  <img src="docs/readme/mobile/06-ekle.webp" alt="Add artwork: take a photo, pick from the gallery or connect to the web" width="23%">
  <img src="docs/readme/mobile/07-bilgiler.webp" alt="Details: title, year and technique" width="23%">
  <img src="docs/readme/mobile/09-sonuc.webp" alt="Review the result: before/after slider" width="23%">
  <img src="docs/readme/mobile/10-koseler.webp" alt="Fix the corners: four orange handles" width="23%">
</p>
<p align="center"><sub>Feed · Explore · Artwork · Profile &nbsp;—&nbsp; Add artwork · Details · Review · Corners</sub></p>

### Clubs, magazine and competitions

<table>
  <tr>
    <td width="50%"><img src="docs/readme/web/kulup.webp" alt="Club page: cover image, club name, school and city"></td>
    <td width="50%"><img src="docs/readme/web/magazin.webp" alt="Magazine: large heading, featured stories and type filters"></td>
  </tr>
  <tr>
    <td><sub>Club page: members, posts, gallery</sub></td>
    <td><sub>Magazine: announcements, news, events and results</sub></td>
  </tr>
  <tr>
    <td><img src="docs/readme/web/yarisma.webp" alt="Page of a finished watercolour competition with its dates"></td>
    <td><img src="docs/readme/web/post.webp" alt="An editorial magazine story"></td>
  </tr>
  <tr>
    <td><sub>Competitions: entries, jury and a results story</sub></td>
    <td><sub>Editorial stories</sub></td>
  </tr>
</table>

### Live events

Clubs can run a live drawing contest. Participants join a lobby, the timer starts, everyone draws within the time and sends a photo of their work. The submissions are shown one by one on the projector, the room votes from their phones, and the top five are revealed in a show.

- Every timer runs on the **server's clock**; phones only display it.
- If a connection drops, the phone or the projector picks up where it left off when it reconnects.
- Participants without the app can join from their phone's browser.
- The record is permanent: who sent what and when, who gave how many points to whom. Results can be recomputed.
- Load-tested with k6 at 100 concurrent participants ([docs/YUK-TESTI.md](docs/YUK-TESTI.md), in Turkish).

### In a phone browser

The web interface is responsive down to 360 px. Someone who does not install the app can add works from their phone's browser too.

<p align="center">
  <img src="docs/readme/web/m-home.webp" alt="Home page gallery in a phone browser" width="30%">
  &nbsp;
  <img src="docs/readme/web/m-portfolio.webp" alt="A portfolio in a phone browser" width="30%">
  &nbsp;
  <img src="docs/readme/web/m-artwork.webp" alt="An artwork page in a phone browser" width="30%">
</p>

---

## Architecture

```mermaid
flowchart LR
  subgraph clients["Clients"]
    W["apps/web<br/>Next.js 16"]
    M["apps/mobile<br/>Expo"]
  end
  W -- "/api/* (same origin)" --> A
  M -- "Hono RPC" --> A
  A["apps/api<br/>Hono + Drizzle + Better Auth"] --> P[("PostgreSQL")]
  A -- "pg-boss jobs" --> Q["worker<br/>sharp variants"]
  A -- "HTTP" --> D["apps/digitizer<br/>FastAPI + OpenCV"]
  W -. "presigned PUT" .-> S[("S3-compatible storage<br/>R2 / RustFS")]
  M -. "presigned PUT" .-> S
  Q --> S
  D --> S
```

- **Layers:** `route` (HTTP + Zod validation) → `service` (business rules + authorization via `assertCan`) → `repository` (Drizzle).
- **One source of validation:** Zod schemas live in `packages/shared`; web, mobile and API use the same ones.
- **Images:** clients upload straight to storage with a presigned URL; the API never carries file bytes. Variants are made by a background job with sharp, EXIF (including GPS) is stripped, the original stays in a private bucket.
- **Same origin:** the web reaches the API through its own origin (`/api/*` rewrite), so cookies stay first-party.
- **Turkish text:** slugs and search are normalised for Turkish letters (`İ→i`, `ı→i`, `ş→s`…); ordering uses fractional indexing.

Details: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) (data model, permission matrix, API, flows, security; in Turkish).

## Tech stack

| Layer          | Built with                                                                                                                           |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Web            | Next.js 16 (App Router, RSC), React 19, Tailwind CSS v4, shadcn/ui (Radix), GSAP, Lenis, next-intl, react-hook-form, Tiptap, dnd-kit |
| Mobile         | Expo SDK 58 + Expo Router, Reanimated, Gesture Handler, VisionCamera, Skia, expo-image                                               |
| API            | Hono + `@hono/zod-openapi`, Drizzle ORM, PostgreSQL, Better Auth, pg-boss, sharp, AWS S3 SDK                                         |
| Digitization   | Python 3.12, FastAPI, OpenCV, NumPy, ONNX Runtime                                                                                    |
| Infrastructure | pnpm workspaces + Turborepo, Docker Compose (Postgres, RustFS, Mailpit), GitHub Actions                                              |
| Testing        | Vitest, Playwright (e2e + axe accessibility), pytest, k6                                                                             |

```
apps/
  web/         Next.js web app
  mobile/      Expo app (Android first)
  api/         Hono API + job queue
  digitizer/   Python digitization service and evaluation setup
packages/
  shared/      Zod schemas, types, error codes, text helpers
  tokens/      Design tokens (web CSS variables + mobile TS)
  config/      tsconfig, eslint, prettier
docs/          Architecture, design, roadmap, digitization, events
seed/          Manifest of the seed artworks (museum images, CC0)
load/          k6 load test
```

## Running locally

You need Node.js 24+, pnpm and Docker. For the digitizer, also Python 3.12 and [uv](https://docs.astral.sh/uv/).

```bash
cp .env.example .env          # fill in the empty secrets (openssl rand -base64 32)
docker compose up -d          # postgres, rustfs, mailpit
pnpm install
pnpm db:migrate
pnpm db:seed                  # 12 fictional artists, 55 works, clubs, stories, competitions
pnpm dev                      # web :3000, api :4000
```

```bash
pnpm --filter ./apps/digitizer dev   # digitizer :8000 (optional)
pnpm --filter mobile start           # Expo dev server (needs a development build)
pnpm lint && pnpm typecheck && pnpm test
pnpm --filter web test:e2e           # Playwright
```

Setting up the mobile app (development build, Google sign-in, push notifications): [apps/mobile/README.md](apps/mobile/README.md).

## Status

The product runs end to end locally; it is not live yet.

- ✅ Accounts and automatic portfolios, design system, artwork pipeline
- ✅ Home, explore, magazine, search
- ✅ Clubs, posts, competitions, admin panels
- ✅ QR upload bridge and the Android app
- ✅ Digitization layer and its evaluation setup
- ✅ Live events (load-tested at 100 people)
- 🔄 Adding works from the web: final improvements
- ⏳ Going live: production infrastructure, monitoring, legal texts, store preparation

Task-by-task progress and acceptance criteria: [docs/ROADMAP.md](docs/ROADMAP.md).

## About the images and data

- The artworks in the screenshots and the seed data are **CC0** images from the open access collections of the [Art Institute of Chicago](https://www.artic.edu/open-access) and [The Metropolitan Museum of Art](https://www.metmuseum.org/about-the-met/policies-and-documents/open-access). Their sources are listed in `seed/assets/manifest.json`. On the platform they are assigned to fictional artists; the real artist and credit line are kept with each work.
- Artist, school and club names are **fictional**; any resemblance to real people is coincidental.
- The "phone photo" in the digitization screens is a synthetic image made from a CC0 artwork.

## License

This repository is public to read, but it has no open source license: **all rights reserved**. Please ask for permission before using or redistributing the code.
