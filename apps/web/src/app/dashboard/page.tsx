'use client';

import { useEffect, useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { documents, Document } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import UploadZone from '@/components/UploadZone';
import DocumentCard from '@/components/DocumentCard';

export default function DashboardPage() {
  const { user, loading, logout } = useAuth();
  const router = useRouter();
  const [docs, setDocs] = useState<Document[]>([]);
  const [fetching, setFetching] = useState(true);

  const fetchDocs = useCallback(async () => {
    try {
      const { documents: list } = await documents.list();
      setDocs(list);
    } catch {
      // token may have expired
    } finally {
      setFetching(false);
    }
  }, []);

  useEffect(() => {
    if (!loading && !user) {
      router.push('/login');
    }
  }, [user, loading, router]);

  useEffect(() => {
    if (user) fetchDocs();
  }, [user, fetchDocs]);

  // Poll while any doc is still processing
  useEffect(() => {
    const hasProcessing = docs.some(d => d.status === 'PROCESSING');
    if (!hasProcessing) return;

    const interval = setInterval(fetchDocs, 3000);
    return () => clearInterval(interval);
  }, [docs, fetchDocs]);

  if (loading || !user) return null;

  return (
    <div className="min-h-screen">
      {/* Nav */}
      <nav className="border-b bg-white px-6 py-4 flex items-center justify-between">
        <span className="font-bold text-lg">docRag</span>
        <div className="flex items-center gap-4">
          <Link
            href="/dashboard/ask"
            className="text-sm text-blue-600 hover:underline font-medium"
          >
            Ask a question →
          </Link>
          <span className="text-sm text-gray-500">{user.email}</span>
          <button
            onClick={() => { logout(); router.push('/login'); }}
            className="text-sm text-gray-500 hover:text-gray-700"
          >
            Sign out
          </button>
        </div>
      </nav>

      <div className="max-w-2xl mx-auto px-4 py-10">
        <h1 className="text-2xl font-bold mb-6">Your documents</h1>

        <div className="mb-8">
          <UploadZone onUploaded={fetchDocs} />
        </div>

        {fetching ? (
          <p className="text-sm text-gray-500">Loading documents…</p>
        ) : docs.length === 0 ? (
          <div className="text-center py-12 text-gray-400">
            <p className="text-sm">No documents yet. Upload a PDF to get started.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {docs.map(doc => (
              <DocumentCard key={doc.id} doc={doc} onDeleted={fetchDocs} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
