export function Brand({ subtitle = true }: { subtitle?: boolean }) {
  return <div className="brand">
    <span className="brand-mark" aria-hidden="true"><i /><b /><em /></span>
    <span><strong>Foren<span>Sight</span></strong>{subtitle && <small>Research platform</small>}</span>
  </div>;
}

export function ScanVisual() {
  return <div className="scan-visual" aria-hidden="true">
    <div className="scan-grid" />
    <div className="scan-portrait" />
    <div className="scan-reticle"><i /><i /><i /><i /><b /></div>
    <span className="scan-mark scan-mark-one" /><span className="scan-mark scan-mark-two" />
  </div>;
}
