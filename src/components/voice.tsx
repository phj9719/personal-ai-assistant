"use client";
import {useEffect,useRef,useState} from "react";
import {Button} from "./ui/button";
import {speechText,type VoicePreferences} from "@/lib/ai/preferences";
import {audioLimit,isAudioType} from "@/lib/ai/stt";
import {useWorkspaceData} from "./workspace-data";
import {defaultVoice} from "@/lib/ai/preferences";

function useLocalVoices() {
  const [voices,setVoices]=useState<SpeechSynthesisVoice[]>([]);
  useEffect(()=>{
    if (!("speechSynthesis" in window)) return;
    const refresh=()=>setVoices(window.speechSynthesis.getVoices().filter(item=>item.localService));
    refresh();
    window.speechSynthesis.addEventListener("voiceschanged",refresh);
    return ()=>window.speechSynthesis.removeEventListener("voiceschanged",refresh);
  },[]);
  return voices;
}
export function useSpeech(preferences:VoicePreferences) {
  const voices=useLocalVoices();
  const active=useRef<SpeechSynthesisUtterance|null>(null);
  const [playing,setPlaying]=useState("");
  const [paused,setPaused]=useState(false);
  const [error,setError]=useState("");
  useEffect(()=>()=>{if (active.current) {active.current=null;window.speechSynthesis.cancel();}},[]);
  function stop() {
    active.current=null;
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    setPlaying("");setPaused(false);
  }
  function speak(id:string,content:string) {
    stop();setError("");
    const voice=voices.find(item=>item.voiceURI===preferences.voice) ?? voices.find(item=>/^ko\b/i.test(item.lang));
    if (!voice || !("speechSynthesis" in window)) {setError("이 기기에 사용할 수 있는 로컬 음성이 없습니다.");return;}
    const text=speechText(content);
    if (!text) {setError("읽을 수 있는 텍스트가 없습니다.");return;}
    const utterance=new SpeechSynthesisUtterance(text);
    active.current=utterance;
    Object.assign(utterance,{voice,lang:voice.lang,rate:preferences.rate,volume:preferences.volume,pitch:preferences.pitch});
    utterance.onend=()=>{if(active.current===utterance) stop();};
    utterance.onerror=()=>{if(active.current===utterance){stop();setError("음성을 재생하지 못했습니다. 재생 버튼으로 다시 시도해 주세요.");}};
    setPlaying(id);
    window.speechSynthesis.speak(utterance);
  }
  return {voices,playing,paused,error,speak,stop,toggle(){
    if (!active.current) return;
    if (paused) window.speechSynthesis.resume(); else window.speechSynthesis.pause();
    setPaused(!paused);
  }};
}

export function VoiceSettings() {
  const [saved,save]=useWorkspaceData("voice",defaultVoice);
  const [draft,setDraft]=useState(saved);
  const speech=useSpeech(draft);
  const [status,setStatus]=useState("");
  const [health,setHealth]=useState("");
  useEffect(()=>{
    const stop=new AbortController();
    fetch("/api/ai/status",{signal:stop.signal}).then(result=>result.json()).then(state=>
      setHealth("채팅 "+(state.ai ? "연결됨" : "사용 불가")+" · 음성 인식 "+(state.stt ? "준비됨" : "사용 불가")))
      .catch(()=>{if(!stop.signal.aborted)setHealth("연결 상태를 확인하지 못했습니다.");});
    return ()=>stop.abort();
  },[]);
  return <section className="panel settings"><h2>AI 및 음성</h2><p role="status">{health}</p>
    <form onSubmit={async event=>{event.preventDefault();setStatus(await save(draft) ? "설정을 저장했습니다." : "설정을 저장하지 못했습니다.");}}>
      <label>응답 방식<select value={draft.style} onChange={event=>setDraft({...draft,style:event.target.value==="concise"?"concise":"standard"})}><option value="standard">일반</option><option value="concise">간단히</option></select></label>
      <label><input type="checkbox" checked={draft.stt} onChange={event=>setDraft({...draft,stt:event.target.checked})}/>음성 인식 사용</label>
      <label>인식 언어<select value={draft.language} onChange={event=>setDraft({...draft,language:event.target.value==="auto"?"auto":"ko"})}><option value="ko">한국어</option><option value="auto">자동 감지</option></select></label>
      <label>최대 녹음 시간 (초)<input type="number" min={10} max={60} required value={draft.seconds} onChange={event=>setDraft({...draft,seconds:Number(event.target.value)})}/></label>
      <label><input type="checkbox" checked={draft.tts} onChange={event=>setDraft({...draft,tts:event.target.checked})}/>음성 응답 사용</label>
      <label><input type="checkbox" checked={draft.autoplay} onChange={event=>setDraft({...draft,autoplay:event.target.checked})}/>답변 완료 후 자동 재생</label>
      <label>로컬 음성<select value={draft.voice} onChange={event=>setDraft({...draft,voice:event.target.value})}>
        <option value="">기본 한국어 음성</option>{draft.voice && !speech.voices.some(item=>item.voiceURI===draft.voice) && <option value={draft.voice}>저장된 음성 (이 기기에서 사용 불가)</option>}
        {speech.voices.filter(item=>/^ko\b/i.test(item.lang)).map(item=><option key={item.voiceURI} value={item.voiceURI}>{item.name}</option>)}
      </select></label>
      {(["rate","volume","pitch"] as const).map((key,index)=><label key={key}>{["속도","음량","높낮이"][index]}
        <input type="range" min={key==="volume"?0:0.5} max={key==="volume"?1:2} step={0.1} value={draft[key]} onChange={event=>setDraft({...draft,[key]:Number(event.target.value)})}/>{draft[key]}</label>)}
      <div className="row-actions"><Button type="button" variant="outline" onClick={()=>speech.playing?speech.stop():speech.speak("preview","안녕하세요. 온하루 음성 테스트입니다.")}>{speech.playing?"테스트 중지":"미리 듣기"}</Button><Button>저장</Button></div>
      <p role="status">{speech.error || status}</p>
    </form>
  </section>;
}

export function VoiceRecorder({preferences,append,disabled}:{preferences:VoicePreferences;append:(text:string)=>void;disabled:boolean}) {
  const [state,setState]=useState<"idle"|"opening"|"recording"|"processing">("idle");
  const [seconds,setSeconds]=useState(0);
  const [error,setError]=useState("");
  const recorder=useRef<MediaRecorder|null>(null);
  const recording=useRef<MediaStream|null>(null);
  const active=useRef<AbortController|null>(null);
  const [last,setLast]=useState<Blob|null>(null);
  const timer=useRef<ReturnType<typeof setInterval>|undefined>(undefined);
  function release() {
    clearInterval(timer.current);
    recording.current?.getTracks().forEach(track=>track.stop());
    recording.current=null;
  }
  function cancel() {
    active.current?.abort();active.current=null;setLast(null);
    if (recorder.current?.state==="recording") recorder.current.stop();
    release();setState("idle");
  }
  useEffect(()=>()=>{active.current?.abort();active.current=null;release();},[]);
  async function transcribe(audio:Blob,request:AbortController) {
    setState("processing");
    try {
      const response=await fetch("/api/ai/stt?lang="+preferences.language,{method:"POST",body:audio,
        headers:{"Content-Type":audio.type},signal:AbortSignal.any([request.signal,AbortSignal.timeout(65000)])});
      const data=await response.json();
      if (request.signal.aborted) return;
      if (!response.ok) {setError(data.error ?? "음성 인식에 실패했습니다.");return;}
      setLast(null);
      if (typeof data.text==="string" && data.text.trim()) append(data.text.trim());
      else setError("인식된 음성이 없습니다. 다시 녹음해 주세요.");
    } catch {if(!request.signal.aborted)setError("음성 인식에 실패했습니다. 다시 시도해 주세요.");}
    finally {if(!request.signal.aborted){active.current=null;setState("idle");}}
  }
  async function start() {
    if (active.current) return;
    setError("");setLast(null);
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      setError("이 브라우저에서는 마이크를 사용할 수 없습니다. HTTPS 또는 localhost에서 다시 확인해 주세요.");return;
    }
    const request=new AbortController();active.current=request;setState("opening");
    try {
      const stream=await navigator.mediaDevices.getUserMedia({audio:true});
      if(request.signal.aborted){stream.getTracks().forEach(track=>track.stop());return;}
      recording.current=stream;
      const mimeType=["audio/webm;codecs=opus","audio/mp4","audio/ogg;codecs=opus"].find(type=>MediaRecorder.isTypeSupported(type));
      const media=new MediaRecorder(stream,{...(mimeType ? {mimeType} : {}),audioBitsPerSecond:64000});
      recorder.current=media;
      const chunks:Blob[]=[];
      let size=0;
      media.ondataavailable=event=>{
        if(request.signal.aborted)return;
        size+=event.data.size;
        if(size>audioLimit){cancel();setError("녹음 크기는 4MB까지 지원합니다.");return;}
        if(event.data.size)chunks.push(event.data);
      };
      media.onerror=()=>{cancel();setError("녹음에 실패했습니다. 다시 시도해 주세요.");};
      media.onstop=()=>{
        if(request.signal.aborted)return;
        release();
        const audio=new Blob(chunks,{type:media.mimeType || chunks[0]?.type});
        if(!audio.size || !isAudioType(audio.type)){setError("녹음이 비었거나 지원되지 않는 형식입니다.");active.current=null;setState("idle");return;}
        setLast(audio);void transcribe(audio,request);
      };
      const began=performance.now();
      media.start(250);setSeconds(0);setState("recording");
      timer.current=setInterval(()=>{
        const elapsed=Math.floor((performance.now()-began)/1000);
        setSeconds(elapsed);
        if(elapsed>=preferences.seconds && media.state==="recording") media.stop();
      },200);
    } catch(error) {
      if(request.signal.aborted)return;
      cancel();setError(error instanceof DOMException && error.name==="NotAllowedError"?"마이크 권한이 거부되었습니다.":"마이크를 시작하지 못했습니다.");
    }
  }
  return <div className="voice-controls">
    {state==="idle" ? <Button type="button" variant="outline" disabled={disabled} onClick={()=>void start()}>음성 녹음</Button> : <>
      {state==="recording" && <Button type="button" variant="outline" onClick={()=>{if(recorder.current?.state==="recording")recorder.current.stop();}}>녹음 중지</Button>}
      <Button type="button" variant="ghost" onClick={cancel}>음성 취소</Button>
      <span role="status">{state==="recording"?`녹음 중 ${seconds}초`:state==="opening"?"마이크 연결 중…":"음성을 인식하고 있어요…"}</span>
    </>}
    {error && <span role="alert">{error}</span>}
    {state==="idle" && error && last && <Button type="button" variant="outline" disabled={disabled} onClick={()=>{
      if(!last || active.current)return;
      setError("");const request=new AbortController();active.current=request;void transcribe(last,request);
    }}>같은 녹음 다시 인식</Button>}
  </div>;
}
