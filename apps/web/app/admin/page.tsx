import Link from "next/link";
import { prisma } from "@agent/shared/db";
import { GenerationStatus } from "@prisma/client";

async function getStats() {
  const [
    totalGenerations,
    pendingReviews,
    approved,
    rejected,
    inProgress,
  ] = await Promise.all([
    prisma.tutorialGeneration.count(),
    prisma.tutorialGeneration.count({
      where: { status: GenerationStatus.PENDING_REVIEW },
    }),
    prisma.tutorialGeneration.count({
      where: { status: GenerationStatus.APPROVED },
    }),
    prisma.tutorialGeneration.count({
      where: { status: GenerationStatus.REJECTED },
    }),
    prisma.tutorialGeneration.count({
      where: {
        status: {
          in: [
            GenerationStatus.RESEARCHING,
            GenerationStatus.PLANNING,
            GenerationStatus.WRITING,
          ],
        },
      },
    }),
  ]);

  return {
    totalGenerations,
    pendingReviews,
    approved,
    rejected,
    inProgress,
  };
}

export default async function AdminDashboard() {
  const stats = await getStats();

  return (
    <div className="p-8">
      <h1 className="text-2xl font-bold text-gray-900 mb-6">管理后台概览</h1>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
        <StatCard
          title="待审核任务"
          value={stats.pendingReviews}
          href="/admin/reviews"
          color="bg-yellow-50 text-yellow-700 border-yellow-200"
        />
        <StatCard
          title="进行中"
          value={stats.inProgress}
          color="bg-blue-50 text-blue-700 border-blue-200"
        />
        <StatCard
          title="已通过"
          value={stats.approved}
          color="bg-green-50 text-green-700 border-green-200"
        />
        <StatCard
          title="已拒绝"
          value={stats.rejected}
          color="bg-red-50 text-red-700 border-red-200"
        />
      </div>

      <div className="bg-white rounded-lg shadow-sm border p-6">
        <h2 className="text-lg font-semibold text-gray-900 mb-4">快速操作</h2>
        <div className="flex gap-4">
          <Link
            href="/admin/reviews"
            className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
          >
            去审核
          </Link>
          <Link
            href="/"
            className="px-4 py-2 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 transition-colors"
          >
            创建新课程
          </Link>
        </div>
      </div>
    </div>
  );
}

function StatCard({
  title,
  value,
  href,
  color,
}: {
  title: string;
  value: number;
  href?: string;
  color: string;
}) {
  const content = (
    <div
      className={`p-6 rounded-lg border ${color} ${
        href ? "cursor-pointer hover:opacity-80 transition-opacity" : ""
      }`}
    >
      <div className="text-sm font-medium opacity-80">{title}</div>
      <div className="text-3xl font-bold mt-2">{value}</div>
    </div>
  );

  if (href) {
    return <Link href={href}>{content}</Link>;
  }

  return content;
}
