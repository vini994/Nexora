import { createContext,useContext,useEffect } from 'react'
import { QueryClient,useInfiniteQuery,useQuery,useQueryClient } from '@tanstack/react-query'
import { ApiError } from './api'
import type { ListParams,Page,Permission,User } from './model'

export const queryClient=new QueryClient({defaultOptions:{queries:{staleTime:15_000,retry:(tries,error)=>error instanceof ApiError?error.status===429?tries<2:!([400,401,403,404,409,422].includes(error.status))&&tries<1:tries<1,retryDelay:(n,error)=>error instanceof ApiError&&error.status===429?Math.max(1000,error.retryAfter*1000):1000*(n+1)}}})
export type WorkspaceState={user:User;has:(p:Permission)=>boolean;toast:(s:string)=>void;setCopilot:(scope?:{id:string;name:string})=>void;subscribe:(kind:'subscribe:project'|'subscribe:task',id:string)=>void}
export const Workspace=createContext<WorkspaceState>(null!)
export const useWorkspace=()=>useContext(Workspace)
export const useScope=()=>{const {user}=useWorkspace();return ['workspace',user.id,user.tenantId] as const}
export function useRead<T>(name:string,fn:(s:AbortSignal)=>Promise<T>,filters:unknown=null,enabled=true,refetchInterval?:number|false){
  const scope=useScope()
  return useQuery({queryKey:[...scope,name,filters],queryFn:({signal})=>fn(signal),enabled,refetchInterval})
}
export function usePage<T>(name:string,fn:(p:ListParams,s:AbortSignal)=>Promise<Page<T>>,filters:ListParams={},enabled=true){
  const scope=useScope(),client=useQueryClient(),key=[...scope,name,filters]
  const query=useInfiniteQuery({queryKey:key,queryFn:({pageParam,signal})=>fn({...filters,limit:filters.limit??20,sort:filters.sort??'newest',cursor:pageParam},signal),initialPageParam:undefined as string|undefined,getNextPageParam:last=>last.nextCursor??undefined,enabled})
  useEffect(()=>{if(query.error instanceof ApiError&&query.error.code==='INVALID_CURSOR')void client.resetQueries({queryKey:key,exact:true})},[query.error])
  return {...query,items:query.isError?[]:query.data?.pages.flatMap(p=>p.items)??[]}
}
export const useRefresh=()=>{const scope=useScope();const qc=useQueryClient();return ()=>qc.invalidateQueries({queryKey:scope})}
