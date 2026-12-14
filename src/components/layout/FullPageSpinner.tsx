import { Loader2 } from "lucide-react";

interface FullPageSpinnerProps {
  title?: string;
  description?: string;
}

/**
 * Full-screen loading overlay used during startup update checks and mandatory OTA updates.
 */
export function FullPageSpinner({
  title = "Loading JimatShop...",
  description,
}: FullPageSpinnerProps) {
  return (
    <div
      className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-background/95 backdrop-blur-sm p-6 text-center"
      role="status"
      aria-live="polite"
      data-testid="full-page-spinner"
    >
      <Loader2 className="h-10 w-10 animate-spin text-primary mb-4" />
      <p className="text-base font-semibold text-foreground">{title}</p>
      {description ? (
        <p className="mt-1.5 max-w-xs text-sm text-muted-foreground">{description}</p>
      ) : null}
    </div>
  );
}
