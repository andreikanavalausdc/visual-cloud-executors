# BE-08 AWS deployment and acceptance

Runs starts one Step Functions Standard execution per CSV or image attempt. Selection chooses the execution environment
for each block. Lambda receives the attempt ID and callback token, a persistent Worker polls the encrypted SQS
queue, and Fargate starts one task for its assigned block. The Worker runs as an ECS service and reuses a single
process across messages. The file stays in Uploads and the immutable job is fetched from Runs.

The private Runs endpoint grants one compute claim for each attempt. A duplicate delivery leaves the original
execution in charge. The executor registers the output before sending its callback. Runs can recover the
registered output when the callback or the registration response is lost. If the executor stops before
registering the result, the AWS task reaches its failure path or timeout. Runs then marks the block failed
and skips its successors. A new run can be submitted with a new request key.

For [cooperative cancellation](../README.md#cooperative-cancellation), route the private
`POST /internal/v1/attempts/:id/cancellation` endpoint through the Runs proxy alongside claim and measurements.
Deploy the updated Lambda and both ECS workloads before enabling cancellation in Runs. A confirmed stop uses
`SendTaskSuccess` with the `CANCELLED` attempt result. The existing callback state machine and task permissions
support this result. The executor continues reporting measurements for attempts stopped after a claim.

The private proxy must preserve the `X-Attempt-Cancelled: true` response header on HTTP 204 from
`POST /internal/v1/attempts/:id/claim`. Runs sends it when cancellation prevented a compute claim.
The executor then closes the waiting task with `CANCELLED` immediately, without reading files or recording
measurements. A plain 204 still leaves the callback to the original runtime on duplicate delivery.

## BE-12 packaging

Use one executor revision for all three transports. Build both the Lambda ZIP and the container for Linux x86-64 with glibc and Node.js 24. Keep npm optional dependencies enabled. The ZIP must contain the Linux x64 sharp binding and libvips under node_modules/@img. Verify that the unpacked handler loads with test settings and that sharp can encode a JPEG. Never copy a Windows node_modules directory into the archive.

Deploy image-aware Uploads, Workflows, Runs and all executors together before activating the profile with AWS_ENABLE_IMAGES=true. Existing CSV releases retain their activation default. Exercise both outputs on all three routes before starting calibration. Keep previous artifact digests and evidence separate.

## Deployment

Use an AWS account and region with a private VPC route to Runs and Uploads. Each service needs a private HTTPS
origin with a certificate trusted by Node.js. The backend can keep its loopback listeners behind these
private HTTPS proxies. Route the executors' `/internal/v1` requests and support the existing 10 MiB Uploads
limit and multipart overhead. Executor subnets need access to Step Functions, SQS, Secrets Manager, ECR
and CloudWatch Logs through VPC endpoints or NAT. The stack deploys with public IP assignment disabled.

Prepare an S3 artifact bucket and an ECR repository in the stack's region. Create two Secrets Manager
secrets as plain secret strings with the default Secrets Manager KMS key. Their values match the Runs
`AWS_EXECUTOR_TOKEN` and Uploads `UPLOADS_INTERNAL_TOKEN` respectively. The deployer needs read access to these
secrets for Lambda's environment configuration. The ECS task execution role reads them on task startup.

From the executors repository on a Linux shell with Node.js 24, Docker, the AWS CLI and `zip`, use one
unique release identifier per artifact build. Set `BUCKET`, `ECR_REPOSITORY`, `REGISTRY` (the ECR registry hostname)
and `RELEASE` before running these commands.

```bash
npm ci
stage=$(mktemp -d)
npm run build -- --outDir "$stage/dist"
cp package.json package-lock.json "$stage/"
npm ci --omit=dev --include=optional --prefix "$stage"
(cd "$stage" && zip -qr lambda.zip dist node_modules package.json)
aws s3 cp "$stage/lambda.zip" "s3://$BUCKET/be-08/$RELEASE/lambda.zip"
aws s3 cp infra/attempts.asl.json "s3://$BUCKET/be-08/$RELEASE/attempts.asl.json"

aws ecr get-login-password | docker login --username AWS --password-stdin "$REGISTRY"
image="$REGISTRY/$ECR_REPOSITORY"
docker build --platform linux/amd64 -t "$image:$RELEASE" .
docker push "$image:$RELEASE"
digest=$(aws ecr describe-images --repository-name "$ECR_REPOSITORY" \
  --image-ids "imageTag=$RELEASE" --query 'imageDetails[0].imageDigest' --output text)
```

Set `STACK` to a name of at most 60 characters, `SUBNETS` to comma-separated subnet IDs, `EXECUTOR_SG` to the
executor security group ID, and the origin and secret ARN variables to the values prepared above.

```bash
aws cloudformation deploy --template-file infra/executors.yml --stack-name "$STACK" \
  --capabilities CAPABILITY_IAM --parameter-overrides \
  "ArtifactBucket=$BUCKET" "LambdaZipKey=be-08/$RELEASE/lambda.zip" \
  "DefinitionKey=be-08/$RELEASE/attempts.asl.json" "ImageUri=$image@$digest" \
  "ExecutorSubnets=$SUBNETS" "ExecutorSecurityGroup=$EXECUTOR_SG" \
  "RunsOrigin=$RUNS_ORIGIN" "UploadsOrigin=$UPLOADS_ORIGIN" \
  "AwsExecutorTokenSecret=$RUNS_TOKEN_ARN" "UploadsTokenSecret=$UPLOADS_TOKEN_ARN"
```

Set `AWS_STATE_MACHINE_ARN` from the `StateMachineArn` stack output and `AWS_EXECUTOR_TOKEN` from the
Runs secret. The backend IAM role needs `states:StartExecution` on that ARN and `states:DescribeExecution`
on the `ExecutionArnPattern` stack output. Use the AWS SDK credential chain on the Runs host.
Before taking traffic, build and run the migration and profile command from the backend repository. The
profile records 512 MiB for Lambda, 256 CPU units and 512 MiB for the Worker, and 1024 CPU units and 2048 MiB
for the one-off Fargate task. Forecasts use the synthetic rates from BE-07. The activated tariff model
also specifies Worker idle accounting for completed runs.

```bash
npm ci
npx nx run runs:build
node --env-file=envs/.env.runs dist/apps/runs/tools/runs/migrate.js
node --env-file=envs/.env.runs dist/apps/runs/tools/runs/activate-aws-profile.js
node --env-file=envs/.env.runs dist/apps/runs/apps/runs/src/main.js
```

Validate the rendered definition with the AWS service.

```bash
aws stepfunctions describe-state-machine --state-machine-arn "$AWS_STATE_MACHINE_ARN" \
  --query definition --output text > attempts.rendered.json
aws stepfunctions validate-state-machine-definition --type STANDARD \
  --definition file://attempts.rendered.json --query result --output text
```

## Measurement collection

The Runs proxy forwards `POST /internal/v1/attempts/:id/measurements` using the existing executor bearer token.
Executors send processing duration and CPU observations after a claimed attempt and keep a structured
`attempt_measurement` log entry for recovery. The Step Functions callback and the measurement request run
concurrently. The executor cancels a measurement request still in flight when the callback settles,
so a slow Runs endpoint cannot delay callback delivery or executor exit.
Use the [Runs importer](https://github.com/andreikanavalausdc/visual-cloud-backend/blob/main/docs/runs.md#measurements-and-modeled-cost)
to fill gaps or record provider fields.

- Lambda logs `attempt_claimed` with the attempt UUID and Lambda request ID. Use the same invocation's
  CloudWatch REPORT for billed duration. Import peak memory only when the observation can be attributed to the
  attempt. [Lambda REPORT fields](https://docs.aws.amazon.com/lambda/latest/dg/monitoring-cloudwatchlogs-view.html)
- Fargate logs `attempt_claimed` in the associated ECS task's stream. Collect duration from image pull start through
  task termination and use the Linux Fargate billing interval, rounded up to seconds with a one-minute minimum.
  Leave the field missing if either boundary is unavailable. [Fargate pricing](https://aws.amazon.com/fargate/pricing/)
- For Worker, collect provisioned time across the replicas of the dedicated pool before closing a window in Runs.

## Acceptance in a test stack

1. Use the same input for each environment, with the rows `item,price`, `A,5`, `B,15`, `C,25` in that order.
   Publish Validate requiring `price`, Filter with `price GT 10`, Transform renaming `price` to `amount`, and
   Export with comma as delimiter.
2. Set `AWS_FIXED_TEST_ENVIRONMENT` to `LAMBDA`, `WORKER`, or `FARGATE` when running
   `activate-aws-profile.js` in the test backend. Submit a fresh run for each environment. Use the API
   attempt and decision IDs and the Step Functions execution names to verify the selected route. Read the
   final file through Uploads and compare its bytes to `item,amount\nB,15\nC,25\n`.
3. Repeat with each selected environment unavailable. In the isolated stack, disable Lambda invocation or
   Fargate task launch through the state machine role, and scale the Worker service to zero for the SQS
   case. Confirm the first block becomes `FAILED` with `EXECUTOR_ENVIRONMENT_FAILED`, the successors
   become `SKIPPED`, and the run has no final file. Restore each environment after its check.
4. On a test Worker role, temporarily deny `states:SendTaskSuccess` while allowing the heartbeat and
   the Uploads request. Run the workflow, compare the registered result, and check that SQS redelivery
   leaves one compute claim and one output registration per attempt. Runs should complete from the
   registered output. Restore callback permission after the check.
5. Run `activate-aws-profile.js` with `AWS_FIXED_TEST_ENVIRONMENT` unset to enable all candidates again.
