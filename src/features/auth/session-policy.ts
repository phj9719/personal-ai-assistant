import {createHash} from "node:crypto";

export const rememberSeconds=30*24*60*60;
const legacyMaxAge=30*24*60*60;

export function loginCookies(url:string|undefined) {
  const origin=new URL(url || "http://localhost:3001");
  const secure=origin.protocol==="https:";
  const suffix=createHash("sha256").update(origin.origin).digest("hex").slice(0,16);
  const options={httpOnly:true,sameSite:"lax" as const,path:"/",secure};
  const cookie=(name:string,prefix=secure ? "__Secure-" : "")=>({name:prefix+"onharu."+name+"."+suffix,options});
  return {
    cookies:{
      sessionToken:cookie("session"),
      csrfToken:cookie("csrf",secure ? "__Host-" : ""),
      callbackUrl:cookie("callback"),
    },
    savedEmail:{name:cookie("email").name,options:{...options,httpOnly:false,maxAge:365*86400}},
  };
}

export function sessionExpiry(remember:unknown,now=Date.now()) {
  return remember==="on" ? Math.floor(now/1000)+rememberSeconds : undefined;
}

export function activeSession(deadline:unknown,now=Date.now()) {
  return deadline===undefined || (typeof deadline==="number" && Number.isSafeInteger(deadline) && deadline>now/1000);
}

export function authTokenMaxAge(deadline:unknown,now=Date.now()) {
  return typeof deadline==="number" ? Math.max(0,deadline-Math.floor(now/1000)) : legacyMaxAge;
}

export function sessionCookieIndex(name:string,base:string) {
  if (name===base) return 0;
  const index=name.startsWith(base+".") ? name.slice(base.length+1) : "";
  return /^\d+$/.test(index) ? Number(index) : -1;
}

export function sessionCookieHeader(line:string,deadline:number|undefined) {
  const [value,...attributes]=line.split(";");
  if (value.endsWith("=")) return line;
  const retained=attributes.filter(part=>!/^\s*(expires|max-age)=/i.test(part));
  if (deadline!==undefined) retained.push(" Expires="+new Date(deadline*1000).toUTCString());
  return [value,...retained].join(";");
}
