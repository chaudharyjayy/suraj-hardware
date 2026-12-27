// Application errors carry an HTTP status. Unexpected errors become a generic 500.
export class HttpError extends Error {
  constructor(message, status = 400) {
    super(message)
    this.name = 'HttpError'
    this.status = status
    this.code = status
  }
}

export function requireThat(condition, message = 'Please check the details.', status = 400) {
  if (!condition) throw new HttpError(message, status)
}

export function statusOf(error) {
  const status = error?.status ?? error?.code
  return Number.isInteger(status) && status >= 400 && status < 600 ? status : 500
}
