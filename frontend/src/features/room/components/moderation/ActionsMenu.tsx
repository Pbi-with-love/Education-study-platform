import React, { useRef } from 'react';
import { Ellipsis } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../../../components/ui/dropdown-menu';

export interface ActionMenuItem {
  id: string;
  label: string;
  destructive?: boolean;
  opensDialog?: boolean;
  onSelect: (triggerEl: HTMLButtonElement | null) => void;
}

interface ActionsMenuProps {
  label: string;
  items: ActionMenuItem[];
  disabled?: boolean;
  compactOnDesktop?: boolean;
  className?: string;
}

export const ActionsMenu: React.FC<ActionsMenuProps> = ({
  label,
  items,
  disabled = false,
  compactOnDesktop = false,
  className = '',
}) => {
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const openingDialogRef = useRef(false);

  if (items.length === 0) return null;

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          ref={triggerRef}
          type="button"
          disabled={disabled}
          aria-label={label}
          title={label}
          className={`inline-flex shrink-0 items-center justify-center rounded-xl text-fg-muted enabled:hover:bg-surface-2-hover enabled:hover:text-fg enabled:active:bg-surface-2-active disabled:opacity-50 ${
            compactOnDesktop ? 'size-11 lg:size-8' : 'size-11'
          } ${className}`}
        >
          <Ellipsis size={18} aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        sideOffset={8}
        collisionPadding={16}
        onCloseAutoFocus={(event) => {
          if (openingDialogRef.current) {
            event.preventDefault();
            openingDialogRef.current = false;
          }
        }}
      >
        {items.map((item) => (
          <DropdownMenuItem
            key={item.id}
            variant={item.destructive ? 'destructive' : 'default'}
            onSelect={() => {
              if (item.opensDialog) {
                openingDialogRef.current = true;
              }
              item.onSelect(triggerRef.current);
            }}
          >
            {item.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
