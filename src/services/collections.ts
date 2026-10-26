import { params, request } from "./http";
import type { Page } from "./http";
export type CollectionConfig = {
  name: string;
  note: string;
  waveId: string;
  startsAt: string;
  endsAt: string;
  schoolIds: string[];
  stages: string[];
};
export type Counts = {
  classCount: number;
  submittedClasses: number;
  approvedClasses: number;
  pendingClasses: number;
  returnedClasses: number;
  completionRate: number | null;
};
export type CollectionRow = CollectionConfig &
  Counts & {
    id: string;
    status: string;
    version: number;
    legacy: boolean;
    owner: string;
    ownerRole: string;
    manageable: boolean;
    wave: string;
    waveStatus: string;
    assessmentMode: string;
    assessmentCompletionRate: number | null;
    studentCount: number | null;
    schoolCount: number;
    completedSchools: number;
    schoolTaskId: string | null;
    schoolVersion: number | null;
    overdue: boolean;
    closeReason: string;
  };
export type Summary = {
  taskCount: number;
  schoolTaskCount: number;
  completedSchools: number;
  pendingClasses: number;
  returnedClasses: number;
  completionRate: number | null;
};
export type Preview = {
  token: string;
  schoolCount: number;
  classCount: number;
  studentCount: number;
  errors: string[];
  warnings: string[];
  schools: {
    id: string;
    name: string;
    studentCount: number;
    classCount: number;
  }[];
};
export type ClassRecord = {
  id: string;
  taskId: string;
  class: string;
  school: string;
  stage: string;
  grade: string;
  status: string;
  version: number;
  studentCount: number | null;
  submittedAt: string | null;
  reviewedAt: string | null;
  note: string;
  reviewNote: string;
  writable: boolean;
};
export type Progress = Counts & {
  id: string;
  name: string;
  studentCount: number | null;
  unassignedClasses: number;
  taskId: string | null;
  version: number | null;
  status: string;
  submittedAt: string | null;
};
export type CollectionEvent = {
  id: string;
  actor: string;
  action: string;
  createdAt: string;
  changes: Record<string, unknown>;
};
export type Batch = {
  id: string;
  actor: string;
  kind: string;
  status: string;
  rowCount: number;
  errorCount: number | null;
  traceable: boolean;
  createdAt: string;
};
export type Issue = { row: number; column: string; message: string };
export type Filters = {
  q: string;
  year: string;
  waveId: string;
  schoolId: string;
  stage: string;
  status: string;
  overdue: string;
};
const write = <T>(path: string, body: unknown, method = "POST") =>
  request<T>(path, { method, body: JSON.stringify(body) });
export const collections = {
  list: (filters: Filters, page = 1) =>
    request<Page<CollectionRow>>(
      `/collection-tasks?${params({ ...filters, page, size: 20 })}`,
    ),
  summary: (filters: Filters) =>
    request<Summary>(`/collection-tasks/summary?${params(filters)}`),
  detail: (id: string) => request<CollectionRow>(`/collection-tasks/${id}`),
  create: (body: CollectionConfig) =>
    write<CollectionRow>("/collection-tasks", body),
  edit: (id: string, body: CollectionConfig, expectedVersion: number) =>
    write<CollectionRow>(
      `/collection-tasks/${id}`,
      { ...body, expectedVersion },
      "PATCH",
    ),
  preview: (id: string, expectedVersion: number) =>
    write<Preview>(`/collection-tasks/${id}/publish-preview`, {
      expectedVersion,
    }),
  publish: (id: string, expectedVersion: number, token: string) =>
    write<CollectionRow>(`/collection-tasks/${id}/publish`, {
      expectedVersion,
      token,
    }),
  close: (id: string, expectedVersion: number, reason: string) =>
    write<CollectionRow>(`/collection-tasks/${id}/close`, {
      expectedVersion,
      reason,
    }),
  classes: (id: string, page = 1, status = "") =>
    request<Page<ClassRecord>>(
      `/collection-tasks/${id}/classes?${params({ page, size: 20, status })}`,
    ),
  progress: (id: string, group: string, page = 1) =>
    request<Page<Progress>>(
      `/collection-tasks/${id}/progress?${params({ group, page, size: 20 })}`,
    ),
  events: (id: string, page = 1) =>
    request<Page<CollectionEvent>>(
      `/collection-tasks/${id}/events?${params({ page, size: 20 })}`,
    ),
  eligibleWaves: (q: string, page: number) =>
    request<Page<{ id: string; name: string }>>(
      `/collection-options/waves?${params({ q, page, size: 20 })}`,
    ),
  eligibleSchools: (waveId: string, q: string, page: number) =>
    request<Page<{ id: string; name: string }>>(
      `/collection-options/schools?${params({ waveId, q, page, size: 20 })}`,
    ),
  batches: (waveId: string, page = 1) =>
    request<
      Page<Batch> & {
        summary: {
          batchCount: number;
          committedBatches: number;
          errorCount: number;
          untraceableBatches: number;
        };
      }
    >(`/imports/batches?${params({ waveId, page, size: 20 })}`),
  issues: (id: string, page = 1) =>
    request<Page<Issue> & { traceable: boolean }>(
      `/imports/batches/${id}/issues?${params({ page, size: 20 })}`,
    ),
};
