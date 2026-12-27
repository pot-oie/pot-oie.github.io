# Accessibility baseline

Run `npm run build` and `npm run check:a11y`. The suite uses axe-core
WCAG 2.0 and 2.1 A/AA rule tags in Chromium. Every reported violation on the
audited states blocks CI. No rules or selectors are suppressed. Review
`incomplete` findings in `output/quality/axe/<name>.json` manually, especially
text over images, canvas, mixed backgrounds and transparent controls.

Samples cover the home shell, blog archive in both color schemes, ordinary
and technical articles, a lazy 3D demo after scrolling, music archive,
desktop and phone calendars, Watch, Space index and annual edition, an open
search modal and the missing-page response. Also scan results, no matches,
search failure, an open day dialog, an active audio track, an expanded Watch
review, expanded code and the mobile outline. Wait for fonts, CSS transitions
and the technical article's entry fade to finish before measuring contrast.
A clean sample does not establish
site-wide compliance. Other articles, media states, zoom levels and assistive
technology combinations still need review.

## Interaction contract

- Place a keyboard skip link before the normal header and keep a focusable
  main destination. Preserve heading order, landmarks, descriptive links,
  meaningful image alternatives and labels for icon controls.
- Give keyboard focus a visible outline in both themes. Visible control text
  should be part of its accessible name. Hidden menus stay inert. Keep
  expanded and pressed state synchronized after every Astro transition.
- Enter or Space activates buttons. Search and mobile listening days use a
  native modal dialog. Focus enters the dialog, Tab remains inside, Escape
  closes it and focus returns to the opener. Retain focus when tabbing into
  the desktop day popover. Date grids have weekday headers and week rows.
- Make nested code, navigation and modal surfaces keyboard scrollable. Exclude
  them from outer Lenis scrolling. Code controls expose expansion state.
  Audio starts on request. Covers and player controls expose play state,
  progress and volume have named range inputs, and the same audio node
  persists across normal pages.
- Aim for contrast of at least 4.5 to 1 for ordinary text and 3 to 1 for
  large text and essential non-text controls. Use text or shape alongside
  color. Check focus indicators over both artwork and plain backgrounds.
- Respect reduced motion on entry. The normal shell skips Lenis and
  shortens CSS transitions and animations. Annual Space owns its independent
  navigation, reduced-motion handling and layout.

## Manual review for interaction changes

1. Traverse the changed path using Tab, Shift+Tab, Enter, arrows and Escape
   without a mouse. Repeat after back/forward navigation and an Astro swap.
2. At narrow widths and 200% zoom, verify visible focus, target reachability,
   long lists and no clipped controls. Try the OS reduced-motion setting,
   dark mode and high contrast. Check focus after dismissing overlays.
3. With VoiceOver or NVDA, confirm names, current and expanded state, live
   updates and the reading order. Verify that demos convey their result in
   text and that controls remain usable when media or WebGL fails.
4. Record the tested browser, device and any limitations. Use a scoped
   regression test for any repeatable issue. Keep manual findings separate
   from automated pass counts.
