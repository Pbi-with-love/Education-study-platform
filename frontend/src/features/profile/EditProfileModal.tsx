import React from 'react';
import { LoaderCircle } from 'lucide-react';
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
        className="glass rounded-[28px] p-6 md:p-8 w-full max-w-md sm:max-w-md border-white/10 gap-0 animate-in fade-in-0 zoom-in-95 duration-200"
      >
        <DialogTitle className="text-xl font-display font-bold leading-7 mb-6">
          Edit Neural Profile
        </DialogTitle>

        <div className="space-y-4">
          <div>
            <Label htmlFor="edit-display-name" className="mb-1 tracking-widest">
              Display Name
            </Label>
            <Input
              id="edit-display-name"
              type="text"
              value={editForm.displayName}
              onChange={(e) => setEditForm((f) => ({ ...f, displayName: e.target.value }))}
              className="text-white placeholder:text-white/30"
              placeholder="Your display name"
            />
          </div>

          <div>
            <Label htmlFor="edit-username" className="mb-1 tracking-widest">
              Username
            </Label>
            <Input
              id="edit-username"
              type="text"
              value={editForm.username}
              onChange={(e) => setEditForm((f) => ({ ...f, username: e.target.value }))}
              className="text-white placeholder:text-white/30"
              placeholder="your_username"
            />
          </div>

          <div>
            <Label htmlFor="edit-headline" className="mb-1 tracking-widest">
              Headline
            </Label>
            <Input
              id="edit-headline"
              type="text"
              value={editForm.headline}
              onChange={(e) => setEditForm((f) => ({ ...f, headline: e.target.value }))}
              className="text-white placeholder:text-white/30"
              placeholder="Your headline"
            />
          </div>

          <div>
            <Label htmlFor="edit-bio" className="mb-1 tracking-widest">
              Bio
            </Label>
            <Textarea
              id="edit-bio"
              value={editForm.bio}
              onChange={(e) => setEditForm((f) => ({ ...f, bio: e.target.value }))}
              rows={3}
              className="text-white resize-none placeholder:text-white/30"
              placeholder="Tell the network about yourself..."
            />
          </div>
        </div>

        {editError && (
          <p role="alert" className="mt-4 text-sm text-red-400">{editError}</p>
        )}

        <div className="flex gap-3 mt-6">
          <Button
            type="button"
            variant="light"
            onClick={onSave}
            disabled={editSaving}
            className="flex-1 h-auto py-3 rounded-xl font-bold hover:bg-blue-400 hover:text-white transition-all disabled:cursor-not-allowed"
          >
            {editSaving && <LoaderCircle size={14} className="animate-spin" />}
            {editSaving ? 'Saving...' : 'Save Changes'}
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={onClose}
            disabled={editSaving}
            className="h-auto px-6 py-3 rounded-xl font-bold transition-all"
          >
            Cancel
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default EditProfileModal;
