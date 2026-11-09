export function formatRelativeDate(iso: string | null): string {
  if (!iso) return "Date not stated";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Date not stated";

  const now = new Date();
  const days = Math.floor((now.getTime() - date.getTime()) / (1000 * 60 * 60 * 24));

  if (days < 0) return "Date not stated";
  if (days === 0) return "Today";
  if (days === 1) return "1 day ago";
  if (days < 30) return `${days} days ago`;
  const months = Math.floor(days / 30);
  if (months === 1) return "1 month ago";
  if (months < 12) return `${months} months ago`;
  const years = Math.floor(months / 12);
  return years === 1 ? "1 year ago" : `${years} years ago`;
}
