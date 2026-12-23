import {test} from 'node:test';
import assert from 'node:assert/strict';
import {simulate,indicators,signal} from '../src/lib/engine.ts';
import {nextDayForecast} from '../src/lib/forecast.ts';
const date=i=>new Date(Date.UTC(2024,0,1+i)).toISOString().slice(0,10);
function history(kind='wave',length=45){return Array.from({length},(_,i)=>({date:date(i),close:kind==='up'?90+i*.23:kind==='down'?110-i*.23:100+Math.sin(i*.57)*4+i*.03}));}
const settings={short:3,n:12,k:1.5,m:5,start:date(13),end:date(44),capital:10000,fee:.1,initial:'invested'};
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7*Math.max(1,Math.abs(a),Math.abs(b)),`${a} != ${b}`);
test('every 1-cent price in search range agrees with a full next-day backtest',()=>{
 for(const kind of ['wave','up','down'])for(const initial of ['cash','invested']){
  const bars=history(kind),p={...settings,initial},state=simulate(bars,p),f=nextDayForecast(bars,p,state,5);
  for(let cent=Math.round(f.ranges[0].from*100);cent<=Math.round(f.ranges.at(-1).to*100);cent++){
   const price=cent/100,scenario=f.at(price),futureDate=date(45),actual=simulate([...bars,{date:futureDate,close:price}],{...p,end:futureDate}),trade=actual.trades.find(t=>t.date===futureDate);
   assert.equal(scenario.executed,!!trade,`${kind}/${initial}/${price}`);
   assert.equal(scenario.code,actual.latest.code,`${kind}/${initial}/${price}`);
   if(trade){assert.equal(scenario.code,trade.code);near(scenario.quantity,trade.quantity);}
   near(scenario.cashAfter,actual.cash);near(scenario.sharesAfter,actual.shares);
   const region=f.ranges.find(r=>price>=r.from&&price<=r.to);assert.ok(region);assert.equal(region.scenario.executed,scenario.executed);assert.equal(region.scenario.code,scenario.code);
  }
 }
});
test('SMA and band include hypothetical next close instead of frozen latest values',()=>{const bars=history(),p=settings,state=simulate(bars,p),f=nextDayForecast(bars,p,state);for(const price of [92.01,100,109.99]){const expected=indicators([...bars,{date:date(45),close:price}],p).at(-1);const actual=f.at(price).point;near(actual.ma,expected.ma);near(actual.shortMA,expected.shortMA);near(actual.upper,expected.upper);near(actual.lower,expected.lower);}});
test('cooldown of one remaining day is allowed next session; two remains blocked',()=>{const bars=history('up'),p={...settings,short:12,k:.2},state=simulate(bars,p);state.shares=50;state.cash=1000;state.latest.remainingC=1;assert.equal(nextDayForecast(bars,p,state,10).at(115).executed,true);state.latest.remainingC=2;const blocked=nextDayForecast(bars,p,state,10).at(115);assert.equal(blocked.code,'c');assert.equal(blocked.executed,false);assert.match(blocked.reason,/1거래일/);});
test('no-cash and no-shares conditions do not report executable trades',()=>{const bars=history('up'),p={...settings,short:12,k:.2},state=simulate(bars,p);state.shares=0;state.cash=0;state.latest.remainingC=0;const r=nextDayForecast(bars,p,state,10).at(115);assert.equal(r.code,'c');assert.equal(r.executed,false);assert.equal(r.reason,'가상 보유 주식 부족');});
test('MA-cross priority is preserved when a band condition also holds',()=>{const bars=history(),p={...settings,k:.1},state=simulate(bars,p),f=nextDayForecast(bars,p,state,10);for(const price of [70,130]){const full=indicators([...bars,{date:date(45),close:price}],p);assert.equal(f.at(price).code,signal(full,full.length-1));}});
test('reject invalid search range, mismatched portfolio date and insufficient history',()=>{const bars=history(),state=simulate(bars,settings);assert.throws(()=>nextDayForecast(bars,settings,state,11),/10%/);assert.throws(()=>nextDayForecast(bars,settings,state,0),/10%/);assert.throws(()=>nextDayForecast(bars.slice(0,2),settings,state),/부족/);assert.throws(()=>nextDayForecast(bars.slice(0,-1),settings,state),/일치/);});
test('163-day default, one-day short and reversed MA windows match backtests at every range boundary',()=>{
 const bars=history('wave',400),end=bars.at(-1).date;
 for(const patch of [{short:3,n:163,k:2.5},{short:1,n:12,k:1.5},{short:18,n:8,k:1.8},{short:3,n:5,k:3}]){
  const p={...settings,...patch,start:date(180),end},state=simulate(bars,p),f=nextDayForecast(bars,p,state,10);
  for(const range of f.ranges)for(const price of [range.from,range.to,Math.round((range.from+range.to)*50)/100]){
   const nextDate=date(400),actual=simulate([...bars,{date:nextDate,close:price}],{...p,end:nextDate}),trade=actual.trades.find(t=>t.date===nextDate),scenario=f.at(price);
   assert.equal(scenario.code,actual.latest.code,JSON.stringify({patch,price}));assert.equal(scenario.executed,!!trade);near(scenario.cashAfter,actual.cash);near(scenario.sharesAfter,actual.shares);
  }
 }
});
