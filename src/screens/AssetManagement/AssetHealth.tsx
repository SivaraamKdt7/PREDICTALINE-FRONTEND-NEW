import { useEffect, useState } from 'react';
import { ArrowLeft, ChevronRight, Cpu } from 'lucide-react';
import { byId, kindOf } from '../../data';
import { getAssetHealth, type HealthSnapshot } from '../../services/assetHealthService';
import { useHierarchyAsset } from '../../api/hierarchy/queries';
import { useAssetTelemetry } from '../../services/telemetry/useAssetTelemetry';
import { useTwinAlerts, useTwinState, twinSeverity } from '../../api/twinState';
import SensorHealth from './SensorHealth';
import EquipmentHealth from './EquipmentHealth';
import GroupHealth from './GroupHealth';
import './assetHealth.css';

type Props={id:string;back:()=>void;select:(id:string)=>void;openTwin:(id:string)=>void};
export default function AssetHealth({id,back,select,openTwin}:Props){
  const [snapshot,setSnapshot]=useState<HealthSnapshot|null>(null);
  const [error,setError]=useState('');
  useEffect(()=>{let active=true;setSnapshot(null);setError('');getAssetHealth(id).then(result=>active&&setSnapshot(result)).catch(cause=>active&&setError(cause instanceof Error?cause.message:'Could not load health data.'));return()=>{active=false}},[id]);
  const node=snapshot?.node||byId(id);const parent=node?.parent?byId(node.parent):undefined;
  const assetId=node?.type==='Machine'?node.id:node?.type==='Sensor'&&parent?.type==='Machine'?parent.id:'';
  const assetQuery=useHierarchyAsset(assetId);
  const telemetry=useAssetTelemetry(assetQuery.data,node?.type==='Sensor'?node.id:undefined);
  const {state:twinState,error:twinError}=useTwinState(assetId,!!assetId);
  const {alerts:twinAlerts}=useTwinAlerts(assetId,!!assetId);
  const twinStatus=twinSeverity(twinState);
  const eventTimes=twinState?Object.values(twinState).map(item=>item.eventTime).filter((value):value is string=>!!value).sort():[];
  const lastTwinEvent=eventTimes[eventTimes.length-1];
  if(!node)return <div className="health-loading">Asset not found.</div>;
  return <div className="asset-detail"><div className="asset-crumb"><button onClick={back}><ArrowLeft size={15}/> Dashboard</button><ChevronRight size={13}/>{parent?.name||'NMDC'}<ChevronRight size={13}/><strong>{node.name}</strong></div><div className="asset-hero"><div className="asset-hero-icon"><Cpu size={34}/></div><div><div className="kicker">{snapshot?.kind==='sensor'?'SENSOR HEALTH':kindOf(node).toUpperCase()+' OVERVIEW'}</div><h1>{node.name}</h1><p>{parent?.name||'Enterprise root'} · {node.description||'Condition and connected signals'}</p></div><span className={'health-status '+(twinStatus==='unknown'?'no-data':twinStatus)}>{twinStatus==='unknown'?'No twin data':twinStatus}</span></div>{assetId&&<div className="telemetry-bar"><span className={'telemetry-connection '+(twinError?'disconnected':twinState?'connected':'connecting')}><i/>{twinError?'Twin State unavailable':twinState?'Twin State connected':'Waiting for twin state'}</span><span>Last state event: {lastTwinEvent?new Date(lastTwinEvent).toLocaleString():'Waiting for data'}</span><span>MQTT history: {telemetry.connection==='connected'?'connected':telemetry.connection}</span>{telemetry.connectionError&&<span className="telemetry-error" title={telemetry.connectionError}>History: {telemetry.connectionError}</span>}</div>}{twinError&&<p className="health-error" role="alert">{twinError}</p>}{assetQuery.isError&&<p className="health-error" role="alert">{assetQuery.error.message}</p>}{error&&<p className="health-error" role="alert">{error}</p>}{!snapshot&&!error?<div className="health-loading">Loading health view…</div>:snapshot?.kind==='sensor'?<SensorHealth snapshot={snapshot} detail={assetQuery.data} telemetry={telemetry} twinState={twinState} twinAlerts={twinAlerts} onSelect={select} onOpenTwin={openTwin}/>:snapshot?.kind==='equipment'?<EquipmentHealth snapshot={snapshot} detail={assetQuery.data} telemetry={telemetry} twinState={twinState} twinAlerts={twinAlerts} onSelect={select} onOpenTwin={openTwin}/>:snapshot?.kind==='group'?<GroupHealth snapshot={snapshot} onSelect={select} onOpenTwin={openTwin}/>:null}</div>;
}


