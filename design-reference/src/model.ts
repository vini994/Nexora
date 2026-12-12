export type Role = 'OWNER' | 'ADMIN' | 'MANAGER' | 'MEMBER' | 'VIEWER'
export type Permission = 'project.read'|'project.write'|'task.read'|'task.write'|'document.upload'|'document.read'|'ai.query'|'ai.manage_budget'|'agent.execute'|'agent.approve'|'admin'
export type Severity = 'LOW'|'MEDIUM'|'HIGH'|'CRITICAL'
export type Status = 'TO_DO'|'IN_PROGRESS'|'BLOCKED'|'DONE'
export type RunStatus = 'QUEUED'|'PLANNING'|'WAITING_FOR_APPROVAL'|'EXECUTING'|'COMPLETED'|'FAILED'|'CANCELLED'|'EXPIRED'
export type MeetingStatus = 'PENDING'|'PROCESSING'|'COMPLETED'|'FAILED'
export type Money = {amount:string; currency:string}
export type Member = {id:string; name:string; initials:string; role:Role; color:string}
export type Tenant = {id:string; name:string; role:Role}
export type User = Member & {email:string; tenantId:string; tenants:Tenant[]; permissions:Permission[]}
export type Session = {user:User; token:string; expiresAt:string}
export type Project = {id:string; name:string; description:string; icon:string; color:string; archived:boolean; memberIds:string[]; dueAt:string}
export type Task = {id:string; projectId:string; title:string; description:string; status:Status; severity:Severity; assigneeId:string; dueAt:string; version:number}
export type Edge = {id:string; from:string; to:string}
export type Comment = {id:string; taskId:string; author:string; text:string; mentionedUserIds:string[]; createdAt:string}
export type Meeting = {id:string; title:string; projectId:string; recordingUrl:string; date:string; status:MeetingStatus; transcript:{speaker:string; time:number; text:string}[]; decisions:string[]; risks:string[]; actions:string[]}
export type Document = {id:string; title:string; projectId:string; size:number; status:'AWAITING_UPLOAD'|'SCANNING'|'PROCESSING'|'READY'|'FAILED'; chunks:string[]; createdAt:string}
export type Risk = {id:string; title:string; severity:Severity; evidenceId:string; action:string}
export type Analysis = {generatedAt:string; risks:Risk[]}
export type Activity = {id:string; title:string; description:string; createdAt:string; projectId?:string; unread?:boolean; type?:string}
export type Run = {id:string; prompt:string; status:RunStatus; createdAt:string; steps:string[]}
export type Approval = {id:string; runId:string; tool:string; severity:Severity; status:'PENDING'|'APPROVED'|'REJECTED'|'EXPIRED'; parameters:Record<string,unknown>; executed?:boolean}
export type SearchResult = {id:string; type:'Project'|'Task'|'Meeting'|'Document'; title:string; href:string}
export type Reply = {text:string; sources:SearchResult[]}
export type Automation = {id:string; trigger:string; field:string; operator:string; value:string; channel:string; enabled:boolean}
export type Preferences = {email:boolean; inApp:boolean; muted:string[]; digest:string}
export type Integration = {id:string; name:string; connected:boolean; lastSync?:string; authorizationUrl?:string}
export type Usage = {month:string; models:{id:string; tokens:number; cost:Money}[]; budget?:Money}
export type LoginSession = {id:string; label:string; lastActive:string; current:boolean}
export type Dashboard = {health:number|null; brief:{text:string; expiresAt:string}|null; projects:Project[]; tasks:Task[]; meetings:Meeting[]; activity:Activity[]; pendingApprovals:number}
export type ListParams = {limit?:number; cursor?:string; sort?:'newest'|'oldest'; q?:string; [key:string]:string|number|boolean|undefined}
export type Page<T> = {items:T[]; nextCursor:string|null}
export const rolePermissions = (role:Role):Permission[] => [
  'project.read','task.read','document.read',
  ...(role !== 'VIEWER' ? ['task.write','document.upload','ai.query','agent.execute'] as const : []),
  ...(['OWNER','ADMIN','MANAGER'].includes(role) ? ['project.write','agent.approve'] as const : []),
  ...(['OWNER','ADMIN'].includes(role) ? ['admin','ai.manage_budget'] as const : []),
]
export const statuses:Status[] = ['TO_DO','IN_PROGRESS','BLOCKED','DONE']
export const human = (s:string) => ({TO_DO:'To do',IN_PROGRESS:'In progress',BLOCKED:'Blocked',DONE:'Done'}[s] ?? s.toLowerCase().replace(/_/g,' ').replace(/^./,c=>c.toUpperCase()))
export const relativeISO = (days:number,hour=10) => {const d=new Date();d.setDate(d.getDate()+days);d.setHours(hour,0,0,0);return d.toISOString()}
export const dateLabel = (date:string,opts:Intl.DateTimeFormatOptions={month:'short',day:'numeric'}) => new Date(date).toLocaleDateString(undefined,opts)
export const stamp = (date:string) => new Date(date).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})
export const overdue = (t:Task) => t.status!=='DONE' && new Date(t.dueAt)<new Date()
export const highRisk = (t:Task) => t.status!=='DONE' && ['HIGH','CRITICAL'].includes(t.severity)
