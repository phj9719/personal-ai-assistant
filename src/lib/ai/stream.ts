export async function* jsonLines(body:ReadableStream<Uint8Array>) {
  const reader=body.getReader();
  const decoder=new TextDecoder();
  let pending="";
  try {
    for (;;) {
      const {done,value}=await reader.read();
      pending+=decoder.decode(value,{stream:!done});
      const lines=pending.split("\n");
      pending=lines.pop() ?? "";
      if (pending.length>131072) throw new Error("Oversized stream record");
      for (const line of lines) {
        if (line.length>131072) throw new Error("Oversized stream record");
        if (line.trim()) yield JSON.parse(line) as unknown;
      }
      if (done) {
        if (pending.trim()) yield JSON.parse(pending) as unknown;
        return;
      }
    }
  } finally {await reader.cancel().catch(()=>{});reader.releaseLock();}
}
