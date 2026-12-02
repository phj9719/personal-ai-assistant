import NextAuth, {type DefaultSession} from "next-auth";
import Credentials from "next-auth/providers/credentials";
import {z} from "zod";
import {accountById,userByEmail} from "@/repositories/users";
import {emailSchema,passwordMatches,takeAttempt} from "@/services/passwords";
import {database,transaction} from "@/lib/db/pool";

declare module "next-auth" {
  interface Session {user:DefaultSession["user"] & {id:string;version?:number}}
  interface User {version?:number}
}
const credentials=z.object({email:emailSchema,password:z.string().min(8).max(256)});
export const authEnabled=process.env.DEMO_MODE==="false";

export const {handlers,auth,signIn,signOut}=NextAuth({
  pages:{signIn:"/login"},
  session:{strategy:"jwt"},
  callbacks:{
    async jwt({token,user}) {
      if (user) {token.version=user.version;return token;}
      const parsed=z.uuid().safeParse(token.sub);
      if (!parsed.success || typeof token.version!=="number") return null;
      const current=await accountById(parsed.data);
      return current?.status==="active" && current.auth_version===token.version ? token : null;
    },
    session({session,token}) {
      session.user.id=token.sub ?? "";
      session.user.version=typeof token.version==="number" ? token.version : undefined;
      return session;
    },
  },
  providers:[Credentials({
    credentials:{email:{type:"email"},password:{type:"password"}},
    async authorize(raw) {
      if (!authEnabled) return null;
      const input=credentials.safeParse(raw);
      if (!input.success) return null;
      const {email,password}=input.data;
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
        return {id:user.id,email:user.email,name:user.name,version:user.auth_version};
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
