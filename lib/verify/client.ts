import type { AnalysisResponse } from "../api";
import { timingFor } from "./timing.ts";
import { projectVerification } from "./project.ts";

export async function checkV5(text:string, locale:"uz"|"ru"|"en", external:AbortSignal,
  send:typeof fetch = fetch): Promise<AnalysisResponse | null> {
  const route = "/api/v2/check";
  const signal = AbortSignal.any([external, AbortSignal.timeout(timingFor(60).clientAbortMs)]);
  const response = await send(route, {method:"POST", headers:{"Content-Type":"application/json"},
    body:JSON.stringify({text,clientRequestId:crypto.randomUUID()}), signal});
  if (response.status === 404) return null;
  if (!response.ok || !response.body) throw new Error("Verification unavailable");
  let url = "", token = "";
  const cancel = () => {
    if (url) void send(url, {method:"DELETE", keepalive:true, headers:{"x-rufact-result-token":token}}).catch(()=>{});
  };
  const project = (value: Parameters<typeof projectVerification>[0]): AnalysisResponse => {
    if (!url.endsWith("/"+value.checkId)) throw new Error("Invalid check id");
    const review = projectVerification(value,text,locale);
    return { label:"UNSURE", confidence:0, geminiReview:review, meta:{engine:"unavailable",engineVersion:"v5",
      externalSourcesChecked:review.status==="complete" && review.externalSourcesChecked, inputLanguage:value.input.language} };
  };
  external.addEventListener("abort",cancel,{once:true});
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  try {
    let buffer="";
    while (!signal.aborted) {
      const part = await reader.read().catch(()=>null);
      if (!part || part.done) break;
      buffer += part.value;
      if (buffer.length>524288) throw new Error("Invalid stream");
      const lines=buffer.split("\n");
      buffer=lines.pop()!;
      for (const line of lines) {
        const event=JSON.parse(line);
        if (event.type==="accepted" && /^[a-f0-9-]{36}$/.test(event.checkId) && /^[a-f0-9]{64}$/.test(event.resultToken)) {
          url=route+"/"+event.checkId;
          token=event.resultToken;
        } else if (event.type==="result") return project(event.verification);
        else if (event.type==="error") throw new Error("Verification failed");
      }
    }
    for (let delay=2000;url && !signal.aborted;delay=Math.min(8000,delay*1.5)) {
      await new Promise(resolve=>setTimeout(resolve,delay));
      signal.throwIfAborted();
      const recovered=await send(url,{headers:{"x-rufact-result-token":token},cache:"no-store",signal});
      if (recovered.status===429) continue;
      if (!recovered.ok) break;
      const record=await recovered.json();
      if (record.status==="done") return project(record.verification);
      if (record.status!=="running") break;
    }
    signal.throwIfAborted();
    throw new Error("Verification unavailable");
  } finally {
    external.removeEventListener("abort",cancel);
    void reader.cancel().catch(()=>{});
  }
}
