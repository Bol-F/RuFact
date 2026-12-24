import { identityKeyPrefix, sharedRedis } from "#src/platform/redis.ts";
import type { TelegramStore } from "../application/handle-message.ts";

const SET_WHILE_SCRIPT = `-- rufact-bot-set-while-v1
if redis.call('GET', KEYS[1]) == ARGV[1] then redis.call('SET', KEYS[2], ARGV[2], 'EX', ARGV[3]) end
return 0
`;

const localStore = new Map<string, { value: string; expiry: number }>();

/** What the bot remembers. Production must use the database; local development may keep it in memory. */
export function createTelegramStore(botToken: string): TelegramStore {
  const redis = sharedRedis();
  if (!redis && process.env.NODE_ENV === "production") throw new Error("Telegram Redis is not configured");
  const prefix = identityKeyPrefix("telegram", botToken);
  if (redis) {
    return {
      get: key => redis.get<string>(prefix + key),
      getMany: keys => redis.mget<(string | null)[]>(...keys.map(key => prefix + key)),
      set: async (key, value, ttl) => { await redis.set(prefix + key, value, ttl === undefined ? undefined : { ex: ttl }); },
      setMany: async entries => {
        const transaction = redis.multi();
        for (const { key, value, ttl } of entries) {
          transaction.set(prefix + key, value, ttl === undefined ? undefined : { ex: ttl });
        }
        await transaction.exec();
      },
      setWhile: async (condition, key, value, ttl) => {
        await redis.eval(SET_WHILE_SCRIPT, [prefix + condition.key, prefix + key], [condition.value, value, ttl]);
      },
      remove: async key => { await redis.del(prefix + key); },
      removeMany: async keys => { await redis.del(...keys.map(key => prefix + key)); },
      claim: async (key, token, ttl) => await redis.set(prefix + key, token, { nx: true, ex: ttl }) === "OK",
      release: async (key, token) => {
        await redis.eval('if redis.call("GET", KEYS[1]) == ARGV[1] then return redis.call("DEL", KEYS[1]) else return 0 end', [prefix + key], [token]);
      },
    };
  }
  function read(key: string) {
    const item = localStore.get(prefix + key);
    if (item && item.expiry > Date.now()) return item.value;
    localStore.delete(prefix + key);
    return null;
  }
  function write(key: string, value: string, ttl?: number) {
    if (localStore.size >= 2000) {
      for (const [name, item] of localStore) if (item.expiry <= Date.now()) localStore.delete(name);
      if (localStore.size >= 2000) throw new Error("Local Telegram store is full");
    }
    localStore.set(prefix + key, { value, expiry: ttl === undefined ? Infinity : Date.now() + ttl * 1000 });
  }
  return {
    get: async key => read(key),
    getMany: async keys => keys.map(read),
    set: async (key, value, ttl) => { write(key, value, ttl); },
    setMany: async entries => {
      // Check capacity before writing so a failed local batch leaves no partial cache.
      for (const [name, item] of localStore) if (item.expiry <= Date.now()) localStore.delete(name);
      const additional = new Set(entries.map(entry => prefix + entry.key).filter(key => !localStore.has(key))).size;
      if (localStore.size + additional > 2000) throw new Error("Local Telegram store is full");
      for (const { key, value, ttl } of entries) {
        localStore.set(prefix + key, { value, expiry: ttl === undefined ? Infinity : Date.now() + ttl * 1000 });
      }
    },
    setWhile: async (condition, key, value, ttl) => { if (read(condition.key) === condition.value) write(key, value, ttl); },
    remove: async key => { localStore.delete(prefix + key); },
    removeMany: async keys => { for (const key of keys) localStore.delete(prefix + key); },
    claim: async (key, token, ttl) => {
      if (read(key)) return false;
      write(key, token, ttl);
      return true;
    },
    release: async (key, token) => { if (read(key) === token) localStore.delete(prefix + key); },
  };
}
