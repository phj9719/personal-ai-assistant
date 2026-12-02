import {transaction} from "@/lib/db/pool";
import {accessLock,accountById,accountMenus,serviceSettings,type Account} from "@/repositories/users";
import type {PoolClient} from "pg";
import { authenticatedAccount,authEnabled } from "@/auth";
import { readWorkspace,saveWorkspace,workspaceFailure } from "@/services/workspace";
import { boundedJson,isSameOrigin } from "@/services/workspace-access";

const noStore = {"Cache-Control":"no-store"};
const sizeLimit = 4*1024*1024;
const json = (value:unknown,status:number)=>Response.json(value,{status,headers:noStore});
const problem = (error:string,status:number)=>json({error},status);

async function withScope(account:Account,run:(client:PoolClient,menus:Set<string>,catalog:Awaited<ReturnType<typeof accountMenus>>)=>Promise<Response>) {
  return transaction(async client=>{
    await client.query("SELECT pg_advisory_xact_lock_shared($1)",[accessLock]);
    const current=await accountById(account.id,client);
    if (current?.status!=="active" || current.auth_version!==account.auth_version) return problem("다시 로그인해 주세요.",401);
    if (current.must_change_password) return problem("초기 비밀번호를 변경해 주세요.",403);
    if ((await serviceSettings(client)).maintenance) return problem("서비스 점검 중입니다.",503);
    const catalog=await accountMenus(current.id,client);
    return run(client,new Set(catalog.map(menu=>menu.code)),catalog);
  });
}

export async function GET() {
  if (!authEnabled) return problem("데모에서는 브라우저 저장을 사용합니다.",404);
  const user=await authenticatedAccount();
  if (!user) return problem("로그인이 필요합니다.",401);
  try {return await withScope(user,async (client,menus,catalog)=>json({documents:await readWorkspace(client,user.id,menus),menus:catalog,owner:user.id},200));}
  catch {return problem("데이터베이스에서 데이터를 불러오지 못했습니다.",503);}
}

export async function POST(request:Request) {
  if (!authEnabled) return problem("데모에서는 브라우저 저장을 사용합니다.",404);
  const user = await authenticatedAccount();
  if (!user) return problem("로그인이 필요합니다.",401);
  if (!isSameOrigin(request.headers.get("origin"),process.env.AUTH_URL)) return problem("요청 출처를 확인할 수 없습니다.",403);
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase()!=="application/json") return problem("JSON 요청이 필요합니다.",415);
  const parsed = await boundedJson(request,sizeLimit);
  if (parsed.status!==200) return problem(parsed.status===413 ? "요청 데이터가 4 MiB 제한을 넘었습니다." : "요청 내용을 읽을 수 없습니다.",parsed.status);
  try {
    return await withScope(user,async (client,menus)=>{
      const result=await saveWorkspace(client,user.id,parsed.body,menus);
      return "documents" in result ? json({documents:result.documents},result.status) : problem(result.error,result.status);
    });
  } catch(error) { const failure=workspaceFailure(error);return problem(failure.error,failure.status); }
}
