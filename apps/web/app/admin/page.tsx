import Link from "next/link";
import { prisma } from "@agent/shared/db";
import { GenerationStatus } from "@prisma/client";
import { Card } from "@/components/ui/card";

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
          borderColor="border-l-yellow-500"
          textColor="text-yellow-600"
        />
        <StatCard
          title="进行中"
          value={stats.inProgress}
          borderColor="border-l-blue-500"
          textColor="text-blue-600"
        />
        <StatCard
          title="已通过"
          value={stats.approved}
          borderColor="border-l-green-500"
          textColor="text-green-600"
        />
        <StatCard
          title="已拒绝"
          value={stats.rejected}
          borderColor="border-l-red-500"
          textColor="text-red-600"
        />
      </div>

      <Card>
        <h2 className="text-lg font-semibold text-gray-900 mb-4">快速操作</h2>
        <div className="flex gap-4">
          <Link
            href="/admin/reviews"
            className="inline-flex items-center justify-center rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 transition-colors"
          >
            去审核
          </Link>
          <Link
            href="/generations/new"
            className="inline-flex items-center justify-center rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors"
          >
            创建新课程
          </Link>
        </div>
      </Card>
    </div>
  );
}

function StatCard({
  title,
  value,
  href,
  borderColor,
  textColor,
}: {
  title: string;
  value: number;
  href?: string;
  borderColor: string;
  textColor: string;
}) {
  const content = (
    <Card
      className={`border-l-4 ${borderColor} ${
        href ? "cursor-pointer hover:shadow-md transition-shadow" : ""
      }`}
    >
      <div className="text-sm font-medium text-gray-500">{title}</div>
      <div className={`text-3xl font-bold mt-2 ${textColor}`}>{value}</div>
    </Card>
  );

  if (href) {
    return <Link href={href}>{content}</Link>;
  }

  return content;
}
