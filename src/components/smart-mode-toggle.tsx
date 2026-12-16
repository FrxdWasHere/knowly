import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Info, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

/**
 * SmartModeToggleProps - Props for the Smart Mode toggle component
 */
interface SmartModeToggleProps {
  enabled: boolean;
  onToggle: (enabled: boolean) => void;
  fileCount?: number;
  className?: string;
}

/**
 * SmartModeToggle - Toggle for enabling Smart Mode with file status
 */
export function SmartModeToggle({
  enabled,
  onToggle,
  fileCount = 0,
  className,
}: SmartModeToggleProps) {
  return (
    <Card className={cn("p-6", className)}>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1 flex-1">
          <div className="flex items-center gap-2">
            <Label
              onClick={() => onToggle(!enabled)}
              className="cursor-pointer font-display text-base font-semibold tracking-tight"
            >
              Smart Mode
            </Label>
            <span className="rounded-full bg-primary/10 px-2.5 py-1 font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-primary">
              NEW
            </span>
          </div>
          <p className="text-sm leading-6 text-muted-foreground">
            {enabled
              ? `Knowly extracts text from ${fileCount} source file(s); your chosen AI makes the study decisions.`
              : "Configure content manually."}
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="hidden sm:block text-right">
            {enabled && fileCount > 0 && (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <FileText className="size-3.5" />
                <span>
                  {fileCount} file{fileCount !== 1 ? "s" : ""} uploaded
                </span>
              </div>
            )}
          </div>
          <Switch aria-label="Smart Mode" checked={enabled} onCheckedChange={onToggle} />
        </div>
      </div>

      {/* Help text when Smart Mode is enabled */}
      {enabled && (
        <div className="panel-quiet mt-5 p-5">
          <div className="flex gap-3 text-sm text-muted-foreground">
            <Info className="size-4 mt-0.5 flex-shrink-0" />
            <div className="space-y-1">
              <p>
                <strong>Smart Mode</strong> extracts text from your uploaded files on this device.
                Your chosen AI analyzes the complete source and decides the title, scope, structure,
                questions, and difficulty.
              </p>
              <p>
                Local form suggestions are only hints, not instructions to the AI. The length and
                detail setting is a preference; the AI decides the final depth and structure.
              </p>
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}

/**
 * SmartModeIntro - Introductory text for Smart Mode
 */
export function SmartModeIntro({ className }: { className?: string }) {
  return (
    <Card className={cn("p-6", className)}>
      <div className="flex gap-3">
        <div className="icon-tile size-11 shrink-0 bg-primary/10">
          <Info className="size-5 text-primary" />
        </div>
        <div className="space-y-1">
          <h3 className="font-display text-base font-semibold tracking-tight text-foreground">
            Introducing Smart Mode
          </h3>
          <p className="text-sm leading-6 text-muted-foreground">
            Smart Mode extracts your source materials locally, then lets your chosen AI analyze the
            content and decide what to create and how to structure it. Adjust length and detail as a
            preference, then generate your educational resource.
          </p>
        </div>
      </div>
    </Card>
  );
}
