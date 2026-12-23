import {test} from 'node:test';
import assert from 'node:assert/strict';
import handler,{marketResponse,marketStatus} from '../worker.ts';
function setup(){const map=new Map();return {map,cache:{async match(key){return map.get(key.url)?.clone();},async put(key,value){map.set(key.url,value.clone());}}};}
const now=()=>new Date('2026-12-22T13:00:00Z');
function provider(granularity='1d'){
 const timestamp=[],close=[];for(let t=Date.UTC(2024,0,2,14,30);close.length<260;t+=86400000){const d=new Date(t).getUTCDay();if(d>0&&d<6){timestamp.push(t/1000);close.push(100+close.length/10);}}
 return {chart:{result:[{meta:{dataGranularity:granularity,regularMarketTime:timestamp.at(-1)+6.5*3600},timestamp,indicators:{quote:[{close}]}}]}};
}
const request=()=>new Request('https://example.pages.dev/api/market');
test('public API works without ChatGPT identity, D1, secrets or personal bindings',async()=>{const {cache}=setup();const res=await marketResponse(request(),{cache,now,fetcher:async url=>{const u=new URL(url);assert.equal(u.searchParams.get('interval'),'1d');assert.equal(u.searchParams.has('range'),false);return Response.json(provider());}});assert.equal(res.status,200);const s=await res.json();assert.equal(s.interval,'1d');assert.equal(s.bars.length,260);assert.equal(s.firstDate,'2024-01-02');assert.equal(res.headers.get('Cache-Control'),'no-store');});
test('fresh cached history avoids upstream requests',async()=>{const {cache}=setup();let calls=0;const deps={cache,now,fetcher:async()=>{calls++;return Response.json(provider());}};await marketResponse(request(),deps);await marketResponse(request(),deps);assert.equal(calls,2);});
test('uses second host if the first rejects the request',async()=>{const {cache}=setup();const urls=[];const res=await marketResponse(request(),{cache,now,fetcher:async url=>{urls.push(String(url));return urls.length===1?new Response('',{status:429}):Response.json(provider());}});assert.equal(res.status,200);assert.match(urls[0],/query1/);assert.match(urls[1],/query2/);});
test('monthly response is rejected and never cached',async()=>{const {cache,map}=setup();const res=await marketResponse(request(),{cache,now,fetcher:async()=>Response.json(provider('1mo'))});assert.equal(res.status,503);assert.equal(map.size,0);assert.match((await res.json()).error,/일봉 대신 1mo/);});
test('failed refresh returns last valid daily series with visible error',async()=>{const {cache}=setup();await marketResponse(request(),{cache,now,fetcher:async()=>Response.json(provider())});const res=await marketResponse(request(),{cache,now:()=>new Date('2026-12-22T14:00:00Z'),fetcher:async()=>new Response('',{status:503})});const s=await res.json();assert.equal(res.status,200);assert.equal(s.bars.length,260);assert.match(s.error,/갱신 실패/);});
test('market-close boundary invalidates a recently fetched unfinished-session cache',async()=>{const {cache}=setup();let calls=0;const fetcher=async()=>{calls++;return Response.json(provider());};await marketResponse(request(),{cache,now:()=>new Date('2026-12-22T21:10:00Z'),fetcher});await marketResponse(request(),{cache,now:()=>new Date('2026-12-22T21:16:00Z'),fetcher});assert.equal(calls,4);});
test('static requests reach Pages assets; unknown API/MCP routes return 404',async()=>{const env={ASSETS:{fetch:async()=>new Response('asset')}};assert.equal(await (await handler.fetch(new Request('https://example.pages.dev/'),env)).text(),'asset');assert.equal((await handler.fetch(new Request('https://example.pages.dev/api/other'),env)).status,404);assert.equal((await handler.fetch(new Request('https://example.pages.dev/mcp'),env)).status,404);});
function chartFromBars(bars,quoteDate){return {chart:{result:[{meta:{dataGranularity:'1d',...(quoteDate?{regularMarketTime:Date.parse(quoteDate+'T21:00:00Z')/1000}:{})},timestamp:bars.map(b=>Date.parse(b.date+'T14:30:00Z')/1000),indicators:{quote:[{close:bars.map(b=>b.close)}]}}]}};}
function realDatesFixture(){const bars=[];for(let t=Date.UTC(2026,0,2);t<=Date.UTC(2026,11,21);t+=86400000){const d=new Date(t);if(d.getUTCDay()>0&&d.getUTCDay()<6)bars.push({date:d.toISOString().slice(0,10),close:100+bars.length/10});}return bars;}
test('recent query restores missing Dec 22 when full history ends at Dec 21',async()=>{
 const {cache}=setup(),history=realDatesFixture(),recent=[...history.slice(-20),{date:'2026-12-22',close:180.5}];let calls=0;
 const res=await marketResponse(request(),{cache,now:()=>new Date('2026-12-23T12:00:00Z'),fetcher:async url=>{calls++;const full=new URL(url).searchParams.get('period1')==='0';return Response.json(chartFromBars(full?history:recent,'2026-12-22'));}});
 const s=await res.json();assert.equal(res.status,200);assert.equal(calls,2);assert.equal(s.lastDate,'2026-12-22');assert.equal(s.historyLastDate,'2026-12-21');assert.equal(s.recentLastDate,'2026-12-22');assert.equal(s.bars.at(-1).close,180.5);assert.equal(s.bars.length,history.length+1);
});
test('missing latest regular-market date is not reported as a successful refresh',async()=>{
 const {cache,map}=setup(),history=realDatesFixture();const res=await marketResponse(request(),{cache,now:()=>new Date('2026-12-23T12:00:00Z'),fetcher:async()=>Response.json(chartFromBars(history,'2026-12-22'))});const s=await res.json();assert.equal(res.status,503);assert.match(s.error,/最新|최신 거래일은 2026-12-22/);assert.equal(map.size,0);
});
test('recent-query validation failure never silently stores the old full history as fresh',async()=>{
 const {cache,map}=setup();const res=await marketResponse(request(),{cache,now,fetcher:async url=>new URL(url).searchParams.get('period1')==='0'?Response.json(provider()):new Response('',{status:503})});assert.equal(res.status,503);assert.equal(map.size,0);
});
test('compact status excludes the raw history while retaining update diagnostics',async()=>{
 const {cache}=setup();const response=await marketResponse(request(),{cache,now,fetcher:async()=>Response.json(provider())});const status=await marketStatus(response);const s=await status.json();assert.equal(s.barCount,260);assert.equal(s.bars,undefined);assert.ok(s.historyLastDate);assert.ok(s.recentLastDate);assert.equal(status.status,200);
});
test('legacy daily cache is never treated as freshly verified, but remains a labelled error fallback',async()=>{
 const {cache,map}=setup();const response=await marketResponse(request(),{cache,now,fetcher:async()=>Response.json(provider())});const old=await response.json();old.dataVersion=2;map.clear();map.set('https://example.pages.dev/__qqq_daily_v2',Response.json(old));let calls=0;const result=await marketResponse(request(),{cache,now,fetcher:async()=>{calls++;return new Response('',{status:503});}});const s=await result.json();assert.equal(calls,2);assert.equal(result.status,200);assert.equal(s.dataVersion,2);assert.match(s.error,/갱신 실패/);assert.equal(s.updatedAt,old.updatedAt);
});
test('confirmed regular-close quote repairs the real missing-last-day response shape and records provenance',async()=>{
 const {cache}=setup(),history=realDatesFixture();const response=chartFromBars(history,'2026-12-22');Object.assign(response.chart.result[0].meta,{symbol:'QQQ',currency:'USD',exchangeTimezoneName:'America/New_York',regularMarketPrice:180.5});
 const res=await marketResponse(request(),{cache,now:()=>new Date('2026-12-23T12:00:00Z'),fetcher:async()=>Response.json(response)});const s=await res.json();assert.equal(res.status,200);assert.equal(s.lastDate,'2026-12-22');assert.equal(s.recentLastDate,'2026-12-21');assert.equal(s.bars.at(-1).close,180.5);assert.equal(s.completedQuote.date,'2026-12-22');assert.equal(s.error,undefined);
 const status=await marketStatus(Response.json(s));assert.equal((await status.json()).completedQuote.close,180.5);
});
test('unsafe intraday quote remains an error and includes compact diagnostics',async()=>{
 const {cache,map}=setup(),history=realDatesFixture();const response=chartFromBars(history,'2026-12-22');Object.assign(response.chart.result[0].meta,{symbol:'QQQ',currency:'USD',exchangeTimezoneName:'America/New_York',regularMarketPrice:180.5,regularMarketTime:Date.parse('2026-12-22T20:30:00Z')/1000});
 const res=await marketResponse(request(),{cache,now:()=>new Date('2026-12-23T12:00:00Z'),fetcher:async()=>Response.json(response)});const s=await res.json();assert.equal(res.status,503);assert.equal(map.size,0);assert.equal(s.refreshDiagnostics.length,2);assert.equal(s.refreshDiagnostics[0].historyQuote.regularMarketPrice,180.5);assert.equal(s.refreshDiagnostics[0].historyQuote.completedQuote,null);assert.equal(s.refreshDiagnostics[0].providerMarketDate,'2026-12-22');
});
test('Dec 22 survives the next intraday refresh when quote metadata switches to Dec 23',async()=>{
 const {cache}=setup(),history=realDatesFixture();const response=(time)=>{const r=chartFromBars(history,'2026-12-22');Object.assign(r.chart.result[0].meta,{symbol:'QQQ',currency:'USD',exchangeTimezoneName:'America/New_York',regularMarketPrice:180.5,regularMarketTime:Date.parse(time)/1000});return r;};
 const before=await (await marketResponse(request(),{cache,now:()=>new Date('2026-12-23T12:00:00Z'),fetcher:async()=>Response.json(response('2026-12-22T21:00:00Z'))})).json();assert.equal(before.lastDate,'2026-12-22');
 const after=await (await marketResponse(request(),{cache,now:()=>new Date('2026-12-23T15:30:00Z'),fetcher:async()=>Response.json(response('2026-12-23T15:29:00Z'))})).json();assert.equal(after.lastDate,'2026-12-22');assert.equal(after.bars.at(-1).close,180.5);assert.equal(after.completedQuote.date,'2026-12-22');assert.ok(after.retainedDates.includes('2026-12-22'));
});
test('durable history remains available when a new edge has no cached history',async()=>{
 const history=realDatesFixture(),stored={dataVersion:5,interval:'1d',source:'provider',updatedAt:'2026-12-23T12:00:00Z',firstDate:history[0].date,lastDate:'2026-12-22',bars:[...history,{date:'2026-12-22',close:180.5}]};
 let saved=stored;const store={async read(){return saved;},async write(s){if(s.lastDate>=saved.lastDate)saved=s;return saved;}};
 const {cache}=setup();const r=await marketResponse(request(),{cache,store,now:()=>new Date('2026-12-23T15:30:00Z'),fetcher:async()=>Response.json(chartFromBars(history))});const s=await r.json();assert.equal(s.lastDate,'2026-12-22');assert.equal(s.storageMode,'d1');assert.equal(saved.lastDate,'2026-12-22');
});
test('a database binding error is visible instead of claiming durable persistence',async()=>{const {cache}=setup(),store={async read(){throw Error('no such table');},async write(){throw Error('no such table');}};const s=await (await marketResponse(request(),{cache,store,now,fetcher:async()=>Response.json(provider())})).json();assert.match(s.storageWarning,/영구 저장/);assert.equal(s.storageMode,'d1-error');});

test('reported v5 state: cold cache, Dec 21 daily arrays and Dec 23 intraday metadata recover Dec 22 from an independent daily table',async()=>{
 const {secondaryHtml}=await import('./secondary-fixture.mjs');
 const {cache}=setup(),history=realDatesFixture(),tail=history.slice(-3);
 const yahoo=chartFromBars(history);yahoo.chart.result[0].meta.regularMarketTime=Date.parse('2026-12-23T16:07:00Z')/1000;
 const names={'2026-12-17':'Dec 17, 2026','2026-12-18':'Dec 18, 2026','2026-12-21':'Dec 21, 2026'};
 const html=secondaryHtml([['Dec 23, 2026','999'],['Dec 22, 2026','180.50'],...tail.slice().reverse().map(b=>[names[b.date],String(b.close)])]);
 const urls=[];const response=await marketResponse(request(),{cache,now:()=>new Date('2026-12-23T16:08:21.297Z'),fetcher:async url=>{urls.push(String(url));return String(url).includes('stockanalysis.com')?new Response(html):Response.json(yahoo);}});
 const s=await response.json();assert.equal(response.status,200);assert.equal(s.lastDate,'2026-12-22');assert.equal(s.historyLastDate,'2026-12-21');assert.equal(s.providerQuoteDate,'2026-12-23');assert.equal(s.providerMarketDate,'2026-12-22');assert.equal(s.freshness,'confirmed');assert.equal(s.bars.at(-1).close,180.5);assert.equal(s.completedQuote,null);assert.match(s.dailySources['2026-12-22'].name,/Stock Analysis/);assert.equal(s.error,undefined);assert.equal(urls.length,3);assert.equal(s.bars.some(b=>b.date==='2026-12-23'),false);
 const status=await (await marketStatus(Response.json(s))).json();assert.equal(status.freshness,'confirmed');assert.equal(status.refreshDiagnostics[0].secondaryDaily.lastDate,'2026-12-22');assert.ok(status.dailySources['2026-12-22']);
});
test('live quote metadata cannot hide stale daily bars when independent recovery fails; both Yahoo hosts are attempted',async()=>{
 const {cache,map}=setup(),history=realDatesFixture(),yahoo=chartFromBars(history);yahoo.chart.result[0].meta.regularMarketTime=Date.parse('2026-12-23T16:07:00Z')/1000;
 const urls=[];const response=await marketResponse(request(),{cache,now:()=>new Date('2026-12-23T16:08:21.297Z'),fetcher:async url=>{urls.push(String(url));return String(url).includes('stockanalysis.com')?new Response('unavailable',{status:503}):Response.json(yahoo);}});
 const s=await response.json();assert.equal(response.status,503);assert.equal(s.lastDate,'2026-12-21');assert.equal(s.providerMarketDate,null);assert.equal(s.providerQuoteDate,'2026-12-23');assert.equal(s.freshness,'unverified');assert.match(s.error,/最新|최신 확정 거래일을 확인하지 못/);assert.equal(s.refreshDiagnostics.length,2);assert.ok(urls.some(u=>u.includes('query2')));assert.equal(urls.filter(u=>u.includes('stockanalysis')).length,1);assert.equal(map.size,0);
});
test('manual refresh bypasses the fresh GET cache',async()=>{const {cache}=setup();let calls=0;const deps={cache,now,fetcher:async()=>{calls++;return Response.json(provider());}};await marketResponse(request(),deps);await marketResponse(new Request(request(),{method:'POST'}),deps);assert.equal(calls,4);});
test('missing quote metadata still attempts independent daily recovery',async()=>{
 const {secondaryHtml}=await import('./secondary-fixture.mjs');const {cache}=setup(),history=realDatesFixture(),tail=history.slice(-3),names={'2026-12-17':'Dec 17, 2026','2026-12-18':'Dec 18, 2026','2026-12-21':'Dec 21, 2026'};
 const html=secondaryHtml([['Dec 22, 2026','180.50'],...tail.slice().reverse().map(b=>[names[b.date],String(b.close)])]);let secondaryCalls=0;
 const response=await marketResponse(request(),{cache,now:()=>new Date('2026-12-23T16:08:21.297Z'),fetcher:async url=>{if(String(url).includes('stockanalysis.com')){secondaryCalls++;return new Response(html);}return Response.json(chartFromBars(history));}});const s=await response.json();assert.equal(response.status,200);assert.equal(secondaryCalls,1);assert.equal(s.lastDate,'2026-12-22');assert.equal(s.error,undefined);
});
