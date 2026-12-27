# Project Quality Baselines

Status: Implemented

The approved scope now lives in [testing](../testing.md),
[performance](../performance.md) and [accessibility](../accessibility.md).
See [deployment](../deployment.md) for the release and rollback workflow,
and [content model](../content-model.md) for calendar rules.

## Original scope

### Testing Documentation

Define:

- current unit, content-integrity, build, and browser verification layers
- what belongs in each layer
- fixture and test-data conventions
- local commands and CI ownership
- minimum verification by change type

The expected durable document is `docs/project/testing.md`.

### Performance Budget Documentation

Measure the current production build before choosing budgets. Define:

- relevant page archetypes
- JavaScript, CSS, image, and font measurements
- exceptions for intentionally heavy interactive pages
- warning versus blocking thresholds
- local and CI measurement commands

The expected durable document is `docs/project/performance.md`. Do not add a
blocking CI budget before a measured baseline and exception policy exist.

### Accessibility Documentation

Audit representative site-shell, archive, article, search, media, and
interactive-demo experiences. Define:

- keyboard and focus expectations
- semantic structure and accessible naming
- color contrast and reduced-motion behavior
- modal, nested-scroll, audio, and View Transition considerations
- manual and automated verification responsibilities

The expected durable document is `docs/project/accessibility.md`.
