import { request } from "./http";
import type { UserIdentity, RoleId } from "./auth";
export const SCHOOL_TYPES = ["公办", "民办", "其他"] as const;
export const SCHOOL_IMPORT_HELP = "模板列：school_code（学校编码）、name（学校名称）、stage（学段）、school_type（学校类型）。类型可填公办、民办、其他；缺列或留空保留原类型，新学校留空为未录入；填写“未录入”可清空原类型。旧三列模板仍可使用。";
export const SCHOOL_IMPORT_LABELS: Record<string, string> = {
  school_code: "学校编码", name: "学校名称", stage: "学段", school_type: "学校类型",
};
export type AccountRow = UserIdentity & {
  active: boolean;
  version: number;
  classes: { id: string; name: string }[];
  studentName: string | null;
  studentNo: string | null;
};
export type SettingsSummary = {
  total: number;
  active: number;
  inactive: number;
  schools: number;
  roles: Record<RoleId, { total: number; active: number; inactive: number }>;
};
export type AuditRow = {
  id: string;
  actorName: string;
  action: string;
  targetId: string;
  createdAt: string;
};
export type SchoolCatalog = {
  totalSchools: number;
  regions: { id: string; name: string; schools: number; students: number }[];
  stages: { name: string; schools: number; students: number }[];
  schoolTypes: {
    available: true;
    options: string[];
    unclassified: number;
    items: { name: string; schools: number; students: number }[];
  };
};
export type AccountInput = {
  account: string;
  name: string;
  password: string;
  role: RoleId;
  schoolId: string | null;
  classIds: string[];
  studentId: string | null;
};
export const settings = {
  summary: () => request<SettingsSummary>("/settings/summary"),
  schoolCatalog: () => request<SchoolCatalog>("/settings/school-catalog"),
  create: (input: AccountInput) =>
    request<AccountRow>("/users", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  edit: (row: AccountRow, name: string, classIds?: string[]) =>
    request<AccountRow>(`/users/${encodeURIComponent(row.id)}`, {
      method: "PATCH",
      body: JSON.stringify({ name, classIds, expectedVersion: row.version }),
    }),
  status: (row: AccountRow) =>
    request<AccountRow>(`/users/${encodeURIComponent(row.id)}/status`, {
      method: "POST",
      body: JSON.stringify({
        active: !row.active,
        expectedVersion: row.version,
      }),
    }),
  reset: (id: string, password: string) =>
    request<{ ok: boolean }>(
      `/users/${encodeURIComponent(id)}/reset-password`,
      { method: "POST", body: JSON.stringify({ password }) },
    ),
};
