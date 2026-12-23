// A stand-in for Upstash's REST interface, so that tests run the real client and the real storage code without a network.
// It knows only the commands the admin panel and the holidays use; anything else is an error on purpose.
import { createServer } from "node:http";

const encode = value => typeof value === "string" ? (value === "OK" ? value : Buffer.from(value).toString("base64"))
  : Array.isArray(value) ? value.map(encode) : value;

export function createFakeUpstash({ now = Date.now } = {}) {
  const data = new Map();
  const commands = [];
  const live = key => {
    const item = data.get(key);
    if (item && item.until <= now()) data.delete(key);
    return data.get(key);
  };
  const keep = (key, value) => { data.set(key, { value, until: live(key)?.until ?? Infinity }); return value; };
  const range = (length, from, to) => [from < 0 ? Math.max(0, length + from) : from, to < 0 ? length + to : Math.min(to, length - 1)];
  const sorted = key => Object.entries(live(key)?.value ?? {}).sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1));

  function run([name, key, ...args]) {
    const command = name.toUpperCase();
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
      case "DEL": return Number(data.delete(key));
      case "INCR": return Number(keep(key, String(Number(live(key)?.value ?? 0) + 1)));
      case "EXPIRE": {
        const item = live(key);
        if (!item || (options.includes("NX") && item.until !== Infinity)) return 0;
        item.until = now() + Number(args[0]) * 1000;
        return 1;
      }
      case "HGETALL": return Object.entries(live(key)?.value ?? {}).flat();
      case "HSET": {
        const hash = { ...live(key)?.value };
        for (let index = 0; index < args.length; index += 2) hash[args[index]] = String(args[index + 1]);
        keep(key, hash);
        return args.length / 2;
      }
      case "HDEL": {
        const hash = { ...live(key)?.value };
        const known = args[0] in hash;
        delete hash[args[0]];
        keep(key, hash);
        return Number(known);
      }
      case "ZADD": { keep(key, { ...live(key)?.value, [args[1]]: Number(args[0]) }); return 1; }
      case "ZREMRANGEBYSCORE": case "ZREMRANGEBYRANK": {
        const all = sorted(key);
        const [from, to] = command === "ZREMRANGEBYRANK" ? range(all.length, Number(args[0]), Number(args[1])) : [0, 0];
        const gone = (score, index) => command === "ZREMRANGEBYRANK" ? index >= from && index <= to : score >= Number(args[0]) && score <= Number(args[1]);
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
