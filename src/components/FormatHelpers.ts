export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("en-IN", {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function formatActionBadge(action: string): { label: string; tone: string } {
  switch (action) {
    case "upload":
      return { label: "Upload", tone: "bg-[var(--brand-soft)] text-[var(--brand)]" };
    case "share":
      return { label: "Share", tone: "bg-[var(--success-soft)] text-[var(--success)]" };
    case "revoke":
      return { label: "Revoke", tone: "bg-[var(--warning-soft)] text-[var(--warning)]" };
    case "view":
      return { label: "View", tone: "bg-[var(--bg-muted)] text-[var(--text-primary)]" };
    case "download":
      return { label: "Download", tone: "bg-[var(--brand-soft)] text-[var(--brand)]" };
    case "delete":
      return { label: "Delete", tone: "bg-[var(--danger-soft)] text-[var(--danger)]" };
    case "access_denied":
      return { label: "Access Denied", tone: "bg-[var(--danger-soft)] text-[var(--danger)]" };
    case "login":
      return { label: "Login", tone: "bg-[var(--success-soft)] text-[var(--success)]" };
    case "logout":
      return { label: "Logout", tone: "bg-[var(--bg-muted)] text-[var(--text-secondary)]" };
    case "register":
      return { label: "Register", tone: "bg-[var(--brand-soft)] text-[var(--brand)]" };
    default:
      return { label: action, tone: "bg-[var(--bg-muted)] text-[var(--text-primary)]" };
  }
}
