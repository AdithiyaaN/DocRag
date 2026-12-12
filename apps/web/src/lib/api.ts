const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

function getToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem('token');
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  token?: string | null;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, token = getToken() } = options;

  const headers: Record<string, string> = {};
  if (token) headers['Authorization'] = `Bearer ${token}`;
  if (body && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers,
    body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || `Request failed: ${res.status}`);
  }

  if (res.status === 204) return undefined as T;
  return res.json();
}

// Auth
export const auth = {
  register: (email: string, password: string) =>
    request<{ token: string; user: { id: string; email: string } }>('/auth/register', {
      method: 'POST',
      body: { email, password },
    }),

  login: (email: string, password: string) =>
    request<{ token: string; user: { id: string; email: string } }>('/auth/login', {
      method: 'POST',
      body: { email, password },
    }),

  me: () =>
    request<{ user: { userId: string; email: string } }>('/auth/me'),
};

// Documents
export interface Document {
  id: string;
  name: string;
  version: number;
  status: 'PROCESSING' | 'READY' | 'ERROR';
  createdAt: string;
}

export interface Source {
  documentName: string;
  page: number;
  chunkText: string;
}

export const documents = {
  list: () => request<{ documents: Document[] }>('/documents'),

  get: (id: string) => request<{ document: Document }>(`/documents/${id}`),

  upload: (file: File, name?: string, onProgress?: (pct: number) => void): Promise<Document> => {
    return new Promise((resolve, reject) => {
      const formData = new FormData();
      formData.append('file', file);
      if (name) formData.append('name', name);

      const xhr = new XMLHttpRequest();
      xhr.open('POST', `${API_URL}/documents/upload`);

      const token = getToken();
      if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);

      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable && onProgress) {
          onProgress(Math.round((e.loaded / e.total) * 100));
        }
      };

      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(JSON.parse(xhr.responseText));
        } else {
          const err = JSON.parse(xhr.responseText || '{}');
          reject(new Error(err.error || `Upload failed: ${xhr.status}`));
        }
      };

      xhr.onerror = () => reject(new Error('Network error during upload'));
      xhr.send(formData);
    });
  },

  delete: (id: string) => request<void>(`/documents/${id}`, { method: 'DELETE' }),

  query: (question: string, documentIds?: string[]) =>
    request<{ answer: string; sources: Source[] }>('/documents/query', {
      method: 'POST',
      body: { question, documentIds },
    }),
};
