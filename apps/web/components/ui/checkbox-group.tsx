import * as React from "react";
import { cn } from "@/lib/utils";

export interface CheckboxGroupProps extends React.HTMLAttributes<HTMLDivElement> {
  values: string[];
  onValuesChange?: (values: string[]) => void;
}

const CheckboxGroup = React.forwardRef<HTMLDivElement, CheckboxGroupProps>(
  ({ className, values, onValuesChange, children, ...props }, ref) => {
    return (
      <div ref={ref} className={cn("space-y-2", className)} {...props}>
        {React.Children.map(children, (child) => {
          if (!React.isValidElement(child)) return child;
          const childProps = child.props as CheckboxItemProps;
          const checked = values.includes(childProps.value);
          return React.cloneElement(
            child as React.ReactElement<CheckboxItemProps>,
            {
              checked,
              onChange: (nextChecked: boolean) => {
                if (nextChecked) {
                  onValuesChange?.([...values, childProps.value]);
                } else {
                  onValuesChange?.(values.filter((v) => v !== childProps.value));
                }
              },
            }
          );
        })}
      </div>
    );
  }
);
CheckboxGroup.displayName = "CheckboxGroup";

export interface CheckboxItemProps
  extends Omit<React.HTMLAttributes<HTMLLabelElement>, "onChange"> {
  value: string;
  label: React.ReactNode;
  checked?: boolean;
  onChange?: (checked: boolean) => void;
}

const CheckboxItem = React.forwardRef<HTMLLabelElement, CheckboxItemProps>(
  ({ value, label, checked, onChange, ...props }, ref) => {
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
          type="checkbox"
          value={value}
          checked={checked}
          onChange={(e) => onChange?.(e.target.checked)}
          className="w-4 h-4 text-blue-600 rounded focus:ring-blue-500"
        />
        <span className="flex-1 text-sm text-gray-700">{label}</span>
      </label>
    );
  }
);
CheckboxItem.displayName = "CheckboxItem";

export { CheckboxGroup, CheckboxItem };
