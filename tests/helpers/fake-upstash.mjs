// A stand-in for Upstash's REST interface, so that tests run the real client and the real storage code without a network.
// It knows only the commands the admin panel, the holidays, the accounts, the bot and the limits use; anything else is an error on purpose.
import { createHash } from "node:crypto";
import { createServer } from "node:http";

const encode = value => typeof value === "string" ? (value === "OK" ? value : Buffer.from(value).toString("base64"))
  : Array.isArray(value) ? value.map(encode) : value;

// The scripts of the accounts, their history and the paid checks, repeated in JavaScript and found by their first line. A script of another version is
// unknown on purpose: whoever changes one has to change it here too.
const put = (call, key, field, value, ms) => call("HSETEX", key, "PX", ms, "FIELDS", 1, field, value);
/** "<state>|<agreed>|<since>|<last seen>|<person>", the row of an account. */
function rowOf(call, people, account) {
  const text = call("HGET", people, account);
  const [state, agreed, since, lastSeen, ...person] = text?.split("|") ?? [];
  return text === null ? null : { text, state, agreed, since, lastSeen, person: person.join("|") };
}
const SCRIPTS = {
  "rufact-plan-count-v1"(call, [counter], [seconds]) {
    const count = call("INCR", counter);
    if (count === 1) call("EXPIRE", counter, seconds);
    return count;
  },
  "rufact-avatar-v2"(call, [avatars, used, people], [user, account, version, ...candidates]) {
    const mine = call("HGET", avatars, user);
    if (mine) return mine;
    const state = rowOf(call, people, account)?.state;
    if (state !== version && state !== `${version}-`) return null;
    const free = candidates.find(code => call("SADD", used, code) === 1);
    if (free) call("HSET", avatars, user, free);
    return free ?? null;
  },
  "rufact-bot-set-while-v1"(call, [condition, key], [wanted, value, seconds]) {
    if (call("GET", condition) === wanted) call("SET", key, value, "EX", seconds);
    return 0;
  },
  /** Answers 1 when texts are saved for the account, 2 when that was switched off before, 0 without room. */
  "rufact-activity-agree-v2"(call, [people, deleted], [account, version, now, person, named, lives, most, renew]) {
    const row = rowOf(call, people, account);
    const current = row?.state === version || row?.state === `${version}-`;
    let [state, agreed, since] = [version, now, now], name = person;
    if (renew === "1" && !current) return 3;
    if (row) {
      since = row.since;
      if (current) [state, agreed] = [row.state, row.agreed];
      if (named !== "1") name = row.person;
    } else if (call("HLEN", people) + call("HLEN", deleted) >= Number(most)) return 0;
    put(call, people, account, [state, agreed, since, now, name].join("|"), lives);
    return state === version ? 1 : 2;
  },
  "rufact-activity-record-v2"(call, [people, log, last], [account, version, now, field, value, own, browser, named, from, seen, lives, stays, gap, visits, actions, browsers]) {
    const row = rowOf(call, people, account);
    if (!row || (row.state !== version && row.state !== `${version}-`)) return 0;
    const visit = field.startsWith("v");
    if (visit) {
      const before = call("HGET", log, own);
      if (before !== null && Number(now) - Number(before.split("|", 1)[0]) < Number(gap)) return 2;
    }
    put(call, log, field, value, lives);
    if (own) put(call, log, own, `${visit ? now : "0"}|${browser}`, stays);
    if (from) put(call, last, account, from, lives);
    if (seen === "1") put(call, people, account, [row.state, row.agreed, row.since, now, named || row.person].join("|"), stays);
    const names = call("HKEYS", log).filter(name => name !== own);
    const drop = [["v", visits], ["a", actions]].flatMap(([letter, most]) => names.filter(name => name.startsWith(letter)).sort().reverse().slice(Number(most)));
    const signIns = names.filter(name => name.startsWith("s"));
    if (own && signIns.length >= Number(browsers)) {
      const left = call("HPTTL", log, "FIELDS", signIns.length, ...signIns);
      const used = signIns.map((name, index) => ({ name, left: left[index] })).sort((a, b) => b.left - a.left || (a.name < b.name ? 1 : -1));
      drop.push(...used.slice(Number(browsers) - 1).map(({ name }) => name));
    }
    if (drop.length) call("HDEL", log, ...drop);
    return 1;
  },
  "rufact-activity-end-v1"(call, [people, log, last, deleted], [account, version, now, lives]) {
    const row = rowOf(call, people, account);
    if (!row) return 0;
    if (row.state !== version && row.state !== `${version}-`) {
      call("HDEL", people, account);
      call("HDEL", last, account);
      call("DEL", log);
      return 1;
    }
    put(call, deleted, account, `${now}|${row.text}`, lives);
    call("HDEL", people, account);
    const signIns = call("HKEYS", log).filter(name => name.startsWith("s"));
    if (signIns.length) call("HDEL", log, ...signIns);
    return 2;
  },
  "rufact-history-switch-v1"(call, [people, history, users], [account, version, wanted, user, lives]) {
    if (wanted !== version) {
      call("DEL", history);
      call("ZREM", users, user);
    }
    const row = rowOf(call, people, account);
    if (!row || (row.state !== version && row.state !== `${version}-`)) return 0;
    put(call, people, account, wanted + row.text.slice(row.state.length), lives);
    return 1;
  },
  "rufact-sessions-end-all-v1"(call, [every, own], [now, kept, started, seconds]) {
    const [at, before] = call("GET", every)?.split("|") ?? ["0", ""];
    if (kept !== "" && (call("GET", own) !== null || (Number(started) <= Number(at) && before !== kept))) return 0;
    call("SET", every, `${Math.max(Number(at), Number(now))}|${kept}`, "EX", seconds);
    return 1;
  },
  "rufact-history-save-v3"(call, [history, users, people], [field, value, before, account, version, user, most, now, seconds, room]) {
    const state = rowOf(call, people, account)?.state;
    if (state !== version) return state === `${version}-` ? 0 : -1;
    const all = call("HGETALL", history), kindOf = name => name.split(":", 1)[0];
    const same = [[field, Number(now)]], kept = [[field, seconds * 1000]], gone = [];
    let old = "";
    for (let index = 0; index < all.length; index += 2) {
      const name = all[index], at = /^(\d+)\|/u.exec(all[index + 1])?.[1];
      if (name === field) old = at ?? "";
      else if (at !== undefined && Number(at) <= now - seconds * 1000) gone.push(name);
      else if (at !== undefined) {
        kept.push([name, Number(at) + seconds * 1000 - now]);
        if (kindOf(name) === kindOf(field)) same.push([name, Number(at)]);
      }
    }
    if (old !== before) return -3;
    if (!all.length) {
      call("ZREMRANGEBYSCORE", users, "-inf", now - seconds * 1000);
      if (call("ZSCORE", users, user) === null && call("ZCARD", users) >= Number(room)) return -2;
    }
    call("HSET", history, field, value);
    gone.push(...same.sort((a, b) => b[1] - a[1]).slice(Number(most)).map(([name]) => name));
    if (gone.length) call("HDEL", history, ...gone);
    call("EXPIRE", history, seconds);
    call("ZADD", users, now, user);
    const left = call("HPTTL", history, "FIELDS", kept.length, ...kept.map(([name]) => name));
    left.forEach((ms, index) => { if (ms === -1) call("HPEXPIRE", history, kept[index][1], "FIELDS", 1, kept[index][0]); });
    return 1;
  },
  /** Only what the first payment for a plan does. */
  "rufact-plan-grant-v2"(call, [invoice, charge, entitlement], [id, amount, user, chargeId, now, duration, seconds]) {
    const tx = JSON.parse(call("GET", invoice) ?? "null"), expiresAt = Number(now) + Number(duration);
    if (tx?.id !== id || tx.amount !== Number(amount) || tx.userId !== user || tx.status !== "approved" || call("GET", charge) !== null || call("GET", entitlement) !== null) return JSON.stringify({ status: "invalid" });
    call("SET", charge, id, "EX", seconds);
    call("SET", invoice, JSON.stringify({ ...tx, status: "paid", paidAt: Number(now), chargeId }), "EX", seconds);
    call("SET", entitlement, JSON.stringify({ plan: tx.plan, rank: tx.rank, stars: tx.amount, expiresAt, chargeId, periods: [{ id, ms: Number(duration), endsAt: expiresAt }] }), "EX", Math.ceil(duration / 1000) + 86_400);
    return JSON.stringify({ status: "granted", plan: tx.plan, expiresAt, locale: tx.locale });
  },
  "rufact-support-approve-v1": (call, [invoice], given) => approve(call, invoice, given, () => true),
  "rufact-plan-approve-v1": (call, [invoice, entitlement], given) => approve(call, invoice, given, (tx, now) => {
    const active = JSON.parse(call("GET", entitlement) ?? "null");
    return !(active?.expiresAt > now && active.rank > tx.rank);
  }),
};

function approve(call, invoice, [id, amount, user, query, now, seconds], allowed) {
  const tx = JSON.parse(call("GET", invoice) ?? "null");
  const answer = approved => JSON.stringify({ approved, locale: tx?.locale });
  if (!tx || tx.id !== id || tx.amount !== Number(amount) || now >= tx.expiresAt || (tx.userId && tx.userId !== user)) return answer(false);
  if (tx.status !== "pending") return answer(tx.status === "approved" && tx.userId === user && tx.queryId === query);
  if (!allowed(tx, Number(now))) return answer(false);
  call("SET", invoice, JSON.stringify({ ...tx, status: "approved", userId: user, queryId: query, approvedAt: Number(now) }), "EX", seconds);
  return answer(true);
}

// Scripts without a name: two of the library that limits requests, and the one that ends the bot's lock. Found by a part of their text.
const UNNAMED = [
  ["return {effectiveLimit - ( newValue + requestsInPreviousWindow ), effectiveLimit}", "sliding-window", (call, [current, previous], [tokens, now, window, by]) => {
    const used = Number(call("GET", current) ?? 0), before = Math.floor((1 - (now % window) / window) * Number(call("GET", previous) ?? 0));
    if (used + before >= tokens) return [-1, Number(tokens)];
    if (call("INCRBY", current, by) === Number(by)) call("PEXPIRE", current, window * 2 + 1000);
    return [tokens - used - by - before, Number(tokens)];
  }],
  ["return {r, effectiveLimit}", "fixed-window", (call, [counter], [tokens, window, by]) => {
    const used = call("INCRBY", counter, by);
    if (used === Number(by)) call("PEXPIRE", counter, window);
    return [used, Number(tokens)];
  }],
  ['if redis.call("GET", KEYS[1]) == ARGV[1] then return redis.call("DEL", KEYS[1]) else return 0 end', "end-lock", (call, [lock], [token]) => call("GET", lock) === token ? call("DEL", lock) : 0],
];

export function createFakeUpstash({ now = Date.now } = {}) {
  const data = new Map();
  /** Like the real database, it knows a script by its hash once somebody has sent the whole text. */
  const loaded = new Map();
  /** What Upstash bills: a script counts as one command, and every command it runs counts as one more. */
  const commands = [];
  const live = key => {
    const item = data.get(key);
    if (item && item.until <= now()) data.delete(key);
    // Single fields of a hash can have an end of their own.
    for (const [field, end] of Object.entries(item?.ends ?? {})) {
      if (end > now()) continue;
      delete item.ends[field];
      item.value = Object.fromEntries(Object.entries(item.value).filter(([name]) => name !== field));
    }
    return data.get(key);
  };
  const keep = (key, value) => { const before = live(key); data.set(key, { ...before, value, until: before?.until ?? Infinity }); return value; };
  const range = (length, from, to) => [from < 0 ? Math.max(0, length + from) : from, to < 0 ? length + to : Math.min(to, length - 1)];
  const sorted = key => Object.entries(live(key)?.value ?? {}).sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1));

  function run([name, key, ...args]) {
    const command = name.toUpperCase();
    if (command === "EVALSHA") {
      if (loaded.has(key)) return run(["EVAL", loaded.get(key), ...args]);
      commands.push([command, "unknown"]);
      throw new Error("NOSCRIPT No matching script. Please use EVAL.");
    }
    if (command === "EVAL") {
      const name = /^-- (\S+)/u.exec(key)?.[1];
      const [, script, unnamed] = UNNAMED.find(([part]) => key.includes(part)) ?? [null, name];
      if (!unnamed && !Object.hasOwn(SCRIPTS, script)) throw new Error(`The fake database does not know the script ${script}`);
      loaded.set(createHash("sha1").update(key).digest("hex"), key);
      commands.push([command, script]);
      const keys = args.slice(1, 1 + Number(args[0]));
      return (unnamed ?? SCRIPTS[script])((...inner) => run(inner), keys, args.slice(1 + keys.length).map(String));
    }
    commands.push([command, key, ...args]);
    const options = args.map(argument => String(argument).toUpperCase());
    switch (command) {
      case "GET": return live(key)?.value ?? null;
      case "SET": {
        if (options.includes("NX") && live(key)) return null;
        const seconds = options.indexOf("EX") > 0 ? Number(args[options.indexOf("EX") + 1]) : Infinity;
        data.set(key, { value: String(args[0]), until: now() + seconds * 1000 });
        return "OK";
      }
      case "DEL": return [key, ...args].filter(one => data.delete(one)).length;
      case "INCR": case "INCRBY": return Number(keep(key, String(Number(live(key)?.value ?? 0) + Number(args[0] ?? 1))));
      case "EXPIRE": case "PEXPIRE": {
        const item = live(key);
        if (!item || (options.includes("NX") && item.until !== Infinity)) return 0;
        item.until = now() + Number(args[0]) * (command === "EXPIRE" ? 1000 : 1);
        return 1;
      }
      case "MGET": return [key, ...args].map(one => live(one)?.value ?? null);
      case "HPTTL": return args.slice(2).map(field => !Object.hasOwn(live(key)?.value ?? {}, field) ? -2 : (data.get(key).ends?.[field] ?? now() - 1) - now());
      case "HPEXPIRE": {
        const item = live(key);
        item.ends = { ...item.ends, [args[3]]: now() + Number(args[0]) };
        return [1];
      }
      case "HGET": return live(key)?.value[args[0]] ?? null;
      case "HEXISTS": return Number(Object.hasOwn(live(key)?.value ?? {}, args[0]));
      case "HGETALL": return Object.entries(live(key)?.value ?? {}).flat();
      case "HKEYS": return Object.keys(live(key)?.value ?? {});
      case "HLEN": return Object.keys(live(key)?.value ?? {}).length;
      // Only as the scripts write it: one field and its end in milliseconds.
      case "HSETEX": {
        const [, ms, , , field, value] = args;
        keep(key, { ...live(key)?.value, [field]: String(value) });
        const item = live(key);
        item.ends = { ...item.ends, [field]: now() + Number(ms) };
        return 1;
      }
      case "HSET": {
        const hash = { ...live(key)?.value }, known = Object.keys(hash).length;
        for (let index = 0; index < args.length; index += 2) hash[args[index]] = String(args[index + 1]);
        keep(key, hash);
        // Writing a field takes its end away, as in Redis.
        for (let index = 0; index < args.length; index += 2) delete live(key).ends?.[args[index]];
        return Object.keys(hash).length - known;
      }
      case "HDEL": case "ZREM": case "SREM": {
        const hash = { ...live(key)?.value };
        const known = args.filter(field => delete hash[field] && Object.hasOwn(live(key)?.value ?? {}, field)).length;
        if (live(key)) keep(key, hash);
        return known;
      }
      case "SADD": {
        const set = { ...live(key)?.value };
        const added = !(args[0] in set);
        keep(key, { ...set, [args[0]]: 1 });
        return Number(added);
      }
      case "ZSCORE": return live(key)?.value[args[0]] ?? null;
      case "ZCOUNT": return Object.values(live(key)?.value ?? {}).filter(score => score >= Number(args[0]) && (args[1] === "+inf" || score <= Number(args[1]))).length;
      case "ZCARD": return Object.keys(live(key)?.value ?? {}).length;
      case "ZADD": { keep(key, { ...live(key)?.value, [args[1]]: Number(args[0]) }); return 1; }
      case "ZREMRANGEBYSCORE": case "ZREMRANGEBYRANK": {
        const all = sorted(key);
        const [from, to] = command === "ZREMRANGEBYRANK" ? range(all.length, Number(args[0]), Number(args[1])) : [0, 0];
        const lowest = args[0] === "-inf" ? -Infinity : Number(args[0]);
        const gone = (score, index) => command === "ZREMRANGEBYRANK" ? index >= from && index <= to : score >= lowest && score <= Number(args[1]);
        const left = all.filter(([, score], index) => !gone(score, index));
        if (live(key)) keep(key, Object.fromEntries(left));
        return all.length - left.length;
      }
      case "ZRANGE": {
        const all = sorted(key).map(([member]) => member);
        if (options.includes("REV")) all.reverse();
        const [from, to] = range(all.length, Number(args[0]), Number(args[1]));
        return all.slice(from, to + 1);
      }
      default: throw new Error(`The fake database does not know ${command}`);
    }
  }

  /** Same answers as the service: one command at "/", several at "/pipeline" and "/multi-exec". */
  function answer(path, body, base64) {
    const result = command => {
      try {
        const found = run(command);
        return { result: base64 ? encode(found) : found };
      } catch (error) {
        if (!error.message.startsWith("NOSCRIPT")) throw error;
        return { error: error.message };
      }
    };
    return path.endsWith("/pipeline") || path.endsWith("/multi-exec") ? body.map(result) : result(body);
  }

  return {
    commands,
    data,
    async fetch(url, init) {
      const base64 = new Headers(init.headers).get("upstash-encoding") === "base64";
      return Response.json(answer(new URL(url).pathname, JSON.parse(init.body), base64));
    },
    /** As a real local server, for a production build that needs a database. */
    listen(port) {
      const server = createServer(async (request, response) => {
        let body = "";
        for await (const chunk of request) body += chunk;
        try {
          response.setHeader("Content-Type", "application/json");
          response.end(JSON.stringify(answer(request.url, JSON.parse(body), request.headers["upstash-encoding"] === "base64")));
        } catch (error) {
          response.statusCode = 400;
          response.end(JSON.stringify({ error: error.message }));
        }
      });
      return new Promise(resolve => { server.listen(port, "127.0.0.1", () => resolve(server)); });
    },
  };
}
