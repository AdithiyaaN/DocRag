import Link from 'next/link';

export default function Home() {
  return (
    <main className="flex flex-col items-center justify-center min-h-screen px-4">
      <div className="max-w-lg w-full text-center">
        <h1 className="text-4xl font-bold mb-4">docRag</h1>
        <p className="text-lg text-gray-600 mb-8">
          Upload your documents and ask questions in plain English.
          Get cited answers sourced directly from your files.
        </p>
        <div className="flex gap-4 justify-center">
          <Link
            href="/register"
            className="px-6 py-3 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700 transition-colors"
          >
            Get started
          </Link>
          <Link
            href="/login"
            className="px-6 py-3 border border-gray-300 rounded-lg font-medium hover:bg-gray-100 transition-colors"
          >
            Sign in
          </Link>
        </div>
      </div>
    </main>
  );
}
