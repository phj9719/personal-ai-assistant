import {authenticatedAccount} from "@/auth";
import {accountMenus,serviceSettings} from "@/repositories/users";
import {takeAttempt} from "@/services/passwords";
import {isSameOrigin} from "@/services/workspace-access";
import {isAudioType,localSTT,matchesAudioHeader,readAudio} from "@/lib/ai/stt";

export async function POST(request:Request) {
  const error=(message:string,status:number)=>Response.json({error:message},{status,headers:{"Cache-Control":"no-store"}});
  const user=await authenticatedAccount();
  if (!user) return error("로그인이 필요합니다.",401);
  if (!isSameOrigin(request.headers.get("origin"),process.env.AUTH_URL) || user.must_change_password ||
    !(await accountMenus(user.id)).some(menu=>menu.code==="assistant")) return error("음성 인식 권한이 없습니다.",403);
  const settings=await serviceSettings();
  if (process.env.STT_ENABLED!=="true" || settings.maintenance || !settings.ai_enabled) return error("음성 인식을 사용할 수 없습니다.",503);
  const type=request.headers.get("content-type") ?? "";
  if (!isAudioType(type)) return error("지원하지 않는 녹음 형식입니다.",415);
  if (!await takeAttempt("stt",user.id,8,60)) return error("음성 인식 요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.",429);
  const audio=await readAudio(request).catch(()=>null);
  if (!audio) return error("녹음이 비었거나 4MB를 초과했습니다.",413);
  if (!matchesAudioHeader(type,new Uint8Array(await audio.slice(0,12).arrayBuffer()))) return error("녹음 형식을 확인해 주세요.",415);
  const lang=new URL(request.url).searchParams.get("lang")==="auto" ? "auto" : "ko";
  try {
    const upstream=await localSTT("/transcribe?lang="+lang,{method:"POST",headers:{"Content-Type":type},body:audio,
      signal:AbortSignal.any([request.signal,AbortSignal.timeout(60000)])});
    if (upstream.status===429) return error("다른 음성을 처리 중입니다. 잠시 후 다시 시도해 주세요.",429);
    if (upstream.status===422) return error("녹음을 읽을 수 없습니다. 다시 녹음해 주세요.",422);
    if (!upstream.ok) return error("음성 인식 서비스를 준비 중입니다. 잠시 후 다시 시도해 주세요.",503);
    const data=await upstream.json();
    if (typeof data.text!=="string") return error("음성 인식 결과를 읽을 수 없습니다.",502);
    return Response.json({text:data.text.slice(0,2000)},{headers:{"Cache-Control":"no-store"}});
  } catch {return error("음성 인식 연결 또는 대기 시간에 문제가 생겼습니다. 다시 시도해 주세요.",503);}
}
