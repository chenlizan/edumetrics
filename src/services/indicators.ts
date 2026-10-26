import { download, params, request } from "./http";
import type { Page } from "./http";
export type Entity =
  | "indicators"
  | "indicator-themes"
  | "indicator-dimensions"
  | "indicator-tools";
export type Config = {
  id: string;
  code: string;
  name: string;
  status: string;
  version: number;
  updatedAt: string;
  category: string;
  themeId: string | null;
  dimensionId: string | null;
  toolId: string | null;
  stages: string[];
  dimensionCount?: number;
  indicatorCount?: number;
  themeName?: string;
  dimensionName?: string;
  toolName?: string;
  ownerName?: string;
  ownerId: string | null;
  department: string;
  measurement: string;
  frequency: string;
  definition: string;
  source: string;
  scoringNote: string;
  usage: string;
  dataType: string;
  lower: string;
  upper: string;
  direction: string;
  weight: string;
  options: string[];
  toolType: string;
  questionCount: number;
  note: string;
};
export type ConfigInput = Omit<
  Config,
  | "id"
  | "version"
  | "updatedAt"
  | "dimensionCount"
  | "indicatorCount"
  | "themeName"
  | "dimensionName"
  | "toolName"
  | "ownerName"
>;
export type Snapshot = {
  indicators: Config[];
  themes: Config[];
  dimensions: Config[];
  tools: Config[];
};
export type IndicatorVersion = {
  id: string;
  code: string;
  name: string;
  revision: number;
  note: string;
  actor: string;
  createdAt: string;
  indicatorCount: number;
  snapshot?: Snapshot;
};
export type Publication = {
  code: string;
  name: string;
  note: string;
  expectedVersion: number;
};
export type IndicatorQuery = Record<string, string | number | undefined>;
export type IndicatorSummary = {
  total: number;
  core: number;
  monthlyUpdated: number;
  tools: number;
  themes: number;
  revision: number;
};
export type ResultItem = {
  code: string;
  name: string;
  category: string;
  themeId: string;
  raw: string | null;
  standardScore: number | null;
};
export type Result = {
  items: ResultItem[];
  themes: { id: string; name: string; score: number | null; weight: string }[];
  score: number | null;
  filledCore: number;
  requiredCore: number;
  complete: boolean;
  valid: boolean;
};
export type StudentResult = Result & {
  id: string;
  name: string;
  studentNo: string;
  school: string;
  stage: string;
  version: number;
};
export type ResultsPage = Page<StudentResult> & {
  indicatorVersion: IndicatorVersion;
  wave: { id: string; name: string; status: string };
};
export type ResultWave = {
  id: string;
  name: string;
  code: string;
  status: string;
  indicatorVersionId: string;
};
const send = <T>(path: string, body: unknown, method = "POST") =>
  request<T>(path, { method, body: JSON.stringify(body) });
export const indicators = {
  list: (entity: Entity, q: IndicatorQuery = {}) =>
    request<Page<Config>>(`/${entity}?${params(q)}`),
  detail: (entity: Entity, id: string) =>
    request<Config>(`/${entity}/${encodeURIComponent(id)}`),
  create: (entity: Entity, cfg: ConfigInput) => send<Config>(`/${entity}`, cfg),
  edit: (entity: Entity, row: Config, cfg: ConfigInput) =>
    send<Config>(
      `/${entity}/${row.id}`,
      { ...cfg, expectedVersion: row.version },
      "PATCH",
    ),
  status: (entity: Entity, row: Config, status: string) =>
    send<Config>(`/${entity}/${row.id}/status`, {
      status,
      expectedVersion: row.version,
    }),
  summary: (q: IndicatorQuery) =>
    request<IndicatorSummary>(`/indicators/summary?${params(q)}`),
  owners: (q: IndicatorQuery) =>
    request<Page<{ id: string; name: string; account: string }>>(
      `/indicators/owners?${params(q)}`,
    ),
  versions: (q: IndicatorQuery = {}) =>
    request<Page<IndicatorVersion>>(`/indicator-versions?${params(q)}`),
  version: (id: string) =>
    request<IndicatorVersion>(`/indicator-versions/${id}`),
  preview: (body: Publication) =>
    send<{ token: string; revision: number; snapshot: Snapshot }>(
      "/indicator-versions/preview",
      body,
    ),
  publish: (body: Publication, token: string) =>
    send<IndicatorVersion>("/indicator-versions", { ...body, token }),
  export: (q: IndicatorQuery) =>
    download(`/indicators/export.csv?${params(q)}`, "指标.csv"),
  resultWaves: (q: IndicatorQuery = {}) =>
    request<Page<ResultWave>>(`/indicator-results/waves?${params(q)}`),
  results: (id: string, q: IndicatorQuery = {}) =>
    request<ResultsPage>(`/waves/${id}/indicator-results?${params(q)}`),
};
