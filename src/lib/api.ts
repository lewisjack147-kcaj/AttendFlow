export interface PreviewContext {
  role: '' | 'mentor' | 'student';
  entityId: number | null;
}

type TokenGetter = () => Promise<string | null>;
type PreviewGetter = () => PreviewContext;

let getTokenFn: TokenGetter = async () => null;
let getPreviewFn: PreviewGetter = () => ({ role: '', entityId: null });

export function configureApiClient(tokenGetter: TokenGetter, previewGetter: PreviewGetter) {
  getTokenFn = tokenGetter;
  getPreviewFn = previewGetter;
}

export class ApiError extends Error {
  status: number;
  data: any;
  constructor(message: string, status: number, data?: any) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

export async function apiRequest<T = any>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const token = await getTokenFn();
  const preview = getPreviewFn();

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  if (preview.role) {
    headers['X-Preview-Role'] = preview.role;
    if (preview.entityId) {
      headers['X-Preview-Entity-Id'] = String(preview.entityId);
    }
  }

  const res = await fetch(url, {
    ...options,
    headers,
  });

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : await res.text();

  if (!res.ok) {
    const message =
      typeof data === 'object' && data?.error
        ? data.error
        : `Request failed with status ${res.status}`;
    throw new ApiError(message, res.status, data);
  }

  return data as T;
}
