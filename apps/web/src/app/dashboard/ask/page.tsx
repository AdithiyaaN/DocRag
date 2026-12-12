'use client';

import { useEffect, useState, FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { documents, Document, Source } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';

interface AnswerResult {
  answer: string;
  sources: Source[];
}

export default function AskPage() {
  const { user, loading, logout } = useAuth();
  const router = useRouter();
  const [docs, setDocs] = useState<Document[]>([]);
  const [question, setQuestion] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [result, setResult] = useState<AnswerResult | null>(null);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState('');
  const [openSources, setOpenSources] = useState(false);

  useEffect(() => {
    if (!loading && !user) router.push('/login');
  }, [user, loading, router]);

  useEffect(() => {
    if (user) {
      documents.list().then(({ documents: list }) => setDocs(list)).catch(() => {});
    }
  }, [user]);

  const readyDocs = docs.filter(d => d.status === 'READY');

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!question.trim()) return;
    setError('');
    setResult(null);
    setAsking(true);
    try {
      const res = await documents.query(question, selectedIds.length > 0 ? selectedIds : undefined);
      setResult(res);
      setOpenSources(false);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Query failed');
    } finally {
      setAsking(false);
    }
  }

  function toggleDoc(id: string) {
    setSelectedIds(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  }

  if (loading || !user) return null;

  return (
    <div className="min-h-screen">
      {/* Nav */}
      <nav className="border-b bg-white px-6 py-4 flex items-center justify-between">
        <span className="font-bold text-lg">docRag</span>
        <div className="flex items-center gap-4">
          <Link href="/dashboard" className="text-sm text-gray-500 hover:underline">
            ← My documents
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
        <h1 className="text-2xl font-bold mb-6">Ask a question</h1>

        {readyDocs.length === 0 ? (
          <div className="text-center py-12 border-2 border-dashed rounded-xl text-gray-400">
            <p className="text-sm mb-2">No documents ready yet.</p>
            <Link href="/dashboard" className="text-sm text-blue-600 hover:underline">
              Upload a document first
            </Link>
          </div>
        ) : (
          <>
            {/* Document filter */}
            <div className="mb-4">
              <p className="text-sm font-medium text-gray-700 mb-2">
                Search in (leave blank to search all):
              </p>
              <div className="flex flex-wrap gap-2">
                {readyDocs.map(doc => (
                  <button
                    key={doc.id}
                    onClick={() => toggleDoc(doc.id)}
                    className={`px-3 py-1 rounded-full text-xs font-medium border transition-colors ${
                      selectedIds.includes(doc.id)
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-white text-gray-600 border-gray-300 hover:border-blue-400'
                    }`}
                  >
                    {doc.name}
                  </button>
                ))}
              </div>
            </div>

            {/* Question form */}
            <form onSubmit={handleSubmit} className="mb-6">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={question}
                  onChange={e => setQuestion(e.target.value)}
                  placeholder="What does the contract say about termination?"
                  className="flex-1 border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  disabled={asking}
                />
                <button
                  type="submit"
                  disabled={asking || !question.trim()}
                  className="px-4 py-2 bg-blue-600 text-white rounded-lg text-sm font-medium hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  {asking ? (
                    <span className="flex items-center gap-1.5">
                      <svg className="w-4 h-4 animate-spin" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
                      </svg>
                      Asking…
                    </span>
                  ) : (
                    'Ask'
                  )}
                </button>
              </div>
            </form>

            {/* Error */}
            {error && (
              <p className="mb-4 text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {error}
              </p>
            )}

            {/* Answer */}
            {result && (
              <div className="space-y-4">
                <div className="bg-white border rounded-xl p-5 shadow-sm">
                  <p className="text-sm font-medium text-gray-500 mb-2">Answer</p>
                  <p className="text-gray-900 leading-relaxed whitespace-pre-wrap">{result.answer}</p>
                </div>

                {result.sources.length > 0 && (
                  <div className="border rounded-xl overflow-hidden">
                    <button
                      onClick={() => setOpenSources(o => !o)}
                      className="w-full flex items-center justify-between px-4 py-3 bg-gray-50 text-sm font-medium text-gray-700 hover:bg-gray-100 transition-colors"
                    >
                      <span>{result.sources.length} source{result.sources.length !== 1 ? 's' : ''}</span>
                      <svg
                        className={`w-4 h-4 transition-transform ${openSources ? 'rotate-180' : ''}`}
                        fill="none" viewBox="0 0 24 24" stroke="currentColor"
                      >
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                      </svg>
                    </button>

                    {openSources && (
                      <div className="divide-y">
                        {result.sources.map((s, i) => (
                          <div key={i} className="px-4 py-3 bg-white">
                            <p className="text-xs font-medium text-gray-500 mb-1">
                              {s.documentName} · Page {s.page}
                            </p>
                            <p className="text-xs text-gray-700 leading-relaxed line-clamp-4">
                              {s.chunkText}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
