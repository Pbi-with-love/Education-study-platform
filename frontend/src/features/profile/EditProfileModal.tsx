import React from 'react';
import { motion } from 'motion/react';
import { LoaderCircle } from 'lucide-react';
import type { EditProfileForm } from './constants';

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
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.95 }}
        className="glass rounded-[28px] p-6 md:p-8 w-full max-w-md"
      >
        <h3 className="text-xl font-display font-bold mb-6">Edit Neural Profile</h3>

        <div className="space-y-4">
          <div>
            <label className="block text-xs text-white/50 mb-1 uppercase tracking-widest">Display Name</label>
            <input
              type="text"
              value={editForm.displayName}
              onChange={(e) => setEditForm((f) => ({ ...f, displayName: e.target.value }))}
              className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-sm text-white placeholder-white/30 focus:outline-none focus:border-blue-500/50 transition-colors"
              placeholder="Your display name"
            />
          </div>

          <div>
            <label className="block text-xs text-white/50 mb-1 uppercase tracking-widest">Username</label>
            <input
              type="text"
              value={editForm.username}
              onChange={(e) => setEditForm((f) => ({ ...f, username: e.target.value }))}
              className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-sm text-white placeholder-white/30 focus:outline-none focus:border-blue-500/50 transition-colors"
              placeholder="your_username"
            />
          </div>

          <div>
            <label className="block text-xs text-white/50 mb-1 uppercase tracking-widest">Headline</label>
            <input
              type="text"
              value={editForm.headline}
              onChange={(e) => setEditForm((f) => ({ ...f, headline: e.target.value }))}
              className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-sm text-white placeholder-white/30 focus:outline-none focus:border-blue-500/50 transition-colors"
              placeholder="Your headline"
            />
          </div>

          <div>
            <label className="block text-xs text-white/50 mb-1 uppercase tracking-widest">Bio</label>
            <textarea
              value={editForm.bio}
              onChange={(e) => setEditForm((f) => ({ ...f, bio: e.target.value }))}
              rows={3}
              className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-sm text-white placeholder-white/30 focus:outline-none focus:border-blue-500/50 transition-colors resize-none"
              placeholder="Tell the network about yourself..."
            />
          </div>
        </div>

        {editError && (
          <p className="mt-4 text-sm text-red-400">{editError}</p>
        )}

        <div className="flex gap-3 mt-6">
          <button
            onClick={onSave}
            disabled={editSaving}
            className="flex-1 py-3 bg-white text-black rounded-xl font-bold hover:bg-blue-400 hover:text-white transition-all text-sm disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
          >
            {editSaving && <LoaderCircle size={14} className="animate-spin" />}
            {editSaving ? 'Saving...' : 'Save Changes'}
          </button>
          <button
            onClick={onClose}
            disabled={editSaving}
            className="px-6 py-3 bg-white/5 border border-white/10 rounded-xl font-bold hover:bg-white/10 transition-all text-sm disabled:opacity-50"
          >
            Cancel
          </button>
        </div>
      </motion.div>
    </div>
  );
};

export default EditProfileModal;
