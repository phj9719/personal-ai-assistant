import {finishAI,takeAISlot} from "@/services/ai-usage";
import {authenticatedAccount, authEnabled} from "@/auth";
import {boundedJson,isSameOrigin} from "@/services/workspace-access";
import {aiBudget,aiFailure} from "@/lib/ai/failure";
import {conversation, MockProvider, OllamaProvider} from "@/lib/ai/provider";

export async function POST(request: Request) {
  const user=authEnabled ? await authenticatedAccount() : undefined;
  if (authEnabled) {
    if (!user) return Response.json({error:"로그인이 필요합니다."},{status:401});
    if (!isSameOrigin(request.headers.get("origin"),process.env.AUTH_URL)) return Response.json({error:"요청 출처를 확인할 수 없습니다."},{status:403});
  }
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return Response.json({error:"JSON 요청이 필요합니다."},{status:415});
  }
  const parsed=await boundedJson(request,131_072);
  if (parsed.status!==200) return Response.json({error:"메시지 크기 또는 형식을 확인해 주세요."},{status:parsed.status});
  const input = conversation.safeParse(parsed.body);
  if (!input.success) return Response.json({error:"메시지를 확인해 주세요."},{status:400});
  const useOllama = authEnabled && process.env.AI_PROVIDER === "ollama";
  const provider = useOllama
    ? new OllamaProvider(process.env.OLLAMA_BASE_URL ?? "http://127.0.0.1:11434",process.env.OLLAMA_MODEL ?? "gemma3:4b")
    : new MockProvider();
  const budget=aiBudget(process.env.AI_TIMEOUT_MS);
  const slot=user ? await takeAISlot(user,budget,request.signal).catch(()=>({error:"AI 이용 상태를 확인하지 못했습니다.",status:503})) : undefined;
  if (slot && "error" in slot) return Response.json({error:slot.error},{status:slot.status});
  const started = performance.now();
  let succeeded=false;
  const deadline = AbortSignal.timeout(budget);
  const signal = AbortSignal.any([request.signal,deadline]);
  if (request.headers.get("accept")==="application/x-ndjson") {
    const cancel=new AbortController();
    const streamSignal=AbortSignal.any([signal,cancel.signal]);
    const encoder=new TextEncoder();
    return new Response(new ReadableStream({
      async start(controller) {
        const send=(frame:object)=>{if (!cancel.signal.aborted) controller.enqueue(encoder.encode(JSON.stringify(frame)+"\n"));};
        try {
          let content="";
          const style=parsed.body && typeof parsed.body==="object" && "style" in parsed.body && parsed.body.style==="concise" ? "concise" : "standard";
          for await (const chunk of provider.stream(input.data.messages,streamSignal,style)) {
            streamSignal.throwIfAborted();
            const delta=chunk.slice(0,Math.max(0,2000-content.length));
            content+=delta;
            if (delta) send({delta});
            if (content.length>=2000) break;
          }
          streamSignal.throwIfAborted();
          if (!content.trim()) throw new Error("Empty reply");
          succeeded=true;
          send({done:true});
        } catch(error) {
          const failure=aiFailure(error,deadline.aborted ? "timeout" : streamSignal.aborted ? "cancelled" : undefined);
          send({error:failure.message});
        } finally {
          if (user && slot) await finishAI(user.id,slot.id,succeeded,Math.round(performance.now()-started)).catch(()=>console.warn("AI usage write failed"));
          if (!cancel.signal.aborted) controller.close();
        }
      },
      cancel(){cancel.abort();},
    }),{headers:{"Content-Type":"application/x-ndjson","Cache-Control":"no-store, no-transform","X-Accel-Buffering":"no"}});
  }
  try {
    const content=await provider.reply(input.data.messages,signal);
    succeeded=true;
    return Response.json({content},{headers:{"Cache-Control":"no-store"}});
  } catch (error) {
    const interruption = signal.aborted ? (signal.reason===deadline.reason && deadline.aborted ? "timeout" : "cancelled") : undefined;
    const failure = aiFailure(error,interruption);
    console.warn("AI chat request failed",{
      provider:useOllama ? "ollama" : "mock",
      reason:failure.reason,durationMs:Math.round(performance.now()-started),upstreamStatus:failure.upstreamStatus,
    });
    return Response.json({error:failure.message},{status:failure.status});
  } finally {
    if (user && slot) await finishAI(user.id,slot.id,succeeded,Math.round(performance.now()-started)).catch(()=>console.warn("AI usage write failed"));
  }
}
