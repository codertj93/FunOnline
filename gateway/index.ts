import {routes} from '../src/data/contract.ts'
import {matches} from '../src/data/validate.ts'
// Trusted, region-scoped catalog adapter. Never imported into the mobile bundle.
type Rights={display:boolean;save:boolean;stream:boolean;background:boolean;expiresAt:string;region:string[]}
type Media={url:string;width:number;height:number;alt:string}
type Item={id:string;title:string;sourceName:string;credit:string;updatedAt:string;removed:boolean;rights:Rights}
type Photo=Item & {thumb:Media;preview:Media;categoryIds:string[]}
type Article=Item & {summary:string|null;canonicalUrl:string;publishedAt:string;channelIds:string[]}
type Playlist=Item & {revision:string;cover:Media;trackCount:number}
type Track=Item & {artist:string;artwork:Media;durationMs:number;playable:boolean}
type Kind='photos'|'articles'|'playlists'|'tracks'
type Label={id:string;title:string}
type Source={
 region:string;revision:string;minBuild:number;hosts:string[]
 features:{wallpapers:boolean;articles:boolean;music:boolean;save:boolean;background:boolean;feedback:boolean}
 categories:Label[];channels:Label[];genres:Label[]
 photos:Photo[];articles:Article[];playlists:Playlist[];tracks:Track[]
 trackIds:Record<string,string[]>;featured:string[];genresByList:Record<string,string[]>
}
type Lease={url:string;expiresAt:string;mime?:string;maxBytes?:number}
type Services={
 source:Source
 now?:()=>number
 issue?:(kind:'tracks'|'photos',id:string,key:string)=>Promise<Lease>
 feedback?:(data:Record<string,unknown>,key:string)=>Promise<string>
}
type Row=Photo|Article|Playlist|Track
type Result=Record<string,unknown>
class Failure extends Error {status:number
 constructor(status:number,message:string){super(message);this.status=status}}
function demand(valid:unknown,status=400,code='INVALID_INPUT'):asserts valid{
 if(!valid)throw new Failure(status,code)
}
const isId=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,96}$/.test(v)
const uid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(v)
function fields(v:unknown,allowed:string[]):asserts v is Result{
 demand(v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).every(k=>allowed.includes(k)))
}
async function hash(value:unknown){
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value)))
 return Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('')
}
async function payload(req:Request){
 demand(req.headers.get('content-type')?.split(';')[0]==='application/json')
 const reader=req.body?.getReader()
 demand(reader)
 const decoder=new TextDecoder('utf8',{fatal:true})
 let raw='',size=0
 try{
  while(true){
   const {done,value}=await reader.read()
   if(done)break
   size+=value.length
   if(size>8192){await reader.cancel();throw new Error()}
   raw+=decoder.decode(value,{stream:true})
  }
  const data:unknown=JSON.parse(raw+decoder.decode())
  return data
 }catch{throw new Failure(400,'INVALID_INPUT')}
}
export function createGateway({source:s,now=Date.now,feedback,issue}:Services){
 const cursors=new Map<string,{digest:string;revision:string;offset:number;expires:number}>()
 const writes=new Map<string,{digest:string;task:Promise<Result>;expires:number}>()
 const denied:Rights={display:false,save:false,stream:false,background:false,region:[],expiresAt:'1970-01-01T00:00:00Z'}
 function safe(url:string){
  try{const u=new URL(url);return u.protocol==='https:'&&!u.username&&!u.password&&s.hosts.includes(u.host)}
  catch{return false}
 }
 function state(kind:Kind,row?:Row){
  if(!row)return 'unknown'
  if(row.removed===true)return 'removed'
  const r=row.rights
  const enabled=kind==='photos'?s.features.wallpapers:kind==='articles'?s.features.articles:s.features.music
  if(!enabled||row.removed!==false||r?.display!==true||!Array.isArray(r.region)||!r.region.includes(s.region)||
   ![r.save,r.stream,r.background].every(v=>typeof v==='boolean')||!(Date.parse(r.expiresAt)>now()))return 'restricted'
  const urls='thumb' in row?[row.thumb.url,row.preview.url]:'canonicalUrl' in row?[row.canonicalUrl]:'cover' in row?[row.cover.url]:[row.artwork.url]
  return urls.every(safe)?'available':'restricted'
 }
 function lookup<K extends Kind>(kind:K,id:string){
  demand(isId(id))
  const row=s[kind].find(x=>x.id===id) as Source[K][number]|undefined
  demand(row,404,'NOT_FOUND')
  demand(!row.removed,410,'REMOVED')
  demand(state(kind,row)==='available',403,'RIGHTS_DENIED')
  return row
 }
 async function once(scope:string,data:unknown,work:()=>Promise<Result>){
  const digest=await hash(data)
  const hit=writes.get(scope)
  if(hit&&hit.expires>now()){demand(hit.digest===digest,409,'KEY_CONFLICT');return hit.task}
  demand(writes.size<10000,429,'RATE_LIMITED')
  const task=work()
  writes.set(scope,{digest,task,expires:now()+86400000})
  try{return await task}catch(err){writes.delete(scope);throw err}
 }
 async function handle(req:Request):Promise<Result>{
  const url=new URL(req.url),q=url.searchParams,path=url.pathname
  const {region,features,revision}=s
  demand(url.protocol==='https:'&&/^[A-Z]{2}$/.test(region),403,'RIGHTS_DENIED')
  for(const map of [writes,cursors])for(const [key,record] of map)if(record.expires<=now())map.delete(key)
  function params(names:string[]){
   for(const name of q.keys())demand(names.includes(name)&&q.getAll(name).length===1)
  }
  if(req.method==='GET'&&path==='/v1/config'){
   params(['platform','locale','build'])
   demand(['ios','android'].includes(q.get('platform')??'')&&q.get('locale')==='zh-CN'&&/^[1-9]\d*$/.test(q.get('build')??''))
   return {region,revision,features:{...features,feedback:features.feedback&&!!feedback,save:features.save&&!!issue},minBuild:s.minBuild,
    categories:s.categories,channels:s.channels,genres:s.genres,serverTime:new Date(now()).toISOString(),expiresAt:new Date(now()+180000).toISOString()}
  }
  if(req.method==='GET'){
   demand(q.get('region')===region,403,'RIGHTS_DENIED')
   async function page(rows:Row[],kind:Kind,rev=revision){
    const limit=Number(q.get('limit')??20)
    demand(Number.isInteger(limit)&&limit>=1&&limit<=50)
    const digest=await hash([path,...Array.from(q).filter(([key])=>key!=='cursor').sort()])
    let offset=0
    if(q.has('cursor')){
     const cursor=cursors.get(q.get('cursor')??'')
     demand(cursor&&cursor.revision===rev,409,'REVISION_CHANGED')
     demand(cursor.digest===digest,400,'INVALID_CURSOR')
     offset=cursor.offset
    }
    const available=rows.filter(row=>state(kind,row)==='available')
    const items=available.slice(offset,offset+limit)
    const nextCursor=available.length>offset+limit?crypto.randomUUID():null
    if(nextCursor){
      demand(cursors.size<10000,429,'RATE_LIMITED')
      cursors.set(nextCursor,{digest,revision:rev,offset:offset+limit,expires:now()+600000})
    }
    return {items,nextCursor,revision:rev}
   }
   const common=['region','cursor','limit']
   if(path==='/v1/wallpapers'){
    params([...common,'categoryId','q','sort'])
    const category=q.get('categoryId'),term=q.get('q')?.trim().toLowerCase(),sort=q.get('sort')??'featured'
    demand((category===null||isId(category))&&(term===undefined||(term&&Array.from(term).length<=40))&&['featured','latest'].includes(sort))
    const items=s.photos.filter(x=>(!category||x.categoryIds.includes(category))&&(!term||x.title.toLowerCase().includes(term)))
    if(sort==='latest')items.sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)||b.id.localeCompare(a.id))
    return page(items,'photos')
   }
   if(path==='/v1/articles'){
    params([...common,'channel'])
    const channel=q.get('channel')
    demand(channel===null||isId(channel))
    return page(s.articles.filter(x=>!channel||x.channelIds.includes(channel)).sort((a,b)=>b.publishedAt.localeCompare(a.publishedAt)||b.id.localeCompare(a.id)),'articles')
   }
   if(path==='/v1/playlists'){
    params([...common,'genre','featured'])
    const genre=q.get('genre'),flag=q.get('featured')
    demand((genre===null||isId(genre))&&(flag===null||['true','false'].includes(flag)))
    return page(s.playlists.filter(x=>(!genre||s.genresByList[x.id]?.includes(genre))&&(flag===null||String(s.featured.includes(x.id))===flag)),'playlists')
   }
   const list=path.match(/^\/v1\/playlists\/([^/]+)\/tracks$/)
   if(list){
    params([...common,'revision'])
    const p=lookup('playlists',list[1])
    demand(q.get('revision')===p.revision,409,'REVISION_CHANGED')
    const tracks=new Map(s.tracks.map(t=>[t.id,t]))
    return page((s.trackIds[p.id]??[]).flatMap(id=>tracks.get(id)??[]),'tracks',p.revision)
   }
   const detail=path.match(/^\/v1\/(wallpapers|articles)\/([^/]+)$/)
   if(detail){params(['region']);return lookup(detail[1]==='articles'?'articles':'photos',detail[2])}
   throw new Failure(404,'NOT_FOUND')
  }
  demand(req.method==='POST',404,'NOT_FOUND')
  params([])
  const data=await payload(req)
  if(path==='/v1/availability'){
   fields(data,['region','items'])
   demand(data.region===region,403,'RIGHTS_DENIED')
   demand(Array.isArray(data.items)&&data.items.length>0&&data.items.length<=50)
   const seen=new Set<string>()
   return {items:data.items.map((item:unknown)=>{
    fields(item,['kind','id'])
    const kind=item.kind as Kind,id=item.id
    demand(['photos','articles','tracks','playlists'].includes(kind)&&isId(id)&&!seen.has(kind+':'+id))
    seen.add(kind+':'+id)
    const row=s[kind].find(x=>x.id===id),status=state(kind,row)
    return {kind,id,status,rights:row&&status==='available'?row.rights:denied}
   })}
  }
  const key=req.headers.get('Idempotency-Key')
  demand(uid(key))
  if(path==='/v1/feedback'){
    demand(features.feedback&&feedback,403,'RIGHTS_DENIED')
    fields(data,['body','email','versionInfo'])
    demand(typeof data.body==='string')
    const body=data.body.trim(), email=data.email, version=data.versionInfo
    const n=Array.from(body).length
    demand(n>=10&&n<=500&&(email===undefined||(typeof email==='string'&&email.length<=254&&/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))))
    if(version!==undefined){
      fields(version,['consent','version','build','platform'])
      demand(version.consent===true&&typeof version.version==='string'&&version.version.length>0&&typeof version.build==='number'&&Number.isInteger(version.build)&&version.build>0&&(version.platform==='ios'||version.platform==='android'))
    }
    const form={body,email,versionInfo:version?{consent:true,version:version.version,platform:version.platform,build:version.build}:undefined}
    return once(path+key,form,async()=>{const ticketId=await feedback(form,key);demand(isId(ticketId),503,'TEMPORARY_FAILURE');return {ticketId}})
  }
  const match=path.match(/^\/v1\/(wallpapers|tracks)\/([^/]+)\/(download|playback)$/)
  demand(match&&((match[1]==='tracks')===(match[3]==='playback')),404,'NOT_FOUND')
  fields(data,['region','operationId'])
  demand(data.operationId===key)
  demand(data.region===region&&issue,403,'RIGHTS_DENIED')
  const kind=match[1]==='tracks'?'tracks':'photos'
  const authorize=()=>{
   const row=lookup(kind,match[2])
   demand('playable' in row?row.playable&&row.rights.stream:features.save&&row.rights.save,403,'RIGHTS_DENIED')
   return row
  }
  const before=authorize()
  const result=await once(path+key,{region,operationId:key},async()=>{
   const lease=await issue(kind,before.id,key)
   demand(safe(lease.url)&&Date.parse(lease.expiresAt)<=Math.min(now()+300000,Date.parse(before.rights.expiresAt)),503,'TEMPORARY_FAILURE')
   const base={id:before.id,rights:before.rights,url:lease.url,expiresAt:lease.expiresAt}
   if('playable' in before)return {...base,durationMs:before.durationMs,allowBackground:features.background&&before.rights.background}
   demand(lease.mime&&['image/jpeg','image/png','image/webp'].includes(lease.mime)&&lease.maxBytes&&Number.isInteger(lease.maxBytes)&&lease.maxBytes>0&&lease.maxBytes<=26214400,503,'TEMPORARY_FAILURE')
   return {...base,mime:lease.mime,maxBytes:lease.maxBytes}
  })
  const current=authorize()
  demand(typeof result.expiresAt==='string'&&Date.parse(result.expiresAt)>now(),403,'LINK_EXPIRED')
  demand(Date.parse(result.expiresAt)<=Date.parse(current.rights.expiresAt)&&(!result.allowBackground||features.background&&current.rights.background),403,'RIGHTS_DENIED')
  return {...result,rights:current.rights}
 }
 return async (req:Request)=>{
  const headers=new Headers({'Cache-Control':'no-store'})
  try{
    const result=await handle(req)
    const path=new URL(req.url).pathname
    const route=Object.values(routes).find(r=>r.method===req.method&&new RegExp('^'+r.path.replace('{id}','[^/]+')+'$').test(path))
    demand(route&&matches(route.schema,result),503,'TEMPORARY_FAILURE')
    return Response.json(result,{status:route.status,headers})
  }catch(e){
    const {status,message}=e instanceof Failure?e:new Failure(503,'TEMPORARY_FAILURE')
    const retryAfter=status===429?30:null
    if(retryAfter)headers.set('Retry-After',String(retryAfter))
    return Response.json({code:message,requestId:crypto.randomUUID(),retryable:status>=500||status===429,retryAfter},{status,headers})
  }
 }
}
