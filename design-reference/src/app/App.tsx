import { QueryClientProvider } from '@tanstack/react-query'
import { createBrowserRouter,Link,RouterProvider } from 'react-router'
import { Agents,Automations,SettingsPage } from '../Admin'
import { Dashboard } from '../Dashboard'
import { DocumentDetail,DocumentLibrary,MeetingDetail,Meetings } from '../Library'
import { MyTasks,ProjectDetail,Projects } from '../Projects'
import { Root } from '../Shell'
import { queryClient } from '../state'
import { Card,EmptyState,Skeleton } from '../ui'

const router=createBrowserRouter([{path:'/',Component:Root,HydrateFallback:Skeleton,children:[
  {index:true,Component:Dashboard},{path:'login',Component:()=>null},{path:'register',Component:()=>null},
  {path:'projects',Component:Projects},{path:'projects/:id/:tab?',Component:ProjectDetail},
  {path:'tasks',Component:MyTasks},{path:'meetings',Component:Meetings},{path:'meetings/:id',Component:MeetingDetail},
  {path:'documents',Component:DocumentLibrary},{path:'documents/:id',Component:DocumentDetail},
  {path:'agents',Component:Agents},{path:'automations',Component:Automations},{path:'settings/:section?',Component:SettingsPage},
  {path:'*',Component:()=> <Card><EmptyState title="Page not found" action={<Link className="button button-primary" to="/">Back to dashboard</Link>}/></Card>},
]}])
export default function App(){return <QueryClientProvider client={queryClient}><RouterProvider router={router}/></QueryClientProvider>}
