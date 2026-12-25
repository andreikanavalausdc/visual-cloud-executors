# Visual Cloud Executors

Runs dispatches a CSV or IMAGE attempt to the local HTTP adapter, Lambda, an SQS Worker, or Fargate. Each uses the
same [execution flow](src/execute-attempt.ts) and registers successful output before reporting the result.

Image jobs use sharp on Node.js 24. Install optional native packages for the target platform. Static JPEG and PNG inputs must fit 10 MiB and 20,000,000 pixels. Resize applies EXIF orientation, fits without enlargement or cropping and produces PNG. Export supports PNG and JPEG (quality 1–100, white matte). Outputs are sRGB without source metadata and pass the same size limits. Resize rounds half pixels up and keeps each side at least one pixel. JPEG export rejects sides over 65,500 pixels with OUTPUT_INVALID. Static PNG inputs must end with IEND, with valid chunk lengths and CRCs throughout.

| Module                            | Responsibility                                                                           |
| --------------------------------- | ---------------------------------------------------------------------------------------- |
| [Contracts](src/contracts/)       | Version 1 job, result, dispatch and upload reference schemas                             |
| [Images](src/image/)              | Resize and Export                                                                        |
| [CSV](src/csv/)                   | Validate, Filter, Transform and Export                                                   |
| [Local](src/local/)               | Fixture storage and request parsing for the [loopback adapter](src/local-adapter.ts)     |
| [Uploads](src/uploads/)           | Read inputs and register typed outputs over HTTP                                         |
| [AWS](src/aws/)                   | Claim attempts from Runs, process queue messages, send callbacks and report measurements |
| [Infrastructure](infra/README.md) | Package Lambda and ECS releases, deploy the stack and verify each runtime                |

Standalone LocalAttemptFiles publishes one .output record per attempt ID and still reads legacy .csv and .image files. Its output directory belongs to a single executor version.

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
