import Link from "next/link";

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-screen">
      {/* Sidebar */}
      <aside className="w-64 bg-gray-900 text-white flex flex-col">
        <div className="p-4 border-b border-gray-800">
          <h1 className="text-xl font-bold">管理后台</h1>
        </div>
        <nav className="flex-1 p-4 space-y-2">
          <Link
            href="/admin"
            className="block px-4 py-2 rounded hover:bg-gray-800 transition-colors"
          >
            概览
          </Link>
          <Link
            href="/admin/reviews"
            className="block px-4 py-2 rounded hover:bg-gray-800 transition-colors"
          >
            审核管理
          </Link>
          <Link
            href="/"
            className="block px-4 py-2 rounded hover:bg-gray-800 transition-colors text-gray-400"
          >
            ← 返回前台
          </Link>
        </nav>
      </aside>

      {/* Main Content */}
      <main className="flex-1 bg-gray-50 overflow-auto">
        {children}
      </main>
    </div>
  );
}
