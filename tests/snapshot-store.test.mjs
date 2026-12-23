import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {d1SnapshotStore} from '../src/lib/snapshot-store.ts';
function database(){const sql=new DatabaseSync(':memory:');sql.exec(readFileSync(new URL('../migrations/0001_market_snapshots.sql',import.meta.url),'utf8'));return {sql,db:{prepare(query){return {bind(...args){return {async first(){return sql.prepare(query).get(...args)||null;},async run(){return sql.prepare(query).run(...args);}};}};}}};}
const a={dataVersion:5,interval:'1d',source:'provider',updatedAt:'2026-12-23T12:00:00Z',lastDate:'2026-12-22',bars:[{date:'2026-12-21',close:178},{date:'2026-12-22',close:180.5}]};
test('atomic database update rejects an older final date even if the response arrives later',async()=>{const {db}=database(),store=d1SnapshotStore(db);await store.write(a);const stale={...a,updatedAt:'2026-12-24T12:00:00Z',lastDate:'2026-12-21',bars:[{date:'2026-12-18',close:170},{date:'2026-12-21',close:178}]};assert.equal((await store.write(stale)).lastDate,'2026-12-22');assert.equal((await store.read()).lastDate,'2026-12-22');});
test('database rejects old same-date requests and preserves complete history',async()=>{const {db}=database(),store=d1SnapshotStore(db);await store.write({...a,bars:[{date:'2026-12-18',close:170},...a.bars]});assert.equal((await store.write({...a,updatedAt:'2026-12-24T12:00:00Z'})).bars.length,3);assert.equal((await store.write({...a,updatedAt:'2026-12-22T12:00:00Z'})).updatedAt,a.updatedAt);});
test('later daily data remains readable from a new store instance after cache loss',async()=>{const {db}=database(),one=d1SnapshotStore(db);await one.write(a);const next={...a,updatedAt:'2026-12-24T12:00:00Z',lastDate:'2026-12-23',bars:[...a.bars,{date:'2026-12-23',close:181}]};await one.write(next);const other=d1SnapshotStore(db);assert.equal((await other.read()).lastDate,'2026-12-23');});
