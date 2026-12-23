/**
 * 内测多状态演练引擎（S1 · 加载/离线/空/失败/限流/撤稿/音频中断/反馈超时）
 *
 * 仅在内部开发与预览构建中用于离线验证各类异常恢复路径；
 * mockSubmission 模拟幂等提交：超时重试返回同一本机演示回执编号，且不外发或持久化任何正文。
 */
export const cases = ['normal','loading','offline','empty','error','limited','withdrawn','audio','timeout'] as const
export type Scenario=typeof cases[number]
let active:Scenario='normal'
const listeners=new Set<()=>void>()
let timer:ReturnType<typeof setTimeout>|undefined
export const scenario=()=>active
export function subscribeScenario(fn:()=>void){
  listeners.add(fn)
  return ()=>{listeners.delete(fn)}
}
export function selectScenario(value:Scenario){
  clearTimeout(timer)
  active=value
  for(const fn of listeners)fn()
  if(value==='loading'||value==='limited')timer=setTimeout(()=>selectScenario('normal'),value==='loading'?4500:10000)
}
export function noFeed(value:Scenario){
  return value==='loading'||value==='empty'||value==='error'||value==='limited'
}
let receipts=0
export function mockSubmission(){
  let ticket:string|undefined
  let timeout=false
  return ()=>{
    if(active==='offline'||active==='error'||active==='limited')return null
    ticket??='DEMO-'+String(++receipts).padStart(4,'0')
    if(active==='timeout'&&!timeout){timeout=true;return null}
    return ticket
  }
}
