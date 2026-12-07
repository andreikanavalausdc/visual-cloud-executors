# visual-cloud-executors

CSV processors for Visual Cloud Platform. This repository owns the shared processing code and its Worker, Lambda, and Fargate entry points.

For Lambda, the persistent SQS Worker, and one-off Fargate tasks, use the
[AWS deployment and acceptance runbook](infra/README.md). The AWS and local adapters use the same CSV operations.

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

`npm test` runs Validate → Filter → Transform → Export with local files. It checks the header-only result, missing or
conflicting column names, numeric parsing, and both export delimiters.

## Run the loopback adapter

Copy [`.env.example`](.env.example) to `.env.local`. Use the same `LOCAL_EXECUTOR_TOKEN` as Runs and the same
`UPLOADS_INTERNAL_TOKEN` as Uploads. Run `npm run build` and `npm run start:local`. The adapter listens on
`127.0.0.1:3005` by default, accepts jobs from Runs, and registers the generated CSV with Uploads before returning
the attempt result.

The adapter accepts dispatch requests up to 257 KiB. This covers Workflows' 256 KiB graph request plus the dispatch
envelope. It returns HTTP 413 for a larger body and HTTP 400 for malformed or unsupported jobs.
