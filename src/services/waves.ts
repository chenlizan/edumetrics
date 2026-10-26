import { params, request } from "./http";
import type { Page } from "./http";
export type WaveConfig = {
  code: string;
  name: string;
  kind: string;
  startsAt: string;
  endsAt: string;
  stages: string[];
  schoolIds: string[];
  note: string;
  assessmentMode: "fixed" | "indicators";
  indicatorVersionId: string | null;
};
export type WaveRow = Omit<WaveConfig, "endsAt"> & {
  id: string;
  endsAt: string | null;
  academicYear: number;
  status: string;
  version: number;
  legacy: boolean;
  owner: string;
  targetStudents: number;
  completedStudents: number;
  targetSchools: number;
  coveredSchools: number;
  completionRate: number | null;
  coverageRate: number | null;
  closeReason: string;
  indicatorVersionName: string | null;
  schools?: { id: string; name: string }[];
};
export type WavePreview = {
  token: string;
  targetStudents: number;
  targetSchools: number;
  excludedMissingStage: number;
  indicatorVersionName: string | null;
  assessmentMode: "fixed" | "indicators";
  indicatorVersionId: string | null;
  schools: { id: string; name: string; students: number }[];
};
export type WaveSummary = {
  total: number;
  draft: number;
  published: number;
  closed: number;
  completionRate: number | null;
  academicYears: number[];
};
export type WaveSchool = {
  id: string;
  name: string;
  targetStudents: number;
  completedStudents: number;
  completionRate: number | null;
};
export type WaveEvent = {
  id: string;
  actor: string;
  action: string;
  version: number;
  createdAt: string;
  changes: {
    before: Record<string, unknown> | null;
    after: Record<string, unknown>;
  };
};
export type WaveQuery = Record<string, string | number | undefined>;
const send = <T>(path: string, body: unknown, method = "POST") =>
  request<T>(`/waves${path}`, { method, body: JSON.stringify(body) });
export const waves = {
  list: (q: WaveQuery) => request<Page<WaveRow>>(`/waves?${params(q)}`),
  summary: (q: WaveQuery) =>
    request<WaveSummary>(`/waves/summary?${params(q)}`),
  schedule: (academicYear: number) =>
    request<WaveRow[]>(`/waves/schedule?${params({ academicYear })}`),
  detail: (id: string) => request<WaveRow>(`/waves/${id}`),
  schools: (id: string, page = 1) =>
    request<Page<WaveSchool>>(
      `/waves/${id}/schools?${params({ page, size: 20 })}`,
    ),
  events: (id: string, page = 1) =>
    request<Page<WaveEvent>>(
      `/waves/${id}/events?${params({ page, size: 20 })}`,
    ),
  create: (cfg: WaveConfig) => send<WaveRow>("", cfg),
  edit: (row: WaveRow, cfg: WaveConfig) =>
    send<WaveRow>(
      `/${row.id}`,
      { ...cfg, expectedVersion: row.version },
      "PATCH",
    ),
  copy: (row: WaveRow, cfg: WaveConfig) =>
    send<WaveRow>(`/${row.id}/copy`, { ...cfg, expectedVersion: row.version }),
  preview: (row: WaveRow, configuration?: WaveConfig) =>
    send<WavePreview>(`/${row.id}/preview`, {
      expectedVersion: row.version,
      configuration,
    }),
  publish: (row: WaveRow, token: string, configuration?: WaveConfig) =>
    send<WaveRow>(`/${row.id}/${configuration ? "configure" : "publish"}`, {
      expectedVersion: row.version,
      token,
      configuration,
    }),
  close: (row: WaveRow, reason: string) =>
    send<WaveRow>(`/${row.id}/close`, { expectedVersion: row.version, reason }),
};
