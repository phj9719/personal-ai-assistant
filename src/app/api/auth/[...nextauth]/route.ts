import type {NextRequest} from "next/server";
import {handlers,loginCookiePolicy,persistentSessionDeadline} from "@/auth";
import {sessionCookieHeader,sessionCookieIndex} from "@/features/auth/session-policy";

async function applySessionPolicy(response:Response) {
  const base=loginCookiePolicy.cookies.sessionToken.name;
  const headers=response.headers.getSetCookie();
  const writes=headers.flatMap(line=>{
    const separator=line.indexOf("=");
    const index=sessionCookieIndex(line.slice(0,separator),base);
    const value=line.slice(separator+1).split(";",1)[0];
    return index>=0 && value ? [{index,value,line}] : [];
  }).sort((a,b)=>a.index-b.index);
  if (!writes.length) return response;
  const deadline=await persistentSessionDeadline(writes.map(write=>write.value).join(""));
  const replacements=new Set(writes.map(write=>write.line));
  const output=new Headers(response.headers);
  output.delete("Set-Cookie");
  for (const header of headers) output.append("Set-Cookie",replacements.has(header) ? sessionCookieHeader(header,deadline) : header);
  return new Response(response.body,{status:response.status,statusText:response.statusText,headers:output});
}

export async function GET(request:NextRequest) {
  return applySessionPolicy(await handlers.GET(request));
}

export async function POST(request:NextRequest) {
  return applySessionPolicy(await handlers.POST(request));
}
