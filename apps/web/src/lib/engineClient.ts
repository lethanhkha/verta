import { zipSync } from 'fflate';

export type EngineMode = 'tauri-native' | 'local-agent' | 'cloud';

export const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.3.0';

export interface DesktopMeta {
  version: string;
  is_portable: boolean;
  platform: string;
  arch: string;
}

export interface UpdateCheckResult {
  available: boolean;
  current_version: string;
  latest_version: string;
  release_notes: string;
  pub_date?: string | null;
  is_portable: boolean;
  release_url: string;
  portable_download_url: string;
}

export interface UpdateProgressInfo {
  status: 'idle' | 'checking' | 'downloading' | 'installing' | 'up_to_date' | 'error';
  downloaded_bytes: number;
  total_bytes: number | null;
  percent: number;
  error: string | null;
}

export interface HealthInfo {
  status: string;
  service?: string;
  engine?: string;
  version?: string;
}

export interface UsageInfo {
  authenticated: boolean;
  user_email?: string | null;
  display_name: string;
  plan_tier: string;
  daily_used: number;
  daily_limit: number;
  max_file_mb: number;
  cloud_enforced: boolean;
  pro_available: boolean;
}

export interface PlanInfo {
  code: string;
  name: string;
  price_vnd: number;
  max_cloud_file_mb: number;
  daily_cloud_jobs: number;
  is_available: boolean;
  features: string[];
}

export interface RuntimeStatus {
  mode: EngineMode;
  label: string;
  health: HealthInfo | null;
}

export interface ConvertOutputItem {
  filename: string;
  size_bytes: number;
  is_image: boolean;
  download_url: string;
  preview_url: string | null;
}

export interface ConvertFileResult {
  original_name: string;
  success: boolean;
  message: string;
  error: string;
  output_files: ConvertOutputItem[];
}

export interface ConvertBatchResponse {
  batch_id: string;
  total: number;
  success_count: number;
  error_count: number;
  has_outputs: boolean;
  results: ConvertFileResult[];
}

export interface GDocTabMeta {
  id: string;
  title: string;
}

export interface GDocInfoResponse {
  success: boolean;
  doc_id?: string;
  title?: string;
  tabs?: GDocTabMeta[];
  tab_count?: number;
  detected_tab_id?: string | null;
  detected_tab_title?: string | null;
  error?: string;
}

export interface GDocOutputItem {
  filename: string;
  relative_path: string;
  size_bytes: number;
  is_image: boolean;
  download_url: string;
  preview_url: string;
}

export interface GDocTabResult {
  tab_id: string;
  tab_title: string;
  folder_name: string;
  page_count: number;
  error?: string | null;
  output_files: GDocOutputItem[];
}

export interface GDocConvertResponse {
  success: boolean;
  batch_id?: string;
  doc_id?: string;
  doc_title?: string;
  is_single_tab?: boolean;
  total_tabs?: number;
  total_pages?: number;
  message?: string;
  tabs?: GDocTabResult[];
  has_outputs?: boolean;
  error?: string;
}

export interface PdfInfoResponse {
  success: boolean;
  filename?: string;
  title?: string;
  total_pages?: number;
  file_size?: number;
  file_size_mb?: number;
  is_encrypted?: boolean;
  error?: string;
}

export interface PdfParsedRange {
  start: number;
  end: number;
  page_count: number;
  label: string;
  tag: string;
  display_text: string;
}

export interface PdfSplitItem {
  filename: string;
  relative_path: string;
  size_bytes: number;
  page_count: number;
  label: string;
  download_url: string;
  range_text?: string;
}

export interface PdfSplitResponse {
  success: boolean;
  batch_id?: string;
  original_name?: string;
  batch_folder_name?: string;
  total_pages?: number;
  split_count?: number;
  message?: string;
  items?: PdfSplitItem[];
  has_outputs?: boolean;
  error?: string;
}

export interface PdfUnlockOutput {
  filename: string;
  relative_path: string;
  size_bytes: number;
  page_count: number;
  download_url: string;
}

export interface PdfUnlockResult {
  original_name: string;
  success: boolean;
  message: string;
  error: string;
  was_encrypted: boolean;
  page_count: number;
  output_file: PdfUnlockOutput | null;
}

export interface PdfUnlockResponse {
  success: boolean;
  batch_id: string;
  total: number;
  success_count: number;
  error_count: number;
  has_outputs: boolean;
  results: PdfUnlockResult[];
}

export interface PdfSingleOutputResponse {
  success: boolean;
  batch_id?: string;
  message?: string;
  error?: string;
  filename?: string;
  relative_path?: string;
  size_bytes?: number;
  original_size?: number;
  output_size?: number;
  saved_percent?: number;
  page_count?: number;
  source_count?: number;
  download_url?: string;
}

export interface PdfToImagesItem {
  filename: string;
  relative_path: string;
  size_bytes: number;
  is_image: boolean;
  download_url: string;
  preview_url: string;
}

export interface PdfToImagesResponse {
  success: boolean;
  batch_id?: string;
  message?: string;
  error?: string;
  page_count?: number;
  has_outputs?: boolean;
  items?: PdfToImagesItem[];
}

export interface DocumentFormatsResponse {
  success: boolean;
  matrix: Record<string, string[]>;
  error?: string;
}

export interface DocumentConvertItem {
  filename: string;
  relative_path: string;
  size_bytes: number;
  is_image?: boolean;
  download_url: string;
  preview_url?: string;
}

export interface DocumentConvertResponse extends PdfSingleOutputResponse {
  is_multi_page?: boolean;
  items?: DocumentConvertItem[];
  folder_name?: string;
  dpi?: number;
}

export interface PdfThumbnailPage {
  page: number;
  width: number;
  height: number;
  rotation: number;
  filename: string;
  relative_path: string;
  preview_url: string;
}

export interface PdfThumbnailsResponse {
  success: boolean;
  batch_id?: string;
  message?: string;
  error?: string;
  total_pages?: number;
  rendered_pages?: number;
  truncated?: boolean;
  folder_name?: string;
  pages?: PdfThumbnailPage[];
}

export interface PdfOrganizeOperation {
  page: number;
  rotate: number;
}

export interface PdfWatermarkOptions {
  text: string;
  position: string;
  opacity: number;
  fontSize: number;
  angle: number;
  colorHex: string;
  addPageNumbers: boolean;
  pageNumberPosition: string;
}

export interface PdfProtectOptions {
  userPassword: string;
  ownerPassword?: string;
  allowPrint: boolean;
  allowCopy: boolean;
}

export interface PdfOcrOptions {
  languages: 'vie+eng' | 'vie' | 'eng';
  outputFormat: 'searchable_pdf' | 'docx' | 'txt';
  dpi: number;
}

export interface PdfComparePage {
  page: number;
  status: string;
  similarity_percent: number;
  diff_lines: string[];
}

export interface PdfCompareResponse {
  success: boolean;
  batch_id?: string;
  message?: string;
  error?: string;
  filename?: string;
  relative_path?: string;
  size_bytes?: number;
  download_url?: string;
  name_a?: string;
  name_b?: string;
  total_pages_a?: number;
  total_pages_b?: number;
  similarity_percent?: number;
  unchanged_pages?: number;
  modified_pages?: number;
  added_pages?: number;
  removed_pages?: number;
  pages?: PdfComparePage[];
}

export type AudioFormatCode =
  | 'mp3'
  | 'wav'
  | 'flac'
  | 'aac'
  | 'm4a'
  | 'ogg'
  | 'opus'
  | 'wma'
  | 'aiff'
  | 'amr';

export interface AudioEngineStatus {
  available: boolean;
  ffmpeg_path?: string | null;
  ffprobe_path?: string | null;
  version?: string | null;
  source: 'bundled' | 'system' | 'cloud' | 'none';
}

export interface AudioProbeInfo {
  duration: number;
  size_bytes: number;
  format_name?: string;
  audio_codec?: string | null;
  sample_rate?: number | null;
  channels?: number | null;
  bitrate_kbps?: number | null;
  has_audio: boolean;
  has_video: boolean;
}

export interface AudioConvertOptions {
  targetFormat: AudioFormatCode;
  bitrateKbps?: number;
  sampleRate?: number;
  channels?: number;
  normalizeLoudness?: boolean;
  stripMetadata?: boolean;
}

export interface AudioConvertItemResult {
  original_name: string;
  success: boolean;
  filename?: string;
  error?: string;
  size_bytes?: number;
  duration?: number;
  download_url?: string;
  preview_url?: string;
  mime_type?: string;
  engine?: string;
}

export interface AudioBatchResult {
  success: boolean;
  batch_id?: string;
  total: number;
  success_count: number;
  error_count: number;
  engine: 'local' | 'cloud';
  results: AudioConvertItemResult[];
  zip_url?: string;
}

export interface AudioSingleResult {
  success: boolean;
  filename?: string;
  download_url?: string;
  preview_url?: string;
  size_bytes?: number;
  duration?: number;
  engine: 'local' | 'cloud';
  error?: string;
}

interface RawAudioEngineStatus extends Omit<AudioEngineStatus, 'source'> {
  source?: string;
}

interface NativeAudioOutput {
  bytes_base64: string;
  filename: string;
  mime_type: string;
  output_size?: number;
  duration?: number;
  engine?: string;
}

interface CloudAudioConvertResponse {
  success: boolean;
  batch_id?: string;
  total?: number;
  success_count?: number;
  error_count?: number;
  results?: AudioConvertItemResult[];
}

interface CloudAudioSingleResponse {
  success: boolean;
  batch_id?: string;
  filename?: string;
  download_url?: string;
  preview_url?: string;
  size_bytes?: number;
  duration?: number;
  error?: string;
}

declare global {
  interface Window {
    __TAURI_INTERNALS__?: {
      invoke?: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
    };
    __TAURI__?: {
      event?: {
        listen?: <T>(
          event: string,
          handler: (event: { payload: T }) => void,
        ) => Promise<() => void>;
      };
    };
  }
}

const CLOUD_API_ORIGIN = 'https://convert.lethanhkha.id.vn';
const DESKTOP_JWT_KEY = 'verta_desktop_jwt';
let activeApiOrigin = '';

export function isTauriDesktop(): boolean {
  return typeof window !== 'undefined' && Boolean(window.__TAURI_INTERNALS__);
}

export async function invokeTauri<T>(
  cmd: string,
  args?: Record<string, unknown>,
): Promise<T> {
  const invoke = window.__TAURI_INTERNALS__?.invoke;
  if (typeof invoke !== 'function') {
    throw new Error('Tauri invoke bridge is not available.');
  }
  return invoke<T>(cmd, args);
}

export function getApiBase(): string {
  if (!isTauriDesktop()) return '';
  return activeApiOrigin || CLOUD_API_ORIGIN;
}

export function resolveApiUrl(path: string): string {
  if (!path) return path;
  if (/^https?:\/\//i.test(path)) return path;
  const base = getApiBase();
  return `${base}${path.startsWith('/') ? path : `/${path}`}`;
}

function getDesktopToken(): string | null {
  if (!isTauriDesktop()) return null;
  try {
    return window.localStorage.getItem(DESKTOP_JWT_KEY);
  } catch {
    return null;
  }
}

function setDesktopToken(token: string | null): void {
  if (!isTauriDesktop()) return;
  try {
    if (token) {
      window.localStorage.setItem(DESKTOP_JWT_KEY, token);
    } else {
      window.localStorage.removeItem(DESKTOP_JWT_KEY);
    }
  } catch {
    // Ignore storage quota / access error
  }
}

function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  const token = getDesktopToken();
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  return fetch(resolveApiUrl(path), {
    ...init,
    headers,
    credentials: 'include',
  });
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / 1024 ** idx;
  return `${value >= 100 || idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}

async function fetchWithTimeout(url: string, timeoutMs = 1200): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal, credentials: 'include' });
  } finally {
    window.clearTimeout(timer);
  }
}

async function extractErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const data = (await res.json()) as { detail?: unknown; error?: string };
    if (typeof data.error === 'string' && data.error) return data.error;
    if (typeof data.detail === 'string' && data.detail) return data.detail;
  } catch {
    // Ignore JSON parse failure
  }
  return fallback;
}

export async function detectRuntime(): Promise<RuntimeStatus> {
  if (isTauriDesktop()) {
    // Prefer local Python agent if running alongside desktop app, else Cloud API
    try {
      const localRes = await fetchWithTimeout('http://127.0.0.1:8088/api/health', 900);
      if (localRes.ok) {
        const health = (await localRes.json()) as HealthInfo;
        if (health?.status === 'ok') {
          activeApiOrigin = 'http://127.0.0.1:8088';
          return {
            mode: 'tauri-native',
            label: 'Local Desktop Engine',
            health,
          };
        }
      }
    } catch {
      // Fall back to Cloud API for document/account endpoints
    }

    activeApiOrigin = CLOUD_API_ORIGIN;
    return {
      mode: 'tauri-native',
      label: 'Local Desktop Engine',
      health: { status: 'ok', engine: 'verta-desktop-rust' },
    };
  }

  try {
    const localRes = await fetchWithTimeout('http://127.0.0.1:8088/api/health', 1200);
    if (localRes.ok) {
      const health = (await localRes.json()) as HealthInfo;
      if (health?.status === 'ok') {
        return {
          mode: 'local-agent',
          label: 'Local Engine Connected',
          health,
        };
      }
    }
  } catch {
    // Local agent unavailable; fall back to Cloud API
  }

  try {
    const cloudRes = await fetchWithTimeout('/api/health', 3000);
    if (cloudRes.ok) {
      const health = (await cloudRes.json()) as HealthInfo;
      return {
        mode: 'cloud',
        label: 'Cloud Mode',
        health,
      };
    }
  } catch {
    // Ignore network error for shell status display
  }

  return {
    mode: 'cloud',
    label: 'Cloud Mode (Offline)',
    health: null,
  };
}

export async function fetchUsage(): Promise<UsageInfo | null> {
  try {
    const res = await apiFetch('/api/me/usage');
    if (!res.ok) return null;
    return (await res.json()) as UsageInfo;
  } catch {
    return null;
  }
}

export async function fetchPlans(): Promise<PlanInfo[]> {
  try {
    const res = await apiFetch('/api/plans');
    if (!res.ok) return [];
    return (await res.json()) as PlanInfo[];
  } catch {
    return [];
  }
}

export async function loginWithCookie(email: string, password: string): Promise<void> {
  const body = new URLSearchParams();
  body.set('username', email);
  body.set('password', password);

  if (isTauriDesktop()) {
    const res = await fetch(resolveApiUrl('/api/auth/jwt/login'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    if (!res.ok) {
      const msg = await extractErrorMessage(res, 'Đăng nhập thất bại.');
      if (msg === 'LOGIN_BAD_CREDENTIALS') {
        throw new Error('Email hoặc mật khẩu không đúng.');
      }
      throw new Error(msg);
    }
    const data = (await res.json()) as { access_token?: string };
    if (!data.access_token) {
      throw new Error('Không nhận được token đăng nhập.');
    }
    setDesktopToken(data.access_token);
    return;
  }

  const res = await fetch('/api/auth/cookie/login', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  if (!res.ok) {
    const msg = await extractErrorMessage(res, 'Đăng nhập thất bại.');
    if (msg === 'LOGIN_BAD_CREDENTIALS') {
      throw new Error('Email hoặc mật khẩu không đúng.');
    }
    throw new Error(msg);
  }
}

export async function registerAccount(
  email: string,
  password: string,
  displayName: string,
): Promise<void> {
  const res = await apiFetch('/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email,
      password,
      display_name: displayName,
    }),
  });

  if (!res.ok) {
    const msg = await extractErrorMessage(res, 'Đăng ký thất bại.');
    if (msg === 'REGISTER_USER_ALREADY_EXISTS') {
      throw new Error('Email này đã được đăng ký.');
    }
    throw new Error(msg);
  }

  await loginWithCookie(email, password);
}

export async function logoutCookie(): Promise<void> {
  if (isTauriDesktop()) {
    setDesktopToken(null);
    return;
  }
  await fetch('/api/auth/cookie/logout', {
    method: 'POST',
    credentials: 'include',
  });
}

export async function convertFiles(
  files: File[],
  mode: string,
  dpi: number,
): Promise<ConvertBatchResponse> {
  const form = new FormData();
  files.forEach((f) => form.append('files', f));
  form.append('mode', mode);
  form.append('dpi', String(dpi));

  const res = await apiFetch('/api/convert', {
    method: 'POST',
    body: form,
  });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, 'Chuyển đổi thất bại.'));
  }
  return (await res.json()) as ConvertBatchResponse;
}

export async function getGDocInfo(url: string): Promise<GDocInfoResponse> {
  const res = await apiFetch('/api/gdoc/info', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
  });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, 'Không thể quét tài liệu Google Docs.'));
  }
  return (await res.json()) as GDocInfoResponse;
}

export async function convertGDoc(payload: {
  url: string;
  tab_mode: 'auto' | 'single' | 'all';
  tab_id?: string | null;
  dpi: number;
}): Promise<GDocConvertResponse> {
  const res = await apiFetch('/api/convert-gdoc', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, 'Chuyển đổi Google Docs thất bại.'));
  }
  return (await res.json()) as GDocConvertResponse;
}

export async function getPdfInfo(file: File): Promise<PdfInfoResponse> {
  const form = new FormData();
  form.append('file', file);
  const res = await apiFetch('/api/pdf/info', {
    method: 'POST',
    body: form,
  });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, 'Không thể đọc thông tin tệp PDF.'));
  }
  return (await res.json()) as PdfInfoResponse;
}

export async function parsePdfRanges(
  rangeText: string,
  totalPages?: number,
): Promise<{ success: boolean; items?: PdfParsedRange[]; error?: string }> {
  const res = await apiFetch('/api/pdf/parse-ranges', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      range_text: rangeText,
      total_pages: totalPages ?? null,
    }),
  });
  if (!res.ok) {
    return { success: false, error: 'Không thể kiểm tra khoảng trang.' };
  }
  return (await res.json()) as { success: boolean; items?: PdfParsedRange[]; error?: string };
}

export async function splitPdf(payload: {
  file: File;
  range_text: string;
  split_mode: 'ranges' | 'fixed' | 'all';
  fixed_count: number;
}): Promise<PdfSplitResponse> {
  const form = new FormData();
  form.append('file', payload.file);
  form.append('range_text', payload.range_text);
  form.append('split_mode', payload.split_mode);
  form.append('fixed_count', String(payload.fixed_count));

  const res = await apiFetch('/api/pdf/split', {
    method: 'POST',
    body: form,
  });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, 'Tách PDF thất bại.'));
  }
  return (await res.json()) as PdfSplitResponse;
}

export async function unlockPdf(files: File[], password: string): Promise<PdfUnlockResponse> {
  const form = new FormData();
  files.forEach((f) => form.append('files', f));
  form.append('password', password);

  const res = await apiFetch('/api/pdf/unlock', {
    method: 'POST',
    body: form,
  });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, 'Mở khóa PDF thất bại.'));
  }
  return (await res.json()) as PdfUnlockResponse;
}

export async function openOutputFolder(): Promise<{ success: boolean; message: string }> {
  const res = await apiFetch('/api/open-output-folder', {
    method: 'POST',
  });
  if (!res.ok) {
    throw new Error('Không thể mở thư mục output.');
  }
  return (await res.json()) as { success: boolean; message: string };
}

export async function mergePdfs(
  files: File[],
  outputName = 'merged.pdf',
): Promise<PdfSingleOutputResponse> {
  const form = new FormData();
  files.forEach((f) => form.append('files', f));
  form.append('output_name', outputName);

  const res = await apiFetch('/api/pdf/merge', {
    method: 'POST',
    body: form,
  });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, 'Gộp PDF thất bại.'));
  }
  return (await res.json()) as PdfSingleOutputResponse;
}

export async function compressPdf(
  file: File,
  level: 'light' | 'balanced' | 'strong',
): Promise<PdfSingleOutputResponse> {
  const form = new FormData();
  form.append('file', file);
  form.append('level', level);

  const res = await apiFetch('/api/pdf/compress', {
    method: 'POST',
    body: form,
  });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, 'Nén PDF thất bại.'));
  }
  return (await res.json()) as PdfSingleOutputResponse;
}

export async function pdfToImages(
  file: File,
  imageFormat: 'png' | 'jpeg',
  dpi: number,
): Promise<PdfToImagesResponse> {
  const form = new FormData();
  form.append('file', file);
  form.append('image_format', imageFormat);
  form.append('dpi', String(dpi));

  const res = await apiFetch('/api/pdf/to-images', {
    method: 'POST',
    body: form,
  });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, 'Xuất ảnh từ PDF thất bại.'));
  }
  return (await res.json()) as PdfToImagesResponse;
}

export async function imagesToPdf(
  files: File[],
  outputName = 'images.pdf',
): Promise<PdfSingleOutputResponse> {
  const form = new FormData();
  files.forEach((f) => form.append('files', f));
  form.append('output_name', outputName);

  const res = await apiFetch('/api/images/to-pdf', {
    method: 'POST',
    body: form,
  });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, 'Tạo PDF từ ảnh thất bại.'));
  }
  return (await res.json()) as PdfSingleOutputResponse;
}

export async function fetchDocumentFormats(): Promise<DocumentFormatsResponse> {
  const res = await apiFetch('/api/documents/formats');
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, 'Không thể tải danh sách định dạng tài liệu.'));
  }
  return (await res.json()) as DocumentFormatsResponse;
}

export async function convertDocument(
  file: File,
  targetFormat: string,
  dpi?: number,
): Promise<DocumentConvertResponse> {
  const form = new FormData();
  form.append('file', file);
  form.append('target_format', targetFormat);
  form.append('dpi', String(dpi ?? 150));

  const res = await apiFetch('/api/documents/convert', {
    method: 'POST',
    body: form,
  });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, 'Chuyển đổi tài liệu thất bại.'));
  }
  return (await res.json()) as DocumentConvertResponse;
}

export async function fetchPdfThumbnails(
  file: File,
  maxPages = 80,
): Promise<PdfThumbnailsResponse> {
  const form = new FormData();
  form.append('file', file);
  form.append('max_pages', String(maxPages));

  const res = await apiFetch('/api/pdf/thumbnails', {
    method: 'POST',
    body: form,
  });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, 'Không thể tạo ảnh xem trước PDF.'));
  }
  return (await res.json()) as PdfThumbnailsResponse;
}

export async function organizePdf(
  file: File,
  operations: PdfOrganizeOperation[],
  outputName = 'organized.pdf',
): Promise<PdfSingleOutputResponse> {
  const form = new FormData();
  form.append('file', file);
  form.append('operations_json', JSON.stringify(operations));
  form.append('output_name', outputName);

  const res = await apiFetch('/api/pdf/organize', {
    method: 'POST',
    body: form,
  });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, 'Sắp xếp PDF thất bại.'));
  }
  return (await res.json()) as PdfSingleOutputResponse;
}

export async function watermarkPdf(
  file: File,
  opts: PdfWatermarkOptions,
): Promise<PdfSingleOutputResponse> {
  const form = new FormData();
  form.append('file', file);
  form.append('text', opts.text);
  form.append('position', opts.position);
  form.append('opacity', String(opts.opacity));
  form.append('font_size', String(opts.fontSize));
  form.append('angle', String(opts.angle));
  form.append('color_hex', opts.colorHex);
  form.append('add_page_numbers', String(opts.addPageNumbers));
  form.append('page_number_position', opts.pageNumberPosition);

  const res = await apiFetch('/api/pdf/watermark', {
    method: 'POST',
    body: form,
  });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, 'Thêm watermark PDF thất bại.'));
  }
  return (await res.json()) as PdfSingleOutputResponse;
}

export async function protectPdf(
  file: File,
  opts: PdfProtectOptions,
): Promise<PdfSingleOutputResponse> {
  const form = new FormData();
  form.append('file', file);
  form.append('user_password', opts.userPassword);
  form.append('owner_password', opts.ownerPassword ?? '');
  form.append('allow_print', String(opts.allowPrint));
  form.append('allow_copy', String(opts.allowCopy));

  const res = await apiFetch('/api/pdf/protect', {
    method: 'POST',
    body: form,
  });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, 'Khóa mật khẩu PDF thất bại.'));
  }
  return (await res.json()) as PdfSingleOutputResponse;
}

export async function ocrPdf(
  file: File,
  opts: PdfOcrOptions,
): Promise<PdfSingleOutputResponse> {
  const form = new FormData();
  form.append('file', file);
  form.append('languages', opts.languages);
  form.append('output_format', opts.outputFormat);
  form.append('dpi', String(opts.dpi));

  const res = await apiFetch('/api/pdf/ocr', {
    method: 'POST',
    body: form,
  });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, 'OCR PDF thất bại.'));
  }
  return (await res.json()) as PdfSingleOutputResponse;
}

export async function comparePdfs(
  fileA: File,
  fileB: File,
): Promise<PdfCompareResponse> {
  const form = new FormData();
  form.append('file_a', fileA);
  form.append('file_b', fileB);

  const res = await apiFetch('/api/pdf/compare', {
    method: 'POST',
    body: form,
  });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, 'So sánh PDF thất bại.'));
  }
  return (await res.json()) as PdfCompareResponse;
}

export async function getDesktopMeta(): Promise<DesktopMeta | null> {
  if (!isTauriDesktop()) return null;
  return invokeTauri<DesktopMeta>('get_desktop_meta');
}

export async function checkDesktopUpdate(): Promise<UpdateCheckResult> {
  return invokeTauri<UpdateCheckResult>('check_app_update');
}

export async function installDesktopUpdate(): Promise<void> {
  return invokeTauri<void>('install_app_update');
}

export async function getDesktopUpdateProgress(): Promise<UpdateProgressInfo> {
  return invokeTauri<UpdateProgressInfo>('get_update_progress');
}

export async function checkWebVersionDrift(): Promise<{
  hasNewVersion: boolean;
  serverVersion?: string;
}> {
  try {
    const res = await fetch('/api/health', { cache: 'no-store' });
    if (!res.ok) return { hasNewVersion: false };
    const data = (await res.json()) as { version?: unknown };
    if (
      typeof data?.version === 'string' &&
      data.version.trim() &&
      data.version.trim() !== APP_VERSION
    ) {
      return { hasNewVersion: true, serverVersion: data.version.trim() };
    }
    return { hasNewVersion: false };
  } catch {
    return { hasNewVersion: false };
  }
}

// ---------------------------------------------------------------------------
// Audio Studio (hybrid local Tauri FFmpeg + Cloud API)
// ---------------------------------------------------------------------------

export async function fileToBase64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function audioBytesToBlob(bytes: Uint8Array, mimeType: string): Blob {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Blob([copy.buffer as ArrayBuffer], {
    type: mimeType || 'application/octet-stream',
  });
}

function normalizeAudioProbe(raw: Partial<AudioProbeInfo> | null | undefined): AudioProbeInfo {
  const positiveOrNull = (value: unknown): number | null => {
    const numeric = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(numeric) && numeric > 0 ? numeric : null;
  };
  return {
    duration: Number(raw?.duration ?? 0) || 0,
    size_bytes: Number(raw?.size_bytes ?? 0) || 0,
    format_name: raw?.format_name || undefined,
    audio_codec: raw?.audio_codec || null,
    sample_rate: positiveOrNull(raw?.sample_rate),
    channels: positiveOrNull(raw?.channels),
    bitrate_kbps: positiveOrNull(raw?.bitrate_kbps),
    has_audio: Boolean(raw?.has_audio),
    has_video: Boolean(raw?.has_video),
  };
}

async function hasLocalAudioEngine(): Promise<boolean> {
  if (!isTauriDesktop()) return false;
  try {
    const status = await invokeTauri<RawAudioEngineStatus>('get_audio_engine_status');
    return Boolean(status?.available);
  } catch {
    return false;
  }
}

export async function getAudioEngineStatus(): Promise<AudioEngineStatus> {
  if (isTauriDesktop()) {
    try {
      const status = await invokeTauri<RawAudioEngineStatus>('get_audio_engine_status');
      if (status?.available) {
        return {
          ...status,
          available: true,
          source: status.source === 'system' ? 'system' : 'bundled',
        };
      }
    } catch {
      // Local FFmpeg bridge unavailable; fall back to Cloud API status
    }
  }

  try {
    const res = await apiFetch('/api/audio/formats');
    if (!res.ok) {
      return { available: false, source: 'cloud' };
    }
    const data = (await res.json()) as { ffmpeg_available?: boolean };
    return { available: Boolean(data.ffmpeg_available), source: 'cloud' };
  } catch {
    return { available: false, source: 'cloud' };
  }
}

export async function probeAudioFile(file: File): Promise<AudioProbeInfo> {
  if (await hasLocalAudioEngine()) {
    try {
      const inputBase64 = await fileToBase64(file);
      const raw = await invokeTauri<AudioProbeInfo>('probe_audio_bytes_native', {
        inputBase64,
        filename: file.name,
      });
      return normalizeAudioProbe(raw);
    } catch (err) {
      console.warn('Verta local audio probe failed, falling back to Cloud:', err);
    }
  }

  const form = new FormData();
  form.append('file', file);
  const res = await apiFetch('/api/audio/probe', {
    method: 'POST',
    body: form,
  });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, 'Không thể phân tích tệp âm thanh.'));
  }
  const data = (await res.json()) as {
    success?: boolean;
    info?: AudioProbeInfo;
    error?: string;
  };
  if (!data.success || !data.info) {
    throw new Error(data.error || 'Không thể phân tích tệp âm thanh.');
  }
  return normalizeAudioProbe(data.info);
}

function fallbackAudioFilename(originalName: string, format: AudioFormatCode): string {
  const dot = originalName.lastIndexOf('.');
  const stem = dot > 0 ? originalName.slice(0, dot) : originalName;
  return `${stem || 'audio'}.${format}`;
}

function makeUniqueEntryName(name: string, used: Set<string>): string {
  if (!used.has(name)) {
    used.add(name);
    return name;
  }
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  let index = 2;
  let candidate = `${base}-${index}${ext}`;
  while (used.has(candidate)) {
    index += 1;
    candidate = `${base}-${index}${ext}`;
  }
  used.add(candidate);
  return candidate;
}

function nativeAudioToSingleResult(native: NativeAudioOutput): AudioSingleResult {
  const bytes = base64ToUint8Array(native.bytes_base64);
  const blob = audioBytesToBlob(bytes, native.mime_type);
  const blobUrl = URL.createObjectURL(blob);
  return {
    success: true,
    filename: native.filename,
    download_url: blobUrl,
    preview_url: blobUrl,
    size_bytes: native.output_size ?? bytes.byteLength,
    duration: native.duration,
    engine: 'local',
  };
}

export async function convertAudioBatch(
  files: File[],
  options: AudioConvertOptions,
  onProgress?: (done: number, total: number) => void,
): Promise<AudioBatchResult> {
  const total = files.length;
  onProgress?.(0, total);

  if (await hasLocalAudioEngine()) {
    const results: AudioConvertItemResult[] = [];
    const zipEntries: Record<string, Uint8Array> = {};
    const usedZipNames = new Set<string>();

    for (let index = 0; index < files.length; index += 1) {
      const file = files[index];
      try {
        const inputBase64 = await fileToBase64(file);
        const native = await invokeTauri<NativeAudioOutput>('convert_audio_bytes_native', {
          inputBase64,
          filename: file.name,
          targetFormat: options.targetFormat,
          bitrateKbps: options.bitrateKbps ?? null,
          sampleRate: options.sampleRate ?? null,
          channels: options.channels ?? null,
          normalizeLoudness: Boolean(options.normalizeLoudness),
          stripMetadata: Boolean(options.stripMetadata),
        });
        const bytes = base64ToUint8Array(native.bytes_base64);
        const blob = audioBytesToBlob(bytes, native.mime_type);
        const blobUrl = URL.createObjectURL(blob);
        const filename = native.filename || fallbackAudioFilename(file.name, options.targetFormat);

        results.push({
          original_name: file.name,
          success: true,
          filename,
          size_bytes: native.output_size ?? bytes.byteLength,
          duration: native.duration,
          download_url: blobUrl,
          preview_url: blobUrl,
          mime_type: native.mime_type,
          engine: native.engine ?? 'ffmpeg-native',
        });
        zipEntries[makeUniqueEntryName(filename, usedZipNames)] = bytes;
      } catch (err) {
        results.push({
          original_name: file.name,
          success: false,
          error:
            err instanceof Error && err.message
              ? err.message
              : 'Chuyển đổi âm thanh thất bại.',
        });
      }
      onProgress?.(index + 1, total);
    }

    const successCount = results.filter((item) => item.success).length;
    let zipUrl: string | undefined;
    if (successCount >= 2) {
      const zipped = zipSync(zipEntries, { level: 6 });
      const zipCopy = new Uint8Array(zipped.byteLength);
      zipCopy.set(zipped);
      zipUrl = URL.createObjectURL(
        new Blob([zipCopy.buffer as ArrayBuffer], { type: 'application/zip' }),
      );
    }

    return {
      success: successCount > 0,
      total,
      success_count: successCount,
      error_count: total - successCount,
      engine: 'local',
      results,
      zip_url: zipUrl,
    };
  }

  const form = new FormData();
  files.forEach((file) => form.append('files', file));
  form.append('target_format', options.targetFormat);
  if (options.bitrateKbps !== undefined) {
    form.append('bitrate_kbps', String(options.bitrateKbps));
  }
  if (options.sampleRate !== undefined) {
    form.append('sample_rate', String(options.sampleRate));
  }
  if (options.channels !== undefined) {
    form.append('channels', String(options.channels));
  }
  form.append('normalize_loudness', String(Boolean(options.normalizeLoudness)));
  form.append('strip_metadata', String(Boolean(options.stripMetadata)));

  const res = await apiFetch('/api/audio/convert', {
    method: 'POST',
    body: form,
  });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, 'Chuyển đổi âm thanh thất bại.'));
  }
  const data = (await res.json()) as CloudAudioConvertResponse;
  const results: AudioConvertItemResult[] = (data.results ?? []).map((item) => ({
    ...item,
    engine: item.engine ?? 'ffmpeg-cloud',
  }));
  onProgress?.(total, total);

  return {
    success: Boolean(data.success),
    batch_id: data.batch_id,
    total: data.total ?? total,
    success_count: data.success_count ?? 0,
    error_count: data.error_count ?? 0,
    engine: 'cloud',
    results,
    zip_url: data.batch_id ? `/api/download-batch-zip/${data.batch_id}` : undefined,
  };
}

export async function trimAudioFile(
  file: File,
  startSec: number,
  endSec: number,
  targetFormat?: AudioFormatCode,
  bitrateKbps?: number,
): Promise<AudioSingleResult> {
  if (await hasLocalAudioEngine()) {
    try {
      const inputBase64 = await fileToBase64(file);
      const native = await invokeTauri<NativeAudioOutput>('trim_audio_bytes_native', {
        inputBase64,
        filename: file.name,
        startSec,
        endSec,
        targetFormat: targetFormat ?? null,
        bitrateKbps: bitrateKbps ?? null,
      });
      return nativeAudioToSingleResult(native);
    } catch (err) {
      console.warn('Verta local audio trim failed, falling back to Cloud:', err);
    }
  }

  const form = new FormData();
  form.append('file', file);
  form.append('start_sec', String(startSec));
  form.append('end_sec', String(endSec));
  if (targetFormat) form.append('target_format', targetFormat);
  if (bitrateKbps !== undefined) form.append('bitrate_kbps', String(bitrateKbps));

  const res = await apiFetch('/api/audio/trim', {
    method: 'POST',
    body: form,
  });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, 'Cắt âm thanh thất bại.'));
  }
  const data = (await res.json()) as CloudAudioSingleResponse;
  return {
    success: Boolean(data.success),
    filename: data.filename,
    download_url: data.download_url,
    preview_url: data.preview_url,
    size_bytes: data.size_bytes,
    duration: data.duration,
    engine: 'cloud',
    error: data.error,
  };
}

export async function mergeAudioFiles(
  files: File[],
  targetFormat: AudioFormatCode,
  bitrateKbps: number,
  normalizeLoudness: boolean,
  outputName?: string,
): Promise<AudioSingleResult> {
  if (await hasLocalAudioEngine()) {
    try {
      const inputs: { input_base64: string; filename: string }[] = [];
      for (const file of files) {
        inputs.push({
          input_base64: await fileToBase64(file),
          filename: file.name,
        });
      }
      const native = await invokeTauri<NativeAudioOutput>('merge_audios_bytes_native', {
        inputs,
        targetFormat,
        bitrateKbps,
        normalizeLoudness,
        outputName: outputName?.trim() || null,
      });
      return nativeAudioToSingleResult(native);
    } catch (err) {
      console.warn('Verta local audio merge failed, falling back to Cloud:', err);
    }
  }

  const form = new FormData();
  files.forEach((file) => form.append('files', file));
  form.append('target_format', targetFormat);
  form.append('bitrate_kbps', String(bitrateKbps));
  form.append('normalize_loudness', String(Boolean(normalizeLoudness)));
  form.append('output_name', outputName?.trim() || 'merged_audio');

  const res = await apiFetch('/api/audio/merge', {
    method: 'POST',
    body: form,
  });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, 'Gộp âm thanh thất bại.'));
  }
  const data = (await res.json()) as CloudAudioSingleResponse;
  return {
    success: Boolean(data.success),
    filename: data.filename,
    download_url: data.download_url,
    preview_url: data.preview_url,
    size_bytes: data.size_bytes,
    duration: data.duration,
    engine: 'cloud',
    error: data.error,
  };
}


// ============================================================================
// Video & GIF Studio (Hybrid Desktop-First FFmpeg + Cloud API)
// ============================================================================

export type VideoFormatCode =
  | 'mp4'
  | 'mkv'
  | 'mov'
  | 'avi'
  | 'webm'
  | 'wmv'
  | 'flv'
  | 'm4v'
  | '3gp'
  | 'ts';

export type VideoCodecChoice = 'auto' | 'h264' | 'h265' | 'vp9' | 'av1';

export interface SubtitleStreamInfo {
  stream_index: number;
  sub_index: number;
  codec: string;
  language: string;
  title: string;
  is_text: boolean;
}

export interface VideoProbeInfo {
  duration: number;
  size_bytes: number;
  format_name?: string;
  has_video: boolean;
  has_audio: boolean;
  video_codec?: string | null;
  audio_codec?: string | null;
  width: number;
  height: number;
  fps: number;
  subtitle_streams: SubtitleStreamInfo[];
}

export interface VideoConvertOptions {
  targetFormat: VideoFormatCode;
  vcodec?: VideoCodecChoice;
  resolutionHeight?: number | null;
  fps?: number | null;
  crf?: number | null;
  targetMb?: number | null;
  muteAudio?: boolean;
}

export interface VideoGifOptions {
  outputFormat: 'gif' | 'webp';
  fps?: number;
  width?: number;
  startSec?: number;
  endSec?: number | null;
  quality?: number;
}

export interface VideoActionResult {
  success: boolean;
  filename?: string;
  output_path?: string;
  download_url?: string;
  preview_url?: string;
  size_bytes?: number;
  duration?: number;
  mime_type?: string;
  engine: 'local' | 'cloud';
  error?: string;
}

function bytesNativeToActionResult(raw: {
  bytes_base64: string;
  filename: string;
  mime_type?: string;
  output_size?: number;
  duration?: number;
}): VideoActionResult {
  const bytes = base64ToUint8Array(raw.bytes_base64);
  const mime = raw.mime_type || 'application/octet-stream';
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blobUrl = URL.createObjectURL(new Blob([copy], { type: mime }));
  return {
    success: true,
    filename: raw.filename,
    download_url: blobUrl,
    preview_url: blobUrl,
    size_bytes: raw.output_size ?? bytes.byteLength,
    duration: raw.duration,
    mime_type: mime,
    engine: 'local',
  };
}

export async function pickDesktopVideoFile(): Promise<string | null> {
  if (!isTauriDesktop()) return null;
  return invokeTauri<string | null>('pick_video_file_native');
}

export async function pickDesktopSavePath(
  defaultName: string,
  extension: string,
): Promise<string | null> {
  if (!isTauriDesktop()) return null;
  return invokeTauri<string | null>('pick_save_path_native', {
    defaultName,
    extension,
  });
}

export async function probeVideoPath(inputPath: string): Promise<VideoProbeInfo> {
  return invokeTauri<VideoProbeInfo>('probe_video_path_native', { inputPath });
}

export async function probeVideoFile(file: File): Promise<VideoProbeInfo> {
  if (isTauriDesktop()) {
    const status = await getAudioEngineStatus().catch(() => null);
    if (status?.available && (status.source === 'bundled' || status.source === 'system')) {
      const inputBase64 = await fileToBase64(file);
      return invokeTauri<VideoProbeInfo>('probe_video_bytes_native', {
        inputBase64,
        filename: file.name,
      });
    }
  }
  const form = new FormData();
  form.append('file', file);
  const res = await apiFetch('/api/video/probe', { method: 'POST', body: form });
  if (!res.ok) throw new Error(await extractErrorMessage(res, 'Không thể đọc thông tin video.'));
  const data = (await res.json()) as { success: boolean; info: VideoProbeInfo };
  return data.info;
}

export async function convertVideoPath(
  inputPath: string,
  outputPath: string,
  opts: VideoConvertOptions,
): Promise<VideoActionResult> {
  const raw = await invokeTauri<{
    output_path: string;
    filename: string;
    mime_type?: string;
    output_size?: number;
    duration?: number;
  }>('convert_video_path_native', {
    inputPath,
    outputPath,
    targetFormat: opts.targetFormat,
    vcodec: opts.vcodec ?? 'auto',
    resolutionHeight: opts.resolutionHeight ?? null,
    fps: opts.fps ?? null,
    crf: opts.crf ?? 23,
    targetMb: opts.targetMb ?? null,
    muteAudio: Boolean(opts.muteAudio),
  });
  return {
    success: true,
    filename: raw.filename,
    output_path: raw.output_path,
    size_bytes: raw.output_size,
    duration: raw.duration,
    mime_type: raw.mime_type,
    engine: 'local',
  };
}

export async function convertVideoFile(
  file: File,
  opts: VideoConvertOptions,
): Promise<VideoActionResult> {
  if (isTauriDesktop()) {
    const status = await getAudioEngineStatus().catch(() => null);
    if (status?.available && (status.source === 'bundled' || status.source === 'system')) {
      const inputBase64 = await fileToBase64(file);
      const raw = await invokeTauri<{
        bytes_base64: string;
        filename: string;
        mime_type?: string;
        output_size?: number;
        duration?: number;
      }>('convert_video_bytes_native', {
        inputBase64,
        filename: file.name,
        targetFormat: opts.targetFormat,
        vcodec: opts.vcodec ?? 'auto',
        resolutionHeight: opts.resolutionHeight ?? null,
        fps: opts.fps ?? null,
        crf: opts.crf ?? 23,
        targetMb: opts.targetMb ?? null,
        muteAudio: Boolean(opts.muteAudio),
      });
      return bytesNativeToActionResult(raw);
    }
  }
  const form = new FormData();
  form.append('file', file);
  form.append('target_format', opts.targetFormat);
  form.append('vcodec', opts.vcodec ?? 'auto');
  if (opts.resolutionHeight) form.append('resolution_height', String(opts.resolutionHeight));
  if (opts.fps) form.append('fps', String(opts.fps));
  if (opts.crf !== null && opts.crf !== undefined) form.append('crf', String(opts.crf));
  if (opts.targetMb) form.append('target_mb', String(opts.targetMb));
  form.append('mute_audio', String(Boolean(opts.muteAudio)));

  const res = await apiFetch('/api/video/convert', { method: 'POST', body: form });
  if (!res.ok) throw new Error(await extractErrorMessage(res, 'Chuyển đổi video thất bại.'));
  const data = (await res.json()) as Partial<VideoActionResult>;
  return { ...data, success: Boolean(data.success), engine: 'cloud' };
}

export async function videoToGifPath(
  inputPath: string,
  outputPath: string,
  opts: VideoGifOptions,
): Promise<VideoActionResult> {
  const raw = await invokeTauri<{
    output_path: string;
    filename: string;
    mime_type?: string;
    output_size?: number;
  }>('video_to_gif_path_native', {
    inputPath,
    outputPath,
    outputFormat: opts.outputFormat,
    fps: opts.fps ?? 12,
    width: opts.width ?? 480,
    startSec: opts.startSec ?? 0,
    endSec: opts.endSec ?? null,
    quality: opts.quality ?? 75,
  });
  return {
    success: true,
    filename: raw.filename,
    output_path: raw.output_path,
    size_bytes: raw.output_size,
    mime_type: raw.mime_type,
    engine: 'local',
  };
}

export async function videoToGifFile(
  file: File,
  opts: VideoGifOptions,
): Promise<VideoActionResult> {
  if (isTauriDesktop()) {
    const status = await getAudioEngineStatus().catch(() => null);
    if (status?.available && (status.source === 'bundled' || status.source === 'system')) {
      const inputBase64 = await fileToBase64(file);
      const raw = await invokeTauri<{
        bytes_base64: string;
        filename: string;
        mime_type?: string;
        output_size?: number;
      }>('video_to_gif_bytes_native', {
        inputBase64,
        filename: file.name,
        outputFormat: opts.outputFormat,
        fps: opts.fps ?? 12,
        width: opts.width ?? 480,
        startSec: opts.startSec ?? 0,
        endSec: opts.endSec ?? null,
        quality: opts.quality ?? 75,
      });
      return bytesNativeToActionResult(raw);
    }
  }
  const form = new FormData();
  form.append('file', file);
  form.append('output_format', opts.outputFormat);
  form.append('fps', String(opts.fps ?? 12));
  form.append('width', String(opts.width ?? 480));
  form.append('start_sec', String(opts.startSec ?? 0));
  if (opts.endSec !== null && opts.endSec !== undefined) form.append('end_sec', String(opts.endSec));
  form.append('quality', String(opts.quality ?? 75));

  const res = await apiFetch('/api/video/to-gif', { method: 'POST', body: form });
  if (!res.ok) throw new Error(await extractErrorMessage(res, 'Tạo GIF/WebP thất bại.'));
  const data = (await res.json()) as Partial<VideoActionResult>;
  return { ...data, success: Boolean(data.success), engine: 'cloud' };
}

export async function trimVideoPath(
  inputPath: string,
  outputPath: string,
  startSec: number,
  endSec: number,
  fastCopy: boolean,
  targetFormat?: VideoFormatCode,
): Promise<VideoActionResult> {
  const raw = await invokeTauri<{
    output_path: string;
    filename: string;
    mime_type?: string;
    output_size?: number;
    duration?: number;
  }>('trim_video_path_native', {
    inputPath,
    outputPath,
    startSec,
    endSec,
    fastCopy,
    targetFormat: targetFormat ?? null,
  });
  return {
    success: true,
    filename: raw.filename,
    output_path: raw.output_path,
    size_bytes: raw.output_size,
    duration: raw.duration,
    mime_type: raw.mime_type,
    engine: 'local',
  };
}

export async function trimVideoFile(
  file: File,
  startSec: number,
  endSec: number,
  fastCopy: boolean,
  targetFormat?: VideoFormatCode,
): Promise<VideoActionResult> {
  if (isTauriDesktop()) {
    const status = await getAudioEngineStatus().catch(() => null);
    if (status?.available && (status.source === 'bundled' || status.source === 'system')) {
      const inputBase64 = await fileToBase64(file);
      const raw = await invokeTauri<{
        bytes_base64: string;
        filename: string;
        mime_type?: string;
        output_size?: number;
        duration?: number;
      }>('trim_video_bytes_native', {
        inputBase64,
        filename: file.name,
        startSec,
        endSec,
        fastCopy,
        targetFormat: targetFormat ?? null,
      });
      return bytesNativeToActionResult(raw);
    }
  }
  const form = new FormData();
  form.append('file', file);
  form.append('start_sec', String(startSec));
  form.append('end_sec', String(endSec));
  form.append('fast_copy', String(fastCopy));
  if (targetFormat) form.append('target_format', targetFormat);

  const res = await apiFetch('/api/video/trim', { method: 'POST', body: form });
  if (!res.ok) throw new Error(await extractErrorMessage(res, 'Cắt video thất bại.'));
  const data = (await res.json()) as Partial<VideoActionResult>;
  return { ...data, success: Boolean(data.success), engine: 'cloud' };
}

export async function extractSubtitlePath(
  inputPath: string,
  outputPath: string,
  subIndex: number,
  targetFormat: 'srt' | 'vtt' | 'ass',
): Promise<VideoActionResult> {
  const raw = await invokeTauri<{
    output_path: string;
    filename: string;
    mime_type?: string;
    output_size?: number;
  }>('extract_subtitle_path_native', {
    inputPath,
    outputPath,
    subIndex,
    targetFormat,
  });
  return {
    success: true,
    filename: raw.filename,
    output_path: raw.output_path,
    size_bytes: raw.output_size,
    mime_type: raw.mime_type,
    engine: 'local',
  };
}

export async function extractSubtitleFile(
  file: File,
  subIndex: number,
  targetFormat: 'srt' | 'vtt' | 'ass',
): Promise<VideoActionResult> {
  if (isTauriDesktop()) {
    const status = await getAudioEngineStatus().catch(() => null);
    if (status?.available && (status.source === 'bundled' || status.source === 'system')) {
      const inputBase64 = await fileToBase64(file);
      const raw = await invokeTauri<{
        bytes_base64: string;
        filename: string;
        mime_type?: string;
        output_size?: number;
      }>('extract_subtitle_bytes_native', {
        inputBase64,
        filename: file.name,
        subIndex,
        targetFormat,
      });
      return bytesNativeToActionResult(raw);
    }
  }
  const form = new FormData();
  form.append('file', file);
  form.append('sub_index', String(subIndex));
  form.append('target_format', targetFormat);

  const res = await apiFetch('/api/video/extract-subtitles', { method: 'POST', body: form });
  if (!res.ok) throw new Error(await extractErrorMessage(res, 'Trích xuất phụ đề thất bại.'));
  const data = (await res.json()) as Partial<VideoActionResult>;
  return { ...data, success: Boolean(data.success), engine: 'cloud' };
}

// ============================================================================
// Utility Hub — Data, Fonts, Archives & E-books (v0.6.0)
// ============================================================================

export type DataFormatId = 'json' | 'yaml' | 'xml' | 'toml' | 'csv' | 'xlsx';

export interface DataFormatItem {
  id: string;
  label: string;
  ext: string;
  mime: string;
}

export interface DataConvertOptions {
  targetFormat: string;
  sourceFormat?: string;
  pretty?: boolean;
  delimiter?: string;
  flattenNested?: boolean;
}

export interface DataConvertResult {
  success: boolean;
  batch_id?: string;
  filename?: string;
  source_format?: string;
  target_format?: string;
  mime_type?: string;
  output_size?: number;
  download_url?: string;
  preview_url?: string | null;
  preview_text?: string | null;
  error?: string;
}

export async function fetchDataFormats(): Promise<DataFormatItem[]> {
  const res = await apiFetch('/api/data/formats');
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, 'Không thể tải danh sách định dạng dữ liệu.'));
  }
  const data = (await res.json()) as {
    success?: boolean;
    formats?: DataFormatItem[];
    error?: string;
  };
  if (!data.success || !Array.isArray(data.formats)) {
    throw new Error(data.error || 'Không thể tải danh sách định dạng dữ liệu.');
  }
  return data.formats;
}

function appendDataConvertOptions(
  form: FormData,
  opts: Pick<DataConvertOptions, 'pretty' | 'delimiter' | 'flattenNested'>,
): void {
  form.append('pretty', String(opts.pretty ?? true));
  form.append('delimiter', opts.delimiter ?? ',');
  form.append('flatten_nested', String(opts.flattenNested ?? true));
}

export async function convertDataFile(
  file: File,
  opts: DataConvertOptions,
): Promise<DataConvertResult> {
  const form = new FormData();
  form.append('file', file);
  if (opts.sourceFormat) form.append('source_format', opts.sourceFormat);
  form.append('target_format', opts.targetFormat);
  appendDataConvertOptions(form, opts);

  const res = await apiFetch('/api/data/convert', {
    method: 'POST',
    body: form,
  });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, 'Chuyển đổi dữ liệu thất bại.'));
  }
  const data = (await res.json()) as DataConvertResult;
  if (!data.success) {
    throw new Error(data.error || 'Chuyển đổi dữ liệu thất bại.');
  }
  return data;
}

export async function convertDataText(
  textContent: string,
  sourceFormat: string,
  targetFormat: string,
  opts?: Pick<DataConvertOptions, 'pretty' | 'delimiter' | 'flattenNested'>,
): Promise<DataConvertResult> {
  const form = new FormData();
  form.append('text_content', textContent);
  form.append('source_format', sourceFormat);
  form.append('target_format', targetFormat);
  appendDataConvertOptions(form, opts ?? {});

  const res = await apiFetch('/api/data/convert', {
    method: 'POST',
    body: form,
  });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, 'Chuyển đổi dữ liệu thất bại.'));
  }
  const data = (await res.json()) as DataConvertResult;
  if (!data.success) {
    throw new Error(data.error || 'Chuyển đổi dữ liệu thất bại.');
  }
  return data;
}

export interface FontFormatItem {
  id: string;
  label: string;
  ext: string;
  mime: string;
  css_format?: string;
}

export interface FontInspectResult {
  success: boolean;
  filename?: string;
  family?: string;
  subfamily?: string;
  full_name?: string;
  version?: string;
  glyph_count?: number;
  units_per_em?: number;
  has_vietnamese?: boolean;
  error?: string;
}

export interface FontConvertResult {
  success: boolean;
  batch_id?: string;
  filename?: string;
  mime_type?: string;
  download_url?: string;
  source_format?: string;
  target_format?: string;
  output_size?: number;
  size_bytes?: number;
  css_snippet?: string;
  family?: string;
  subfamily?: string;
  full_name?: string;
  version?: string;
  glyph_count?: number;
  units_per_em?: number;
  has_vietnamese?: boolean;
  error?: string;
}

export async function fetchFontFormats(): Promise<FontFormatItem[]> {
  const res = await apiFetch('/api/fonts/formats');
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, 'Không thể tải danh sách định dạng font.'));
  }
  const data = (await res.json()) as {
    success?: boolean;
    formats?: FontFormatItem[];
    error?: string;
  };
  if (!data.success || !Array.isArray(data.formats)) {
    throw new Error(data.error || 'Không thể tải danh sách định dạng font.');
  }
  return data.formats;
}

export async function inspectFontFile(file: File): Promise<FontInspectResult> {
  const form = new FormData();
  form.append('file', file);
  const res = await apiFetch('/api/fonts/inspect', {
    method: 'POST',
    body: form,
  });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, 'Không thể đọc thông tin font.'));
  }
  const data = (await res.json()) as FontInspectResult;
  if (!data.success) {
    throw new Error(data.error || 'Không thể đọc thông tin font.');
  }
  return data;
}

export async function convertFontFile(
  file: File,
  targetFormat: string,
): Promise<FontConvertResult> {
  const form = new FormData();
  form.append('file', file);
  form.append('target_format', targetFormat);
  const res = await apiFetch('/api/fonts/convert', {
    method: 'POST',
    body: form,
  });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, 'Chuyển đổi font thất bại.'));
  }
  const data = (await res.json()) as FontConvertResult;
  if (!data.success) {
    throw new Error(data.error || 'Chuyển đổi font thất bại.');
  }
  return data;
}

export interface ArchiveFormatItem {
  id: string;
  label: string;
  ext: string;
  mime: string;
  can_create: boolean;
}

export interface ArchiveEntry {
  name: string;
  size: number;
  is_dir: boolean;
}

export interface ArchiveInspectResult {
  success: boolean;
  filename?: string;
  format?: string;
  file_count?: number;
  total_size?: number;
  entries?: ArchiveEntry[];
  error?: string;
}

export interface ArchiveOutputResult {
  success: boolean;
  batch_id?: string;
  filename?: string;
  mime_type?: string;
  download_url?: string;
  source_format?: string;
  target_format?: string;
  file_count?: number;
  output_size?: number;
  ext?: string;
  mime?: string;
  error?: string;
}

export async function fetchArchiveFormats(): Promise<ArchiveFormatItem[]> {
  const res = await apiFetch('/api/archives/formats');
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, 'Không thể tải danh sách định dạng kho lưu trữ.'));
  }
  const data = (await res.json()) as {
    success?: boolean;
    formats?: ArchiveFormatItem[];
    error?: string;
  };
  if (!data.success || !Array.isArray(data.formats)) {
    throw new Error(data.error || 'Không thể tải danh sách định dạng kho lưu trữ.');
  }
  return data.formats;
}

export async function inspectArchiveFile(
  file: File,
  password?: string,
): Promise<ArchiveInspectResult> {
  const form = new FormData();
  form.append('file', file);
  if (password) form.append('password', password);
  const res = await apiFetch('/api/archives/inspect', {
    method: 'POST',
    body: form,
  });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, 'Không thể xem nội dung gói nén.'));
  }
  const data = (await res.json()) as ArchiveInspectResult;
  if (!data.success) {
    throw new Error(data.error || 'Không thể xem nội dung gói nén.');
  }
  return data;
}

export async function repackArchiveFile(
  file: File,
  targetFormat: string,
  password?: string,
  outputPassword?: string,
): Promise<ArchiveOutputResult> {
  const form = new FormData();
  form.append('file', file);
  form.append('target_format', targetFormat);
  if (password) form.append('password', password);
  if (outputPassword) form.append('output_password', outputPassword);
  const res = await apiFetch('/api/archives/repack', {
    method: 'POST',
    body: form,
  });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, 'Đổi định dạng gói nén thất bại.'));
  }
  const data = (await res.json()) as ArchiveOutputResult;
  if (!data.success) {
    throw new Error(data.error || 'Đổi định dạng gói nén thất bại.');
  }
  return data;
}

export async function createArchiveFiles(
  files: File[],
  targetFormat: string,
  archiveName: string,
  password?: string,
): Promise<ArchiveOutputResult> {
  const form = new FormData();
  files.forEach((file) => form.append('files', file));
  form.append('target_format', targetFormat);
  form.append('archive_name', archiveName);
  if (password) form.append('password', password);
  const res = await apiFetch('/api/archives/create', {
    method: 'POST',
    body: form,
  });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, 'Tạo gói nén thất bại.'));
  }
  const data = (await res.json()) as ArchiveOutputResult;
  if (!data.success) {
    throw new Error(data.error || 'Tạo gói nén thất bại.');
  }
  return data;
}

export interface EbookFormatItem {
  id: string;
  label: string;
  ext: string;
  mime: string;
}

export interface EbookFormatsResult {
  inputFormats: EbookFormatItem[];
  outputFormats: EbookFormatItem[];
}

export interface EbookInspectResult {
  success: boolean;
  filename?: string;
  format?: string;
  title?: string;
  author?: string;
  chapter_count?: number;
  page_count?: number;
  is_comic?: boolean;
  error?: string;
}

export interface EbookConvertResult {
  success: boolean;
  batch_id?: string;
  filename?: string;
  mime_type?: string;
  download_url?: string;
  source_format?: string;
  target_format?: string;
  title?: string;
  author?: string;
  output_size?: number;
  ext?: string;
  mime?: string;
  error?: string;
}

export async function fetchEbookFormats(): Promise<EbookFormatsResult> {
  const res = await apiFetch('/api/ebooks/formats');
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, 'Không thể tải danh sách định dạng e-book.'));
  }
  const data = (await res.json()) as {
    success?: boolean;
    input_formats?: EbookFormatItem[];
    output_formats?: EbookFormatItem[];
    error?: string;
  };
  if (!data.success) {
    throw new Error(data.error || 'Không thể tải danh sách định dạng e-book.');
  }
  return {
    inputFormats: data.input_formats ?? [],
    outputFormats: data.output_formats ?? [],
  };
}

export async function inspectEbookFile(file: File): Promise<EbookInspectResult> {
  const form = new FormData();
  form.append('file', file);
  const res = await apiFetch('/api/ebooks/inspect', {
    method: 'POST',
    body: form,
  });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, 'Không thể đọc thông tin e-book.'));
  }
  const data = (await res.json()) as EbookInspectResult;
  if (!data.success) {
    throw new Error(data.error || 'Không thể đọc thông tin e-book.');
  }
  return data;
}

export async function convertEbookFile(
  file: File,
  targetFormat: string,
  title?: string,
  author?: string,
): Promise<EbookConvertResult> {
  const form = new FormData();
  form.append('file', file);
  form.append('target_format', targetFormat);
  if (title && title.trim()) form.append('title', title.trim());
  if (author !== undefined) form.append('author', author.trim());
  const res = await apiFetch('/api/ebooks/convert', {
    method: 'POST',
    body: form,
  });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, 'Chuyển đổi e-book thất bại.'));
  }
  const data = (await res.json()) as EbookConvertResult;
  if (!data.success) {
    throw new Error(data.error || 'Chuyển đổi e-book thất bại.');
  }
  return data;
}

// ============================================================================
// Client OS Detection (v1.0.0)
// ============================================================================

export type ClientOS = 'windows' | 'macos' | 'linux';

export function detectClientOS(): ClientOS {
  if (typeof navigator === 'undefined') return 'windows';
  const uaData = (navigator as Navigator & { userAgentData?: { platform?: string } })
    .userAgentData;
  const raw = `${uaData?.platform ?? ''} ${navigator.platform ?? ''} ${navigator.userAgent ?? ''}`.toLowerCase();
  if (raw.includes('mac') || raw.includes('darwin') || raw.includes('iphone') || raw.includes('ipad')) {
    return 'macos';
  }
  if (raw.includes('linux') || raw.includes('x11') || raw.includes('android')) {
    return 'linux';
  }
  return 'windows';
}

// ============================================================================
// Batch Presets (Cloud API + Local guest fallback)
// ============================================================================

export interface PresetItem {
  id: string;
  name: string;
  tool_id: string;
  config: Record<string, unknown>;
  is_pinned: boolean;
  created_at: string;
  updated_at: string;
}

export interface PresetCreateInput {
  name: string;
  tool_id: string;
  config: Record<string, unknown>;
  is_pinned?: boolean;
}

export interface PresetUpdateInput {
  name?: string;
  tool_id?: string;
  config?: Record<string, unknown>;
  is_pinned?: boolean;
}

export const LOCAL_PRESETS_KEY = 'verta_local_presets_v1';

export function loadLocalPresets(): PresetItem[] {
  try {
    const raw = window.localStorage.getItem(LOCAL_PRESETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is PresetItem =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as PresetItem).id === 'string' &&
        typeof (item as PresetItem).name === 'string' &&
        typeof (item as PresetItem).tool_id === 'string',
    );
  } catch {
    return [];
  }
}

export function saveLocalPresets(presets: PresetItem[]): void {
  try {
    window.localStorage.setItem(LOCAL_PRESETS_KEY, JSON.stringify(presets));
  } catch {
    // Ignore storage quota / access error
  }
}

export function createLocalPreset(input: PresetCreateInput): PresetItem {
  const now = new Date().toISOString();
  return {
    id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name: input.name,
    tool_id: input.tool_id,
    config: input.config ?? {},
    is_pinned: Boolean(input.is_pinned),
    created_at: now,
    updated_at: now,
  };
}

export async function fetchPresets(toolId?: string): Promise<PresetItem[]> {
  const params = new URLSearchParams();
  if (toolId) params.set('tool_id', toolId);
  const query = params.toString();
  const res = await apiFetch(`/api/presets${query ? `?${query}` : ''}`);
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, 'Không thể tải danh sách preset.'));
  }
  return (await res.json()) as PresetItem[];
}

export async function createPreset(input: PresetCreateInput): Promise<PresetItem> {
  const res = await apiFetch('/api/presets', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, 'Không thể tạo preset.'));
  }
  return (await res.json()) as PresetItem;
}

export async function updatePreset(id: string, input: PresetUpdateInput): Promise<PresetItem> {
  const res = await apiFetch(`/api/presets/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, 'Không thể cập nhật preset.'));
  }
  return (await res.json()) as PresetItem;
}

export async function deletePreset(id: string): Promise<void> {
  const res = await apiFetch(`/api/presets/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, 'Không thể xóa preset.'));
  }
}

// ============================================================================
// Conversion History (v1.0.0)
// ============================================================================

export interface HistoryItem {
  id: string;
  tool_id: string;
  engine: string;
  file_count: number;
  total_bytes: number;
  status: string;
  input_filename?: string | null;
  output_format?: string | null;
  duration_ms?: number | null;
  error_message?: string | null;
  created_at: string;
}

export interface HistoryListResponse {
  items: HistoryItem[];
  total: number;
  limit: number;
  offset: number;
}

export async function fetchHistory(
  toolId?: string,
  limit = 50,
  offset = 0,
): Promise<HistoryListResponse> {
  const params = new URLSearchParams();
  if (toolId) params.set('tool_id', toolId);
  params.set('limit', String(limit));
  params.set('offset', String(offset));
  const res = await apiFetch(`/api/history?${params.toString()}`);
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, 'Không thể tải lịch sử chuyển đổi.'));
  }
  return (await res.json()) as HistoryListResponse;
}

export async function clearHistory(): Promise<{ success: boolean; deleted: number }> {
  const res = await apiFetch('/api/history', { method: 'DELETE' });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, 'Không thể xóa lịch sử chuyển đổi.'));
  }
  return (await res.json()) as { success: boolean; deleted: number };
}

// ============================================================================
// Admin Dashboard (v1.0.0)
// ============================================================================

export interface AdminTopTool {
  tool_id: string;
  count: number;
}

export interface AdminOverview {
  total_users: number;
  new_users_7d: number;
  jobs_today: number;
  jobs_7d: number;
  total_bytes: number;
  plans_breakdown: Record<string, number>;
  top_tools: AdminTopTool[];
  pro_available: boolean;
}

export interface AdminUserItem {
  id: string;
  email: string;
  display_name: string;
  plan_tier: string;
  plan_expires_at?: string | null;
  is_superuser: boolean;
  total_jobs: number;
  today_jobs: number;
  created_at?: string | null;
}

export interface AdminUserListResponse {
  items: AdminUserItem[];
  total: number;
  limit: number;
  offset: number;
}

export interface AdminUserPlanUpdateInput {
  plan_tier: 'free' | 'pro' | 'admin' | string;
  expires_days?: number | null;
}

export interface AdminPlanConfigUpdateInput {
  price_vnd?: number;
  max_cloud_file_mb?: number;
  daily_cloud_jobs?: number;
  is_available?: boolean;
}

export async function fetchAdminOverview(): Promise<AdminOverview> {
  const res = await apiFetch('/api/admin/overview');
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, 'Không thể tải tổng quan hệ thống.'));
  }
  return (await res.json()) as AdminOverview;
}

export async function fetchAdminUsers(params?: {
  q?: string;
  plan_tier?: string;
  limit?: number;
  offset?: number;
}): Promise<AdminUserListResponse> {
  const query = new URLSearchParams();
  if (params?.q?.trim()) query.set('q', params.q.trim());
  if (params?.plan_tier) query.set('plan_tier', params.plan_tier);
  if (params?.limit !== undefined) query.set('limit', String(params.limit));
  if (params?.offset !== undefined) query.set('offset', String(params.offset));
  const qs = query.toString();
  const res = await apiFetch(`/api/admin/users${qs ? `?${qs}` : ''}`);
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, 'Không thể tải danh sách người dùng.'));
  }
  return (await res.json()) as AdminUserListResponse;
}

export async function adminUpdateUserPlan(
  userId: string,
  input: AdminUserPlanUpdateInput,
): Promise<AdminUserItem> {
  const res = await apiFetch(`/api/admin/users/${encodeURIComponent(userId)}/plan`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, 'Không thể cập nhật gói người dùng.'));
  }
  return (await res.json()) as AdminUserItem;
}

export async function adminUpdatePlanConfig(
  planCode: string,
  input: AdminPlanConfigUpdateInput,
): Promise<PlanInfo> {
  const res = await apiFetch(`/api/admin/plans/${encodeURIComponent(planCode)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!res.ok) {
    throw new Error(await extractErrorMessage(res, 'Không thể cập nhật cấu hình gói.'));
  }
  return (await res.json()) as PlanInfo;
}

// ============================================================================
// Desktop Watch Folder (Tauri native)
// ============================================================================

export interface WatchRule {
  id: string;
  name: string;
  input_dir: string;
  output_dir: string;
  category: string;
  target_format: string;
  options_json: Record<string, unknown>;
  enabled: boolean;
}

export interface WatchJobEvent {
  rule_id: string;
  rule_name: string;
  filename: string;
  status: string;
  output_path?: string | null;
  error?: string | null;
  timestamp: number;
}

export async function listWatchRules(): Promise<WatchRule[]> {
  return invokeTauri<WatchRule[]>('list_watch_rules');
}

export async function saveWatchRule(rule: WatchRule): Promise<WatchRule[]> {
  return invokeTauri<WatchRule[]>('save_watch_rule', { rule });
}

export async function deleteWatchRule(id: string): Promise<WatchRule[]> {
  return invokeTauri<WatchRule[]>('delete_watch_rule', { id });
}

export async function toggleWatchRule(id: string, enabled: boolean): Promise<WatchRule[]> {
  return invokeTauri<WatchRule[]>('toggle_watch_rule', { id, enabled });
}

export async function pickFolderNative(title?: string): Promise<string | null> {
  return invokeTauri<string | null>('pick_folder_native', { title: title ?? null });
}
