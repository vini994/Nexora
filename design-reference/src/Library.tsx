import { useEffect,useRef,useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { ArrowLeft, ArrowRight, AudioLines, CalendarDays, Download, FileText, Plus, Search, UploadCloud } from 'lucide-react'
import { Link,useNavigate,useParams } from 'react-router'
import { api } from './api'
import { human,stamp,type Meeting,type Document } from './model'
import { More,Guard } from './Projects'
import { usePage,useRead,useRefresh,useWorkspace } from './state'
import { Badge,Button,Card,DataTable,EmptyState,ErrorState,Field,Modal,NoAccess,PageTitle,SectionTitle,Skeleton } from './ui'

const tone=(status:string)=>['COMPLETED','READY'].includes(status)?'green':status==='FAILED'?'rose':status==='PROCESSING'?'violet':'amber'
export function Meetings(){
  const [q,setQ]=useState(''),[create,setCreate]=useState(false),{has}=useWorkspace()
  const list=usePage('meetings',api.meetings,{q})
  return <><PageTitle eyebrow="WORKSPACE / MEETINGS" title="Meetings" description="Recordings, decisions, and action items in one place." action={has('task.write')&&<Button onClick={()=>setCreate(true)}><Plus size={18}/> Add meeting</Button>}/>
    <div className="toolbar"><div className="input-icon"><Search size={17}/><input aria-label="Search meetings" placeholder="Search meetings…" value={q} onChange={e=>setQ(e.target.value)}/></div></div>
    <Guard query={list}>{list.items.length?<Card><DataTable headers={['Meeting','Date','Status','']} rows={list.items.map(m=>[<Link className="table-task" to={`/meetings/${m.id}`}><AudioLines size={19}/><strong>{m.title}</strong></Link>,stamp(m.date),<Badge tone={tone(m.status)}>{human(m.status)}</Badge>,<Link className="button button-ghost icon-button" aria-label={`Open ${m.title}`} to={`/meetings/${m.id}`}><ArrowRight size={17}/></Link>])}/></Card>:<Card><EmptyState title={q?'No matching meetings':'No meetings yet'} description="Add a recording URL to bring meeting notes into your workspace." action={q?<Button variant="secondary" onClick={()=>setQ('')}>Clear search</Button>:has('task.write')?<Button onClick={()=>setCreate(true)}>Add meeting</Button>:<Link className="button button-secondary" to="/">Back to dashboard</Link>}/></Card>}<More query={list}/></Guard>
    {create&&<MeetingForm onClose={()=>setCreate(false)}/>}</>
}
function MeetingForm({onClose}:{onClose:()=>void}){
  const projects=usePage('meeting-projects',api.projects,{limit:50}),refresh=useRefresh(),navigate=useNavigate()
  const m=useMutation({mutationFn:api.createMeeting,onSuccess:async saved=>{await refresh();onClose();navigate(`/meetings/${saved.id}`)}})
  return <Modal title="Add meeting" description="Provide a recording URL. Recording file uploads are not supported." onClose={onClose}><form className="form-stack" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);m.mutate({title:String(f.get('title')),projectId:String(f.get('projectId')),recordingUrl:String(f.get('recordingUrl')),date:f.get('date')?new Date(String(f.get('date'))).toISOString():new Date().toISOString()})}}>
    <Field name="title" label="Meeting title"><input id="title" name="title" required/></Field>
    <Field name="projectId" label="Project"><select id="projectId" name="projectId"><option value="">No project</option>{projects.items.map(p=><option value={p.id} key={p.id}>{p.name}</option>)}</select></Field>
    <Field name="date" label="Meeting date"><input id="date" name="date" type="datetime-local"/></Field>
    <Field name="recordingUrl" label="Recording URL" error={m.error}><input id="recordingUrl" name="recordingUrl" type="url" placeholder="https://…" required/></Field>
    {m.isError&&<ErrorState error={m.error} retry={()=>m.variables&&m.mutate(m.variables)}/>}<Button type="submit" disabled={m.isPending}>{m.isPending?'Adding…':'Add meeting'}</Button></form></Modal>
}
export function MeetingDetail(){
  const {id=''}=useParams(),{has,toast}=useWorkspace(),refresh=useRefresh(),audio=useRef<HTMLAudioElement>(null)
  const q=useRead('meeting',s=>api.meeting(id,s),id,true,5000),[done,setDone]=useState<string[]>([])
  const m=useMutation({mutationFn:({title,projectId}:{title:string;projectId:string})=>api.saveTask({title,projectId}),onSuccess:async(_,v)=>{setDone(d=>[...d,v.title]);await refresh();toast('Action item converted to task')}})
  const data=q.data
  const time=(s:number)=>`${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`
  return <><Link to="/meetings" className="text-link back-link"><ArrowLeft size={17}/> Meetings</Link><Guard query={q}>{data&&<><PageTitle title={data.title} description={stamp(data.date)} action={<Badge tone={tone(data.status)}>{human(data.status)}</Badge>}/>
  <div className="dashboard-grid">
    <Card className="p-5"><SectionTitle title="Recording & transcript"/>{data.recordingUrl?<audio ref={audio} controls className="w-full mb-4" src={data.recordingUrl} preload="none"/>:<p className="text-muted mb-4">No recording URL available.</p>}
      {data.status==='FAILED'?<EmptyState title="Transcription failed" description="The demo cannot transcribe recordings. With a live API, check that the recording URL can be accessed." action={<Button variant="secondary" onClick={()=>void q.refetch()}>Check status</Button>}/>:data.status!=='COMPLETED'?<><p className="text-muted">{human(data.status)} · Transcript will appear here when ready.</p><Skeleton rows={2}/></>:data.transcript.length?data.transcript.map((t,i)=><div className="transcript-row" key={i}><Button variant="ghost" disabled={!data.recordingUrl} onClick={()=>{if(audio.current)audio.current.currentTime=t.time}}>{time(t.time)}</Button><div><strong>{t.speaker}</strong><p>{t.text}</p></div></div>):<EmptyState title="No transcript available" action={<Link className="text-link" to="/meetings">Browse meetings</Link>}/>}
    </Card>
    <Card className="p-5">{([['Decisions',data.decisions],['Risks',data.risks],['Action items',data.actions]] as const).map(([label,items])=><div className="mb-5" key={label}><SectionTitle title={label}/>{items.length?items.map(t=><div key={t} className="comment"><p>{t}</p>{label==='Action items'&&has('task.write')&&data.projectId&&<Button variant="secondary" disabled={m.isPending||done.includes(t)} onClick={()=>m.mutate({title:t,projectId:data.projectId})}>{done.includes(t)?'Task created':'Convert to task'}</Button>}</div>):<p className="text-muted">None recorded.</p>}</div>)}{m.isError&&<ErrorState error={m.error} retry={()=>m.variables&&m.mutate(m.variables)}/>}</Card>
  </div></>}</Guard></>
}
export function DocumentLibrary({projectId}:{projectId?:string}){
  const {has,toast}=useWorkspace(),[q,setQ]=useState(''),[drop,setDrop]=useState(false),[target,setTarget]=useState(''),[progress,setProgress]=useState(0),fileRef=useRef<HTMLInputElement>(null),refresh=useRefresh()
  const list=usePage('documents',api.documents,{projectId,q},has('document.read')),projects=usePage('document-projects',api.projects,{limit:50},!projectId&&has('document.upload'))
  const uploading=useMutation({mutationFn:(file:File)=>{setProgress(0);return api.upload(file,projectId??target,setProgress)},onSuccess:async()=>{await refresh();toast('Document uploaded. Scanning now.')}})
  const processing=list.items.filter(d=>d.status==='SCANNING'||d.status==='PROCESSING').map(d=>d.id).join(',')
  useEffect(()=>{if(!processing)return;const timer=setInterval(()=>{void Promise.all(processing.split(',').map(id=>api.document(id))).then(()=>list.refetch()).catch(()=>list.refetch())},1600);return()=>clearInterval(timer)},[processing])
  if(!has('document.read'))return <NoAccess/>
  const onFile=(file?:File)=>{if(file&&!uploading.isPending)uploading.mutate(file)}
  return <>{!projectId&&<PageTitle eyebrow="WORKSPACE / DOCUMENTS" title="Documents" description="Search and manage the files your team relies on." action={has('document.upload')&&<Button onClick={()=>fileRef.current?.click()}><UploadCloud size={18}/> Upload document</Button>}/>}
  {has('document.upload')&&<div className="form-stack mb-5"><input ref={fileRef} type="file" hidden onChange={e=>{onFile(e.target.files?.[0]);e.target.value=''}}/>{!projectId&&<select aria-label="Upload to project" value={target} onChange={e=>setTarget(e.target.value)} className="self-start"><option value="">Workspace library</option>{projects.items.map(p=><option value={p.id} key={p.id}>{p.name}</option>)}</select>}<button type="button" disabled={uploading.isPending} className={`dropzone ${drop?'drop-active':''}`} onDragOver={e=>{e.preventDefault();setDrop(true)}} onDragLeave={()=>setDrop(false)} onDrop={e=>{e.preventDefault();setDrop(false);onFile(e.dataTransfer.files[0])}} onClick={()=>fileRef.current?.click()}><UploadCloud size={25}/><strong>{uploading.isPending?'Uploading document…':'Drag a file here, or browse'}</strong><span>{uploading.isPending?`${progress}% uploaded`:'Documents are scanned before becoming available.'}</span></button>{uploading.isPending&&<progress className="w-full" value={progress} max={100}/>} {uploading.isError&&<ErrorState error={uploading.error} retry={()=>uploading.variables&&uploading.mutate(uploading.variables)}/>}</div>}
  <div className="toolbar"><div className="input-icon"><Search size={17}/><input value={q} onChange={e=>setQ(e.target.value)} aria-label="Search documents" placeholder="Search documents…"/></div></div>
  <Guard query={list}>{list.items.length?<Card><DataTable headers={['Document','Size','Status','Added']} rows={list.items.map(d=>[<Link className="table-task" to={`/documents/${d.id}`}><FileText size={18}/><strong>{d.title}</strong></Link>,`${Math.max(1,Math.round(d.size/1024))} KB`,<Badge tone={tone(d.status)}>{human(d.status)}</Badge>,stamp(d.createdAt)])}/></Card>:<Card><EmptyState title={q?'No matching documents':'Your library is empty'} action={q?<Button variant="secondary" onClick={()=>setQ('')}>Clear search</Button>:has('document.upload')?<Button onClick={()=>fileRef.current?.click()}>Upload document</Button>:<Link className="button button-secondary" to="/">Back to dashboard</Link>}/></Card>}<More query={list}/></Guard></>
}
export function DocumentDetail(){
  const {id=''}=useParams(),{has}=useWorkspace(),[tab,setTab]=useState('overview')
  const q=useRead('document',s=>api.document(id,s),id,has('document.read'),2200)
  const download=useMutation({mutationFn:api.download,onSuccess:({url})=>{const a=document.createElement('a');a.href=url;a.download=q.data?.title??'document';a.target='_blank';a.rel='noopener';a.click();if(url.startsWith('blob:'))setTimeout(()=>URL.revokeObjectURL(url),3000)}})
  if(!has('document.read'))return <NoAccess/>
  return <><Link className="text-link back-link" to="/documents"><ArrowLeft size={17}/> Documents</Link><Guard query={q}>{q.data&&<><PageTitle title={q.data.title} description={`${Math.max(1,Math.round(q.data.size/1024))} KB · Added ${stamp(q.data.createdAt)}`} action={<><Badge tone={tone(q.data.status)}>{human(q.data.status)}</Badge>{q.data.status==='READY'&&<Button disabled={download.isPending} onClick={()=>download.mutate(id)}><Download size={17}/> Download</Button>}</>}/>
  {download.isError&&<ErrorState error={download.error} retry={()=>download.mutate(id)}/>}
  <div className="tabs" aria-label="Document sections">{['overview','extracted chunks'].map(t=><button key={t} aria-pressed={tab===t} className={tab===t?'active':''} onClick={()=>setTab(t)}>{human(t)}</button>)}</div>
  <Card className="p-5">{q.data.status==='FAILED'?<EmptyState title="Document processing failed" action={<Link className="button button-secondary" to="/documents">Back to library</Link>}/>:q.data.status!=='READY'?<><p>Document is being scanned or processed.</p><Skeleton rows={2}/></>:tab==='overview'?<><SectionTitle title="Document overview"/><p>This file is ready to download. View extracted chunks to see the text available to Copilot.</p></>:q.data.chunks.length?q.data.chunks.map((c,i)=><div className="comment" key={i}><Badge>Chunk {i+1}</Badge><p>{c}</p></div>):<EmptyState title="No text chunks extracted" action={<Button variant="secondary" onClick={()=>setTab('overview')}>Overview</Button>}/>}</Card></>}</Guard></>
}
