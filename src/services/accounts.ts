import type {PoolClient} from "pg";
import {z} from "zod";
import {transaction} from "../lib/db/pool";
import {accessLock,serviceSettings,userByEmail,accountById,type Account} from "../repositories/users";
import {emailSchema,newPassword,passwordHash,passwordMatches,takeAttempt} from "./passwords";

export const displayName=z.string().trim().min(1).max(80);
export const roles=z.enum(["admin","member"]);
export const statuses=z.enum(["pending","active","inactive","rejected","withdrawn"]);
export class AccountError extends Error {}
export const registration=z.object({email:emailSchema,name:displayName,password:newPassword,confirmation:z.string().max(256)})
  .refine(input=>input.password===input.confirmation,"비밀번호 확인을 입력해 주세요.");

export async function withAccount<T>(account:Account,admin:boolean,run:(client:PoolClient,current:Account)=>Promise<T>) {
  return transaction(async client=>{
    await client.query("SELECT pg_advisory_xact_lock($1)",[accessLock]);
    const user=await accountById(account.id,client);
    if (!user || user.status!=="active" || user.auth_version!==account.auth_version ||
      (admin && (user.role!=="admin" || user.must_change_password))) throw new AccountError("현재 계정으로 이 작업을 수행할 수 없습니다.");
    return run(client,user);
  });
}

export async function defaultMenus(client:PoolClient,id:string,group:string|null) {
  if (group) await client.query("INSERT INTO user_permission_groups(user_id,group_id) VALUES($1,$2)",[id,group]);
  else await client.query("INSERT INTO user_menu_permissions(user_id,code,allowed) SELECT $1,code,true FROM service_menus WHERE new_member",[id]);
}
export async function register(raw:unknown) {
  const parsed=registration.safeParse(raw);
  if (!parsed.success) throw new AccountError(parsed.error.issues[0].message.includes("비밀번호") ? parsed.error.issues[0].message : "가입 정보를 확인해 주세요.");
  const {email,name,password}=parsed.data;
  if (!await takeAttempt("register-global","all",30,3600) || !await takeAttempt("register",email,4,3600)) {
    throw new AccountError("가입 요청이 많습니다. 잠시 후 다시 시도해 주세요.");
  }
  if ((await serviceSettings()).signup==="closed") throw new AccountError("현재 회원가입이 차단되어 있습니다.");
  const hash=await passwordHash(password);
  return transaction(async client=>{
    await client.query("SELECT pg_advisory_xact_lock($1)",[accessLock]);
    const settings=await serviceSettings(client);
    if (settings.signup==="closed") throw new AccountError("현재 회원가입이 차단되어 있습니다.");
    const status=settings.signup==="open" ? "active" : "pending";
    const created=await client.query<{id:string}>(`INSERT INTO users(email,name,password_hash,status,approved_at)
      VALUES($1,$2,$3,$4,CASE WHEN $4='active' THEN now() END) ON CONFLICT(lower(email)) DO NOTHING RETURNING id`,[email,name,hash,status]);
    if (created.rows[0]) await defaultMenus(client,created.rows[0].id,settings.default_group);
    // Use the same response for duplicates so public signup cannot reveal membership.
    return status;
  });
}

export async function protectLastAdmin(client:PoolClient,user:Account,nextRole:string,nextStatus:string) {
  if (user.role==="admin" && user.status==="active" && (nextRole!=="admin" || nextStatus!=="active")) {
    const others=await client.query("SELECT 1 FROM users WHERE role='admin' AND status='active' AND id<>$1 LIMIT 1",[user.id]);
    if (!others.rowCount) throw new AccountError("마지막 활성 관리자는 유지해야 합니다.");
  }
}

const ownedTables=[
  "workspace_documents","workspace_imports","chat_memories","ai_execution_logs","chat_sessions","chat_messages",
  "inventory_history","utility_bill_items","utility_bills","inventory_items","transactions","schedules","tasks","notes","learning_logs",
  "learning_goals","projects","categories","daily_activities","finance_expense_months","finance_expense_rules","finance_transfers",
  "finance_payment_accounts","activity_logs","user_settings","user_menu_permissions","user_permission_groups","service_notices","ai_usage_logs","login_histories",
] as const;
export async function withdrawAccount(client:PoolClient,user:Account) {
  await protectLastAdmin(client,user,"member","withdrawn");
  for (const table of ownedTables) {
    const ownerColumn=table==="service_notices" ? "audience" : "user_id";
    await client.query(`DELETE FROM ${table} WHERE ${ownerColumn}=$1`,[user.id]);
  }
  await client.query(`UPDATE users SET status='withdrawn',role='member',email=id::text||'@removed.invalid',name='탈퇴 회원',
    password_hash='',auth_version=auth_version+1,must_change_password=false,ai_limit=NULL,last_login_at=NULL,
    rejection_reason=NULL,reviewed_by=NULL,approved_at=NULL WHERE id=$1`,[user.id]);
}
export async function changeProfile(user:Account,raw:unknown) {
  const parsed=z.discriminatedUnion("action",[
    z.object({action:z.literal("name"),name:displayName}),
    z.object({action:z.literal("password"),password:newPassword,confirmation:z.string().max(256),current:z.string().min(8).max(256)}),
    z.object({action:z.literal("withdraw"),current:z.string().min(8).max(256),confirm:z.literal("탈퇴")}),
  ]).safeParse(raw);
  if (!parsed.success) throw new AccountError("입력값을 확인해 주세요. 새 비밀번호는 문자와 숫자를 포함해 12자 이상이어야 합니다.");
  const data=parsed.data;
  if (data.action==="password" && data.password!==data.confirmation) throw new AccountError("새 비밀번호 확인을 입력해 주세요.");
  if (data.action!=="name" && !await takeAttempt("profile-password",user.id,10,60)) throw new AccountError("잠시 후 다시 시도해 주세요.");
  const hash=data.action==="password" ? await passwordHash(data.password) : null;
  return withAccount(user,false,async (client,current)=>{
    if (current.must_change_password && data.action!=="password") throw new AccountError("먼저 초기 비밀번호를 변경해 주세요.");
    if (data.action==="name") {
      await client.query("UPDATE users SET name=$2 WHERE id=$1",[current.id,data.name]);
      return false;
    }
    if (!await passwordMatches(data.current,(await userByEmail(current.email,client))?.password_hash)) throw new AccountError("현재 비밀번호를 확인해 주세요.");
    if (data.action==="password") {
      if (data.current===data.password) throw new AccountError("다른 새 비밀번호를 입력해 주세요.");
      await client.query("UPDATE users SET password_hash=$2,must_change_password=false,auth_version=auth_version+1 WHERE id=$1",[current.id,hash]);
    } else await withdrawAccount(client,current);
    return true;
  });
}
