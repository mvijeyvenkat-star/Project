export type NavTab =
  | 'overview'
  | 'organizer'
  | 'duplicates'
  | 'classification'
  | 'cleanup'
  | 'renamer'
  | 'explorer'
  | 'bookmarks'
  | 'analytics'
  | 'history';

export interface ScanRecord {
  id: number;
  source_type: 'browser' | 'server';
  root_path: string;
  status: 'running' | 'completed' | 'failed' | 'cancelled';
  total_files: number;
  total_folders: number;
  total_size: number;
  processed_files: number;
  current_file: string | null;
  started_at: string;
  completed_at: string | null;
  error_message: string | null;
}

export interface FileItem {
  id: number;
  scan_id: number;
  name: string;
  path: string;
  relative_path: string;
  extension: string;
  size_bytes: number;
  mime_type: string | null;
  modified_at: string;
  sha256_hash: string | null;
  perceptual_hash: string | null;
  text_keywords: string | null;
  predicted_category: string;
  confidence: number;
  user_category: string | null;
  is_corrected: number;
  is_temp: number;
  is_deleted: number;
  quarantined_path: string | null;
  original_path: string | null;
  is_duplicate?: number;
  source_type?: 'browser' | 'server';
}

export interface DuplicatePair {
  id: number;
  group_key: string;
  method: 'exact_sha256' | 'perceptual_image' | 'text_similarity' | 'metadata_size';
  similarity_pct: number;
  wasted_bytes: number;
  original_id: number;
  original_name: string;
  original_path: string;
  original_size: number;
  original_modified: string;
  duplicate_id: number;
  duplicate_name: string;
  duplicate_path: string;
  duplicate_size: number;
  duplicate_modified: string;
}

export interface OperationItem {
  id: number;
  scan_id: number | null;
  op_type: string;
  description: string;
  affected_count: number;
  bytes_affected: number;
  status: 'completed' | 'undone' | 'failed';
  details_json: string | null;
  created_at: string;
}

export interface SmartRecommendation {
  id: string;
  priority: 'high' | 'medium' | 'low';
  category: string;
  title: string;
  description: string;
  potentialSavingsBytes: number;
  affectedCount: number;
  targetTab: NavTab;
}

export interface AnalyticsPayload {
  empty: boolean;
  scan?: ScanRecord;
  summary?: {
    totalFiles: number;
    totalFolders: number;
    emptyFolders: number;
    totalSizeBytes: number;
    duplicateCount: number;
    duplicateBytes: number;
    filesOrganized: number;
    recoverableBytes: number;
    tempCount: number;
    tempBytes: number;
    quarantinedCount: number;
    quarantinedBytes: number;
    avgConfidence: number;
    correctedCount: number;
  };
  categoryDistribution?: Array<{ category: string; count: number; bytes: number }>;
  extensionDistribution?: Array<{ extension: string; count: number; bytes: number }>;
  dupByMethod?: Array<{ method: string; count: number; bytes: number }>;
  largestFiles?: Array<{
    id: number;
    name: string;
    relative_path: string;
    extension: string;
    size_bytes: number;
    category: string;
    modified_at: string;
  }>;
  recentActivities?: OperationItem[];
  recommendations?: SmartRecommendation[];
}

export interface AppSettings {
  large_file_mb: number;
  unused_days: number;
  image_similarity_threshold: number;
  text_similarity_threshold: number;
  default_organize_scheme: 'type' | 'date' | 'size' | 'custom';
  quarantine_enabled: boolean;
  exclude_hidden_files: boolean;
}
