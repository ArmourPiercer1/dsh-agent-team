import type { ToolKey, Context, Snapshot } from '@dsh-agent-team/policy'

export type Product = 'guard'|'team'
export type WebName = 'web_search'|'web_fetch'
export type WebPolicy = (binding:Binding, name:WebName)=>boolean
export type HostScope = {
  effect: (start: () => () => void) => unknown
  on(event:string, callback:(...args:unknown[])=>unknown):unknown
}
export type Agent = Readonly<{
  id:string; ctx:HostScope
  session:{id:string; header:{cwd?:string; agentPreset?:string}}
}>
export type Execution = Readonly<{agent:Agent; name:string; host?:unknown; definition?:unknown; signal?:AbortSignal}>
export type WorkspaceRoot = Readonly<{ path:string; sessionIds:readonly string[] }>
export type WorkspaceRegistry = Readonly<{ list():readonly WorkspaceRoot[] }>
export type Host = {
  loader: { builtins: Record<string,unknown> }
  agentPresets: {
    register(definition:unknown):Promise<()=>void|Promise<void>>
    acquireScope(id:string):Promise<{key:object;[Symbol.asyncDispose]():Promise<void>}>
    mount(scope:HostScope,id:string):Promise<unknown>
    serviceFor(agent:Agent,key:string):unknown
    composedPreset(scope:HostScope):unknown
    presetForSession(session:Agent['session']):unknown
  }
  agents:{get(id:string):Agent|undefined}
  workspaceRegistry?: WorkspaceRegistry
  fs:{
    resolve(path:string, options:{cwd:string;signal?:AbortSignal}):Promise<unknown>
    processPath(target:unknown):string
    stat(target:unknown, signal?:AbortSignal):Promise<unknown>
  }
  web?: {
    search(...args: unknown[]): unknown
    fetch(...args: unknown[]): unknown
    searchReady(...args: unknown[]): Promise<boolean>
    fetchReady(...args: unknown[]): Promise<boolean>
  }
  tools:{
    get(name:string, owner:object):unknown
    getAll(owner:object):readonly {name:string}[]
    guard(check:(exec:Execution)=>string|undefined):()=>void
  }
  on(event:'tools/execute', handler:(exec:Execution,next:()=>Promise<unknown>)=>Promise<unknown>):()=>void
  on(event:'agent-preset/selected',handler:(id:string)=>void):()=>void
  on(event:'dispose', handler:()=>void|Promise<void>):()=>void
}
export type Binding = Readonly<{
  context:Context; snapshot:Snapshot; key:ToolKey; service:string
  web?: Readonly<Partial<Record<WebName,ToolKey>>>
  current?: ()=>boolean
}>
export type Registration = Readonly<{
  id:string
  setup(scope:HostScope,agent:Agent,resolve:(agent:Agent)=>Binding):Promise<void>
  attach(agent:Agent,resolve:(agent:Agent)=>Binding):void
  revoke(agent:Agent):void
  owns(agent:Agent):boolean
  dispose():Promise<void>
}>
