import type { Disclosure, SourceType } from "@/lib/types";

const SOURCE_LABELS: Record<SourceType, string> = {
  marketplace: "Marketplace",
  forum: "Forum",
  video: "Video",
  creator: "Creator",
  community: "Rate It community review",
};

const DISCLOSURE_LABELS: Record<Disclosure, string> = {
  none_stated: "No disclosure stated",
  sponsored: "Sponsored",
  incentivized: "Incentivized",
  affiliate: "Affiliate",
};

export function SourceChip({ sourceType }: { sourceType: SourceType }) {
  return (
    <span className="inline-flex items-center rounded-full border border-[var(--color-border)] bg-[var(--color-blue-bg)] text-[var(--color-blue)] px-2.5 py-0.5 text-xs font-medium">
      {SOURCE_LABELS[sourceType]}
    </span>
  );
}

export function DisclosureChip({ disclosure }: { disclosure: Disclosure }) {
  const isNone = disclosure === "none_stated";
  return (
    <span
      className="inline-flex items-center rounded-full border border-[var(--color-border)] px-2.5 py-0.5 text-xs font-medium"
      style={
        isNone
          ? { color: "var(--color-text-muted)" }
          : { backgroundColor: "var(--color-gold-bg)", color: "var(--color-gold)" }
      }
    >
      {DISCLOSURE_LABELS[disclosure]}
    </span>
  );
}
