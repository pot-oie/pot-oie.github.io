# Music Module

The music module records tracks and albums in YAML files and renders recent
listening, calendar, and full archive views.

## Source Areas

- Track content: `src/content/music`
- Album content: `src/content/albums`
- Assets: `src/assets/music`
- Schemas: `src/content-schema/music.ts`, `src/content-schema/albums.ts`
- Domain resolution: `src/domain/music.ts`
- Routes: `src/pages/music/index.astro`, `src/pages/music/[month].astro`
- Components: `src/components/RecentMusic.astro`, `src/components/MusicCalendar.astro`, `src/components/MusicCalendarView.astro`, `src/components/MusicArchive.astro`, `src/components/MusicCard.astro`, `src/components/TrackControl.astro`, `src/components/AlbumSidebar.astro`
- Utilities: `src/utils/calendar.ts`
- Scripts: `scripts/update-music.mjs`, `scripts/fetch-album.mjs`, `scripts/new.mjs`

## Content Rules

Music entries are YAML, YML, or JSON files loaded recursively from `src/content/music`.

Important fields:

- `title`
- `artist`
- `albumId`
- `trackNumber`
- `coverImage`
- `recordedAt`
- `audioPreview`
- `links`
- `appLinks`

Nested album directories are supported, such as `src/content/music/t-h-e-p-r-o-t-e-g-e`.
The nested path remains part of the stable track ID. Album metadata is not
repeated in those tracks: `albumId` points to the matching record in
`src/content/albums`, and `trackNumber` is unique within that album.

`recordedAt` is the listening-record date used by calendar grouping, recent
ordering, RSS, and annual Space selection. Album `releaseDate` has separate
release semantics.

Standalone tracks carry `coverImage`. An album track may provide a cover
override; otherwise `resolveMusicTracks` supplies the referenced album cover.
Routes resolve tracks once and pass the resulting models to Music components,
so components do not implement independent fallback rules.

Music route and homepage entry points load the collection before passing it to
the domain resolver and then to calendar and recent-listening components.
The homepage deliberately limits `RecentMusic.astro` to the five newest
standalone tracks and links to `/music` for the full archive; the compact rows
keep the module proportional as the collection grows.
The root Music route pairs a month-led calendar with a complete, newest-first
standalone-track archive grouped by recorded month. The archive supports
client-side title, artist, and recorded-month filters while retaining the
shared playback and platform-link behavior from the recent-listening
component. It starts as a compact newest-track preview and can be expanded or
collapsed; filtering temporarily reveals all matching tracks. Historical month
routes render the calendar and link back to the
single canonical archive instead of duplicating the full list. Calendar month
navigation uses adjacent controls plus one compact selector instead of a
growing horizontal month strip. Calendar dates
retain every track recorded on that day and link each entry to its archive row
rather than replacing earlier same-day entries. On mobile, a date opens a native
top-layer dialog constrained to the viewport; desktop keeps the anchored popover.
Long day lists scroll internally on both surfaces.
`TrackControl.astro` is the one
intentional component-level read: MDX authors supply a stable `trackId`, and
the component resolves that isolated record without requiring every article
layout to preload the full Music collection.

## Imports and feed links

Music creation checks the entire batch for collisions before writing. See
`../../scripts.md` for dry runs, overwrite behavior and draft defaults.
Each track keeps a stable RSS GUID derived from its full collection ID.
Standalone track links reveal their archive row, expanding the compact
list or resetting conflicting filters when necessary. Album tracks link to
a published review when one exists and otherwise fall back to `/music/`.

The root month and historical routes are static build snapshots. Rebuild
to add another month. The day marker uses Shanghai time at page entry,
on tab visibility changes and at midnight. A different month never marks a
day as today. Enter or Space on a populated date focuses the first desktop
link or opens the compact dialog. Escape restores the mobile date trigger.

## Playback

Global playback is coordinated through the audio element in `BaseLayout.astro`. Track controls communicate through custom browser events such as `pot:play-request`, `pot:audio-state`, and `pot:audio-progress`.

Cover buttons work with the keyboard. Desktop progress and volume use
labelled native range inputs. The persistent controller rebroadcasts state
on page load so returning controls recover pressed state, target volume
and playback position. A desktop resize closes any open mobile date dialog.

## Maintenance Notes

- If changing music fields, update `src/content-schema/music.ts` and
  `docs/project/content-model.md`.
- If changing album fields or relationships, update `src/content-schema/albums.ts`,
  `src/domain/music.ts`, and the offline integrity checks.
- If changing calendar grouping, update this document and review `src/utils/calendar.ts`.
