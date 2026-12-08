/**
 * A minimal test runner for the extension host (no mocha): tests run in
 * order and `runAll` rejects when any fails, which fails the host run.
 */
interface HostTest {
  name: string;
  fn: () => unknown;
}

const tests: HostTest[] = [];

export function test(name: string, fn: () => unknown): void {
  tests.push({ name, fn });
}

export async function runAll(): Promise<void> {
  const failures: string[] = [];
  for (const { name, fn } of tests) {
    try {
      await fn();
      console.log(`  ok ${name}`);
    } catch (error) {
      failures.push(name);
      console.error(`  FAIL ${name}\n${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
    }
  }
  if (failures.length > 0) {
    throw new Error(`${failures.length} of ${tests.length} extension host tests failed: ${failures.join('; ')}`);
  }
  console.log(`${tests.length} extension host tests passed`);
}
