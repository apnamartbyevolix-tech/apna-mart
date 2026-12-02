/** Bound API waits and preserve cancellation; mutations are never queued offline. */
export const boundedFetch: typeof fetch = async (input, init = {}) => {
  const controller = new AbortController(), upstream = init.signal || (input instanceof Request ? input.signal : undefined);
  const cleanup = () => { clearTimeout(timer); upstream?.removeEventListener("abort", cancel); };
  const cancel = () => { controller.abort(upstream?.reason); cleanup(); };
  const timer = setTimeout(() => { controller.abort(new DOMException("Request timed out", "TimeoutError")); cleanup(); }, 15000);
  if (upstream?.aborted) cancel(); else upstream?.addEventListener("abort", cancel, { once: true });
  // Fetch resolves at headers: keep its body and caller cancellation bounded by the same deadline.
  try { const response=await globalThis.fetch(input, { ...init, signal: controller.signal }); if(!response.body)cleanup(); return response; }
  catch(error) { cleanup(); throw error; }
};
