import * as React from "react";
import { PageHeader } from "@/components/ui/page-header";
import { Stepper } from "@/components/ui/stepper";
import { BadgeProps } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export function getCurrentStepIndex(
  status: string,
  currentReviewStage?: string
): number {
  if (status === "RESEARCHING" || currentReviewStage === "RESEARCH_REVIEW") return 2;
  if (status === "PLANNING" || currentReviewStage === "OUTLINE_REVIEW") return 3;
  if (status === "WRITING" || currentReviewStage === "CHAPTER_REVIEW") return 4;
  if (status === "VALIDATING") return 5;
  if (status === "GENERATING_EXERCISES") return 6;
  if (status === "PENDING_REVIEW" && currentReviewStage === "EXERCISE_REVIEW") return 7;
  if (status === "APPROVED" || status === "REJECTED") return 8;
  if (currentReviewStage === "REQUIREMENT_CLARIFICATION") return 1;
  if (status === "PENDING_REVIEW") {
    if (currentReviewStage === "RESEARCH_REVIEW") return 2;
    if (currentReviewStage === "OUTLINE_REVIEW") return 3;
    if (currentReviewStage === "CHAPTER_REVIEW") return 4;
    return 7;
  }
  return 0;
}

const steps = ["创建", "澄清", "研究", "规划", "写作", "验证", "习题", "审核", "完成"];

export interface GenerationLayoutProps extends React.HTMLAttributes<HTMLDivElement> {
  backHref?: string;
  backLabel?: string;
  title: string;
  status: string;
  currentReviewStage?: string;
  badge?: {
    label: string;
    variant: NonNullable<BadgeProps["variant"]>;
  };
}

export function GenerationLayout({
  className,
  backHref,
  backLabel,
  title,
  status,
  currentReviewStage,
  badge,
  children,
  ...props
}: GenerationLayoutProps) {
  return (
    <div className={cn("min-h-screen bg-gray-50", className)} {...props}>
      <div className="max-w-3xl mx-auto p-6">
        <PageHeader
          backHref={backHref}
          backLabel={backLabel}
          title={title}
          badge={badge}
          className="mb-4"
        />
        <div className="mb-6">
          <Stepper
            steps={steps}
            currentStep={getCurrentStepIndex(status, currentReviewStage)}
          />
        </div>
        {children}
      </div>
    </div>
  );
}
