import {cancelled,defaultTeam,gameKey,homeSide,newGame,opponent,teamName,type Baseball,type Game} from "./model.ts";

const venues:Record<string,[string,string]> = {
  SSG:["문학","인천"],삼성:["대구","대구"],KT:["수원","수원"],KIA:["광주","광주"],LG:["잠실","서울"],
  두산:["잠실","서울"],키움:["고척","서울"],NC:["창원","창원"],한화:["대전","대전"],
};

type Series=[month:number,first:number,last:number,team:string,side:"홈"|"원정"];
// 첨부 이미지에 표시된 경기만 날짜순으로 옮겼다.
const series:Series[]=[
  [3,20,21,"SSG","원정"],[3,23,25,"삼성","원정"],[3,26,28,"KT","홈"],[3,30,31,"한화","홈"],
  [4,1,1,"한화","홈"],[4,2,4,"KIA","원정"],[4,6,8,"LG","원정"],[4,9,11,"두산","홈"],[4,13,15,"키움","홈"],
  [4,16,18,"NC","원정"],[4,20,22,"SSG","홈"],[4,23,25,"LG","홈"],[4,27,29,"키움","원정"],[4,30,30,"KT","원정"],
  [5,1,2,"KT","원정"],[5,4,6,"삼성","홈"],[5,7,9,"NC","홈"],[5,11,13,"한화","원정"],[5,14,16,"두산","원정"],
  [5,18,20,"KIA","홈"],[5,21,23,"NC","홈"],[5,25,27,"한화","원정"],[5,28,30,"SSG","홈"],
  [6,1,3,"두산","홈"],[6,4,6,"LG","원정"],[6,8,10,"KT","원정"],[6,11,13,"키움","원정"],[6,15,17,"한화","홈"],
  [6,18,20,"삼성","홈"],[6,22,24,"KIA","원정"],[6,25,27,"키움","홈"],[6,29,30,"LG","홈"],
  [7,1,1,"LG","홈"],[7,8,11,"SSG","원정"],[7,13,15,"두산","원정"],[7,16,18,"KT","홈"],[7,20,22,"KIA","홈"],
  [7,23,25,"삼성","원정"],[7,27,29,"NC","원정"],[7,30,31,"KT","홈"],
  [8,1,1,"KT","홈"],[8,3,5,"한화","원정"],[8,6,8,"두산","홈"],[8,10,12,"키움","원정"],[8,13,15,"LG","원정"],
  [8,17,19,"SSG","홈"],[8,20,22,"NC","원정"],[8,24,26,"KIA","홈"],[8,27,29,"삼성","홈"],
];
const pad=(value:number)=>String(value).padStart(2,"0");
const seasonGame=(id:string,date:string,team:string,side:"홈"|"원정"):Game=>{
  const home=side==="홈";
  const [ballpark,location]=home ? ["사직","부산"] : venues[team];
  return {...newGame(id,date),season:"2027",scheduleKey:id,ballpark,location,
    home:home ? defaultTeam : teamName(team),away:home ? teamName(team) : defaultTeam};
};
export const lotte2027=series.flatMap(([month,first,last,team,side])=>
  Array.from({length:last-first+1},(_,offset)=>{
    const date="2027-"+pad(month)+"-"+pad(first+offset);
    return seasonGame("lotte-2027-"+date,date,team,side);
  }));
export const lotteBreak={start:"2027-07-02",end:"2027-07-08"};
export const pendingLotte2027=[
  ["LG","홈"],["키움","홈"],["한화","홈"],["NC","홈"],["두산","원정"],["SSG","원정"],["KT","원정"],["삼성","원정"],["KIA","원정"],
].map(([team,side],i)=>seasonGame("lotte-2027-pending-"+(i+1),"",team,side as "홈"|"원정"));
export const lotteOpener=lotte2027[0];

export function lotteSeasonStats(games:Game[]) {
  const rows=games.filter(game=>game.season==="2027" && game.type==="regular" && homeSide(game,defaultTeam)!=="중립");
  const count=(key:(game:Game)=>string,items=rows)=>{
    const counts=new Map<string,number>();
    for (const game of items) {const label=key(game);counts.set(label,(counts.get(label) ?? 0)+1);}
    return [...counts].sort(([a],[b])=>a.localeCompare(b,"ko"));
  };
  const away=rows.filter(game=>homeSide(game,defaultTeam)==="원정");
  return {total:rows.length,home:rows.length-away.length,away:away.length,
    months:count(game=>game.date.slice(0,7)),opponents:count(game=>opponent(game,defaultTeam)),
    regions:count(game=>game.location || game.ballpark || "미정",away)};
}

export function lotteScheduleIssue() {
  const stats=lotteSeasonStats(lotte2027);
  const correct=stats.total===135 && stats.home===69 && stats.away===66 &&
    stats.months.map(([,count])=>count).join(",")==="10,26,26,26,22,25" &&
    new Set(lotte2027.map(gameKey)).size===lotte2027.length;
  return correct ? "" : `원본 합계와 추출 일정이 다릅니다. 추출 ${stats.total}경기 · 홈 ${stats.home} · 원정 ${stats.away}.`;
}

export function mergeLotteSchedule(games:Game[]) {
  const keys=new Set(games.flatMap(game=>game.scheduleKey ? [game.scheduleKey] : []));
  const existing=new Map(games.map(game=>[gameKey(game),game]));
  const replacements=new Map<string,Game>();
  const additions:Game[]=[];
  for (const row of lotte2027) {
    if (keys.has(row.scheduleKey!)) continue;
    const same=existing.get(gameKey(row));
    if (same) {
      if (!same.scheduleKey) replacements.set(same.id,{...same,scheduleKey:row.scheduleKey});
    } else additions.push(row);
  }
  return {games:[...games.map(game=>replacements.get(game.id) ?? game),...additions],added:additions.length};
}

export function lotteCountdown(data:Baseball,today:string) {
  const saved=data.games.find(game=>game.scheduleKey===lotteOpener.scheduleKey || gameKey(game)===gameKey(lotteOpener));
  const opener=saved ?? lotteOpener;
  const opening=today<=opener.date && !cancelled(opener);
  const next=opening ? opener : data.games.filter(game=>game.season==="2027" && game.type==="regular" &&
    homeSide(game,defaultTeam)!=="중립" && !cancelled(game) && game.date>=today &&
    (game.date>opener.date || game.id!==opener.id)).sort((a,b)=>(a.date+a.time+a.slot).localeCompare(b.date+b.time+b.slot))[0];
  if (!next) return null;
  const days=(Date.parse(next.date+"T00:00:00Z")-Date.parse(today+"T00:00:00Z"))/86400000;
  return {game:next,opening,label:days===0 ? "D-DAY" : "D-"+days,stored:!opening || !!saved};
}
