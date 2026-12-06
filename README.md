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
npm test
```

Run `npm run format` to apply Prettier formatting. The build compiles `src/` to `dist/`. Use `*.types.test.ts` for
type tests with documented `@ts-expect-error` directives.

## Run a CSV attempt locally

`executeCsvAttempt(payload, files)` validates a version 1 job, reads its input through `AttemptFiles`, and returns a
version 1 result after processing. `LocalAttemptFiles` resolves input upload IDs to fixture paths and registers
successful outputs in a local directory. A registered output can be passed as the input of another attempt.

`npm test` runs the three BE-02 examples with local files. It checks the Validate → Filter chain, the error for a
missing required column, and the header-only output when no rows match.
