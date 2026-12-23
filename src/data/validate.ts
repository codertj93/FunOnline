/** 基于 OpenAPI 契约 Schema 的轻量运行时响应校验器（拦截非法字段、越界值与不安全协议） */
import {schemas,type Models} from './contract.ts'

type Schema = {
  $ref?:string
  type?:string|readonly string[]
  enum?:readonly unknown[]
  required?:readonly string[]
  properties?:Readonly<Record<string,Schema>>
  items?:Schema
  minimum?:number
  maximum?:number
  minLength?:number
  maxLength?:number
  maxItems?:number
  minItems?:number
  pattern?:string
  format?:string
  uniqueItems?:boolean
}
export function matches<K extends keyof Models>(name:K, data:unknown): data is Models[K] {
  return valid(schemas[name],data)
}
function valid(s:Schema,v:unknown):boolean {
  if(s.$ref)return valid(schemas[s.$ref.slice(s.$ref.lastIndexOf('/')+1) as keyof Models],v)
  if(s.enum&&!s.enum.includes(v))return false
  const type=v===null?'null':Array.isArray(v)?'array':Number.isSafeInteger(v)?'integer':typeof v
  if(!(Array.isArray(s.type)?s.type.includes(type):s.type===type))return false
  if(typeof v==='number')return v>=(s.minimum??-Infinity)&&v<=(s.maximum??Infinity)
  if(typeof v==='string'){
    const length=Array.from(v).length
    if(length<(s.minLength??0)||length>(s.maxLength??Infinity)||s.pattern&&!new RegExp(s.pattern).test(v))return false
    if(s.format==='date-time')return /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/.test(v)&&Number.isFinite(Date.parse(v))
    if(s.format==='uri'){
      try { const u=new URL(v);return u.protocol==='https:'&&!u.username&&!u.password }
      catch{return false}
    }
    if(s.format==='uuid')return /^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i.test(v)
    if(s.format==='email')return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)
    return true
  }
  if(Array.isArray(v)){
    const item=s.items
    if(!item||v.length<(s.minItems??0)||v.length>(s.maxItems??Infinity))return false
    if(s.uniqueItems&&new Set(v.map(x=>JSON.stringify(x))).size!==v.length)return false
    return v.every(x=>valid(item,x))
  }
  if(v!==null&&typeof v==='object'){
    const props=s.properties
    if(!props||s.required?.some(k=>!Object.prototype.hasOwnProperty.call(v,k)))return false
    return Object.entries(v).every(([k,x])=>Object.prototype.hasOwnProperty.call(props,k)&&valid(props[k],x))
  }
  return true
}
