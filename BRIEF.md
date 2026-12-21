# Project Brief: Sightline

*Last updated: 2026-12-21*

## Overview
- **Project:** Sightline — browser-based video review desk (playback, frame-stepping, drawing annotations, voice-note "takes", MP4 export)
- **Development workflow:** Specs, research, and planning in Grok; implementation with Grok and Claude; source hosted on GitHub.
- **GitHub status:** cursor-github connector (read-only) + `gh` CLI authenticated as `wimdemeere` on the shared computer.

## Links & Repository
- **GitHub repository:** [wimdemeere/sightline](https://github.com/wimdemeere/sightline) (public, MIT, branch `main`). App source lives in [browser/](https://github.com/wimdemeere/sightline/tree/main/browser) (104 files, unzipped from `browser-latest.zip` on 2026-12-21).
- **Live / staging URL:** [revid.grok.me](https://revid.grok.me/) (behind Grok sign-in gate)
- **Hosting:** Grok Apps (`grok.me`); `vercel.json` also present.

## Tech Stack & Architecture
- **Run locally (browser/RUN.txt):** Node.js 22+, `cd browser && npm install && npm run dev`, open http://localhost:8080 (Chrome/Edge). Other scripts: `build` (vite build + `db:migrate`), `preview`, `typecheck`, `lint`, `test`.
- **Frontend:** React 19 + TypeScript, Vite 8, TanStack Start/Router/Query, Nitro server, Tailwind 4, Radix UI, zustand state, zod. Desk UI in `browser/src/components/desk/` (review-desk, stage, timeline, tool-rail, transport, side-panel, take-driver).
- **Video engine (`browser/src/lib/desk/`):** `player.ts` (play/pause, seek, `stepFrames`, playback rate, linked primary/secondary videos, voice recording), `paint.ts` + `geometry.ts` (canvas annotations), `transcode.ts`/`probe.ts` (HEVC converted in-browser via @ffmpeg/ffmpeg; H.264 MP4 plays directly), `export-take.ts` (renders take + drawings + voice note to MP4 via mp4-muxer), `practice.ts` (built-in stick-figure demo clip).
- **Features (types.ts):** tools freehand/line/arrow/circle/rect/angle/text/eraser; 4 pens, 3 sizes; strokes held per frame or kept; bookmarks; layouts single/split/overlay; takes = timed voice notes with wall-clock-synced drawing replay.
- **Storage:** clips, takes and desk state in browser IndexedDB (`desk/db.ts`) — nothing uploaded. Server side: PGLite/Postgres (kysely) for auth only (`migrations/auth/0001_auth.sql`).
- **Multiplayer:** `multiplayer/p2p.ts` full-mesh WebRTC, signaled via `/api/rtc`, STUN default Google + Cloudflare (override `VITE_STUN_URLS`).
- **Grok App coupling (matters for standalone hosting):** `scripts/grok-pwa-plugin.mjs` and `app-env-plugin.mjs` in vite.config; `scripts/with-app-env.mjs` wraps every npm script; better-auth + Grok sign-in gate (`src/lib/auth/gate-*`, `popup.server.ts`), `src/lib/app-data/`, preview-host bridge. Env vars: GROK_PROJECT_ID, GROK_GATE_ORIGIN, GROK_CONNECTORS_URL, GROK_CONNECTOR_ACCESS_TOKEN, VITE_GROK_EXTENSIONS, VITE_PUBLIC_HOSTNAME, VITE_AUTH_ENABLED (auth off when "false", the shipped default), DATABASE_URL. Package name is still the template's `app-builder-workspace`. `@mediapipe/tasks-vision` is a dependency but not referenced in `src/`.
- **Key architecture decisions:** Local-first (all media stays in the browser); in-browser transcoding and export; no app backend beyond auth and RTC signaling.

## Current State & Roadmap
- **Current milestone:** [TO BE DICTATED]
- **Recently completed:** Source imported into GitHub (2026-12-21).
- **Open bugs / issues:** [TO BE DICTATED]
- **Next 3 priorities:** [TO BE DICTATED]

## Claude Handoff Rules
- Use the reusable spec format in `/workspace/skills/claude-handoff-spec.md`.
- Always specify goal, affected files, constraints, edge cases, and acceptance criteria before handing implementation to Claude.
- Keep a mirrored copy of this `BRIEF.md` inside the GitHub repo so both Grok and Claude stay aligned without re-explaining context.
- Never merge, push, or deploy without Wim's explicit approval.
