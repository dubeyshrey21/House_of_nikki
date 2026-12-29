# House of Nikki EMS — consolidated review update

## Security and authorization
- Added bounded process-local request throttling to registration, login, password recovery, and password reset endpoints.
- Added baseline HTTP security headers and disabled Express `X-Powered-By` disclosure.
- Restricted the Security Administration data-scope selector and backend validation to the two scopes currently implemented end-to-end: `ALL` and `SELF`.
- Added fail-closed checks to employee-document listing and download for unsupported legacy scopes.

## Experience and accessibility
- Restored the dashboard photo-control row (it was hidden by a later CSS override).
- Added a pause/resume control outside the photo area.
- Automatic slideshow rotation now respects `prefers-reduced-motion` and the pause state.
- Reduced duplicate image preloading to the single high-priority first-slide preload in the document head.

## Deployment support
- Added Netlify SPA fallback configuration.
- Added frontend/backend environment templates with placeholders only.
- Added deployment readiness notes covering managed MySQL, TLS, private persistent document storage, ClamAV, SMTP, and multi-instance rate limiting.

## Verification performed in this workspace
- All non-backup backend JavaScript files passed `node --check`.
- Rate limiter smoke test passed (allows configured requests, then returns HTTP 429 and Retry-After).
- Frontend `npm ci` did not complete before the execution timeout; therefore frontend lint/build and browser-level regression tests were not run here.
- No live database, SMTP, ClamAV, tenant-isolation, or deployment integration tests were possible from the source archive alone.

## Dashboard visual redesign follow-up — 2026-12-28

- Removed the optional slideshow Pause/Play control; automatic 5-second rotation and keyboard navigation (Left/Right, Home/End) remain.
- Corrected the hero photo stacking order. The controlled photo carousel was previously placed at a negative z-index inside an isolated hero, which could hide the photos behind the hero background. It now renders above the hero background and below the shade/content layers.
- Added role-aware “Workspace at a glance” panels using live pending-approval and unread-notification counts already loaded by the dashboard. Other panels link to existing employee, document, governance, and account modules; no invented workforce metrics were introduced.
- Added a consistent visual layer for the overview hero, navigation cards, operational panels, module tables, forms, focus states, and responsive layouts.
- Reused the archive's existing workplace photo assets. No new stock images were introduced and the previously rejected `office-workspace-unsplash.jpg` is not used.
- Existing routes, permissions, module components, and API calls were retained.
