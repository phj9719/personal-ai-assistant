import {createHmac,randomBytes,scrypt,timingSafeEqual} from "node:crypto";
import {promisify} from "node:util";
import {z} from "zod";
import {database} from "../lib/db/pool";

const derive=promisify(scrypt);
const hashPattern=/^[a-f0-9]{32}:[a-f0-9]{128}$/;
export const emailSchema=z.string().trim().toLowerCase().max(254).pipe(z.email());
export const newPassword=z.string().min(12,"비밀번호는 12자 이상이어야 합니다.").max(256)
  .refine(value=>/[\p{L}]/u.test(value) && /\d/.test(value),"비밀번호에는 문자와 숫자를 포함해 주세요.");
export async function passwordHash(password:string) {
  const salt=randomBytes(16).toString("hex");
  return salt+":"+(await derive(password,salt,64) as Buffer).toString("hex");
}
export async function passwordMatches(password:string,stored?:string) {
  const valid=!!stored && hashPattern.test(stored);
  const [salt,hash]=valid ? stored.split(":") : ["0".repeat(32),"0".repeat(128)];
  const result=timingSafeEqual(await derive(password,salt,64) as Buffer,Buffer.from(hash,"hex"));
  return valid && result;
}
let cleanupAt=0;
export async function takeAttempt(kind:string,key:string,max:number,seconds:number) {
  const bucket=createHmac("sha256",process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET ?? "onharu-rate-limit").update(kind+"\0"+key).digest("hex");
  const db=database();
  if (Date.now()>=cleanupAt) {
    cleanupAt=Date.now()+3600_000;
    await db.query("DELETE FROM auth_rate_windows WHERE expires_at<=now()");
  }
  const result=await db.query<{hits:number}>(`
    INSERT INTO auth_rate_windows(bucket,hits,expires_at) VALUES($1,1,now()+$2*interval '1 second')
    ON CONFLICT(bucket) DO UPDATE SET hits=CASE WHEN auth_rate_windows.expires_at<=now() THEN 1 ELSE least(auth_rate_windows.hits+1,1000000) END,
      expires_at=CASE WHEN auth_rate_windows.expires_at<=now() THEN excluded.expires_at ELSE auth_rate_windows.expires_at END RETURNING hits`,[bucket,seconds]);
  return result.rows[0].hits<=max;
}
