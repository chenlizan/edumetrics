import {download,params,request} from './http';
export type GovernanceFilters={domain:string;waveId:string;issueType:string;status:string;severity:string;q:string};
export const defaultGovernanceFilters:GovernanceFilters={domain:'',waveId:'',issueType:'',status:'',severity:'',q:''};
export type MetadataField={id:string;name:string;label:string;entity:string;attr:string;domain:string;type:string;required:boolean;repairable:boolean;custom:boolean;source:string;missing:string;owner:string;description:string;wave:string};
export type QualityRule={id:string;fieldKey:string;name:string;checkType:string;severity:string;config:{min?:number;max?:number};enabled:boolean;version:number;builtin:boolean;domain:string};
export type QualityIssue={id:string;ruleId:string;entity:string;entityId:string;domain:string;waveId:string;fieldKey:string;type:string;severity:string;label:string;description:string;observed:{value:unknown};status:string;version:number;firstSeen:string;lastSeen:string;repairable:boolean};
export type GovernanceEvent={id:string;revision:number;action:string;targetId:string;note:string;actor:string;createdAt:string;changes?:Record<string,unknown>};
export type GovernanceRun={id:string;revision:number;createdAt:string;snapshot:{records:number;ruleCount:number;issueCount:number;types:{type:string;records:number;issues:number;rate:number|null}[];ruleVersions:{id:string;version:number;name:string}[];method:string;domain:string;waveId:string}};
export type MappingSummary={kind:string;name:string;total:number;mapped:number;rate:number|null};
export type RepairPreview={id:string;revision:number;changes:{issueId:string;version:number;entity:string;entityId:string;fieldKey:string;label:string;before:string;after:string}[];skipped:{id:string;label:string;reason:string}[];expiresAt:string};
export type GovernancePage<T>={items:T[];total:number;page:number;size:number};
export type GovernanceOverview={metadata:MetadataField[];rules:QualityRule[];issues:GovernancePage<QualityIssue>;mappings:MappingSummary[];events:GovernancePage<GovernanceEvent>;runs:GovernanceRun[];revision:number;asOf:string;method:string;summary:{metadata:number;rules:number;issues:number;mappingTotal:number;mapped:number;mappingRate:number|null}};
export const governanceApi={
 options:()=>request<{domains:{id:string;name:string}[];waves:{id:string;name:string;mode:string}[];types:string[];statuses:string[]}>('/governance/options'),
 overview:(f:GovernanceFilters,page:number)=>request<GovernanceOverview>(`/governance/overview?${params({...f,page})}`),
 scan:(domain:string,waveId:string,expectedRevision:number)=>request<GovernanceRun>('/governance/scans',{method:'POST',body:JSON.stringify({domain,waveId,expectedRevision})}),
 createRule:(body:Record<string,unknown>)=>request('/governance/rules',{method:'POST',body:JSON.stringify(body)}),
 ruleStatus:(id:string,body:Record<string,unknown>)=>request(`/governance/rules/${encodeURIComponent(id)}/status`,{method:'POST',body:JSON.stringify(body)}),
 issue:(id:string)=>request<{issue:QualityIssue;rule:QualityRule|null;field:MetadataField;events:GovernancePage<GovernanceEvent>}>(`/governance/issues/${encodeURIComponent(id)}`),
 issueAction:(id:string,body:Record<string,unknown>)=>request(`/governance/issues/${encodeURIComponent(id)}/actions`,{method:'POST',body:JSON.stringify(body)}),
 previewRepair:(f:GovernanceFilters,issueIds:string[],fields:string[])=>request<RepairPreview>('/governance/repairs/preview',{method:'POST',body:JSON.stringify({...f,issueIds,fields})}),
 commitRepair:(id:string)=>request<{count:number}>(`/governance/repairs/${encodeURIComponent(id)}/commit`,{method:'POST'}),
 mappings:(kind:string,f:GovernanceFilters,page:number,q='')=>request<GovernancePage<{id:string;name:string;key:string;unique:boolean;status:string}>&{summary:MappingSummary}>(`/governance/mappings?${params({...f,q,kind,page})}`),
 events:(page:number)=>request<GovernancePage<GovernanceEvent>>(`/governance/events?${params({page})}`),
 event:(id:string)=>request<GovernanceEvent>(`/governance/events/${encodeURIComponent(id)}`),
 csv:(f:GovernanceFilters,selected:string[])=>download(`/governance/export.csv?${params({...f,selected:selected.join(',')})}`,'数据治理问题.csv'),
 report:(f:GovernanceFilters)=>download(`/governance/export.html?${params(f)}`,'区域数据治理报告.html'),
};
