import {z} from "zod";
export const voicePreferences=z.strictObject({
  stt:z.boolean(), language:z.enum(["ko","auto"]), seconds:z.number().int().min(10).max(60),
  tts:z.boolean(), autoplay:z.boolean(), voice:z.string().max(200),
  rate:z.number().min(0.5).max(2), volume:z.number().min(0).max(1), pitch:z.number().min(0.5).max(2),
  style:z.enum(["standard","concise"]),
});
export type VoicePreferences=z.infer<typeof voicePreferences>;
export const defaultVoice:VoicePreferences={stt:true,language:"ko",seconds:30,tts:true,autoplay:false,voice:"",rate:1,volume:1,pitch:1,style:"standard"};
export function speechText(markdown:string) {
  return markdown.replace(/```[\s\S]*?(?:```|$)/g," ").replace(/![[^\]]*\]\([^)]+\)/g," ")
    .replace(/\[([^\]]+)\]\([^)]+\)/g,"$1").replace(/https?:\/\/[^\s<>]+/g," ")
    .replace(/[^\p{L}\p{N}\p{M}\s.,?!，。？！]/gu," ").replace(/\s+/g," ").trim();
}
