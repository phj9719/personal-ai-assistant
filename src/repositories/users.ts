import {database} from "../lib/db/pool";
import {resolveMenus,type Grants,type Menu} from "../features/access/policy";
import type {PoolClient} from "pg";

export type Settings={name:string;signup:"closed"|"approval"|"open";default_group:string|null;auto_existing:boolean;maintenance:boolean;
  maintenance_message:string;ai_enabled:boolean;ai_daily:number;ai_global_daily:number;ai_parallel:number};
export type Account={id:string;email:string;name:string;role:"admin"|"member";status:"pending"|"active"|"inactive"|"rejected"|"withdrawn";
  auth_version:number;must_change_password:boolean;ai_limit:number|null};
export const accountColumns="id,email,name,role,status,auth_version,must_change_password,ai_limit";
export const accessLock=912047514;
type Client=PoolClient|ReturnType<typeof database>;
export async function userByEmail(email:string,client:Client=database()) {
  return (await client.query<Account & {password_hash:string}>(
    `SELECT ${accountColumns},password_hash FROM users WHERE lower(email)=$1`,[email.toLowerCase()])).rows[0];
}
export async function accountById(id:string,client:Client=database()) {
  return (await client.query<Account>(`SELECT ${accountColumns} FROM users WHERE id=$1`,[id])).rows[0];
}
export async function serviceSettings(client:Client=database()) {
  return (await client.query<Settings>("SELECT * FROM service_settings WHERE singleton")).rows[0];
}
export async function menuCatalog(client:Client=database()) {
  return (await client.query<Menu>("SELECT * FROM service_menus ORDER BY position,code")).rows;
}
export async function accountMenus(id:string,client:Client=database()) {
  const menus=await menuCatalog(client);
  const permissions=(await client.query<{group_id:string|null;code:string;allowed:boolean}>(`
    SELECT NULL::uuid AS group_id,code,allowed FROM user_menu_permissions WHERE user_id=$1
    UNION ALL
    SELECT p.group_id,p.code,p.allowed FROM menu_group_permissions p JOIN user_permission_groups g ON g.group_id=p.group_id WHERE g.user_id=$1`,[id])).rows;
  const groups=new Map<string,Grants>();
  const overrides:Grants={};
  for (const row of permissions) {
    if (!row.group_id) overrides[row.code]=row.allowed;
    else {
      const group=groups.get(row.group_id) ?? {};
      group[row.code]=row.allowed;
      groups.set(row.group_id,group);
    }
  }
  return resolveMenus(menus,overrides,[...groups.values()]);
}
export async function activeNotices(id:string) {
  return (await database().query<{id:string;title:string;body:string;kind:string;important:boolean}>(
    "SELECT id,title,body,kind,important FROM service_notices WHERE enabled AND (audience IS NULL OR audience=$1) AND starts_at<=now() AND (ends_at IS NULL OR ends_at>=now()) ORDER BY important DESC,starts_at DESC LIMIT 20",[id])).rows;
}
