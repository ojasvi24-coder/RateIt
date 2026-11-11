/**
 * Distinct from SampleDataBanner, which labels the fictional seed set. This labels real,
 * imported data (currently: the Kaggle Amazon Sales Dataset, local non-commercial import
 * only), so the two are never visually blended. See lib/ingestion for the source rule.
 */
export function RealDataChip() {
  return (
    <span className="badge badge-mint" title="Amazon Sales Dataset (Kaggle), local non-commercial import">
      <span aria-hidden="true">●</span>
      Real data: Amazon Sales Dataset (local dev only)
    </span>
  );
}
