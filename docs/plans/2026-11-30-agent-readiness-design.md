# Agent readiness: approved design

The public homepage serves the selected school day's substitutions in initial HTML. Signed-in users retain personal scope by default and can choose all; server-side timetable queries are scoped to the authenticated user. The same date clamping, demo behavior, rate limiting, source cache, stale fallback and validation apply to API, HTML and Markdown. No authenticated representation is shared-cacheable.

Markdown negotiation rewrites only the homepage to a route handler. Fallback rewrites offer a Markdown 404 only after all real routes have been tried; ordinary browser 404 pages retain the Next.js layout. Accept preferences, Vary: Accept and existing security headers are preserved. Machine-readable guidance documents public API parameters and limitations, not account credentials or private endpoints.

Add truthful SoftwareApplication JSON-LD, Open Graph metadata and a generated PNG preview image, fix heading hierarchy without changing styling, and keep existing German legal pages. Do not manufacture business schema or duplicate pages for a score. Contact address is the user-approved iCloud alias. Search ranking remains an external diagnostic rather than a code guarantee.

Tests cover negotiation preferences, unknown URLs, error/stale states, server date selection, guest versus personal scope, scoped queries and safe serialization. Validate the complete suite, lint, types, production build and local HTTP responses. No production deployment or production database writes are part of this change.

## Approved calendar revision

Per user feedback, replace the explanatory overlay in the calendar grid with a compact information button in the lower-right corner. Reveal the existing guidance on hover or keyboard focus, and toggle it on touch/click; support Escape and outside dismissal. Preserve every date cell and its selectability. Verify a personal match against current school data using one temporary timetable entry, then restore the original timetable and compare the reloaded table.
