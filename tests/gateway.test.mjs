import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {createGateway} from '../gateway/index.ts'
const sample = JSON.parse(readFileSync('docs/M0/01-examples.json')).cases
function setup(){
  let now=Date.parse('2026-12-22T00:00:00Z'), tickets=0
  const image=sample[1].body.thumb
  const base={id:'x',title:'Synthetic',updatedAt:new Date(now).toISOString(),credit:'Test',sourceName:'Test',removed:false,rights:{...sample[1].body.rights,stream:true}}
  const source={revision:'r1',region:'CN',minBuild:1,hosts:['cdn.invalid','news.invalid'],categories:[],channels:[],genres:[],
    features:{wallpapers:true,articles:true,music:true,save:true,background:false,feedback:true},
    photos:[sample[1].body,{...sample[1].body,id:'w_2',rights:{...sample[1].body.rights,save:true}}],
    articles:[sample[0].body],playlists:[{...base,id:'p',cover:image,trackCount:1,revision:'p1'}],
    tracks:[{...base,id:'t',artist:'test',artwork:image,durationMs:93000,playable:true}],
    trackIds:{p:['t']},featured:['p'],genresByList:{p:['g']}}
  const handler=createGateway({source,now:()=>now,
   issue:async()=>({url:'https://cdn.invalid/one',expiresAt:new Date(now+60000).toISOString(),mime:'image/jpeg',maxBytes:2000}),
   feedback:async()=>{tickets++;return 'case_1'}})
  const get=async path=>handler(new Request('https://gateway.invalid/v1/'+path))
  const post=(path,body,key=randomUUID())=>handler(new Request('https://gateway.invalid/v1/'+path,{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':key},body:JSON.stringify(body)}))
  return {source,get,post,tickets:()=>tickets,advance:ms=>now+=ms}
}
test('W1 W2 · config, opaque cursors, query isolation and expiry',async()=>{
 const {get,advance}=setup()
 assert.equal((await get('config?platform=ios&build=1&locale=zh-CN')).status,200)
 const path='wallpapers?region=CN&limit=1'
 const first=await (await get(path)).json()
 assert.equal(first.items.length,1)
 const more=path+'&cursor='+first.nextCursor
 assert.equal((await (await get(more)).json()).nextCursor,null)
 assert.equal((await get(more+'&q=other')).status,400)
 assert.equal((await get('wallpapers?region=US')).status,403)
 advance(601000)
 assert.equal((await get(more)).status,409)
})
test('N1 P1 · summary, explicit withdrawal and availability',async()=>{
 const {get,post,source}=setup()
 assert.equal((await (await get('articles?region=CN')).json()).items[0].summary,null)
 const id=source.articles[0].id
 source.articles[0]={...source.articles[0],removed:true}
 assert.equal((await get('articles/'+id+'?region=CN')).status,410)
 const r=await post('availability',{region:'CN',items:[{kind:'articles',id},{kind:'photos',id:'absent'}]})
 assert.deepEqual((await r.json()).items.map(x=>x.status),['removed','unknown'])
})
test('W3 M1 M2 · denied download, one lease, revision drift and expired playback',async()=>{
 const {get,post,advance}=setup()
 const issue=(path,key=randomUUID())=>post(path,{region:'CN',operationId:key},key)
 assert.equal((await get('wallpapers/w_1?region=CN')).status,200)
 assert.equal((await issue('wallpapers/w_1/download')).status,403)
 assert.equal((await issue('wallpapers/w_2/download')).status,200)
 assert.equal((await get('playlists?region=CN')).status,200)
 assert.equal((await get('playlists/p/tracks?region=CN&revision=old')).status,409)
 assert.equal((await (await get('playlists/p/tracks?region=CN&revision=p1')).json()).items[0].id,'t')
 const key=randomUUID(),path='tracks/t/playback'
 const lease=await (await issue(path,key)).json()
 assert.equal(lease.allowBackground,false)
 advance(61000)
 assert.equal((await (await issue(path,key)).json()).code,'LINK_EXPIRED')
})
test('P2 · same key joins concurrent submissions, changed body conflicts',async()=>{
 const {post,tickets}=setup(),key=randomUUID()
 const send=body=>post('feedback',{body},key)
 const responses=await Promise.all([send('test message'),send('test message')])
 assert.deepEqual(responses.map(x=>x.status),[201,201])
 assert.equal((await send('different message')).status,409)
 assert.equal(tickets(),1)
 assert.equal((await post('feedback',{body:'short'})).status,400)
})
test('T10 · server rejects non-public fields and plain HTTP input',async()=>{
 const {get,source}=setup()
 source.photos=structuredClone(source.photos)
 source.photos[0].privateField='internal'
 const r=await get('wallpapers/w_1?region=CN')
 assert.equal(r.status,503)
 assert.ok(!(await r.text()).includes('internal'))
 source.photos[0].preview.url='http://cdn.invalid/no'
 assert.equal((await get('wallpapers/w_1?region=CN')).status,403)
})
test('T01–10 · mobile transport rejects HTTP, sample IDs, malformed responses, stale rights and duplicate cursors',async()=>{
 const {client,canUse,combine}=await import('../src/data/remote.ts')
 const {get}=setup()
 assert.throws(()=>client('http://gateway.invalid'))
 const api=client('https://gateway.invalid',async url=>get(String(url).split('/v1/')[1]))
 const page=await api('wallpapers',{query:{region:'CN',limit:1}})
 assert.equal(page.items.length,1)
 assert.equal(canUse(page.items[0].rights,'CN','save',Date.parse('2026-12-22T00:00:00Z')),false)
 assert.equal(canUse(page.items[0].rights,'CN','display',Date.parse('2027-01-01T00:00:00Z')),false)
 assert.throws(()=>combine([page,page]),/REPEATED_CURSOR/)
 await assert.rejects(api('getWallpaper',{id:'sample:lake',query:{region:'CN'}}),/INVALID_ID/)
 await assert.rejects(client('https://gateway.invalid',async()=>Response.json({items:[]}))('articles'),/INVALID_RESPONSE/)
})
test('T09 T10 · 429 retains retryAfter, no automatic POST replay',async()=>{
 const {client}=await import('../src/data/remote.ts')
 let calls=0
 const api=client('https://gateway.invalid',async()=>{calls++;return Response.json(sample[4].body,{status:429,headers:{'Retry-After':'30'}})})
 await assert.rejects(api('feedback',{body:{body:'test message'},key:randomUUID()}),err=>err.retryAfter===30)
 assert.equal(calls,1)
})

test('T10 · 模拟断网退避期间切栏立即取消，无迟到请求',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const {client}=await import('../src/data/remote.ts')
  const controller=new AbortController()
  let requests=0
  const api=client('https://gateway.invalid',async()=>{
    requests++
    throw new TypeError('offline')
  })
  const pending=api('articles',{signal:controller.signal})
  await new Promise(resolve=>setImmediate(resolve))
  controller.abort()
  await assert.rejects(pending,/CANCELLED/)
  t.mock.timers.tick(4000)
  assert.equal(requests,1)
})
