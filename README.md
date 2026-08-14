# फुर्सत.fm

A no-ads, playlist-first music player website — inspired by saloon.wtf — built with React + Vite + Tailwind CSS.

- Fixed player bar **at the top**: play/pause, previous/next, seek bar, volume, live track title — all powered by the YouTube IFrame Player API playing your playlist (`https://www.youtube.com/watch?v=gkCKTuR-ECI&list=RDgkCKTuR-ECI`).
- Full-bleed sunset background (from your reference image) with a warm "chai tapri" wood-toned player bar, Hindi display type, and a small sign-board detail.
- No visible YouTube chrome, no ads UI — just controls.

## Run it locally

```bash
npm install
npm run dev
```

Then open the printed local URL (usually http://localhost:5173).

## Build for production

```bash
npm run build
npm run preview
```

## Change the playlist

Open `src/App.jsx` and edit the two constants near the top:

```js
const VIDEO_ID = 'gkCKTuR-ECI'
const LIST_ID = 'RDgkCKTuR-ECI'
```

Swap these for any YouTube video/playlist ID pair. Note: `RD...` playlists are YouTube's auto-generated "radio mix" playlists tied to a seed video, so the exact queue can vary — for a fixed, hand-picked queue, create a normal playlist (`PL...` ID) instead.

## Swap the background images

There are two background images, switched purely by viewport width (CSS breakpoint, not device detection):

- `public/bg-mobile.jpg` — shown below the `sm` breakpoint (viewport < 640px)
- `public/bg-desktop.jpg` — shown at `sm` and above

Replace either file (same filename) or update the paths in `src/App.jsx` (`src="/bg-mobile.jpg"` / `src="/bg-desktop.jpg"`).
