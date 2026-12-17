# Conventions for coding agents

## Strict MIT license policy
- Every direct dependency in `package.json` MUST be strictly MIT licensed (or dual-licensed including MIT).
- Keep `test/license-audit.test.ts` green on every change.

## Architecture & security
- Local-first web PWA communicating exclusively with `pi-factoryd` over same-origin `127.0.0.1` HTTP (`/api/*`) and WebSocket (`/api/ws`).
- Never load external CDN fonts, scripts, or images; everything must work 100% offline under `Content-Security-Policy: default-src 'self'`.
- Keep all Factory API types and WebSocket protocol handling isolated in `src/api/`.
- Build UI components with shadcn-style Tailwind CSS v4 tokens on `@base-ui/react`, `react-resizable-panels`, `cmdk`, `@tanstack/react-query`, `@tanstack/react-virtual`, `shiki`, `sonner`, and `@tabler/icons-react`.
- Support both light and dark themes cleanly with semantic CSS variables, desktop 3-pane split layout, and responsive mobile bottom-tab navigation.

## Checks
- Run `npm test`, `npm run typecheck`, and `npm run build` before submitting.
- Never depend on real wall-clock sleeps (`setTimeout` / `setInterval`) in tests; use fake timers (restored in `finally`) or async polling helpers.
- Never commit personal paths, emails, tokens, or internal IDs (zero PII).
