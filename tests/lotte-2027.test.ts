import assert from "node:assert/strict";
import test from "node:test";
import {baseballSchema} from "../src/services/baseball-validation.ts";
import {calendarEvents,initialBaseball,seoulNow} from "../src/features/baseball/model.ts";
import {lotte2027,lotteBreak,lotteCountdown,lotteOpener,lotteScheduleIssue,lotteSeasonStats,mergeLotteSchedule,pendingLotte2027} from "../src/features/baseball/lotte-2027.ts";

test("첨부 일정의 월별·홈 원정 합계와 미편성 및 휴식기 일치",()=>{
  assert.equal(lotteScheduleIssue(),"");
  assert.deepEqual(lotteSeasonStats(lotte2027).months.map(([,count])=>count),[10,26,26,26,22,25]);
  assert.deepEqual([lotteSeasonStats(lotte2027).home,lotteSeasonStats(lotte2027).away],[69,66]);
  assert.equal(pendingLotte2027.length,9);
  assert.ok(pendingLotte2027.every(game=>!game.date));
  assert.ok(lotte2027.every(game=>game.ballpark && game.location && !game.time &&
    (game.date<lotteBreak.start || game.date>=lotteBreak.end)));
  assert.ok(baseballSchema.safeParse({...initialBaseball,games:lotte2027}).success);
});

test("기존 경기와 직관·예매 연결을 보존하며 다시 등록해도 중복되지 않는다",()=>{
  const attended={...lotteOpener,id:"existing-opener",scheduleKey:undefined,visit:"yes" as const,note:"가상 직관"};
  const merged=mergeLotteSchedule([attended]);
  assert.equal(merged.added,134);
  assert.equal(merged.games[0].id,attended.id);
  assert.equal(merged.games[0].visit,"yes");
  assert.equal(merged.games[0].note,"가상 직관");
  const moved={...merged.games[0],date:"2027-03-19"};
  assert.equal(mergeLotteSchedule([moved,...merged.games.slice(1)]).added,0);
  const data={...initialBaseball,games:merged.games};
  assert.match(calendarEvents(data).find(event=>event.gameId===attended.id)!.title,/원정.*문학/);
});

test("서울 자정과 변경된 개막일 및 다음 경기 D-Day",()=>{
  const data={...initialBaseball,games:lotte2027};
  const before=seoulNow(new Date("2027-03-19T14:59:00Z")).slice(0,10);
  const after=seoulNow(new Date("2027-03-19T15:00:00Z")).slice(0,10);
  assert.equal(lotteCountdown(data,before)?.label,"D-1");
  assert.equal(lotteCountdown(data,after)?.label,"D-DAY");
  assert.equal(lotteCountdown(data,"2027-03-21")?.game.date,"2027-03-21");
  assert.equal(lotteCountdown({...data,games:[{...lotteOpener,date:"2027-03-19"},...lotte2027.slice(1)]},"2027-03-19")?.label,"D-DAY");
});
