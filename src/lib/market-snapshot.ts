import type {Bar} from './engine.ts';
import {validateDailyBars,type ConfirmedClose} from './market-data.ts';
export type MarketSnapshot={
 bars:Bar[];source:string;updatedAt:string;lastDate:string;firstDate?:string;
 dataVersion?:number;interval?:'1d';historyLastDate?:string;recentLastDate?:string;
 providerMarketDate?:string|null;providerQuoteDate?:string|null;freshness?:'confirmed'|'unverified';completedQuote?:ConfirmedClose|null;
 completedQuotes?:Record<string,ConfirmedClose>;dailySources?:Record<string,{name:string;url:string;verifiedAt:string}>;retainedDates?:string[];latestBarVerifiedAt?:string;
 storageMode?:'d1'|'d1-error'|'edge-cache';storageWarning?:string;refreshDiagnostics?:unknown[];error?:string;
};
export function readMarketSnapshot(value:unknown):MarketSnapshot|null{
 try{
  const s=value as MarketSnapshot;
  if(!s||!Array.isArray(s.bars)||s.interval!=='1d'||typeof s.dataVersion!=='number'||s.dataVersion<2||typeof s.source!=='string'||!Number.isFinite(Date.parse(s.updatedAt)))return null;
  validateDailyBars(s.bars);
  if(s.lastDate!==s.bars.at(-1)!.date)return null;
  return s;
 }catch{return null;}
}
export function mergeMarketSnapshots<T extends MarketSnapshot>(previous:MarketSnapshot|null,incoming:T):T & MarketSnapshot{
 validateDailyBars(incoming.bars);
 if(previous)validateDailyBars(previous.bars);
 const map=new Map((previous?.bars||[]).map(b=>[b.date,b]));
 const incomingDates=new Set(incoming.bars.map(b=>b.date));
 for(const b of incoming.bars)map.set(b.date,b);
 const bars=[...map.values()].sort((a,b)=>a.date.localeCompare(b.date));validateDailyBars(bars);
 const completedQuotes:Record<string,ConfirmedClose>={...(previous?.completedQuotes||{})};
 if(previous?.completedQuote)completedQuotes[previous.completedQuote.date]=previous.completedQuote;
 // Canonical upstream daily closes supersede earlier quote supplements.
 for(const date of incomingDates)delete completedQuotes[date];
 Object.assign(completedQuotes,incoming.completedQuotes||{});
 if(incoming.completedQuote)completedQuotes[incoming.completedQuote.date]=incoming.completedQuote;
 const dailySources={...(previous?.dailySources||{})};
 for(const date of incomingDates)delete dailySources[date];
 Object.assign(dailySources,incoming.dailySources||{});
 const retainedDates=(previous?.bars||[]).filter(b=>!incomingDates.has(b.date)).map(b=>b.date);
 const lastDate=bars.at(-1)!.date;
 return {...incoming,bars,firstDate:bars[0].date,lastDate,completedQuotes,dailySources,completedQuote:completedQuotes[lastDate]||null,retainedDates:[...new Set([...(incoming.retainedDates||[]),...retainedDates])].sort(),latestBarVerifiedAt:lastDate>incoming.lastDate?(previous?.latestBarVerifiedAt||previous?.updatedAt):incoming.latestBarVerifiedAt||incoming.updatedAt};
}
export const BROWSER_HISTORY_KEY='qqq-verified-daily-history-v1';
export function restoreBrowserHistory(text:string|null):MarketSnapshot|null{
 if(!text)return null;try{const envelope=JSON.parse(text);return envelope.version===1?readMarketSnapshot(envelope.snapshot):null;}catch{return null;}
}
export function serializeBrowserHistory(snapshot:MarketSnapshot):string{
 if(!readMarketSnapshot(snapshot))throw Error('검증된 일봉만 보관할 수 있습니다.');
 return JSON.stringify({version:1,snapshot:{...snapshot,error:undefined,refreshDiagnostics:undefined,storageWarning:undefined}});
}
