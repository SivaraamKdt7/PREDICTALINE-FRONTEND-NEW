import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useState } from 'react';
import { twinStateSocket, type SubscriptionMode } from './twinStateSocket';

const baseUrl=(import.meta.env.VITE_TWIN_STATE_API_URL || 'http://localhost:18082').replace(/\/$/,'');
export type TwinProperty={key:string;name:string;dataType:string;value?:unknown};
export type TwinSensor={node_id?:string;measurement_key:string;measurement_type:string;data_type:string;mqtt_topic:string};
export type TwinDefinition={assetId:string;assetTopic:string;modelId:string;properties:TwinProperty[];sensors:TwinSensor[]};
export type TwinBinding={propertyKey:string;sourceKind:'measurement'|'prediction';measurementKey?:string;predictionKind?:string};
export type TwinRule={propertyKey:string;sourceKind:'measurement'|'prediction';sourceKey:string;operator:string;threshold:number;enabled:boolean;whenTrue?:number|string|boolean;whenFalse?:number|string|boolean;isAlert?:boolean};
export type TwinValue={value:unknown;sourceKind?:string;eventTime?:string;updatedAt?:string;modelVersion?:string|null};
export type TwinState=Record<string,TwinValue>;
export type TwinAlert={id?:number;propertyKey?:string;active?:boolean;value?:unknown;eventTime?:string};

export class TwinApiError extends Error {
  constructor(message:string,public status:number,public fields:Record<string,string>={}){super(message);this.name='TwinApiError';}
}
async function request<T>(path:string,options?:RequestInit):Promise<T>{
  let response:Response;
  try{response=await fetch(`${baseUrl}${path}`,{...options,headers:{'Content-Type':'application/json',...options?.headers}})}
  catch{throw new Error('Twin State API is unavailable. Check its URL and connection.')}
  if(!response.ok){
    const body=await response.json().catch(()=>null) as {detail?:unknown;message?:string}|null;
    const detail=body?.detail;
    const issues=Array.isArray(detail)?detail as Array<{loc?:Array<string|number>;msg?:string}>:[];
    const fields=Object.fromEntries(issues.map(issue=>[String(issue.loc?.[issue.loc.length-1]||'request'),issue.msg||'Invalid value']));
    const validation=issues.map(issue=>`${issue.loc?.slice(1).join('.')||'Field'}: ${issue.msg||'Invalid value'}`).join('; ');
    throw new TwinApiError(typeof detail==='string'?detail:validation||body?.message||`Twin State request failed (${response.status}).`,response.status,fields);
  }
  if(response.status===204)return undefined as T;
  return response.json() as Promise<T>;
}
const assetPath=(id:string)=>`/assets/${encodeURIComponent(id)}`;
export const twinApi={
  definition:(id:string)=>request<TwinDefinition>(`${assetPath(id)}/definition`),
  bindings:(id:string)=>request<TwinBinding[]>(`${assetPath(id)}/bindings`),
  putBinding:(id:string,key:string,value:Omit<TwinBinding,'propertyKey'>)=>request<TwinBinding>(`${assetPath(id)}/bindings/${encodeURIComponent(key)}`,{method:'PUT',body:JSON.stringify(value)}),
  deleteBinding:(id:string,key:string)=>request<void>(`${assetPath(id)}/bindings/${encodeURIComponent(key)}`,{method:'DELETE'}),
  rules:(id:string)=>request<TwinRule[]>(`${assetPath(id)}/rules`),
  putRule:(id:string,key:string,value:Omit<TwinRule,'propertyKey'>)=>request<TwinRule>(`${assetPath(id)}/rules/${encodeURIComponent(key)}`,{method:'PUT',body:JSON.stringify(value)}),
  deleteRule:(id:string,key:string)=>request<void>(`${assetPath(id)}/rules/${encodeURIComponent(key)}`,{method:'DELETE'}),
  state:(id:string)=>request<TwinState>(`${assetPath(id)}/state`),
  alerts:(id:string)=>request<TwinAlert[]>(`${assetPath(id)}/alerts?limit=50`),
};

export function useTwinState(id:string,enabled=true,intervalMs=3000,mode:SubscriptionMode='full'){
  const queryClient=useQueryClient();
  const clientKey=useId();
  const [,refresh]=useState(0);
  useEffect(()=>twinStateSocket.listen(()=>refresh(value=>value+1)),[]);
  useEffect(()=>enabled&&id?twinStateSocket.register(clientKey,id,mode,queryClient):undefined,[clientKey,id,mode,enabled,queryClient]);
  const live=twinStateSocket.isReady(id);
  const query=useQuery({
    queryKey:['twin-state',id],
    queryFn:()=>twinApi.state(id),
    enabled:enabled&&!!id,
    staleTime:0,
    refetchInterval:live?false:intervalMs,
    refetchIntervalInBackground:false,
    refetchOnWindowFocus:!live,
    retry:1,
  });
  return {state:query.data||null,error:query.error instanceof Error?query.error.message:'',live,connection:twinStateSocket.status};
}

export function useTwinAlerts(id:string,enabled=true){
  const query=useQuery({queryKey:['twin-alerts',id],queryFn:()=>twinApi.alerts(id),enabled:enabled&&!!id,refetchInterval:twinStateSocket.isReady(id)?false:5000,refetchIntervalInBackground:false});
  return {alerts:query.data||[],error:query.error instanceof Error?query.error.message:''};
}

export const twinDisplayValue=(entry:TwinValue|undefined)=>entry==null?'—':String(entry.value??'—');
export function twinSeverity(state:TwinState|null|undefined):'critical'|'warning'|'healthy'|'unknown'{
  if(!state||!Object.keys(state).length)return 'unknown';
  const active=Object.entries(state).filter(([key,item])=>/alert|alarm/i.test(key)&&(item?.value===true||item?.value==='alert'));
  if(active.some(([key])=>/critical|fault/i.test(key)))return 'critical';
  if(active.length)return 'warning';
  return 'healthy';
}
