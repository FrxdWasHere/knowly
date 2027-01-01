import * as React from "react";
import { CircleAlert } from "lucide-react";

import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

/**
 * Field (21st Field Validation id 28301 / Inline Validation id 23564
 * patterns, reimplemented): one form-field anatomy everywhere — label,
 * control, hint, error — with the accessibility wiring done once:
 * the control gets aria-describedby pointing at hint/error and
 * aria-invalid when an error is present, and the error is announced
 * (role="alert") instead of only turning red.
 *
 * Usage: <Field label="Email" error={errors.email} hint="…">
 *          {(props) => <Input {...props} … />}
 *        </Field>
 * The render prop receives id/aria-* so any control (Input, Textarea,
 * NativeSelect, Radix Select trigger) plugs in unchanged.
 */
export function Field({
  label,
  hint,
  error,
  required = false,
  className,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  required?: boolean;
  className?: string;
  children: (props: {
    id: string;
    "aria-describedby"?: string;
    "aria-invalid"?: true;
    "aria-required"?: true;
  }) => React.ReactNode;
}) {
  const id = React.useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [errorId, hintId].filter(Boolean).join(" ") || undefined;
  return (
    <div data-slot="field" className={cn("space-y-2", className)}>
      <Label htmlFor={id}>
        {label}
        {required && (
          <span aria-hidden="true" className="text-primary">
            {" "}
            *
          </span>
        )}
      </Label>
      {children({
        id,
        "aria-describedby": describedBy,
        "aria-invalid": error ? true : undefined,
        "aria-required": required ? true : undefined,
      })}
      {/* Error and hint both render: aria-describedby references both
          ids, so hiding the hint while an error shows would leave a
          dangling reference and drop the guidance exactly when the
          user needs it. */}
      {error ? (
        <p
          id={errorId}
          role="alert"
          className="flex items-start gap-1.5 text-[13px] font-medium text-destructive"
        >
          <CircleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          {error}
        </p>
      ) : null}
      {hint ? (
        <p id={hintId} className="text-[13px] leading-5 text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
