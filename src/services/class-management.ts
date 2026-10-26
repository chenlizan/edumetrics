import {request} from './http';
import type {Page} from './http';
export type ClassProfile={foundedOn:string|null;motto:string;description:string};
export type LearningGroup={id:string;name:string;studentIds:string[]};
export type SeatAssignment={studentId:string;row:number;column:number};
export type Seating={rows:number;columns:number;assignments:SeatAssignment[]};
export type ClassManagement={classId:string;className:string;version:number;rosterToken:string;updatedAt:string|null;profile:ClassProfile;groups:LearningGroup[];seats:Seating;students:{id:string;name:string;studentNo:string;risk:string}[]};
export type ManagementAction='profile'|'groups'|'seats';
export type ClassChange={id:string;version:number;action:ManagementAction;actor:string;reason:string;createdAt:string};
export type ManagementSave={expectedVersion:number;rosterToken:string;requestId:string;reason:string}&({profile:ClassProfile}|{groups:LearningGroup[]}|{seats:Seating});
export const classManagement={
 get:(id:string)=>request<ClassManagement>(`/class-management/${id}`),
 save:(id:string,action:ManagementAction,body:ManagementSave)=>request<ClassManagement>(`/class-management/${id}/${action}`,{method:'PUT',body:JSON.stringify(body)}),
 events:(id:string,page:number)=>request<Page<ClassChange>>(`/class-management/${id}/events?page=${page}`),
};
