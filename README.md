<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/41b3e062-d6a0-4297-8295-0eb2d86853ed

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`

## Manual production deploy

Git pushes and merges do not deploy. The Vercel project keeps Git deployments off.
Run this command from the repository root on `main`:

```bash
npx vercel@latest --prod
```

If the folder is not linked to the Vercel project yet, run `npx vercel@latest link` once first.

### Server settings in Vercel

Set these in the Vercel project for Production before the deploy:

- `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`: required for saved quotes, variations, numbers, MCP keys and the stored dashboard. Keep the service role key server-only.
- `LINZ_BASEMAPS_API_KEY` and `LINZ_DATA_API_KEY`: required for the aerial map routes.
- `GEMINI_API_KEY`: required for AI routes. Without it, those routes return their existing fallback responses.
- `VITE_GOOGLE_MAPS_API_KEY` or `GOOGLE_MAPS_API_KEY`: required for Google address lookup.

### Limits on Vercel

- Rate-limit counters for client links live in function memory. They apply per running instance, not across all instances.
- LINZ region ingest jobs keep state in function memory. Long jobs do not continue reliably between separate Vercel requests.
