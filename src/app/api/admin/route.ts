import {authenticatedAccount} from "@/auth";
import {adminData,adminSections,updateAdmin,type AdminSection} from "@/services/admin";
import {AccountError} from "@/services/accounts";
import {boundedJson,isSameOrigin} from "@/services/workspace-access";
import {z} from "zod";

const json=(value:unknown,status=200)=>Response.json(value,{status,headers:{"Cache-Control":"no-store"}});
async function admin() {
  const account=await authenticatedAccount();
  return account?.role==="admin" && !account.must_change_password ? account : null;
}
export async function GET(request:Request) {
  if (!await admin()) return json({error:"관리자 권한이 필요합니다."},403);
  const query=Object.fromEntries(new URL(request.url).searchParams);
  const section=adminSections.includes(query.section as AdminSection) ? query.section as AdminSection : "dashboard";
  const selected=z.uuid().safeParse(query.id);
  try {return json(await adminData(section,query,selected.success ? selected.data : undefined));}
  catch {return json({error:"관리 정보를 불러오지 못했습니다."},503);}
}
export async function POST(request:Request) {
  const account=await admin();
  if (!account || !isSameOrigin(request.headers.get("origin"),process.env.AUTH_URL)) return json({error:"관리자 권한 및 요청 출처를 확인해 주세요."},403);
  if (!request.headers.get("content-type")?.startsWith("application/json")) return json({error:"JSON 요청이 필요합니다."},415);
  const parsed=await boundedJson(request,32_768);
  if (parsed.status!==200) return json({error:"요청 크기 또는 형식을 확인해 주세요."},parsed.status);
  try {return json({message:await updateAdmin(account,parsed.body)});}
  catch(error) {
    if (error instanceof AccountError) return json({error:error.message},422);
    return json({error:"저장하지 못했습니다. 중복 값 및 연결된 항목을 확인해 주세요."},422);
  }
}
