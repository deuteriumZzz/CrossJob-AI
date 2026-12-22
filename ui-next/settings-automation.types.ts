/* CrossJob-AI · Settings Automation / Debug / Reliability
   TypeScript-контракты слоя автоматизации. Зеркалируют Pydantic-схемы
   из src/webui/settings_automation.py и ответы /api/settings/*. */

export type PlatformId =
  | 'headhunter'
  | 'telegram'
  | 'habr_career'
  | 'linkedin'
  | 'avito'
  | 'geekjob'
  | 'getmatch';

export type SettingsTab = 'general' | 'hh' | 'telegram' | 'habr' | 'linkedin' | 'avito';

/* ─────────────── профили ─────────────── */
export interface SettingsProfile {
  id: string;
  name: string;
  description: string;
  builtin: boolean;
  updated_at?: string;
}

export interface ProfilesResponse {
  active: string;
  profiles: SettingsProfile[];
  count: number;
}

export interface ProfileForkRequest {
  source_id: string;
  name?: string;
}

export interface ProfileForkResponse extends ProfilesResponse {
  forked_id: string;
}

/* ─────────────── правила «Если → То» ─────────────── */
export type RuleConditionType = 'company_in_blacklist' | 'match_score' | 'salary';
export type RuleAction = 'skip' | 'priority_telegram_alert' | 'require_manual_review';

export type RuleCondition =
  | { type: 'company_in_blacklist' }
  | { type: 'match_score'; operator: '>' | '>='; value: number }
  | { type: 'salary'; operator: '>' | '>='; value: 'median' };

export interface AutomationRule {
  id: string;
  name?: string;
  enabled: boolean;
  condition: RuleCondition;
  action: RuleAction;
  order?: number;
}

export interface AutomationConfig {
  retry_interval_min: number;
  retry_interval_max: number;
  proxy_url: string;
  proxy_enabled: boolean;
}

export type HealthState = 'ok' | 'paused' | 'error';

export interface PlatformHealth {
  state: HealthState;
  reason?: string;
  checkedAt?: string;
  attempts?: number;
}

export interface AutomationLogEntry {
  at: string;
  level: 'info' | 'ok' | 'warn' | 'err';
  source: string;
  text: string;
}

export interface SoftWeights {
  level: number;
  employment: number;
  format: number;
  salary: number;
  freshness: number;
}

export interface FilterPolicy {
  hard_filters: string[];
  soft_filters: string[];
  soft_weights: SoftWeights;
}

export interface ResumeOption {
  id: string;
  name: string;
  meta: string;
  active?: boolean;
}

export interface LetterTemplate {
  id: string;
  name: string;
  style: 'memorable' | 'neutral' | 'classic';
  text: string;
  updated_at?: string;
}

export interface QueryBinding {
  id: string;
  platform: PlatformId;
  query: string;
  resume_id: string;
  template_id: string;
}

export interface TimeWindow {
  start: string;
  end: string;
  days: 'daily' | 'weekdays' | 'weekends';
}

export interface ScheduleWindows {
  timezone: string;
  parse: TimeWindow;
  send: TimeWindow;
}

export type ResponseStatusKey = 'invitation' | 'interview' | 'offer' | 'rejection';

export interface StatusQuota {
  enabled: boolean;
  limit: number;
  period: 'day' | 'week' | 'month';
  used: number;
}

export type StatusQuotas = Record<ResponseStatusKey, StatusQuota>;

export interface BatchingConfig {
  enabled: boolean;
  debounce_ms: number;
  max_wait_ms: number;
}

export interface AutomationState {
  rules: AutomationRule[];
  priority: PlatformId[];
  automation_config: AutomationConfig;
  filter_policy: FilterPolicy;
  bindings: QueryBinding[];
  resumes: ResumeOption[];
  letter_templates: LetterTemplate[];
  schedule_windows: ScheduleWindows;
  status_quotas: StatusQuotas;
  batching: BatchingConfig;
  platform_health: Partial<Record<PlatformId | 'llm', PlatformHealth>>;
  logs: AutomationLogEntry[];
  active_profile_id?: string;
}

/* ─────────────── diff перед сохранением ─────────────── */
export type DiffReasonKey =
  | 'keywords'
  | 'stop'
  | 'blacklist'
  | 'salary'
  | 'level'
  | 'score'
  | 'rule'
  | 'duplicate';

export interface DiffReasonSample {
  title: string;
  company: string;
  source: PlatformId;
}

export interface DiffReason {
  key: DiffReasonKey;
  label: string;
  count: number;
  samples: DiffReasonSample[];
}

export interface DiffResult {
  scanned: number;
  new_count: number;
  filtered_count: number;
  overlap_count: number;
  passed_count: number;
  reasons: DiffReason[];
  calculated_at: string;
  quota_holds?: string[];
}

export interface DiffRequest {
  filters?: Record<string, unknown>;
}

/* ─────────────── Dry-Run ─────────────── */
export type TraceStepKind = 'base' | 'hard' | 'soft' | 'rule' | 'score' | 'quota' | 'dedup' | 'binding';
export type TraceStepStatus = 'pass' | 'fail' | 'adjust' | 'info' | 'hold';

export interface DecisionTraceStep {
  stage: string;
  kind: TraceStepKind;
  status: TraceStepStatus;
  label: string;
  detail: string;
  delta: number;
}

export interface BindingResolution {
  binding_id: string;
  resume_id: string;
  resume_name: string;
  template_id: string;
  template_name: string;
}

export interface DryRunVacancy {
  id: number;
  title: string;
  company: string;
  source: PlatformId;
  salary: number;
  score: number;
  base_score: number;
  final_score: number;
  soft_delta: number;
  level: 'junior' | 'middle' | 'senior' | 'lead';
  overlap: boolean;
  decision: 'pass' | 'reject';
  decision_reason: string;
  reasons: string[];
  reason_keys?: DiffReasonKey[];
  notes: string[];
  trace: DecisionTraceStep[];
  binding?: BindingResolution | null;
}

export interface DryRunRequest {
  limit?: number;
  rules?: AutomationRule[];
  priority?: PlatformId[];
}

export interface DryRunResult {
  total: number;
  passed: DryRunVacancy[];
  rejected: DryRunVacancy[];
  overlap: number;
  median_salary: number;
  ran_at: string;
  quota_holds?: string[];
}

export interface DryRunTabState {
  active: 'passed' | 'rejected';
}

/* ─────────────── здоровье и секреты ─────────────── */
export interface HealthCheckItem {
  id: string;
  kind: 'provider' | 'platform';
  label: string;
  status: 'ok' | 'warn' | 'err';
  latency_ms: number;
  message: string;
  secret_masked: string;
  logo?: string;
  brand?: string;
}

export interface HealthCheckResult {
  at: string;
  items: HealthCheckItem[];
  ok: number;
  warnings: number;
  errors: number;
}

/* ─────────────── история версий ─────────────── */
export interface VersionSnapshot {
  snapshot: Record<string, unknown>;
  automation: Pick<AutomationState, 'rules' | 'priority' | 'automation_config' | 'platform_health'>;
}

export interface VersionEntry {
  id: string;
  created_at: string;
  description: string;
  snapshot: Record<string, unknown>;
  automation: Record<string, unknown>;
  remoteId?: string;
}

export interface VersionListResponse {
  versions: VersionEntry[];
  count: number;
}

export interface VersionCreateRequest {
  description: string;
  snapshot?: Record<string, unknown>;
  automation?: Record<string, unknown>;
}

export interface VersionRollbackResponse {
  ok: boolean;
  version_id: string;
  hub: Record<string, unknown>;
  automation: Record<string, unknown>;
}

/* ─────────────── валидация UI + API ─────────────── */
export interface ValidationIssue {
  path: string;
  section: string;
  code:
    | 'salary_range'
    | 'score_range'
    | 'delay_range'
    | 'retry_interval_empty'
    | 'retry_interval_order'
    | 'proxy_url_invalid'
    | string;
  message: string;
}

export interface ValidationResult {
  valid: boolean;
  issues: ValidationIssue[];
}

export interface DraftsByPlatform {
  drafts: Partial<Record<SettingsTab, {
    values: Record<string, string | number | boolean | null>;
    dirty: boolean;
    at: number;
  }>>;
}

/* ─────────────── общий контракт API ─────────────── */
export interface SettingsAutomationApi {
  diff(): Promise<DiffResult>;
  dryRun(request?: DryRunRequest): Promise<DryRunResult>;
  healthCheck(): Promise<HealthCheckResult>;
  versions(): Promise<VersionListResponse>;
  createVersion(request: VersionCreateRequest): Promise<{ ok: boolean; version: VersionEntry }>;
  rollbackVersion(id: string): Promise<VersionRollbackResponse>;
  forkProfile(request: ProfileForkRequest): Promise<ProfileForkResponse>;
  getAutomation(): Promise<AutomationState>;
  saveAutomation(state: AutomationState): Promise<{ ok: boolean; automation: AutomationState }>;
}
