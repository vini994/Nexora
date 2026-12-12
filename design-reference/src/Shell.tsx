import { useEffect,useRef,useState,type FormEvent } from 'react'
import { useMutation,useQuery,useQueryClient } from '@tanstack/react-query'
import { ArrowDown, ArrowRight, ArrowUp, Bell, Bot, CalendarDays, Check, ChevronDown, ChevronsUpDown, CircleHelp, Command, FileText, FolderKanban, LayoutDashboard, ListTodo, LogOut, Menu, Search, Send, Settings, ShieldCheck, Sparkles, UserRound, WifiOff, Zap } from 'lucide-react'
import { Link,NavLink,Navigate,Outlet,useLocation,useNavigate } from 'react-router'
import { api,ApiError,connectMock,events,isMock } from './api'
import { stamp,type Reply,type Session } from './model'
import { usePage,useRead,useRefresh,useWorkspace,Workspace } from './state'
import { Avatar,Badge,Button,Card,CitationChip,Drawer,EmptyState,ErrorState,Field,Modal,Skeleton } from './ui'

export function Logo(){return <span className="brand"><svg width="32" height="32" viewBox="0 0 36 36" aria-hidden="true"><rect width="36" height="36" rx="10" fill="var(--accent)"/><path d="M10.5 25V11l15 14V11M10.5 11l7.5 7 7.5-7M10.5 25l7.5-7 7.5 7" fill="none" stroke="white" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg>NEXORA</span>}
const links=[{to:'/',label:'Dashboard',icon:LayoutDashboard},{to:'/projects',label:'Projects',icon:FolderKanban},{to:'/tasks',label:'My Tasks',icon:ListTodo},{to:'/meetings',label:'Meetings',icon:CalendarDays},{to:'/documents',label:'Documents',icon:FileText},{to:'/agents',label:'Agents & Approvals',icon:Bot},{to:'/automations',label:'Automations',icon:Zap},{to:'/settings',label:'Settings',icon:Settings}]
const settings=[['members','Members'],['integrations','Integrations'],['notifications','Notifications'],['ai-budget','AI Budget'],['audit-log','Audit Log'],['security','Security']]

export function Root(){
  const [session,setSession]=useState<Session|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState<unknown>(null)
  const client=useQueryClient(),location=useLocation()
  const hydrate=()=>{setLoading(true);setError(null);api.refresh().then(async s=>{const user=await api.me();setSession({...s,user})}).catch(e=>{if(!(e instanceof ApiError&&e.status===401))setError(e);setSession(null)}).finally(()=>setLoading(false))}
  useEffect(()=>{hydrate();const clear=()=>{setSession(null);void client.cancelQueries();client.clear()};events.addEventListener('signed-out',clear);return()=>events.removeEventListener('signed-out',clear)},[])
  useEffect(()=>{if(!session)return;const timer=setTimeout(()=>{api.refresh().then(s=>setSession(s)).catch(e=>{if(!(e instanceof ApiError&&e.status===401))setTimeout(hydrate,Math.max(2000,(e instanceof ApiError?e.retryAfter:0)*1000))})},Math.max(2000,Date.parse(session.expiresAt)-Date.now()-60_000));return()=>clearTimeout(timer)},[session])
  const auth=location.pathname==='/login'||location.pathname==='/register'
  if(loading)return <div className="boot"><Logo/><Skeleton rows={4}/></div>
  if(auth)return <Auth onLogin={setSession} register={location.pathname==='/register'}/>
  if(error)return <div className="boot"><Logo/><ErrorState error={error} retry={hydrate}/></div>
  if(!session)return <Navigate to="/login" replace/>
  return <Shell key={`${session.user.id}:${session.user.tenantId}`} session={session} onSession={setSession}/>
}
function Auth({onLogin,register}:{onLogin:(s:Session)=>void;register:boolean}){
  const navigate=useNavigate()
  const mutation=useMutation({mutationFn:(b:{name?:string;email:string;password:string})=>api.login(b,register),onSuccess:s=>{onLogin(s);navigate('/',{replace:true})}})
  const [online,setOnline]=useState(navigator.onLine)
  useEffect(()=>{const check=()=>setOnline(navigator.onLine);window.addEventListener('online',check);window.addEventListener('offline',check);return()=>{window.removeEventListener('online',check);window.removeEventListener('offline',check)}},[])
  function submit(e:FormEvent<HTMLFormElement>){e.preventDefault();const f=new FormData(e.currentTarget);mutation.mutate({name:String(f.get('name')??''),email:String(f.get('email')??''),password:String(f.get('password')??'')})}
  return <main className="auth-page"><Logo/><section className="card auth-card"><div className="eyebrow">YOUR TEAM WORKSPACE</div><h1>{register?'Create your account':'Welcome back'}</h1><p>{register?'Start organizing your team’s work with Nexora.':'Sign in to continue to Nexora.'}</p>{!online&&<div className="reconnecting"><WifiOff size={16}/>Offline · Reconnecting…</div>}<form className="form-stack" onSubmit={submit} noValidate>
  {register&&<Field label="Full name" name="name" error={mutation.error}><input id="name" name="name" autoComplete="name"/></Field>}
  <Field label="Email address" name="email" error={mutation.error}><input id="email" name="email" type="email" autoComplete="email" placeholder="you@company.com"/></Field>
  <Field label="Password" name="password" error={mutation.error}><input id="password" name="password" type="password" autoComplete={register?'new-password':'current-password'}/></Field>
  {mutation.isError&&<ErrorState error={mutation.error} retry={()=>mutation.variables&&mutation.mutate(mutation.variables)}/>}<Button type="submit" disabled={mutation.isPending||!online}>{mutation.isPending?'Submitting…':register?'Create account':'Sign in'} <ArrowRight size={17}/></Button>
  </form><p>{register?'Already have an account?':'New to Nexora?'} <Link className="text-link" to={register?'/login':'/register'} onClick={()=>mutation.reset()}>{register?'Sign in':'Create an account'}</Link></p>{isMock&&<p className="text-muted">Demo: use any valid email and a password of 8+ characters.</p>}</section></main>
}
function Shell({session,onSession}:{session:Session;onSession:(s:Session|null)=>void}){
  const {user}=session,client=useQueryClient(),navigate=useNavigate(),location=useLocation()
  const [pop,setPop]=useState(''),[search,setSearch]=useState(false),[copilot,setCopilot]=useState<{id:string;name:string}|true|null>(null),[toast,setToast]=useState(''),[online,setOnline]=useState(navigator.onLine),[mobile,setMobile]=useState(false),[support,setSupport]=useState(false),[profile,setProfile]=useState(false)
  const socket=useRef<ReturnType<typeof connectMock>|null>(null),subscriptions=useRef(new Map<string,'subscribe:project'|'subscribe:task'>()),toastTimer=useRef(0),[connectionGeneration,setConnectionGeneration]=useState(0)
  const has=(p:Parameters<ReturnType<typeof useWorkspace>['has']>[0])=>user.permissions.includes(p)
  const notify=(text:string)=>{setToast(text);window.clearTimeout(toastTimer.current);toastTimer.current=window.setTimeout(()=>setToast(''),4300)}
  useEffect(()=>{
    const versions=new Map<string,number>(),seen=new Set<string>()
    const conn=connectMock({token:session.token,tenantId:user.tenantId},e=>{
      if(e instanceof CustomEvent){const {id,path,resourceVersion}=e.detail;if(seen.has(id)||resourceVersion!==undefined&&resourceVersion<=(versions.get(path)??-1))return;seen.add(id);if(seen.size>1000)seen.delete(seen.values().next().value!);if(resourceVersion!==undefined)versions.set(path,resourceVersion)}
      void client.invalidateQueries({queryKey:['workspace',user.id,user.tenantId]})
    },setOnline)
    const restore=()=>subscriptions.current.forEach((kind,key)=>conn.emit(kind,key));conn.socket.addEventListener('authenticated',restore)
    socket.current=conn;return()=>{conn.close();socket.current=null}
  },[user.id,user.tenantId,session.token,connectionGeneration])
  useEffect(()=>{const key=(e:KeyboardEvent)=>{if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){e.preventDefault();setSearch(s=>!s)}if(e.key==='Escape')setPop('')};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key)},[])
  useEffect(()=>{setMobile(false);setPop('')},[location.pathname])
  useEffect(()=>{if(!pop)return;const close=(e:PointerEvent)=>{if(!e.composedPath().some(n=>n instanceof HTMLElement&&'popoverRoot' in n.dataset))setPop('')};document.addEventListener('pointerdown',close);return()=>document.removeEventListener('pointerdown',close)},[pop])
  const switchTenant=useMutation({mutationFn:async(id:string)=>{await client.cancelQueries();socket.current?.close();try{const s=await api.switchTenant(id);client.clear();return s}catch(e){setConnectionGeneration(i=>i+1);throw e}},onSuccess:s=>{onSession(s);navigate('/',{replace:true})},onError:e=>{notify(e.message);setOnline(navigator.onLine)}})
  const logout=async()=>{socket.current?.close();await client.cancelQueries();try{await api.logout()}finally{client.clear();onSession(null);navigate('/login',{replace:true})}}
  const dashKey=['workspace',user.id,user.tenantId,'dashboard',null]
  const pending=useReadWithUser(dashKey,has('agent.approve'))
  const tenant=user.tenants.find(t=>t.id===user.tenantId)
  const toggle=(k:string)=>setPop(p=>p===k?'':k)
  const navGroups=[links.slice(0,5),links.slice(5)]
  return <Workspace.Provider value={{user,has,toast:notify,setCopilot:(scope)=>setCopilot(scope??true),subscribe:(kind,id)=>{subscriptions.current.set(id,kind);socket.current?.emit(kind,id)}}}>
    <div className="app-shell">
      <aside className={`sidebar ${mobile?'sidebar-open':''}`}><Link className="brand-link" to="/" aria-label="Nexora dashboard"><Logo/></Link>
        <div className="nav-area">{navGroups.map((group,i)=><div className="nav-group" key={i}><div className="nav-label">{i===0?'WORKSPACE':'MANAGE'}</div>{group.filter(l=>l.to!=='/agents'||has('agent.execute')||has('agent.approve')).map(({to,label,icon:Icon})=><div key={to}><NavLink to={to} end={to==='/'} className={({isActive})=>`nav-link ${isActive?'nav-active':''}`}><Icon size={18} strokeWidth={1.8}/><span>{label}</span>{to==='/agents'&&has('agent.approve')&&!!pending&&<Badge tone="rose">{pending}</Badge>}{to==='/settings'&&<ChevronDown size={15} className="ml-auto"/>}</NavLink>{to==='/settings'&&location.pathname.startsWith('/settings')&&<div className="subnav">{settings.filter(([slug])=>!['integrations','audit-log'].includes(slug)||has('admin')).filter(([slug])=>slug!=='ai-budget'||has('ai.query')).map(([slug,name])=><NavLink key={slug} to={`/settings/${slug}`}>{name}</NavLink>)}</div>}</div>)}</div>)}</div>
        <div className="sidebar-bottom"><button className="nav-link" onClick={()=>setSupport(true)}><CircleHelp size={18}/> Help & support<ArrowUpRightIcon/></button><div className="sidebar-status"><span className={`status-dot ${online?'':'offline-dot'}`}/>{online?'All systems operational':'Connection interrupted'}</div></div>
      </aside>
      <div className="shell-main"><header className="topbar">
        <div className="top-left" data-popover-root><Button variant="ghost" className="mobile-menu icon-button" aria-label="Toggle navigation" aria-expanded={mobile} onClick={()=>setMobile(!mobile)}><Menu size={21}/></Button><button className="workspace-switch" aria-expanded={pop==='workspace'} onClick={()=>toggle('workspace')}><span className="workspace-icon"><span>S</span></span><span className="workspace-name"><strong>{tenant?.name??'Workspace'}</strong><small>Workspace</small></span><ChevronsUpDown size={15} className="text-muted"/></button>
        {pop==='workspace'&&<div className="popover workspace-pop"><div className="popover-title">Switch workspace</div>{user.tenants.map(t=><button key={t.id} className="pop-row" disabled={switchTenant.isPending} onClick={()=>t.id===user.tenantId?setPop(''):switchTenant.mutate(t.id)}><span>{t.name}</span>{t.id===user.tenantId?<Check size={17}/>:<Badge>{t.role}</Badge>}</button>)}{switchTenant.isError&&<ErrorState error={switchTenant.error} retry={()=>switchTenant.variables&&switchTenant.mutate(switchTenant.variables)}/>}</div>}</div>
        <button className="search-trigger" onClick={()=>setSearch(true)}><Search size={17}/><span>Search anything...</span><kbd><Command size={12}/> K</kbd></button>
        <div className="header-actions">
          {has('ai.query')&&<Button variant="secondary" className="copilot-trigger" onClick={()=>setCopilot(true)} aria-label="AI Copilot"><Sparkles size={17}/><span>AI Copilot</span></Button>}
          <NotificationButton open={pop==='notifications'} toggle={()=>toggle('notifications')}/>
          <div className="top-separator"/>
          <div className="relative" data-popover-root><button className="avatar-trigger" aria-label="Account menu" aria-expanded={pop==='avatar'} onClick={()=>toggle('avatar')}><Avatar member={user}/><ChevronDown size={14} className="text-muted"/></button>
          {pop==='avatar'&&<div className="popover avatar-pop"><div className="popover-title"><strong>{user.name}</strong><div className="text-muted">{user.email}</div></div><button className="pop-row justify-start" onClick={()=>{setProfile(true);setPop('')}}><UserRound size={17}/> Profile</button><Link className="pop-row justify-start" to="/settings/security"><ShieldCheck size={17}/> Security & sessions</Link><button className="pop-row justify-start negative" onClick={()=>void logout()}><LogOut size={17}/> Sign out</button></div>}</div>
        </div>
      </header>
      {!online&&<div className="reconnecting" role="status"><WifiOff size={16}/> Reconnecting… Workspace updates are paused.</div>}
      <main className="main-content" id="main"><Outlet/></main></div>
    </div>
    {search&&<SearchModal onClose={()=>setSearch(false)}/>}
    {copilot&&<Copilot scope={copilot===true?undefined:copilot} onClose={()=>setCopilot(null)}/>}
    {support&&<Modal title="Help & support" onClose={()=>setSupport(false)}><p>When a request fails, copy its support ID and include it when contacting your workspace administrator.</p><div className="mt-4"><Button variant="secondary" onClick={()=>setSupport(false)}>Done</Button></div></Modal>}
    {profile&&<Modal title="Your profile" onClose={()=>setProfile(false)}><div className="flex items-center gap-3"><Avatar member={user}/><div><strong>{user.name}</strong><p>{user.email}</p></div><Badge tone="violet">{user.role}</Badge></div></Modal>}
    {toast&&<div className="toast" role="status"><Check size={18}/>{toast}</div>}
  </Workspace.Provider>
}
function useReadWithUser(key:readonly unknown[],enabled:boolean){const query=useQuery({queryKey:key,queryFn:({signal})=>api.dashboard(signal),enabled});return query.isError?undefined:query.data?.pendingApprovals}
function ArrowUpRightIcon(){return <ArrowRight size={15} className="ml-auto"/>}
function NotificationButton({open,toggle}:{open:boolean;toggle:()=>void}){
  const refresh=useRefresh(),q=usePage('notifications',api.notifications),unread=q.items.filter(a=>a.unread).length
  const mutation=useMutation({mutationFn:api.markRead,onSuccess:refresh})
  return <div className="relative" data-popover-root><button className="bell" aria-label={`Notifications${unread?`, ${unread} unread`:''}`} aria-expanded={open} onClick={toggle}><Bell size={20}/>{unread>0&&<span>{unread}</span>}</button>{open&&<div className="popover notification-pop"><div className="popover-title flex justify-between items-center"><strong>Notifications</strong>{unread>0&&<Button variant="ghost" onClick={()=>mutation.mutate()}>Mark all read</Button>}</div>{q.isPending?<Skeleton rows={2}/>:q.isError?<ErrorState error={q.error} retry={()=>void q.refetch()}/>:q.items.length?q.items.slice(0,6).map(a=><Link key={a.id} className="notification-row" to={a.projectId?`/projects/${a.projectId}/activity`:'/tasks'} onClick={toggle}><strong>{a.title}</strong><span>{a.description}</span><span>{stamp(a.createdAt)}</span></Link>):<EmptyState title="You’re all caught up" action={<Link className="text-link" to="/settings/notifications">Preferences</Link>}/>} {mutation.isError&&<ErrorState error={mutation.error} retry={()=>mutation.mutate()}/>}</div>}</div>
}
function SearchModal({onClose}:{onClose:()=>void}){
  const [term,setTerm]=useState(''),[q,setQ]=useState(''),[type,setType]=useState(''),[index,setIndex]=useState(0),navigate=useNavigate()
  useEffect(()=>{const t=setTimeout(()=>setQ(term),130);return()=>clearTimeout(t)},[term])
  const result=useRead('search',s=>api.search(q,type,s),{q,type})
  const rows=result.isError?[]:result.data??[]
  const go=(href:string)=>{onClose();navigate(href)}
  return <Modal title="Search workspace" onClose={onClose}><div onKeyDown={e=>{if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();setIndex(i=>Math.min(Math.max(0,i+(e.key==='ArrowDown'?1:-1)),Math.max(0,rows.length-1)))}if(e.key==='Enter'&&rows[index]&&e.target instanceof HTMLInputElement){e.preventDefault();go(rows[index].href)}}}><div className="input-icon"><Search size={18}/><input autoFocus aria-label="Search query" value={term} placeholder="Search projects, tasks, and more…" onChange={e=>{setTerm(e.target.value);setIndex(0)}}/></div><div className="segmented my-3" aria-label="Entity type">{['','Project','Task','Meeting','Document'].map(t=><button key={t} aria-pressed={type===t} onClick={()=>{setType(t);setIndex(0)}}>{t||'All'}</button>)}</div>{result.isPending?<Skeleton rows={2}/>:result.isError?<ErrorState error={result.error} retry={()=>void result.refetch()}/>:!rows.length?<EmptyState title="No results found" action={<Button variant="secondary" onClick={()=>{setTerm('');setType('')}}>Clear filters</Button>}/>:rows.map((r,i)=><button key={`${r.type}:${r.id}`} className={`search-row ${index===i?'search-selected':''}`} onMouseEnter={()=>setIndex(i)} onClick={()=>go(r.href)}><span>{r.title}</span><Badge>{r.type}</Badge><ArrowRight size={16}/></button>)}<div className="search-hint"><ArrowUp size={14}/><ArrowDown size={14}/> to navigate <span>Enter to open</span></div></div></Modal>
}
function Copilot({scope,onClose}:{scope?:{id:string;name:string};onClose:()=>void}){
  const [prompt,setPrompt]=useState(''),[history,setHistory]=useState<{prompt:string;reply:Reply}[]>([]),navigate=useNavigate()
  const m=useMutation({mutationFn:(p:string)=>api.rag(p,scope?.id),onSuccess:(reply,p)=>{setHistory(h=>[...h,{prompt:p,reply}]);setPrompt('')}})
  return <Drawer title="AI Copilot" description={scope?`Project scope · ${scope.name}`:'Ask questions across your workspace.'} onClose={onClose}>
    {!history.length&&!m.isPending&&<EmptyState icon={<Sparkles size={20}/>} title="What are you working on?" description="Ask about a project, decision, or task. Copilot links to its sources." action={<Button variant="secondary" onClick={()=>m.mutate('What is blocking Atlas?')}>What is blocking Atlas?</Button>}/>}
    <div className="chat-stream">{history.map(({prompt:p,reply},i)=><div key={i} className="grid gap-3"><div className="chat-user">{p}</div><Card className="p-4"><p>{reply.text||'No sources found. Try a project name or a more specific question.'}</p><div className="flex flex-wrap gap-2 mt-3">{reply.sources.map((source,j)=><CitationChip key={source.id} index={j+1} title={source.title} href={source.href} onClick={()=>{onClose();navigate(source.href)}}/>)}</div></Card></div>)}{m.isPending&&<><p className="text-muted" role="status">Thinking…</p><Skeleton rows={2}/></>}{m.isError&&<ErrorState error={m.error} retry={()=>m.variables&&m.mutate(m.variables)}/>}</div>
    <form className="chat-form" onSubmit={e=>{e.preventDefault();if(prompt.trim())m.mutate(prompt.trim())}}><input aria-label="Your message" value={prompt} onChange={e=>setPrompt(e.target.value)} placeholder="Ask Nexora anything…"/><Button type="submit" aria-label="Send message" className="icon-button" disabled={!prompt.trim()||m.isPending}><Send size={17}/></Button></form>
  </Drawer>
}
