import {defaultVoice,type VoicePreferences} from "../../lib/ai/preferences.ts";
import {initialLife,type Life} from "../life/model.ts";
import {initialSubscriptions,type Subscriptions} from "../subscriptions/model.ts";
import {initialBaseball,type Baseball} from "../baseball/model.ts";
import type { Records } from "../modules";
import type { FinanceState } from "../finance/model";
import type { Settlements } from "../settlements/model";
import type { UtilityState } from "../utilities/model";

export type Message = {id?:string;role:"user"|"assistant";content:string};
export type ChatSession = {id:string;title:string;messages:Message[]};
export type WorkspaceData = {
  voice:VoicePreferences; records:Records; utilities:UtilityState; finance:FinanceState; settlements:Settlements; baseball:Baseball;
  life:Life; subscriptions:Subscriptions; chat:ChatSession[]; memories:string[]; theme:"light"|"dark"; calendar:{showHolidays:boolean};
};
export type Domain = keyof WorkspaceData;
export type Revisioned = { revision:number; value:unknown };
export type Documents = Partial<Record<Domain,Revisioned>>;
export const browserKeys = {
  voice:"onharu-voice-v1",
  life:"onharu-life-v1",subscriptions:"onharu-subscriptions-v1",records:"onharu-records-v1",utilities:"onharu-utilities-v1",finance:"onharu-fixed-finance-v1",
  baseball:"onharu-baseball-v1",settlements:"onharu-settlements-v1",chat:"onharu-chat-v1",memories:"onharu-memories-v1",theme:"onharu-theme-v1",calendar:"onharu-calendar-v1",
} as const;
export const domains = Object.keys(browserKeys) as Domain[];

export const emptyData:WorkspaceData = {
  voice:defaultVoice,
  records:{schedule:[],tasks:[],finance:[],inventory:[],utilities:[],knowledge:[],learning:[],analytics:[]},
  utilities:{residence:{start:null,end:null},bills:[]},
  finance:{accounts:[],rules:[],monthly:[],transfers:[]},
  life:initialLife,subscriptions:initialSubscriptions,baseball:initialBaseball,settlements:[],chat:[],memories:[],theme:"light",calendar:{showHolidays:true},
};
