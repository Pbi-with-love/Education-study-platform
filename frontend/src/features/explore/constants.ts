export const TOPIC_GRADIENTS = [
  'from-blue-500 to-cyan-400',
  'from-purple-500 to-pink-500',
  'from-orange-500 to-yellow-500',
  'from-green-500 to-teal-400',
  'from-red-500 to-orange-400',
  'from-indigo-500 to-blue-400',
  'from-pink-500 to-rose-400',
  'from-cyan-500 to-blue-400',
] as const;

export const CATEGORY_COLORS: Record<string, string> = {
  programming: 'bg-blue-500/20 text-blue-300',
  engineering: 'bg-purple-500/20 text-purple-300',
  'data-science': 'bg-cyan-500/20 text-cyan-300',
  default: 'bg-white/10 text-fg-muted',
};
