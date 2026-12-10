import {authenticatedAccount,authEnabled} from "@/auth";
import {accountMenus,serviceSettings} from "@/repositories/users";
import {localSTT} from "@/lib/ai/stt";

export async function GET() {
  const response=(ai:boolean,stt:boolean,status=200)=>Response.json({ai,stt},{status,headers:{"Cache-Control":"no-store"}});
  if (!authEnabled) return response(true,false);
  const user=await authenticatedAccount();
  if (!user || user.must_change_password || !(await accountMenus(user.id)).some(menu=>menu.code==="assistant")) return response(false,false,403);
  const settings=await serviceSettings();
  const ollama=process.env.AI_PROVIDER==="ollama";
  const [ai,stt]=await Promise.all([
    !settings.maintenance && settings.ai_enabled && (!ollama || fetch(new URL("/api/version",process.env.OLLAMA_BASE_URL ?? "http://127.0.0.1:11434"),
      {signal:AbortSignal.timeout(2000),cache:"no-store",redirect:"error"}).then(result=>result.ok).catch(()=>false)),
    !settings.maintenance && settings.ai_enabled && process.env.STT_ENABLED==="true" &&
      localSTT("/health",{signal:AbortSignal.timeout(2000)}).then(result=>result.ok).catch(()=>false),
  ]);
  return response(ai,stt);
}
