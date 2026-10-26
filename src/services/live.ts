import { download, params, request } from "./http";
import type { Result } from "./indicators";
import type { Page } from "./http";

export type LiveRow = { id: string; name: string; [key: string]: unknown };
export type Summary = {
  students: number;
  classes: number;
  schools: number;
  riskStudents: number;
  openCases: number;
  scoreGroups: {
    name: string;
    assessmentMode: string;
    indicatorVersionId: string | null;
    count: number;
    averageScore: number;
  }[];
  averageScore: number | null;
  approvalRate: number;
  unreadMessages: number;
  today: string;
};
export type TaskRow = LiveRow & {
  kind: "report" | "growth" | "work";
  status: string;
  dueDate: string;
  schoolId: string;
  classId?: string;
  version: number;
  note: string;
};
export type SubmissionRow = LiveRow & {
  assignmentId: string;
  status: string;
  version: number;
  studentId?: string;
  classId: string;
  note: string;
  reviewNote: string;
};
export type CaseRow = LiveRow & {
  studentId: string;
  status: string;
  version: number;
  owner: string;
  dueDate: string;
  plan: string;
  note: string;
  history: string;
};
export type StudentRow = LiveRow & {
  sid: string;
  school: string;
  class: string;
  classId: string;
  schoolId: string;
  grade: string;
  stage: string;
  risk: string;
  score: number | null;
  assessmentHistory: string;
};
export type MessageRow = LiveRow & {
  threadId: string;
  createdAt: string;
  senderId: string;
  recipientId: string;
  note: string;
  date: string;
  status: string;
};
export type ThreadRow = { id: string; studentId: string; teacherId: string };
export type AssessmentPoint = {
  waveId: string;
  label: string;
  score: number | null;
  scores: (number | null)[];
  subjects: (number | null)[];
  assessmentMode?: string;
  indicatorVersionId?: string;
  indicatorVersionName?: string;
  indicatorResult?: Result;
};
export type ImportPreview = {
  batchId: string;
  kind: string;
  count: number;
  errors: { row: number; column: string; message: string }[];
  preview: Record<string, string>[];
};

export const live = {
  list<T>(
    resource: string,
    query: Record<string, string | number | undefined> = {},
  ) {
    return request<Page<T>>(`/${resource}?${params(query)}`);
  },
  detail<T>(resource: string, id: string) {
    return request<T>(`/${resource}/${encodeURIComponent(id)}`);
  },
  summary(query: Record<string, string | number | undefined> = {}) {
    return request<Summary>(`/summary?${params(query)}`);
  },
  assessments(studentId: string) {
    return request<AssessmentPoint[]>(
      `/students/${encodeURIComponent(studentId)}/assessments`,
    );
  },
  createTask(input: Record<string, unknown>) {
    return request<TaskRow>("/tasks", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },
  transitionTask(id: string, input: Record<string, unknown>) {
    return request<LiveRow>(`/tasks/${encodeURIComponent(id)}/transition`, {
      method: "POST",
      body: JSON.stringify(input),
    });
  },
  createCase(input: Record<string, unknown>) {
    return request<CaseRow>("/cases", {
      method: "POST",
      body: JSON.stringify(input),
    });
  },
  transitionCase(id: string, input: Record<string, unknown>) {
    return request<CaseRow>(`/cases/${encodeURIComponent(id)}/transition`, {
      method: "POST",
      body: JSON.stringify(input),
    });
  },
  threads() {
    return request<ThreadRow[]>("/threads");
  },
  createThread(studentId: string) {
    return request<ThreadRow>(`/threads?${params({ studentId })}`, {
      method: "POST",
    });
  },
  messages(threadId: string, page = 1) {
    return request<Page<MessageRow>>(
      `/threads/${encodeURIComponent(threadId)}/messages?${params({ page, size: 100 })}`,
    );
  },
  sendMessage(threadId: string, text: string) {
    return request<MessageRow>(
      `/threads/${encodeURIComponent(threadId)}/messages`,
      { method: "POST", body: JSON.stringify({ text }) },
    );
  },
  markRead(threadId: string) {
    return request(`/threads/${encodeURIComponent(threadId)}/read`, {
      method: "POST",
    });
  },
  createUser(input: Record<string, unknown>) {
    return request("/users", { method: "POST", body: JSON.stringify(input) });
  },
  resetPassword(id: string, password: string) {
    return request(`/users/${encodeURIComponent(id)}/reset-password`, {
      method: "POST",
      body: JSON.stringify({ password }),
    });
  },
  async previewImport(kind: string, file: File) {
    const data = new FormData();
    data.append("file", file);
    return request<ImportPreview>(`/imports/preview?${params({ kind })}`, {
      method: "POST",
      body: data,
    });
  },
  commitImport(batchId: string) {
    return request("/imports/commit", {
      method: "POST",
      body: JSON.stringify({ batchId }),
    });
  },
  template(kind: string) {
    return download(`/imports/template/${kind}`, `${kind}-template.csv`);
  },
  exportStudents(query: Record<string, string | number | undefined>) {
    return download(`/exports/students.csv?${params(query)}`, "students.csv");
  },
};
