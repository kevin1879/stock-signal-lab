import {readMarketSnapshot,type MarketSnapshot} from './market-snapshot.ts';
export interface SnapshotStore{read():Promise<MarketSnapshot|null>;write(snapshot:MarketSnapshot):Promise<MarketSnapshot>}
export function d1SnapshotStore(db:D1Database):SnapshotStore{
 async function read(){const r=await db.prepare('SELECT payload FROM qqq_market_snapshots WHERE symbol = ?').bind('QQQ').first<{payload:string}>();if(!r)return null;const s=readMarketSnapshot(JSON.parse(r.payload));if(!s)throw Error('영구 저장소 일봉이 손상되어 확인이 필요합니다.');return s;}
 return {read,async write(snapshot){
  if(!readMarketSnapshot(snapshot))throw Error('유효하지 않은 일봉은 저장할 수 없습니다.');
  await db.prepare(`INSERT INTO qqq_market_snapshots(symbol,last_date,payload,updated_at) VALUES(?,?,?,?)
   ON CONFLICT(symbol) DO UPDATE SET last_date=excluded.last_date,payload=excluded.payload,updated_at=excluded.updated_at
   WHERE excluded.last_date>qqq_market_snapshots.last_date OR
    (excluded.last_date=qqq_market_snapshots.last_date AND excluded.updated_at>=qqq_market_snapshots.updated_at
     AND json_array_length(excluded.payload,'$.bars')>=json_array_length(qqq_market_snapshots.payload,'$.bars'))`).bind('QQQ',snapshot.lastDate,JSON.stringify(snapshot),snapshot.updatedAt).run();
  const current=await read();if(!current)throw Error('영구 저장 결과를 확인하지 못했습니다.');return current;
 }};
}
