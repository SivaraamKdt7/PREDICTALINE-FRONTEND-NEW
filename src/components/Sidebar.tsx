import { useDeferredValue, useEffect, useState, type CSSProperties } from 'react';
import { Activity, Boxes, Building2, ChevronDown, ChevronLeft, ChevronRight, ChevronsDownUp, ChevronsUpDown, CircleCheck, Cog, Cpu, Factory, Filter, Gauge, Layers3, MapPin, Plus, Search, Thermometer, Workflow, X, Zap } from 'lucide-react';
import { assetPath, assets, byId, kindOf, parentTypes, type Asset, type HierarchyKind } from '../data';
import { getDerivedStatus } from '../services/assetHealthService';
import { useHierarchy } from '../api/hierarchy/queries';
import { apiErrorText } from '../api/application/client';
import './hierarchyCollapse.css';

type Props = { selected: string; onSelect: (id: string) => void; onAdd: (kind:HierarchyKind|'MQTT Topic') => void; open: boolean; onClose: () => void };
const nodeIcon=(asset:Asset)=>{
  if(asset.type==='Sensor')return /temp/i.test(asset.sensorType||asset.name)?Thermometer:/press/i.test(asset.sensorType||asset.name)?Gauge:/current|battery/i.test(asset.sensorType||asset.name)?Zap:Activity;
  return asset.type==='Plant'?Building2:asset.type==='Site'?MapPin:asset.type==='Area'?Factory:asset.type==='Line'?Workflow:asset.type==='Machine'?Cpu:asset.type==='Component'?Cog:Boxes;
};
const addItems:{kind:HierarchyKind;icon:typeof Building2}[]=[{kind:'Enterprise',icon:Building2},{kind:'Site',icon:MapPin},{kind:'Area',icon:Factory},{kind:'Work Center',icon:Workflow},{kind:'Asset',icon:Cpu}];
const descendants = (asset: Asset): Asset[] => (asset.children||[]).flatMap(id=>{const child=byId(id);return child?[child,...descendants(child)]:[]});
const matches = (asset:Asset, query:string, alertOnly:boolean):boolean => {
  const text=(asset.name+' '+(asset.topic||'')).toLowerCase();
  return (!query||text.includes(query.toLowerCase()))&&(!alertOnly||asset.health!=='Healthy');
};
type PathEdge={depth:number;from:number;to:number};
function Row({asset,depth,selected,onSelect,expanded,toggle,query,alertOnly,selectedPath,orderIndex,pathEdges,allowedIds}:{asset:Asset;depth:number;selected:string;onSelect:(id:string)=>void;expanded:Set<string>;toggle:(id:string)=>void;query:string;alertOnly:boolean;selectedPath:string[];orderIndex:Map<string,number>;pathEdges:PathEdge[];allowedIds?:Set<string>}) {
  const children=(asset.children||[]).map(byId).filter((a):a is Asset=>!!a);
  const visible=allowedIds ? allowedIds.has(asset.id) : matches(asset,query,alertOnly)||descendants(asset).some(a=>matches(a,query,alertOnly));
  if(!visible)return null;
  const isExpanded=expanded.has(asset.id)||Boolean(query)||alertOnly;
  const Icon=nodeIcon(asset);
  const health=getDerivedStatus(asset);
  const rowIndex=orderIndex.get(asset.id)??-1;
  const activeColumns=pathEdges.filter(edge=>rowIndex>edge.from&&rowIndex<=edge.to&&depth>=edge.depth);
  return <><div className={'hierarchy-row '+(selected===asset.id?'selected':'')+(selectedPath.includes(asset.id)?' in-path':'')} data-depth={depth} style={{paddingLeft:8+depth*12,'--depth':depth} as CSSProperties}>
    {activeColumns.map(edge=><span key={edge.depth} className="hierarchy-active-guides" style={{left:4+(edge.depth-1)*12,width:12}} aria-hidden="true"/>)}
    <button className="hierarchy-expand" onClick={()=>toggle(asset.id)} aria-label={(isExpanded?'Collapse ':'Expand ')+asset.name}>{children.length?(isExpanded?<ChevronDown size={13}/>:<ChevronRight size={13}/>):<span/>}</button>
    <button className="hierarchy-select" onClick={()=>onSelect(asset.id)} title={`${kindOf(asset)} · ${asset.topic||asset.name}`}><Icon className={'hierarchy-node-icon '+asset.type.toLowerCase()} size={15}/><span>{asset.name}</span></button>
    <i className={'status-dot '+health.toLowerCase().replace(' ','-')} title={health}/>
  </div>{isExpanded&&children.map(child=><Row key={child.id} asset={child} depth={depth+1} selected={selected} onSelect={onSelect} expanded={expanded} toggle={toggle} query={query} alertOnly={alertOnly} selectedPath={selectedPath} orderIndex={orderIndex} pathEdges={pathEdges} allowedIds={allowedIds}/>)}</>;
}
export default function SidebarNew({selected,onSelect,onAdd,open,onClose}:Props) {
  const [collapsed,setCollapsed]=useState(false);
  const [query,setQuery]=useState('');
  const search=useDeferredValue(query.trim());
  const hierarchy=useHierarchy('',search);
  const [alertOnly,setAlertOnly]=useState(false);
  const [menu,setMenu]=useState(false);
  const [addError,setAddError]=useState('');
  const [expanded,setExpanded]=useState(new Set(['plant','site','production','line1','crusher','motor','bearing']));
  const branchIds=assets.filter(a=>a.children?.length).map(a=>a.id);
  const toggle=(id:string)=>setExpanded(prev=>{const next=new Set(prev);next.has(id)?next.delete(id):next.add(id);return next});
  const selectedAsset=byId(selected);
  const requestAdd=(kind:HierarchyKind)=>{
    if(kind!=='Enterprise'&&(!selectedAsset||!parentTypes[kind].includes(selectedAsset.type))){
      const allowed=parentTypes[kind].map(type=>type==='Plant'?'Enterprise':type==='Line'?'Work Center':type).join(' or ');
      setAddError('Select a '+allowed+' in the hierarchy before adding '+kind+'.');return;
    }
    setAddError('');onAdd(kind);setMenu(false);onClose();
  };
  const selectedPath=selectedAsset?assetPath(selectedAsset).map(node=>node.id):[];
  const plants=(hierarchy.data||[]).map(node=>byId(node.id)).filter((node):node is Asset=>!!node);
  const allowedIds=search?new Set<string>():undefined;
  if(allowedIds){const collect=(nodes:typeof hierarchy.data)=>nodes?.forEach(node=>{allowedIds.add(node.id);collect(node.children)});collect(hierarchy.data)}
  const ordered:string[]=[];
  const walk=(node:Asset)=>{ordered.push(node.id);(node.children||[]).map(byId).filter((child):child is Asset=>!!child).forEach(walk)};
  plants.forEach(walk);
  const orderIndex=new Map(ordered.map((id,index)=>[id,index]));
  const pathEdges:PathEdge[]=selectedPath.slice(1).map((id,index)=>({depth:index+1,from:orderIndex.get(selectedPath[index])??-1,to:orderIndex.get(id)??-1}));
  useEffect(()=>{if(selectedAsset)setExpanded(previous=>new Set([...previous,...assetPath(selectedAsset).map(node=>node.id)]))},[selected,selectedAsset]);
  return <><div className={'sidebar-backdrop '+(open?'show':'')} onClick={onClose}/><aside className={'sidebar hierarchy-sidebar '+(open?'open':'')+(collapsed?' hierarchy-collapsed':'')}>
    <div className="hierarchy-header"><div><Layers3 size={17}/><strong>Asset Hierarchy</strong></div><button type="button" className="hierarchy-collapse-toggle" onClick={()=>setCollapsed(value=>!value)} aria-label={collapsed?'Open asset hierarchy':'Close asset hierarchy'} aria-expanded={!collapsed} title={collapsed?'Open asset hierarchy':'Close asset hierarchy'}>{collapsed?<ChevronRight size={17}/>:<ChevronLeft size={17}/>}</button><button className="icon-button mobile-only" onClick={onClose} aria-label="Close hierarchy"><X size={17}/></button></div>
    <div className="hierarchy-tools"><div className="search-box"><Search size={14}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search assets, sensors..."/></div><button className={'icon-button '+(alertOnly?'active':'')} onClick={()=>setAlertOnly(!alertOnly)} title="Show assets needing attention"><Filter size={15}/></button><div className="hierarchy-add-wrap"><button className="add-small" aria-label="Add to hierarchy" aria-expanded={menu} onClick={()=>{setMenu(!menu);setAddError('')}}><Plus size={16}/></button>{menu&&<div className="hierarchy-add-menu"><strong>Existing enterprises</strong>{plants.map(plant=><button key={plant.id} onClick={()=>{onSelect(plant.id);setMenu(false);onClose()}}><Building2 size={15}/> {plant.name}</button>)}<div className="menu-divider"/><strong>Add to hierarchy</strong>{addItems.map(({kind,icon:Icon})=><button key={kind} onClick={()=>requestAdd(kind)}><Icon size={15}/> Add {kind}</button>)}<div className="menu-divider"/><button onClick={()=>{setExpanded(new Set(branchIds));setMenu(false)}}><ChevronsUpDown size={15}/> Expand all</button><button onClick={()=>{setExpanded(new Set());setMenu(false)}}><ChevronsDownUp size={15}/> Collapse all</button>{addError&&<p className="hierarchy-add-error" role="alert">{addError}</p>}</div>}</div></div>
    <div className="hierarchy-meta"><span>{assets.length} nodes · {assets.filter(a=>a.type==='Sensor').length} sensors</span><span>{alertOnly?'Needs attention':'All assets'}</span></div>
    <div className="tree hierarchy-tree">{hierarchy.isPending?<p className="hierarchy-add-error">Loading hierarchy…</p>:hierarchy.isError?<p className="hierarchy-add-error" role="alert">{apiErrorText(hierarchy.error)}</p>:plants.length?plants.map(plant=><Row key={plant.id} asset={plant} depth={0} selected={selected} onSelect={id=>{onSelect(id);onClose()}} expanded={expanded} toggle={toggle} query={query} alertOnly={alertOnly} selectedPath={selectedPath} orderIndex={orderIndex} pathEdges={pathEdges} allowedIds={allowedIds}/>):<p className="hierarchy-add-error">{search?'No matching assets.':'No hierarchy yet. Use + to add an enterprise.'}</p>}</div>
    <div className="hierarchy-footer"><div className="hierarchy-selection"><small>SELECTED NODE</small><strong>{selectedAsset?.name||'NMDC'}</strong><span>{selectedAsset?kindOf(selectedAsset):'Enterprise'} · {selectedAsset?getDerivedStatus(selectedAsset):'No data'}</span></div><div className="broker"><span className="status-dot healthy"/><strong>Your Broker</strong><span>Connected</span><CircleCheck size={14}/></div></div>
  </aside></>;
}
