import { Download, Loader2 } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';

export interface DataSectionProps {
  isBusy: boolean;
  errorMessage?: string;
  onDownload: () => void;
}

/** Settings section for exporting the user's stored account data as JSON. */
export function DataSection({ isBusy, errorMessage, onDownload }: DataSectionProps) {
  return (
    <Card className="space-y-4">
      <Button type="button" variant="secondary" onClick={onDownload} disabled={isBusy}>
        {isBusy ? (
          <>
            <Loader2 size={16} className="animate-spin" aria-hidden="true" />
            Preparing your file...
          </>
        ) : (
          <>
            <Download size={16} aria-hidden="true" />
            Download my data
          </>
        )}
      </Button>
      {errorMessage && (
        <div role="alert" className="bg-danger-tint text-danger rounded-xl p-3 text-sm">
          {errorMessage}
        </div>
      )}
    </Card>
  );
}
