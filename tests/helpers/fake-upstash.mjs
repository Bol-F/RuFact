// A stand-in for Upstash's REST interface, so that tests run the real client and the real storage code without a network.
// It knows only the commands the admin panel, the holidays and the accounts use; anything else is an error on purpose.
import { createServer } from "node:http";

const encode = value => typeof value === "string" ? (value === "OK" ? value : Buffer.from(value).toString("base64"))
  : Array.isArray(value) ? value.map(encode) : value;

// The scripts of the account history and the paid checks, repeated in JavaScript and found by their first line. A script of another version is
// unknown on purpose: whoever changes one has to change it here too.
const SCRIPTS = {
  "rufact-plan-count-v1"(call, [counter], [seconds]) {
    const count = call("INCR", counter);
    if (count === 1) call("EXPIRE", counter, seconds);
    return count;
  },
  "rufact-avatar-v1"(call, [avatars, used], [account, ...candidates]) {
    const mine = call("HGET", avatars, account);
    if (mine) return mine;
    const free = candidates.find(code => call("SADD", used, code) === 1);
    if (free) call("HSET", avatars, account, free);
    return free ?? null;
  },
  "rufact-history-enable-v1"(call, [history, users], [account, now, seconds, most]) {
    call("ZREMRANGEBYSCORE", users, "-inf", now - seconds * 1000);
    if (call("ZSCORE", users, account) === null && call("ZCARD", users) >= Number(most)) return 0;
    call("ZADD", users, now, account);
    call("HSET", history, "on", "1");
    call("EXPIRE", history, seconds);
    return 1;
  },
  "rufact-sessions-end-all-v1"(call, [every, own], [now, kept, started, seconds]) {
    const [at, before] = call("GET", every)?.split("|") ?? ["0", ""];
    if (kept !== "" && (call("GET", own) !== null || (Number(started) <= Number(at) && before !== kept))) return 0;
    call("SET", every, `${Math.max(Number(at), Number(now))}|${kept}`, "EX", seconds);
    return 1;
  },
  /** Only for somebody who did not agree: the script then reads one line and stops. */
  "rufact-activity-record-v1"(call, [people], [account]) {
    if (call("HGET", people, account) !== null) throw new Error("Not copied here; `npm run check:records` tries the script itself");
    return 0;
  },
  "rufact-history-save-v2"(call, [history, users], [field, value, most, now, seconds, account]) {
    if (call("HEXISTS", history, "on") === 0) return 0;
    call("HSET", history, field, value);
    const all = call("HGETALL", history), same = [], kept = [];
    for (let index = 0; index < all.length; index += 2) {
      if (all[index] === "on") continue;
      const at = Number(all[index + 1].split("|", 1)[0]);
      if (at <= now - seconds * 1000) call("HDEL", history, all[index]);
      else {
        kept.push([all[index], at + seconds * 1000 - now]);
        if (all[index].split(":", 1)[0] === field.split(":", 1)[0]) same.push([all[index], at]);
      }
    }
    for (const [old] of same.sort((a, b) => b[1] - a[1]).slice(Number(most))) call("HDEL", history, old);
    call("EXPIRE", history, seconds);
    call("ZADD", users, now, account);
    const left = call("HPTTL", history, "FIELDS", kept.length, ...kept.map(([name]) => name));
    left.forEach((ms, index) => { if (ms === -1) call("HPEXPIRE", history, kept[index][1], "FIELDS", 1, kept[index][0]); });
    return 1;
  },
};

export function createFakeUpstash({ now = Date.now } = {}) {
  const data = new Map();
  /** What Upstash bills: a script counts as one command, and every command it runs counts as one more. */
  const commands = [];
  const live = key => {
    const item = data.get(key);
    if (item && item.until <= now()) data.delete(key);
    return data.get(key);
  };
  const keep = (key, value) => { const before = live(key); data.set(key, { ...before, value, until: before?.until ?? Infinity }); return value; };
  const range = (length, from, to) => [from < 0 ? Math.max(0, length + from) : from, to < 0 ? length + to : Math.min(to, length - 1)];
  const sorted = key => Object.entries(live(key)?.value ?? {}).sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1));

  function run([name, key, ...args]) {
    const command = name.toUpperCase();
    if (command === "EVAL") {
      const script = /^-- (\S+)/u.exec(key)?.[1];
      if (!Object.hasOwn(SCRIPTS, script)) throw new Error(`The fake database does not know the script ${script}`);
      commands.push([command, script]);
      const keys = args.slice(1, 1 + Number(args[0]));
      return SCRIPTS[script]((...inner) => run(inner), keys, args.slice(1 + keys.length).map(String));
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
      case "INCR": return Number(keep(key, String(Number(live(key)?.value ?? 0) + 1)));
      case "EXPIRE": {
        const item = live(key);
        if (!item || (options.includes("NX") && item.until !== Infinity)) return 0;
        item.until = now() + Number(args[0]) * 1000;
        return 1;
      }
      case "MGET": return [key, ...args].map(one => live(one)?.value ?? null);
      // The ends of single fields are kept next to the hash. Nothing here waits long enough for one to pass.
      case "HPTTL": return args.slice(2).map(field => !Object.hasOwn(live(key)?.value ?? {}, field) ? -2 : data.get(key).ends?.[field] ?? -1);
      case "HPEXPIRE": {
        const item = live(key);
        item.ends = { ...item.ends, [args[3]]: Number(args[0]) };
        return [1];
      }
      case "HGET": return live(key)?.value[args[0]] ?? null;
      case "HEXISTS": return Number(Object.hasOwn(live(key)?.value ?? {}, args[0]));
      case "HGETALL": return Object.entries(live(key)?.value ?? {}).flat();
      case "HSET": {
        const hash = { ...live(key)?.value };
        for (let index = 0; index < args.length; index += 2) hash[args[index]] = String(args[index + 1]);
        keep(key, hash);
        // Writing a field takes its end away, as in Redis.
        for (let index = 0; index < args.length; index += 2) delete live(key).ends?.[args[index]];
        return args.length / 2;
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
    const result = command => ({ result: base64 ? encode(run(command)) : run(command) });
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
