import {setTimeout as delay} from "node:timers/promises";
import {database,transaction} from "../lib/db/pool";
import {accessLock,accountById,accountMenus,serviceSettings,type Account} from "../repositories/users";

type Slot={id:string}|{error:string;status:number};
const busy={error:"AI 요청이 대기 중입니다. 잠시 후 다시 시도해 주세요.",status:429};
export async function takeAISlot(user:Account,budget:number,signal:AbortSignal):Promise<Slot> {
  const until=Date.now()+5000;
  for (;;) {
    if (signal.aborted) return {error:"AI 요청이 취소되었습니다.",status:499};
    const result=await transaction(async client=>{
      await client.query("SELECT pg_advisory_xact_lock_shared($1)",[accessLock]);
      await client.query("SELECT pg_advisory_xact_lock(912047515)");
      const current=await accountById(user.id,client);
      if (current?.status!=="active" || current.auth_version!==user.auth_version) return {error:"다시 로그인해 주세요.",status:401};
      if (current.must_change_password || !(await accountMenus(user.id,client)).some(row=>row.code==="assistant")) return {error:"AI 이용 권한이 없습니다.",status:403};
      const settings=await serviceSettings(client);
      if (!settings.ai_enabled || settings.maintenance) return {error:"현재 AI를 이용할 수 없습니다.",status:503};
      const row=(await client.query<{total:number;own:number;running:number;own_running:number}>(`
        WITH boundary AS (SELECT date_trunc('day',now() AT TIME ZONE 'Asia/Seoul') AT TIME ZONE 'Asia/Seoul' AS starts)
        SELECT count(*) FILTER(WHERE started_at>=starts)::int AS total,
          count(*) FILTER(WHERE user_id=$1 AND started_at>=starts)::int AS own,
          count(*) FILTER(WHERE outcome='running' AND expires_at>now())::int AS running,
          count(*) FILTER(WHERE user_id=$1 AND outcome='running' AND expires_at>now())::int AS own_running
        FROM ai_usage_logs CROSS JOIN boundary WHERE started_at>=starts
          OR (outcome='running' AND expires_at>now())`,[user.id])).rows[0];
      if (row.total>=settings.ai_global_daily || row.own>=(current.ai_limit ?? settings.ai_daily)) return {error:"오늘 AI 요청 한도에 도달했습니다.",status:429};
      if (row.running>=settings.ai_parallel || row.own_running) return null;
      return (await client.query<{id:string}>(
        "INSERT INTO ai_usage_logs(user_id,expires_at) VALUES($1,now()+$2*interval '1 millisecond') RETURNING id",[user.id,budget+5000])).rows[0];
    });
    if (result) return result;
    if (Date.now()>=until) return busy;
    try {await delay(250,undefined,{signal});} catch {return {error:"AI 요청이 취소되었습니다.",status:499};}
  }
}
export async function finishAI(userId:string,id:string,ok:boolean,duration:number) {
  await database().query("UPDATE ai_usage_logs SET outcome=$3,duration_ms=$4 WHERE id=$1 AND user_id=$2",
    [id,userId,ok ? "success" : "failure",duration]);
}
