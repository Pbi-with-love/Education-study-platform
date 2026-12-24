import React from 'react';
import { AlertCircle, LoaderCircle } from 'lucide-react';
import type { EditProfileForm } from './constants';
import { Button } from '../../components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '../../components/ui/dialog';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Textarea } from '../../components/ui/textarea';

interface EditProfileModalProps {
  isOpen: boolean;
  editForm: EditProfileForm;
  setEditForm: React.Dispatch<React.SetStateAction<EditProfileForm>>;
  editError: string;
  editSaving: boolean;
  onSave: () => Promise<void>;
  onClose: () => void;
}

const EditProfileModal: React.FC<EditProfileModalProps> = ({
  isOpen,
  editForm,
  setEditForm,
  editError,
  editSaving,
  onSave,
  onClose,
}) => {
  return (
    <Dialog
      open={isOpen}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !editSaving) onClose();
      }}
    >
      <DialogContent
        aria-describedby={undefined}
        onEscapeKeyDown={(e) => {
          if (editSaving) e.preventDefault();
        }}
      >
        <DialogTitle>Edit Neural Profile</DialogTitle>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void onSave();
          }}
          className="space-y-4"
        >
          <div className="space-y-2">
            <Label htmlFor="edit-display-name">Display name</Label>
            <Input
              id="edit-display-name"
              type="text"
              value={editForm.displayName}
              onChange={(e) => setEditForm((f) => ({ ...f, displayName: e.target.value }))}
              placeholder="Your display name"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="edit-username">Username</Label>
            <Input
              id="edit-username"
              type="text"
              value={editForm.username}
              onChange={(e) => setEditForm((f) => ({ ...f, username: e.target.value }))}
              placeholder="your_username"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="edit-headline">Headline</Label>
            <Input
              id="edit-headline"
              type="text"
              value={editForm.headline}
              onChange={(e) => setEditForm((f) => ({ ...f, headline: e.target.value }))}
              placeholder="Your headline"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="edit-bio">Bio</Label>
            <Textarea
              id="edit-bio"
              value={editForm.bio}
              onChange={(e) => setEditForm((f) => ({ ...f, bio: e.target.value }))}
              rows={3}
              className="resize-none"
              placeholder="Tell the network about yourself..."
            />
          </div>

          {editError && (
            <div
              role="alert"
              className="bg-danger-tint text-danger rounded-xl p-3 flex items-center gap-2 text-sm"
            >
              <AlertCircle size={16} className="shrink-0" aria-hidden="true" />
              <span>{editError}</span>
            </div>
          )}

          <div className="flex items-center gap-3 pt-2">
            <Button type="submit" variant="default" disabled={editSaving} className="flex-1">
              {editSaving && <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />}
              {editSaving ? 'Saving...' : 'Save Changes'}
            </Button>
            <Button type="button" variant="secondary" onClick={onClose} disabled={editSaving}>
              Cancel
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export default EditProfileModal;
