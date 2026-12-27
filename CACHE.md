# Optional public catalog cache

Run the shop normally for an in-memory cache with no external dependencies. The shop never needs Redis to take a preview order. SQLite is the source of truth for checkout and stock checks.

If you already run an isolated local Redis instance, start this preview from its folder with the following command.

```sh
REDIS_URL=redis://127.0.0.1:6379 node server.mjs
```

The cache accepts only loopback addresses. It also accepts `localhost` mapped to the IPv4 loopback address and `[::1]` for IPv6. It rejects other hosts, credentials, paths and query parameters at startup. Leave `REDIS_URL` unset or empty to disable Redis entirely. Avoid shared or network-accessible Redis instances.

Only public product listings belong in this cache. Keep orders, sessions, staff views, quotes and contact details out of it. The local preview assumes one server process. Every invalidation changes the Redis key namespace and clears local entries. An in-flight read retries if invalidation intervenes. Each process starts with a separate namespace and old keys expire automatically. The adapter issues only GET and SET with PX expiration, never a database flush.

The default snapshot lifetime is five seconds. Simultaneous reads share one load. A Redis read or write timing out after 100 ms switches the app to local storage in memory. Retries back off from half a second to thirty seconds. A successful probe resumes Redis use. Responses larger than 16 MiB pass through without caching.

Run `node --test tests/cache.test.mjs` for cache tests. They use a short-lived loopback RESP fixture, without a real Redis deployment.
