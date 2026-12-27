# Project Documentation

This directory is the maintained knowledge base for the blog repository. It is organized from broad project structure to module-specific details.

## Read Order

1. `architecture.md`: understand the repository layers and how data flows through the site.
2. `routing.md`: understand URL structure and page entry points.
3. `content-model.md`: understand collection schemas and frontmatter rules.
4. `writing-style.md`: understand Pot's article voice before editing or expanding blog content.
5. `styling.md`: understand the visual system and global style constraints.
6. `components.md`: understand the UI component groups and ownership boundaries.
7. `interaction.md`: understand global events, storage keys, and page-transition behavior.
8. `scripts.md`: understand local automation and content creation scripts.
9. `deployment.md`: understand the build and deployment path.
10. `analytics.md`: understand anonymous event collection, aggregation,
    privacy, and Dashboard operations.
11. `modules/*/overview.md`: understand each content module in more detail.
12. `modules/space/overview.md`: understand the isolated `/space` implementation contract.
13. [Testing](testing.md), [performance](performance.md) and [accessibility](accessibility.md) describe release checks, measured baselines and manual review.
14. `plans/*`: understand approved multi-stage improvements and their execution boundaries.

Completed implementation plans:

- `plans/quality-baselines.md` records the original scope. The three maintained quality documents above now own the checks and policies.

- `plans/content-architecture-refactor.md`: staged multi-agent migration for
  first-class Blog series and albums, tightened domain boundaries, and annual
  Space editions, completed and accepted on 2026-08-10.

Current parked plans:

- `plans/series-and-tags-discovery.md`: future independent Series and Tags
  discovery modules, their boundaries, and restart conditions.
- `plans/blog-authoring-workflow.md`: a blog draft creation flow followed, only
  if justified, by broader authoring automation.
- `plans/search-module-documentation.md`: a maintained Search module overview.
- `plans/architecture-decision-records.md`: a lightweight ADR structure and
  adoption policy.
- `plans/immersive-404.md`: a bounded interactive treatment for the existing
  404 route that keeps recovery immediate and accessible.
- `plans/article-level-experiences.md`: criteria and boundaries for
  content-driven interactive article experiences.

## Documentation Layers

- Root entry: `AGENTS.md` keeps short collaboration notes for AI-assisted maintenance.
- Project layer: files directly under `docs/project` describe cross-cutting architecture, routes, content, styling, components, interactions, scripts, and deployment.
- Analytics layer: `docs/project/analytics.md` defines the shared browser,
  Nginx, aggregation, privacy, and private Dashboard data contract.
- Writing layer: `docs/project/writing-style.md` captures article voice and expansion preferences for future blog edits.
- Module layer: `docs/project/modules/*` describes blog, watch, music, search, or other feature areas.
- Plan layer: `docs/project/plans/*` records active or parked future work,
  dependencies, conversation boundaries, and restart conditions. Once a plan is
  implemented and its lasting decisions are reflected in maintained project
  documentation, the completed process document can be removed.
- Decision layer: future files under `docs/project/decisions` should record important design decisions and tradeoffs.

## Maintenance Rule

When a change modifies a project convention, update the nearest matching document in this tree during the same change. Keep documents focused: one document should explain one level of the system, not every detail in the repository.
