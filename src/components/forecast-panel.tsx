'use client';
import {useMemo,useState} from 'react';
import {Radar,Clock3,ChevronDown} from 'lucide-react';
import {nextDayForecast,type Portfolio} from '@/lib/forecast';
import type {Bar,Settings} from '@/lib/engine';
const money=(v:number)=>'$'+v.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const percent=(v:number)=>(v>0?'+':'')+v.toFixed(3)+'%';
export default function ForecastPanel({bars,params,portfolio}:{bars:Bar[];params:Settings;portfolio:Portfolio|null}){
 const [range,setRange]=useState(5);
 const calculation=useMemo(()=>{if(!portfolio)return {data:null,error:'최신 데이터까지 시뮬레이션이 가능해야 사전 신호를 계산할 수 있습니다.'};try{return {data:nextDayForecast(bars,params,portfolio,range),error:''};}catch(e){return {data:null,error:e instanceof Error?e.message:String(e)};}},[bars,params,portfolio,range]);
 const data=calculation.data;
 return <section className="panel forecastpanel"><div className="charthead"><div><h2><Radar size={17}/> 다음 거래일 사전 신호</h2><p>얼마에 마감하면 매매할까요?</p></div><label className="rangecontrol">등락률 범위<select aria-label="다음 거래일 등락률 범위" value={range} onChange={e=>setRange(Number(e.target.value))}><option value={3}>±3%</option><option value={5}>±5%</option><option value={10}>±10%</option></select></label></div>
 {!data?<p className="forecastempty">{calculation.error}</p>:<><div className="forecastcontext"><span>기준 {data.baseDate} · {money(data.baseClose)}</span></div>
 <div className={'flatforecast '+(data.flat.executed?'hasaction':'')}><Clock3 size={15}/><span>다음 종가가 보합이면 <b>{data.flat.executed?data.flat.action:'포지션 유지'}</b>{data.flat.code&&!data.flat.executed?' · '+data.flat.reason:''}</span></div>
 {data.actionable.length?<div className="forecastcards">{data.actionable.map((r,i)=>{const buy=r.scenario.code==='a'||r.scenario.code==='d';return <article key={i} className={buy?'forecastbuy':'forecastsell'}><div><span className={'tradebadge '+(buy?'buy':'sell')}>{r.scenario.code?.toUpperCase()} · {r.scenario.action}</span></div><strong>{money(r.from)} ~ {money(r.to)}</strong><p>전일 종가 대비 {percent(r.fromPct)} ~ {percent(r.toPct)}</p></article>;})}</div>:<p className="forecastempty">±{range}% 범위에서는 다음 거래일에 실행될 매매가 없습니다.</p>}
 <details className="forecastdetails"><summary>전체 가격 구간 보기 <ChevronDown size={13}/></summary><div className="tablewrap"><table><thead><tr><th>다음 거래일 종가</th><th>등락률 범위</th><th>판단</th><th>실행 여부</th></tr></thead><tbody>{data.ranges.map((r,i)=><tr key={i}><td>{money(r.from)} ~ {money(r.to)}</td><td>{percent(r.fromPct)} ~ {percent(r.toPct)}</td><td>{r.scenario.executed?r.scenario.action:r.scenario.reason}</td><td className={r.scenario.executed?'positive':''}>{r.scenario.executed?'매매 실행':'포지션 유지'}</td></tr>)}</tbody></table></div></details>
 <p className="forecastnote">다음 종가에 따른 조건부 시나리오 · 선택한 등락률 범위 내에서 표시</p></>}
 </section>;
}
