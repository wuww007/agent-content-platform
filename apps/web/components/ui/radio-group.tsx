import * as React from "react";
import { cn } from "@/lib/utils";

export interface RadioGroupProps extends React.HTMLAttributes<HTMLDivElement> {
  name: string;
  value?: string;
  onValueChange?: (value: string) => void;
}

const RadioGroup = React.forwardRef<HTMLDivElement, RadioGroupProps>(
  ({ className, name, value, onValueChange, children, ...props }, ref) => {
    return (
      <div ref={ref} className={cn("space-y-2", className)} {...props}>
        {React.Children.map(children, (child) => {
          if (!React.isValidElement(child)) return child;
          return React.cloneElement(child as React.ReactElement<RadioItemProps>, {
            name,
            checked: value === (child.props as RadioItemProps).value,
            onChange: () => onValueChange?.((child.props as RadioItemProps).value),
          });
        })}
      </div>
    );
  }
);
RadioGroup.displayName = "RadioGroup";

export interface RadioItemProps
  extends Omit<React.HTMLAttributes<HTMLLabelElement>, "onChange"> {
  value: string;
  label: React.ReactNode;
  name?: string;
  checked?: boolean;
  onChange?: () => void;
}

const RadioItem = React.forwardRef<HTMLLabelElement, RadioItemProps>(
  ({ value, label, name, checked, onChange, ...props }, ref) => {
    return (
      <label
        ref={ref}
        className={cn(
          "flex items-center gap-3 p-3 rounded-lg border cursor-pointer transition-colors",
          checked
            ? "bg-blue-50 border-blue-200"
            : "bg-white border-gray-200 hover:border-blue-300"
        )}
        {...props}
      >
        <input
          type="radio"
          name={name}
          value={value}
          checked={checked}
          onChange={onChange}
          className="w-4 h-4 text-blue-600 focus:ring-blue-500"
        />
        <span className="flex-1 text-sm text-gray-700">{label}</span>
      </label>
    );
  }
);
RadioItem.displayName = "RadioItem";

export { RadioGroup, RadioItem };
