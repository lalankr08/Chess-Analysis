interface Props {
  message: string | null
  onClose: () => void
}

export function Toast({ message, onClose }: Props) {
  if (!message) return null
  return (
    <div
      role="status"
      className="fixed bottom-4 right-4 z-50 max-w-sm rounded-[8px] border border-[#ca3431]/60 bg-[#302e2b] px-4 py-2.5 text-xs text-[#e8e6e3] flex items-center justify-between gap-3"
    >
      <span className="text-[#ee6b55] font-medium shrink-0">Error</span>
      <span className="truncate" title={message}>
        {message}
      </span>
      <button
        type="button"
        onClick={onClose}
        className="text-[var(--muted)] hover:text-[var(--text)] shrink-0"
      >
        x
      </button>
    </div>
  )
}
