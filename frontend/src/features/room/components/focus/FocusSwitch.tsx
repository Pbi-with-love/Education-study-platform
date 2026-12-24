import React from 'react';
import { Switch } from '../../../../components/ui/switch';

interface FocusSwitchProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}

export const FocusSwitch: React.FC<FocusSwitchProps> = ({ checked, onCheckedChange }) => (
  <label className="shrink-0 min-h-11 inline-flex items-center gap-2 text-xs lg:text-sm font-bold text-fg">
    <span className="max-lg:w-10">Focus Mode</span>
    <Switch checked={checked} onCheckedChange={onCheckedChange} aria-label="Focus Mode" />
  </label>
);
