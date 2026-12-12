import NextAuth, {type DefaultSession} from "next-auth";
import {decode,encode} from "next-auth/jwt";
import {activeSession,authTokenMaxAge,loginCookies,sessionExpiry} from "@/features/auth/session-policy";
import Credentials from "next-auth/providers/credentials";
import {z} from "zod";
import {accountById,userByEmail} from "@/repositories/users";
import {emailSchema,passwordMatches,takeAttempt} from "@/services/passwords";
import {database,transaction} from "@/lib/db/pool";

declare module "next-auth" {
  interface Session {user:DefaultSession["user"] & {id:string;version?:number}}
  interface User {version?:number;rememberUntil?:number}
}
const credentials=z.object({email:emailSchema,password:z.string().min(1).max(256),remember:z.unknown().optional()});
export const authEnabled=process.env.DEMO_MODE==="false";

export const loginCookiePolicy=loginCookies(process.env.AUTH_URL ?? process.env.NEXTAUTH_URL);

export const {handlers,auth,signIn,signOut}=NextAuth({
  pages:{signIn:"/login"},
  session:{strategy:"jwt"},
  useSecureCookies:loginCookiePolicy.cookies.sessionToken.options.secure,
  cookies:loginCookiePolicy.cookies,
  jwt:{
    encode:params=>encode({...params,maxAge:authTokenMaxAge(params.token?.rememberUntil)}),
  },
  callbacks:{
    async jwt({token,user}) {
      if (user) {
        token.version=user.version;
        token.rememberUntil=user.rememberUntil;
        return token;
      }
      if (!activeSession(token.rememberUntil)) return null;
      const parsed=z.uuid().safeParse(token.sub);
      if (!parsed.success || typeof token.version!=="number") return null;
      const current=await accountById(parsed.data);
      return current?.status==="active" && current.auth_version===token.version ? token : null;
    },
    session({session,token}) {
      session.user.id=token.sub ?? "";
      session.user.version=typeof token.version==="number" ? token.version : undefined;
      if (typeof token.rememberUntil==="number") return {...session,expires:new Date(token.rememberUntil*1000).toISOString()};
      return session;
    },
  },
  providers:[Credentials({
    credentials:{email:{type:"email"},password:{type:"password"}},
    async authorize(raw) {
      if (!authEnabled) return null;
      const input=credentials.safeParse(raw);
      if (!input.success) return null;
      const {email,password,remember}=input.data;
      if (!await takeAttempt("login-global","all",120,60)) return null;
      const user=await userByEmail(email);
      if (!await takeAttempt("login",email,10,60)) {
        if (user) await database().query("INSERT INTO login_histories(user_id,result) VALUES($1,'limited')",[user.id]);
        return null;
      }
      const matches=await passwordMatches(password,user?.password_hash);
      if (!user || !matches || user.status!=="active") {
        await database().query("INSERT INTO login_histories(user_id,result) VALUES($1,$2)",[user?.id ?? null,matches ? "status" : "credentials"]);
        return null;
      }
      return transaction(async client=>{
        const updated=await client.query("UPDATE users SET last_login_at=now() WHERE id=$1 AND status='active' AND auth_version=$2",[user.id,user.auth_version]);
        if (!updated.rowCount) return null;
        await client.query("INSERT INTO login_histories(user_id,result) VALUES($1,'success')",[user.id]);
        return {id:user.id,email:user.email,name:user.name,version:user.auth_version,rememberUntil:sessionExpiry(remember)};
      });
    },
  })],
});

export async function authenticatedAccount() {
  if (!authEnabled) return undefined;
  const session=(await auth())?.user;
  const id=z.uuid().safeParse(session?.id);
  if (!id.success) return undefined;
  const user=await accountById(id.data);
  return user?.status==="active" && user.auth_version===session?.version ? user : undefined;
}

export async function persistentSessionDeadline(value:string) {
  const secret=[process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET,process.env.AUTH_SECRET_1,process.env.AUTH_SECRET_2,process.env.AUTH_SECRET_3]
    .filter((item):item is string=>Boolean(item));
  if (!value || !secret.length) return undefined;
  const token=await decode({secret,token:value,salt:loginCookiePolicy.cookies.sessionToken.name});
  return typeof token?.rememberUntil==="number" ? token.rememberUntil : undefined;
}
