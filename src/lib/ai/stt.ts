export const audioLimit=4*1024*1024;
const formats=new Set(["audio/webm","audio/ogg","audio/mp4","audio/wav","audio/x-wav","audio/m4a","video/mp4"]);
export function isAudioType(value:string) {return formats.has(value.split(";")[0].trim().toLowerCase());}
export function matchesAudioHeader(value:string,bytes:Uint8Array) {
  const type=value.split(";")[0].trim().toLowerCase();
  const text=(start:number,end:number)=>String.fromCharCode(...bytes.slice(start,end));
  if (type==="audio/webm") return bytes[0]===0x1a && bytes[1]===0x45 && bytes[2]===0xdf && bytes[3]===0xa3;
  if (type==="audio/ogg") return text(0,4)==="OggS";
  if (type==="audio/wav" || type==="audio/x-wav") return text(0,4)==="RIFF" && text(8,12)==="WAVE";
  return isAudioType(type) && text(4,8)==="ftyp";
}
export async function readAudio(request:Request) {
  if (Number(request.headers.get("content-length"))>audioLimit) return null;
  const reader=request.body?.getReader();
  if (!reader) return null;
  const chunks:Uint8Array<ArrayBuffer>[]=[];
  let size=0;
  try {
    for (;;) {
      const {done,value}=await reader.read();
      if (done) break;
      size+=value.byteLength;
      if (size>audioLimit) {await reader.cancel();return null;}
      chunks.push(new Uint8Array(value));
    }
    return size ? new Blob(chunks) : null;
  } finally {reader.releaseLock();}
}
export async function localSTT(path:string,init:RequestInit={}) {
  return fetch(new URL(path,process.env.STT_BASE_URL ?? "http://stt:8000"),{...init,redirect:"error",cache:"no-store"});
}
