import * as React from "react";
import { cn } from "@/lib/utils";

export interface StepperProps extends React.HTMLAttributes<HTMLDivElement> {
  steps: string[];
  currentStep: number;
}

const Stepper = React.forwardRef<HTMLDivElement, StepperProps>(
  ({ className, steps, currentStep: rawCurrentStep, ...props }, ref) => {
    const currentStep = Math.max(0, Math.min(rawCurrentStep, steps.length - 1));
    return (
      <div
        ref={ref}
        className={cn("flex items-center gap-2 text-sm", className)}
        {...props}
      >
        {steps.map((step, index) => {
          const isCompleted = index < currentStep;
          const isCurrent = index === currentStep;
          const isFuture = index > currentStep;

          return (
            <React.Fragment key={index}>
              {index > 0 && (
                <span className="text-gray-300 select-none">&gt;</span>
              )}
              <span
                className={cn(
                  "px-3 py-1 rounded-lg transition-colors",
                  isCurrent && "bg-amber-100 text-amber-700 font-medium",
                  isCompleted && "text-green-500 font-medium",
                  isFuture && "text-gray-400"
                )}
              >
                {step}
              </span>
            </React.Fragment>
          );
        })}
      </div>
    );
  }
);
Stepper.displayName = "Stepper";

export { Stepper };
