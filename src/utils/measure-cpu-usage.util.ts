export function measureCpuUsage<T>(processInput: () => T, observe?: (microseconds: number) => void): T {
  if (!observe) {
    return processInput();
  }

  const cpu = process.cpuUsage();

  try {
    return processInput();
  } finally {
    const { user, system } = process.cpuUsage(cpu);

    observe(user + system);
  }
}
