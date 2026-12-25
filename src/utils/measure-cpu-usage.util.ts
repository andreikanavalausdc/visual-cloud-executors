export async function measureCpuUsage<T>(
  processInput: () => T | Promise<T>,
  observe?: (microseconds: number) => void,
): Promise<T> {
  if (!observe) {
    return processInput();
  }

  const cpu = process.cpuUsage();

  try {
    return await processInput();
  } finally {
    const { user, system } = process.cpuUsage(cpu);

    observe(user + system);
  }
}
