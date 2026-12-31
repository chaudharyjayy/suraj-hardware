// Repair missed updates even if a previous background sync failed.
import { database } from '../../src/infra/preview-state.mjs'
import { reportingEnabled, syncReports } from '../../src/infra/reports.mjs'

export const config = { schedule:'@hourly' }
export default async function reports() {
  if(!reportingEnabled(process.env))return
  try {
    await syncReports(process.env, database(process.env,fetch))
  } catch {
    // Never log request bodies, tokens or provider error responses.
    throw Error('Private report sync failed')
  }
}
