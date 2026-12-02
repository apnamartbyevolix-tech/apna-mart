import { afterEach, describe, expect, it, vi } from "vitest";
import { boundedFetch } from "./request";
import { createServer } from "node:http";
describe("bounded API requests", () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  it("aborts a stalled API wait without retrying", async () => {
    vi.useFakeTimers(); const send = vi.fn((_input, init) => new Promise((_resolve, reject) => init.signal.addEventListener("abort", () => reject(init.signal.reason)))); vi.stubGlobal("fetch", send);
    const result = expect(boundedFetch("https://example.invalid/")).rejects.toMatchObject({ name: "TimeoutError" });
    await vi.advanceTimersByTimeAsync(15000); await result; expect(send).toHaveBeenCalledTimes(1);
  });
  it("retains caller cancellation and clears its timeout", async () => {
    vi.useFakeTimers(); const source = new AbortController();
    vi.stubGlobal("fetch", vi.fn((_input, init) => new Promise((_resolve, reject) => init.signal.addEventListener("abort", () => reject(init.signal.reason)))));
    const result = expect(boundedFetch("https://example.invalid/", { signal: source.signal })).rejects.toMatchObject({ name: "AbortError" }); source.abort(); await result; expect(vi.getTimerCount()).toBe(0);
  });
  async function withBodyServer(run:(url:string)=>Promise<void>,complete=false){
    const server=createServer((_req,res)=>{res.writeHead(200,{'content-type':'application/json'});if(complete)res.end('{"ok":true}');else res.write('{"ok":');});
    await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
    try{await run(`http://127.0.0.1:${(server.address() as {port:number}).port}/`);}
    finally{server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));}
  }
  it("enforces the original deadline while a real HTTP JSON body stalls after headers",async()=>{
    await withBodyServer(async url=>{
      vi.useFakeTimers({toFake:['setTimeout','clearTimeout']});
      const response=await boundedFetch(url);
      expect(response.status).toBe(200);
      const body=expect(response.json()).rejects.toMatchObject({name:'TimeoutError'});
      await vi.advanceTimersByTimeAsync(15000);await body;
    });
  });
  it("preserves a caller abort after response headers and releases its listener",async()=>{
    await withBodyServer(async url=>{
      const source=new AbortController(),removed=vi.spyOn(source.signal,'removeEventListener');
      const response=await boundedFetch(url,{signal:source.signal});
      const body=expect(response.json()).rejects.toMatchObject({name:'AbortError'});
      source.abort();await body;
      expect(removed).toHaveBeenCalledWith('abort',expect.any(Function));
    });
  });
  it("keeps a normal Response contract and releases successful-request resources by the deadline",async()=>{
    await withBodyServer(async url=>{
      vi.useFakeTimers({toFake:['setTimeout','clearTimeout']});
      const source=new AbortController(),removed=vi.spyOn(source.signal,'removeEventListener');
      const response=await boundedFetch(url,{signal:source.signal});
      expect(response).toBeInstanceOf(Response);expect(await response.json()).toEqual({ok:true});
      await vi.advanceTimersByTimeAsync(15000);
      expect(removed).toHaveBeenCalledWith('abort',expect.any(Function));
      expect(source.signal.aborted).toBe(false);
    },true);
  });
});
