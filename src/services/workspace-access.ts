export function isSameOrigin(origin:string|null, configured:string|undefined) {
  if (!configured || !origin) return false;
  try { return origin===new URL(configured).origin; }
  catch { return false; }
}

export async function boundedJson(request:Request,sizeLimit:number) {
  if (Number(request.headers.get("content-length"))>sizeLimit) return {status:413} as const;
  const reader = request.body?.getReader();
  if (!reader) return {status:400} as const;
  const decoder = new TextDecoder("utf-8",{fatal:true});
  let bytes=0;
  let text="";
  try {
    while (true) {
      const {done,value} = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes>sizeLimit) {
        await reader.cancel();
        return {status:413} as const;
      }
      text += decoder.decode(value,{stream:true});
    }
    return {status:200,body:JSON.parse(text+decoder.decode()) as unknown} as const;
  } catch { return {status:400} as const; }
  finally { reader.releaseLock(); }
}
