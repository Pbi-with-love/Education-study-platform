import React from 'react';
import { Card } from '../../components/ui/card';
import { GreyLine } from './parts';

export const GroupSkeleton: React.FC = () => (
  <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_352px] lg:gap-6">
    <p role="status" className="sr-only">
      Loading the group.
    </p>
    {[0, 1].map((column) => (
      <Card key={column} className="space-y-4">
        <GreyLine className="w-32" />
        <GreyLine />
        <GreyLine className="w-64" />
      </Card>
    ))}
  </div>
);
