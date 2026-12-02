import {z} from "zod";
import type {PoolClient} from "pg";
import {database} from "../lib/db/pool";
import {accountById,accountMenus,menuCatalog,serviceSettings,type Account} from "../repositories/users";
import {requires,type Grants} from "../features/access/policy";
import {AccountError,defaultMenus,displayName,protectLastAdmin,roles,withAccount,withdrawAccount} from "./accounts";
import {emailSchema,newPassword,passwordHash} from "./passwords";

const uuid=z.uuid(), code=z.string().regex(/^[a-z][a-z-]{1,30}$/);
const limit=z.number().int().min(0).max(100000);
const permissions=z.record(code,z.boolean());
const groupIds=z.array(uuid).max(30);
const time=z.iso.datetime({offset:true});
const settingsSchema=z.strictObject({name:displayName,signup:z.enum(["closed","approval","open"]),default_group:uuid.nullable(),
  auto_existing:z.boolean(),maintenance:z.boolean(),maintenance_message:z.string().trim().min(1).max(500),
  ai_enabled:z.boolean(),ai_daily:limit,ai_global_daily:z.number().int().min(0).max(1000000),ai_parallel:z.number().int().min(1).max(8)});
const actionSchema=z.discriminatedUnion("action",[
  z.strictObject({action:z.literal("create"),name:displayName,email:emailSchema,password:newPassword,role:roles,active:z.boolean(),mustChange:z.boolean(),groups:groupIds,permissions}),
  z.strictObject({action:z.literal("profile"),id:uuid,name:displayName,email:emailSchema,role:roles,status:z.enum(["pending","active","inactive","rejected"]),reason:z.string().trim().max(500),groups:groupIds.optional(),permissions:permissions.optional()}),
  z.strictObject({action:z.literal("reset"),id:uuid,password:newPassword}),
  z.strictObject({action:z.literal("remove"),id:uuid,confirm:z.literal("삭제")}),
  z.strictObject({action:z.literal("permissions"),id:uuid,groups:groupIds,permissions,copyFrom:uuid.nullable(),clear:z.boolean()}),
  z.strictObject({action:z.literal("group"),id:uuid.nullable(),name:displayName,permissions,copyFrom:uuid.nullable()}),
  z.strictObject({action:z.literal("group-delete"),id:uuid,replace:uuid.nullable()}),
  z.strictObject({action:z.literal("menu"),code,name:displayName,parent:code.nullable(),position:z.number().int().min(0).max(10000),enabled:z.boolean(),newMember:z.boolean(),note:z.string().max(500)}),
  z.strictObject({action:z.literal("settings"),settings:settingsSchema}),
  z.strictObject({action:z.literal("quota"),id:uuid,limit:limit.nullable()}),
  z.strictObject({action:z.literal("notice"),id:uuid.nullable(),audience:uuid.nullable(),kind:z.enum(["general","maintenance","update"]),title:displayName,
    body:z.string().trim().min(1).max(4000),starts:time,ends:time.nullable(),enabled:z.boolean(),important:z.boolean()}),
  z.strictObject({action:z.literal("notice-delete"),id:uuid}),
]);

async function assign(client:PoolClient,id:string,groups:string[],grants:Grants) {
  await client.query("DELETE FROM user_permission_groups WHERE user_id=$1",[id]);
  await client.query("DELETE FROM user_menu_permissions WHERE user_id=$1",[id]);
  await client.query("INSERT INTO user_permission_groups SELECT $1,group_id FROM (SELECT DISTINCT unnest($2::uuid[]) AS group_id) g",[id,groups]);
  await client.query("INSERT INTO user_menu_permissions SELECT $1,key,value::boolean FROM jsonb_each_text($2::jsonb)",[id,JSON.stringify(grants)]);
}
async function requireUser(client:PoolClient,id:string) {
  const user=await accountById(id,client);
  if (!user || user.status==="withdrawn") throw new AccountError("대상 계정을 확인해 주세요.");
  return user;
}
async function audit(client:PoolClient,who:string,target:string|null,action:string,state:Record<string,unknown>) {
  await client.query("INSERT INTO admin_audit_logs(actor,target,action,detail) VALUES($1,$2,$3,$4::jsonb)",[who,target,action,JSON.stringify(state)]);
}

export async function updateAdmin(account:Account,input:unknown) {
  const parsed=actionSchema.safeParse(input);
  if (!parsed.success) throw new AccountError("입력값을 확인해 주세요. 초기 비밀번호는 문자와 숫자를 포함해 12자 이상이어야 합니다.");
  const data=parsed.data;
  const hash="password" in data ? await passwordHash(data.password) : null;
  return withAccount(account,true,async (client,actor)=>{
    let target:string|null="id" in data ? data.id : data.action==="menu" ? data.code : null;
    let detail:Record<string,unknown>={result:"success"};
    let warning="";
    switch(data.action) {
      case "create": {
        const created=await client.query<{id:string}>(`INSERT INTO users(email,name,password_hash,role,status,must_change_password,approved_at,reviewed_by)
          VALUES($1,$2,$3,$4,$5,$6,CASE WHEN $5='active' THEN now() END,$7) RETURNING id`,
        [data.email,data.name,hash,data.role,data.active ? "active" : "inactive",data.mustChange,actor.id]);
        target=created.rows[0].id;
        if (data.groups.length || Object.keys(data.permissions).length) await assign(client,target,data.groups,data.permissions);
        else await defaultMenus(client,target,(await serviceSettings(client)).default_group);
        detail={...detail,role:data.role,active:data.active};
        break;
      }
      case "profile": {
        const user=await requireUser(client,data.id);
        await protectLastAdmin(client,user,data.role,data.status);
        const invalidate=user.role!==data.role || user.status!==data.status || user.email!==data.email;
        await client.query(`UPDATE users SET email=$2,name=$3,role=$4,status=$5,auth_version=auth_version+$6,
          approved_at=CASE WHEN status<>'active' AND $5='active' THEN now() ELSE approved_at END,
          rejection_reason=CASE WHEN $5='rejected' THEN $7 ELSE NULL END,
          reviewed_by=CASE WHEN status<>$5 THEN $8 ELSE reviewed_by END,
          reviewed_at=CASE WHEN status<>$5 THEN now() ELSE reviewed_at END WHERE id=$1`,
        [data.id,data.email,data.name,data.role,data.status,invalidate ? 1 : 0,data.reason,actor.id]);
        if (data.groups && data.permissions) await assign(client,user.id,data.groups,data.permissions);
        detail={...detail,before:{role:user.role,status:user.status},after:{role:data.role,status:data.status}};
        break;
      }
      case "reset":
        await requireUser(client,data.id);
        await client.query("UPDATE users SET password_hash=$2,must_change_password=true,auth_version=auth_version+1 WHERE id=$1",[data.id,hash]);
        break;
      case "remove":
        await withdrawAccount(client,await requireUser(client,data.id));
        break;
      case "permissions": {
        await requireUser(client,data.id);
        if (data.clear) {
          await assign(client,data.id,[],{});
          await defaultMenus(client,data.id,(await serviceSettings(client)).default_group);
        } else if (data.copyFrom) {
          await requireUser(client,data.copyFrom);
          const groups=await client.query<{group_id:string}>("SELECT group_id FROM user_permission_groups WHERE user_id=$1",[data.copyFrom]);
          const grants=await client.query<{code:string;allowed:boolean}>("SELECT code,allowed FROM user_menu_permissions WHERE user_id=$1",[data.copyFrom]);
          await assign(client,data.id,groups.rows.map(row=>row.group_id),Object.fromEntries(grants.rows.map(row=>[row.code,row.allowed])));
        } else await assign(client,data.id,data.groups,data.permissions);
        const active=new Set((await accountMenus(data.id,client)).map(row=>row.code));
        const catalog=await menuCatalog(client);
        const blocked=Object.entries(data.permissions).filter(([key,value])=>value && !active.has(key)).map(([key])=>catalog.find(menu=>menu.code===key)?.name ?? key);
        if (blocked.length) warning=" 상위 메뉴 또는 필수 권한을 확인해 주세요. "+blocked.join(", ");
        detail={...detail,groups:data.groups,permissions:data.permissions,copy:!!data.copyFrom,reset:data.clear};
        break;
      }
      case "group": {
        if (data.id) {
          const updated=await client.query("UPDATE menu_permission_groups SET name=$2 WHERE id=$1",[data.id,data.name]);
          if (!updated.rowCount) throw new AccountError("권한 그룹을 찾을 수 없습니다.");
        } else target=(await client.query<{id:string}>("INSERT INTO menu_permission_groups(name) VALUES($1) RETURNING id",[data.name])).rows[0].id;
        const values=data.copyFrom
          ? Object.fromEntries((await client.query<{code:string;allowed:boolean}>("SELECT code,allowed FROM menu_group_permissions WHERE group_id=$1",[data.copyFrom])).rows.map(row=>[row.code,row.allowed]))
          : data.permissions;
        await client.query("DELETE FROM menu_group_permissions WHERE group_id=$1",[target]);
        await client.query("INSERT INTO menu_group_permissions SELECT $1,key,value::boolean FROM jsonb_each_text($2::jsonb)",[target,JSON.stringify(values)]);
        const affected=(await client.query<{count:number}>("SELECT count(*)::int AS count FROM user_permission_groups WHERE group_id=$1",[target])).rows[0].count;
        warning=affected ? " 적용 회원 "+affected+"명" : "";
        detail={...detail,permissions:values,affected};
        break;
      }
      case "group-delete":
        if (data.id===data.replace || data.id==="00000000-0000-4000-8000-000000000001") throw new AccountError("초기 그룹 또는 동일한 대체 그룹을 삭제할 수 없습니다.");
        if (data.replace) {
          await client.query("INSERT INTO user_permission_groups SELECT user_id,$2 FROM user_permission_groups WHERE group_id=$1 ON CONFLICT DO NOTHING",[data.id,data.replace]);
          await client.query("UPDATE service_settings SET default_group=$2 WHERE default_group=$1",[data.id,data.replace]);
        }
        await client.query("DELETE FROM menu_permission_groups WHERE id=$1",[data.id]);
        detail={...detail,replaced:!!data.replace};
        break;
      case "menu": {
        const catalog=await menuCatalog(client);
        if (!catalog.some(row=>row.code===data.code)) throw new AccountError("등록된 업무 메뉴를 선택해 주세요.");
        const index=new Map(catalog.map(row=>[row.code,row.code===data.code ? data.parent : row.parent]));
        function valid(key:string,trail:Set<string>):boolean {
          if (trail.has(key) || !index.has(key)) return false;
          const parent=index.get(key);
          return [...(requires[key] ?? []),...(parent ? [parent] : [])].every(item=>valid(item,new Set([...trail,key])));
        }
        if (![...index.keys()].every(key=>valid(key,new Set()))) throw new AccountError("상위·필수 메뉴가 순환하지 않도록 지정해 주세요.");
        await client.query("UPDATE service_menus SET name=$2,parent=$3,position=$4,enabled=$5,new_member=$6,note=$7 WHERE code=$1",
          [data.code,data.name,data.parent,data.position,data.enabled,data.newMember,data.note]);
        detail={...detail,enabled:data.enabled,parent:data.parent,newMember:data.newMember};
        break;
      }
      case "settings": {
        const policy=data.settings;
        const previous=await serviceSettings(client);
        await client.query(`UPDATE service_settings SET name=$1,signup=$2,default_group=$3,auto_existing=$4,maintenance=$5,maintenance_message=$6,
          ai_enabled=$7,ai_daily=$8,ai_global_daily=$9,ai_parallel=$10 WHERE singleton`,
        [policy.name,policy.signup,policy.default_group,policy.auto_existing,policy.maintenance,policy.maintenance_message,policy.ai_enabled,policy.ai_daily,policy.ai_global_daily,policy.ai_parallel]);
        detail={...detail,previousSignup:previous.signup,signup:policy.signup,maintenance:policy.maintenance,aiEnabled:policy.ai_enabled,aiDaily:policy.ai_daily,aiGlobal:policy.ai_global_daily};
        break;
      }
      case "quota":
        await requireUser(client,data.id);
        await client.query("UPDATE users SET ai_limit=$2 WHERE id=$1",[data.id,data.limit]);
        detail={...detail,limit:data.limit};
        break;
      case "notice": {
        if (data.audience) await requireUser(client,data.audience);
        if (data.ends && Date.parse(data.ends)<Date.parse(data.starts)) throw new AccountError("게시 기간을 확인해 주세요.");
        const values=[data.audience,data.kind,data.title,data.body,data.starts,data.ends,data.enabled,data.important];
        if (data.id) await client.query("UPDATE service_notices SET audience=$1,kind=$2,title=$3,body=$4,starts_at=$5,ends_at=$6,enabled=$7,important=$8 WHERE id=$9",[...values,data.id]);
        else target=(await client.query<{id:string}>(`INSERT INTO service_notices(audience,kind,title,body,starts_at,ends_at,enabled,important)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,values)).rows[0].id;
        break;
      }
      case "notice-delete":
        await client.query("DELETE FROM service_notices WHERE id=$1",[data.id]);
        break;
    }
    await audit(client,actor.id,target,data.action,detail);
    return "저장했습니다."+warning;
  });
}

export const adminSections=["dashboard","members","approvals","menus","permissions","groups","settings","logs","notices","ai"] as const;
export type AdminSection=typeof adminSections[number];
const dayStart="date_trunc('day',now() AT TIME ZONE 'Asia/Seoul') AT TIME ZONE 'Asia/Seoul'";
export async function adminData(section:AdminSection,filters:Record<string,string>,selectedId?:string) {
  const db=database();
  const validDate=(input?:string)=>input && /^\d{4}-\d{2}-\d{2}$/.test(input) && Number.isFinite(Date.parse(input)) ? input : null;
  const page=Math.min(10000,Math.max(0,Number.parseInt(filters.page,10) || 0));
  const order=filters.order==="oldest" ? "ASC" : "DESC";
  const [settings,menus,groups]=await Promise.all([serviceSettings(),menuCatalog(),db.query<{
    id:string;name:string;members:number;permissions:Grants
  }>(`SELECT g.id,g.name,(SELECT count(*)::int FROM user_permission_groups u WHERE u.group_id=g.id) AS members,
    COALESCE((SELECT jsonb_object_agg(code,allowed) FROM menu_group_permissions p WHERE p.group_id=g.id),'{}') AS permissions
    FROM menu_permission_groups g ORDER BY g.name`)]);
  const users=await db.query<Account & {groups:string[];permissions:Grants;created_at:Date;last_login_at:Date|null;approved_at:Date|null;reviewed_at:Date|null;rejection_reason:string|null}>(`
    SELECT u.id,email,name,role,status,ai_limit,created_at,last_login_at,approved_at,reviewed_at,rejection_reason,
    ARRAY(SELECT group_id FROM user_permission_groups g WHERE g.user_id=u.id) AS groups,
    COALESCE((SELECT jsonb_object_agg(code,allowed) FROM user_menu_permissions p WHERE p.user_id=u.id),'{}') AS permissions
    FROM users u WHERE ($1='' OR strpos(lower(email),lower($1))>0 OR strpos(lower(name),lower($1))>0 OR id::text=$1)
    AND ($2='' OR role=$2) AND ($3='' OR status=$3) AND ($4::date IS NULL OR (created_at AT TIME ZONE 'Asia/Seoul')::date>=$4)
    AND ($5::date IS NULL OR (created_at AT TIME ZONE 'Asia/Seoul')::date<=$5)
    ORDER BY created_at ${order},id LIMIT 26 OFFSET $6`,
  [filters.q?.slice(0,254) ?? "",filters.role ?? "",section==="approvals" ? "pending" : filters.status ?? "",validDate(filters.from),validDate(filters.to),page*25]);
  const dashboard=section==="dashboard" ? (await db.query<{status:string;total:number;today:number}>(`
    SELECT status,count(*)::int AS total,count(*) FILTER (WHERE created_at>=${dayStart})::int AS today FROM users GROUP BY status`)).rows : [];
  const ai=section==="dashboard" || section==="ai" ? (await db.query<{id:string|null;requests:number;success:number;failure:number;duration:number|null;recent:Date|null}>(`
    SELECT user_id AS id,count(*)::int AS requests,count(*) FILTER(WHERE outcome='success')::int AS success,
    count(*) FILTER(WHERE outcome='failure' OR (outcome='running' AND expires_at<=now()))::int AS failure,
    round(avg(duration_ms))::int AS duration,max(started_at) AS recent FROM ai_usage_logs
    WHERE started_at>=${dayStart} GROUP BY GROUPING SETS ((),(user_id)) ORDER BY requests DESC LIMIT 101`)).rows : [];
  const auditRows=section==="dashboard" || section==="logs" ? (await db.query<{actor:string|null;target:string|null;action:string;detail:unknown;created_at:Date}>(
    "SELECT actor,target,action,detail,created_at FROM admin_audit_logs ORDER BY id DESC LIMIT $1",[section==="dashboard" ? 8 : 100])).rows : [];
  const logins=section==="dashboard" || section==="logs" ? (await db.query<{user_id:string|null;name:string|null;result:string;created_at:Date}>(`
    SELECT l.user_id,u.name,l.result,l.created_at FROM login_histories l LEFT JOIN users u ON u.id=l.user_id
    WHERE ($1::uuid IS NULL OR l.user_id=$1) AND ($2=false OR l.result='success') ORDER BY l.id DESC LIMIT $3`,
    [selectedId ?? null,section==="dashboard",section==="dashboard" ? 8 : 100])).rows : [];
  const notices=section==="dashboard" || section==="notices" ? (await db.query<{
    id:string;audience:string|null;kind:string;title:string;body:string;starts_at:Date;ends_at:Date|null;enabled:boolean;important:boolean
  }>("SELECT * FROM service_notices ORDER BY starts_at DESC LIMIT $1",[section==="dashboard" ? 8 : 100])).rows : [];
  const members=section==="groups" && selectedId ? (await db.query<{id:string;name:string;email:string}>(
    "SELECT u.id,u.name,u.email FROM users u JOIN user_permission_groups g ON g.user_id=u.id WHERE g.group_id=$1 ORDER BY u.name LIMIT 100",[selectedId])).rows : [];
  return {settings,menus,groups:groups.rows,users:users.rows.slice(0,25),hasNext:users.rows.length>25,page,dashboard,ai,auditRows,logins,notices,members};
}
