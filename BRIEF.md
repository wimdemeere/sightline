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
- **Current milestone:** Export performance, missing drawings, and general audit bug fixes open in PR on branch `fix/export-performance-and-drawings` (pending review/merge).
- **Recently completed:** Source imported into GitHub (2026-12-21); codebase audit of `browser/src/`; implemented all audit fixes on branch `fix/export-performance-and-drawings`.
- **Open bugs / issues (confirmed in 2026-12-21 audit — fixes open in PR `fix/export-performance-and-drawings`):**
  1. **Very slow MP4 take export (`export-take.ts`):** Seeks a hidden 2×2 `opacity: 0` `<video>` on every playing frame (`landFrame` / `seekSettled` / `presented`), frequently hitting the 180 ms `requestVideoFrameCallback` timeout per frame; forces CPU canvas readback (`willReadFrequently: true` + `getImageData` + `createImageBitmap`) on every frame instead of `new VideoFrame(scene, ...)`; no resolution cap and `latencyMode: "quality"`; `captureVoice` fallback replays audio in 1× real time if `decodeAudioData` fails.
  2. **Missing arrows/drawings in exported MP4, especially on longer sessions (`export-take.ts`, `store.ts`, `stage.tsx`, `geometry.ts`, `player.ts`):**
     - Recording forces `hold: "keep"` on all strokes, so on long sessions users clear/erase/undo cluttered drawings — which hard-deletes them from `state.strokes`. Because `Take` has no stroke timeline/erasure timestamps (`wallEnd`/`wallErased`), `export-take.ts` only sees the final `strokes` array and drops every erased/cleared drawing from the entire export.
     - `markClipExported` + `pagehide` (`discardFinishedWork`) wipes all strokes and takes for a clip on tab switch/reload even after new work is added (clip ID is never removed from `finishedIds`).
     - Pre-drawn `hold: "frame"` strokes (`wallStart: null`) can be skipped during 30 fps export because `transportAt` extrapolates linearly without periodic sync marks and `strokeShown` uses a tight ±20 ms window.
     - Strokes have no `takeId`, so recording a second take on the same clip causes `wallStart` mismatches against `latestTake`.
  3. **Other confirmed bugs:** `probe.ts` leaks the temporary `<video>` element and timers on success; `export-take.ts` buffers full MP4 in RAM (`ArrayBufferTarget` + `fastStart: "in-memory"` at up to 20 Mbps) and can hang forever if `captureVoice` errors; `stage.tsx` calls `requestVideoFrameCallback` without a feature guard; `paint.ts` doesn't scale text/angle labels with video resolution on export; `review-desk.tsx` `Escape` doesn't call `requestRepaint()`; `store.ts` `removeClip` doesn't clear `playingTakeId` or undo/redo stacks; `side-panel.tsx` bookmark inputs use `defaultValue` and don't update on undo/redo; `geometry.test.ts` isn't wired into `npm test`.
- **Next 3 priorities:**
  1. Fix missing drawings in take export (record stroke lifecycle/erasure timestamps per take, decouple `finishedIds` cleanup from active work, add periodic transport sync marks).
  2. Speed up MP4 export (direct `new VideoFrame(scene)` without `getImageData`, remove 180 ms `presented()` stall / sequential decode, cap resolution & use `latencyMode: "realtime"`).
  3. Clean up general reliability bugs (`probe.ts` leak, text/angle export scaling, `removeClip` state cleanup).

## Claude Handoff Rules
- Use the reusable spec format in `/workspace/skills/claude-handoff-spec.md`.
- Always specify goal, affected files, constraints, edge cases, and acceptance criteria before handing implementation to Claude.
- Keep a mirrored copy of this `BRIEF.md` inside the GitHub repo so both Grok and Claude stay aligned without re-explaining context.
- Never merge, push, or deploy without Wim's explicit approval.
