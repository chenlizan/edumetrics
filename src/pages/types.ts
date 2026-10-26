import type { RecordRow } from "../data/mock";
export type PageProps = {
  rows: RecordRow[];
  pupils?: RecordRow[];
  targetId?: string;
  onRefresh?: () => void;
  filters?: Record<string, string>;
  onAction: (action: string, row?: RecordRow) => void;
  onNavigate?: (page: string, filters?: Record<string, string>, recordId?:string) => void;
};
