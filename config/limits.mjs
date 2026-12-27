// Server-side limits and timings. Business rules stay in their domain modules.
export const LIMITS = Object.freeze({
  http: {
    maxBodyBytes: 1_450_000,
    maxActiveRequests: 48,
    requestTimeoutMs: 15000,
    headersTimeoutMs: 10000,
    keepAliveTimeoutMs: 4000,
    maxConnections: 96,
    socketTimeoutMs: 20000,
  },
  rate: {
    windowMs: 60000,
    localMax: 1500,
    guestMax: 360,
    guestWritesMax: 90,
    loginMax: 10,
    loginConcurrency: 2,
    maxEntries: 2000,
  },
  session: { ttlMs: 8 * 60 * 60 * 1000, cookieSeconds: 28800 },
  guest: { cookieSeconds: 7 * 24 * 60 * 60 },
  audit: { linkTtlMs: 60000 },
  telemetry: { latencySamples: 500 },
  backups: { keep: 7, dailyMs: 24 * 60 * 60 * 1000, sweepMs: 30000 },
})
