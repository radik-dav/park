export function e2eOwnerPassword(): string {
  const value = process.env['PARK_E2E_PASSWORD']
  if (!value) throw new Error('Run E2E through pnpm test:e2e or pnpm -F web perf:run')
  return value
}
