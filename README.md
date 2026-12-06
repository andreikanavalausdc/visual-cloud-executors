# visual-cloud-executors

CSV processors for Visual Cloud Platform. This repository owns the shared processing code and its Worker, Lambda, and Fargate entry points.

## Local checks

Use Node.js 24 or later. Run these commands from the repository root.

```sh
npm ci
npm run typecheck
npm run lint
npm run format:check
npm run build
```

Run `npm run format` to apply Prettier formatting. The build compiles `src/` to `dist/`. Use `*.types.test.ts` for
type tests with documented `@ts-expect-error` directives.
