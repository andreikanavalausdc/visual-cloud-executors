# Visual Cloud Executors

Runs dispatches a CSV attempt to the local HTTP adapter, Lambda, an SQS Worker, or Fargate. Each uses the
same [execution flow](src/execute-csv-attempt.ts) and registers successful output before reporting the result.

| Module                            | Responsibility                                                                           |
| --------------------------------- | ---------------------------------------------------------------------------------------- |
| [Contracts](src/contracts/)       | Version 1 job, result, dispatch and upload reference schemas                             |
| [CSV](src/csv/)                   | Validate, Filter, Transform and Export                                                   |
| [Local](src/local/)               | Fixture storage and request parsing for the [loopback adapter](src/local-adapter.ts)     |
| [Uploads](src/uploads/)           | Read inputs and register CSV outputs over HTTP                                           |
| [AWS](src/aws/)                   | Claim attempts from Runs, process queue messages, send callbacks and report measurements |
| [Infrastructure](infra/README.md) | Package Lambda and ECS releases, deploy the stack and verify each runtime                |

## Run with fixtures

Use Node.js 24 or later. Run these commands from the repository root. Tests use local files and test doubles for AWS.

```sh
npm ci
npm run format:check
npm run lint
npm run typecheck
npm test
```

The [fixture](test/fixtures/input-valid.csv) goes through Validate → Filter → Transform → Export.
The test requires `price`, keeps values above 10, renames the column to `amount` and expects this CSV.

```csv
item,amount
B,15
C,25
```

## Run with the backend

Copy [`.env.example`](.env.example) to `.env.local`. Match `LOCAL_EXECUTOR_TOKEN` to Runs and
`UPLOADS_INTERNAL_TOKEN` to Uploads. Set `UPLOADS_ORIGIN` to the Uploads loopback origin.
In Runs, set `LOCAL_EXECUTOR_ORIGIN` to the adapter address, by default `http://127.0.0.1:3005`.

```sh
npm run build
npm run start:local
```

The adapter accepts `POST /internal/v1/attempts` from Runs. It returns HTTP 400 for invalid jobs, 413 for bodies
over 257 KiB and 503 for temporary delivery failures. File errors return a version 1 `FAILED` result.
See the [Runs guide](https://github.com/andreikanavalausdc/visual-cloud-backend/blob/main/docs/runs.md)
for submitting a workflow and the [AWS runbook](infra/README.md#measurement-collection) for measurement recovery.
