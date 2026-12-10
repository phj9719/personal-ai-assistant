import {test} from "node:test";
import assert from "node:assert/strict";
import {defaultVoice,speechText,voicePreferences} from "../src/lib/ai/preferences.ts";
import {jsonLines} from "../src/lib/ai/stream.ts";
import {audioLimit,matchesAudioHeader,readAudio} from "../src/lib/ai/stt.ts";
import {chatAction} from "../src/features/workspace/chat.ts";
import {domainAllowed} from "../src/features/access/policy.ts";

test("voice preferences default to manual playback and are scoped to assistant access",()=>{
  assert.equal(voicePreferences.parse(defaultVoice).autoplay,false);
  assert.equal(voicePreferences.safeParse({...defaultVoice,seconds:61}).success,false);
  assert.equal(domainAllowed("voice",new Set(["finance"])),false);
  assert.equal(domainAllowed("voice",new Set(["assistant"])),true);
});
test("removes Markdown, code and URLs from spoken Korean text",()=>{
  assert.equal(speechText("# 안내\n**온하루** [문서](https://example.invalid)\n```js\ncode\n```\nhttps://example.invalid 끝!"),"안내 온하루 문서 끝!");
});
test("reads fragmented UTF-8 NDJSON streams and final frames without a newline",async()=>{
  const encoded=new TextEncoder().encode('{"delta":"한글"}\n{"done":true}');
  const stream=new ReadableStream<Uint8Array>({start(out){for (const byte of encoded) out.enqueue(Uint8Array.of(byte));out.close();}});
  const output=[];
  for await (const frame of jsonLines(stream)) output.push(frame);
  assert.deepEqual(output,[{delta:"한글"},{done:true}]);
});
test("rejects falsely labeled audio and bounds uploads even without Content-Length",async()=>{
  assert.equal(matchesAudioHeader("audio/webm;codecs=opus",Uint8Array.of(0x1a,0x45,0xdf,0xa3)),true);
  assert.equal(matchesAudioHeader("audio/ogg",new TextEncoder().encode("document")),false);
  const body=new ReadableStream<Uint8Array>({start(out){out.enqueue(new Uint8Array(audioLimit));out.enqueue(Uint8Array.of(1));out.close();}});
  const input=new Request("http://localhost/stt",{method:"POST",body,duplex:"half"} as RequestInit);
  assert.equal(await readAudio(input),null);
});
test("reply replacement rejects owner injection and missing message id",()=>{
  const input={kind:"chat",action:"replace-reply",sessionId:crypto.randomUUID(),messageId:crypto.randomUUID(),content:"새 답변"};
  assert.equal(chatAction.safeParse(input).success,true);
  assert.equal(chatAction.safeParse({...input,userId:crypto.randomUUID()}).success,false);
  assert.equal(chatAction.safeParse({...input,messageId:undefined}).success,false);
});
