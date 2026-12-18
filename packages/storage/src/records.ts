// Synchronous DTO contracts at the storage boundary. No handle escapes into use cases.
export type Data = Readonly<Record<string, unknown>>
export type SubjectRow = Readonly<{subject:string; revision:number; appliedRevision:number; value:Data; pending:Data|null}>
export type ApprovalStatus = 'pending'|'approved'|'denied'|'consumed'|'expired'|'revoked'
export type ApprovalRow = Readonly<{id:string; subject:string; revision:number; intentDigest:string; status:ApprovalStatus; payload:Data}>
export type InvocationRow = Readonly<{callId:string; approvalId:string; outcome:'pending'|'succeeded'|'failed'|'unknown'; result:Data|null}>
export type EventRow = Readonly<{subject:string; sequence:number; id:string; type:string; body:Data}>
export type Link = Readonly<{sessionId:string; instanceId:string; role:'leader'|'member'; team:string; member:string}>
export interface StateOperations {
  get(subject:string): SubjectRow|null
  create(subject:string, value:Data): SubjectRow
  change(expected:SubjectRow, value:Data, intent:Data|null): SubjectRow
  applied(expected:SubjectRow): SubjectRow
  bind(link:Link):void
  binding(sessionId:string):Link|null
  append(subject:string, id:string, type:string, body:Data): EventRow
  events(subject:string, after?:number, limit?:number): readonly EventRow[]
}
export interface ApprovalOperations {
  approval(id:string):ApprovalRow|null
  approvals(subject:string):readonly ApprovalRow[]
  request(input:ApprovalRow):ApprovalRow
  decide(expected:ApprovalRow, next: 'approved'|'denied'|'expired'|'revoked'):ApprovalRow
  consume(expected:ApprovalRow, callId:string):InvocationRow
  invocation(callId:string):InvocationRow|null
  settle(expected:InvocationRow, outcome:'succeeded'|'failed'|'unknown', result:Data|null):InvocationRow
}
export type Transaction = StateOperations & ApprovalOperations
export type Repository = Readonly<{ transaction<T>(operation:(tx:Transaction)=>T):T }>
