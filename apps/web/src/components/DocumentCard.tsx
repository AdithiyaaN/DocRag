'use client';

import { useState } from 'react';
import { Document, documents } from '@/lib/api';

interface DocumentCardProps {
  doc: Document;
  onDeleted: () => void;
}

const statusStyles = {
  PROCESSING: 'bg-yellow-100 text-yellow-800',
  READY: 'bg-green-100 text-green-800',
  ERROR: 'bg-red-100 text-red-800',
};

const statusLabels = {
  PROCESSING: 'Processing…',
  READY: 'Ready',
  ERROR: 'Error',
};

export default function DocumentCard({ doc, onDeleted }: DocumentCardProps) {
  const [deleting, setDeleting] = useState(false);

  async function handleDelete() {
    if (!confirm(`Delete "${doc.name}"? This cannot be undone.`)) return;
    setDeleting(true);
    try {
      await documents.delete(doc.id);
      onDeleted();
    } catch (err) {
      console.error(err);
      alert('Failed to delete document');
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="flex items-center justify-between p-4 bg-white border rounded-lg shadow-sm">
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 mb-1">
          <p className="font-medium text-sm truncate">{doc.name}</p>
          <span className="text-xs text-gray-400 shrink-0">v{doc.version}</span>
        </div>
        <div className="flex items-center gap-2">
          <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${statusStyles[doc.status]}`}>
            {statusLabels[doc.status]}
          </span>
          <span className="text-xs text-gray-400">
            {new Date(doc.createdAt).toLocaleDateString()}
          </span>
        </div>
      </div>
      <button
        onClick={handleDelete}
        disabled={deleting}
        className="ml-4 p-1.5 text-gray-400 hover:text-red-600 disabled:opacity-50 rounded transition-colors"
        title="Delete document"
      >
        {deleting ? (
          <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
          </svg>
        ) : (
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
          </svg>
        )}
      </button>
    </div>
  );
}
