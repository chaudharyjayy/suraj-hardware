// Small method + path router that supports :param segments.
// Route paths match the existing /api URLs one-to-one.
export function createRouter(routes) {
  const compiled = routes.map(route => {
    const keys = []
    const parts = route.path.split('/').filter(Boolean).map(part => {
      if (!part.startsWith(':')) return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      keys.push(part.slice(1))
      return '([^/]+)'
    })
    return {
      method: route.method,
      regex: new RegExp('^/' + parts.join('/') + '$'),
      keys,
      handler: route.handler,
    }
  })

  return {
    match(method, path) {
      for (const route of compiled) {
        if (route.method !== method) continue
        const found = route.regex.exec(path)
        if (!found) continue
        const params = Object.fromEntries(route.keys.map((key, i) => [key, found[i + 1]]))
        return { handler: route.handler, params }
      }
      return null
    },
  }
}
