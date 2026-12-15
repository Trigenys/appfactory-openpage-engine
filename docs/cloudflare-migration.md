# Cloudflare engine migration

The Worker uses the existing JSON generation, Gemini proposal, Pexels enrichment and standalone export implementation. Vercel remains untouched as rollback until Cloudflare is proven. The Worker serves the Vite editor as Static Assets; API calls use native Fetch. Direct Vercel publication is retired on Cloudflare (HTTP 410): generated sites must follow AppFactory GitHub + Cloudflare publishing. The legacy editor generation endpoint now requires bearer authentication; no shared service key is embedded in the browser. Local visual editing and export remain available; interactive AI needs a future user-authenticated broker, not a public provider key.

## Provision

Reuse AppFactory's existing brownfield TypeScript Worker recipe from .appfactory/worker.json. The isolated backend package pins the same Wrangler version as AppFactory, while the root npm lockfile and UI remain unchanged. The migration workflow is manual and only runs on the repository's existing master branch. A narrow central OIDC authorization for that branch is required (never grant broad access or rename the branch silently).

The canonical expected Worker is appfactory-openpage-engine-api. Do not create an unmanaged Worker outside AppFactory, which would cause adoption conflicts.

## Secrets and verification

Configure server-side APPFACTORY_ENGINE_TOKEN and GEMINI_API_KEY via the Cloudflare dashboard/approved secret mechanism. Optional PEXELS_API_KEY and GEMINI_MODEL can be configured separately. No secrets in code, GitHub logs, browser storage or client bundles. Reuse the current AppFactory token through a server-side handoff; do not rotate the production caller before cutover. /health returns configuration booleans only and is degraded until token and Gemini are present.

After build and provisioning, verify /health, unauthorized API rejection, authenticated export, real Gemini generation, real enhancement and editor static asset navigation on the Cloudflare origin. Verify the exact deployed revision. Only after these checks change OPENPAGE_GENERATOR_URL and OPENPAGE_EXPORT_URL in AppFactory to the new origin (enhancement automatically derives its endpoint). Do not remove the former deployment or change DNS before the new origin passes. Restore the prior endpoint URLs if necessary.

## Validation

Root CI runs typecheck, Vite build, Vitest and Wrangler dry-run. Tests exercise request-scoped provider configuration, authentication and route bounds. Mock provider results are not live production evidence. The migration is not complete until the actual Cloudflare endpoint passes all runtime checks.
