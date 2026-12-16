import { adapterEnvironment, createLocalAdapter } from './local-adapter';

const config = adapterEnvironment.safeParse(process.env);

if (!config.success) {
  console.error(
    'Local executor: invalid configuration (' +
      config.error.issues.map((issue) => issue.path.join('.')).join(', ') +
      ')',
  );
  process.exitCode = 1;
} else {
  const server = createLocalAdapter(config.data);

  server.on('error', () => {
    console.error('Local executor: startup failed');
    process.exitCode = 1;
  });

  server.listen(config.data.LOCAL_EXECUTOR_PORT, '127.0.0.1');
}
