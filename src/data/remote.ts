/** 目录读取只重试暂时性错误。用户离开页面后立即撤销请求和退避等待。 */
import { routes, type Models } from './contract.ts'
import { matches } from './validate.ts'

type Operation = keyof typeof routes
type Output<K extends Operation> = Models[(typeof routes)[K]['schema']]
type Options = {
 id?:string
 query?:Record<string,string|number|boolean>
 key?:string
 body?:Models['Issue']|Models['Batch']|Models['Feedback']
 signal?:AbortSignal
}
export class GatewayError extends Error {
 status:number
 retryAfter:number|null
 retryable:boolean
 constructor(status:number, error:Models['Error']){
  super(error.code)
  this.status=status
  this.retryAfter=error.retryAfter
  this.retryable=error.retryable
 }
}
export function canUse(rights:Models['Rights'],region:string,action:'display'|'save'|'stream'|'background',now:number){
 return matches('Rights',rights)&&rights.display&&rights[action]&&rights.region.includes(region)&&
   Number.isFinite(now)&&Date.parse(rights.expiresAt)>now&&(action!=='background'||rights.stream)
}
type Page<T>={items:T[];revision:string;nextCursor:string|null}
export function combine<T extends {id:string}>(pages:Page<T>[]){
 const items=new Map<string,T>(),cursors=new Set<string>()
 for(const page of pages){
   if(page.revision!==pages[0].revision)throw Error('REVISION_CHANGED')
   if(page.nextCursor!==null){
     if(cursors.has(page.nextCursor))throw Error('REPEATED_CURSOR')
     cursors.add(page.nextCursor)
   }
   for(const item of page.items)items.set(item.id,item)
 }
 return [...items.values()]
}
/** 在退避期间响应切栏取消，定时结束和主动取消均释放监听。 */
function waitForRetry(delay: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(Error('CANCELLED'))
      return
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', cancel)
      resolve()
    }, delay)
    function cancel() {
      clearTimeout(timer)
      reject(Error('CANCELLED'))
    }
    signal?.addEventListener('abort', cancel, { once: true })
  })
}

/**
 * 创建与单一 HTTPS 源绑定的契约客户端。
 * @param origin 受信任的网关源，不接受路径或凭据。
 * @param transport 可注入离线样本传输层。
 * @returns 校验成功状态码、响应结构和资源标识的请求函数。
 * @throws 非法源、取消、协议不符及重试耗尽时抛出。
 */
export function client(origin:string,transport:typeof fetch=fetch){
 const base=new URL(origin)
 if(base.protocol!=='https:'||base.username||base.password||base.pathname!=='/'||base.search||base.hash)throw Error('INVALID_ORIGIN')
 return async function request<K extends Operation>(op:K,opts:Options={}):Promise<Output<K>>{
  const route=routes[op],read=route.method==='GET'
  if(route.path.includes('{id}')&&!matches('Id',opts.id))throw Error('INVALID_ID')
  const url=new URL(route.path.replace('{id}',opts.id??''),base)
  for(const [k,v] of Object.entries(opts.query??{}))url.searchParams.set(k,String(v))
  const headers:Record<string,string>={Accept:'application/json'}
  if(!read){
   headers['Content-Type']='application/json'
   const schema=op==='availability'?'Batch':op==='feedback'?'Feedback':'Issue'
   if(!matches(schema,opts.body))throw Error('INVALID_BODY')
   if(op!=='availability'){
    if(!opts.key||!matches('Issue',{region:'CN',operationId:opts.key})||
      (schema==='Issue'&&(!matches('Issue',opts.body)||opts.body.operationId!==opts.key)))throw Error('INVALID_KEY')
    headers['Idempotency-Key']=opts.key
   }
  }
  for(let attempt=0;;attempt++){
   if(opts.signal?.aborted)throw Error('CANCELLED')
   const controller=new AbortController()
   const stop=()=>controller.abort()
   opts.signal?.addEventListener('abort',stop)
   const timeout=setTimeout(stop,8000)
   try{
    const res=await transport(url.href,{method:route.method,redirect:'error',headers,signal:controller.signal,body:read?undefined:JSON.stringify(opts.body)})
    if(res.redirected||res.url&&new URL(res.url).origin!==base.origin)throw Error('INVALID_RESPONSE')
    const data:unknown=await res.json()
    if(opts.signal?.aborted)throw Error('CANCELLED')
    if(!res.ok){
     if(!matches('Error',data))throw Error('INVALID_RESPONSE')
     throw new GatewayError(res.status,data)
    }
    if(res.status!==route.status||!matches(route.schema,data))throw Error('INVALID_RESPONSE')
    if(opts.id&&'id' in data&&data.id!==opts.id)throw Error('INVALID_RESPONSE')
    return data as Output<K>
   } catch(error){
    if(opts.signal?.aborted)throw Error('CANCELLED')
    const retry=error instanceof GatewayError?error.status>=500&&error.retryable&&error.retryAfter===null:controller.signal.aborted||error instanceof TypeError
    if(!read||attempt>=2||!retry)throw error
   }finally{clearTimeout(timeout);opts.signal?.removeEventListener('abort',stop)}
   await waitForRetry(500*2**attempt+Math.random()*150, opts.signal)
  }
 }
}
