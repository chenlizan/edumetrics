import type {SubmissionFile} from './submission-attachments';
import {request} from './http';
import type {Page} from './http';
import type {ReviewHistoryFilter} from './task-review-history';
export type IndividualReview={id:string;submissionId:string;action:Exclude<ReviewHistoryFilter,''>;createdAt:string;actor:string;name:string;studentNo:string;attachments?:SubmissionFile[];submittedNote:string;note:string;status:string;taskVersion:number;submittedVersion:number;version:number};
export const individualReviewHistory=(taskId:string,page:number,action:ReviewHistoryFilter)=>request<Page<IndividualReview>>(`/tasks/${encodeURIComponent(taskId)}/reviews/individual?page=${page}&action=${encodeURIComponent(action)}`);
