import { request } from "./http";
import type { UserIdentity, RoleId } from "./auth";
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
