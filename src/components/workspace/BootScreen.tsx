/** Branded boot screen: seal, wordmark, chain divider — no spinner. */
export function BootScreen({ label = '正在打开书房…' }: { label?: string }) {
  return <main className="catena-boot" aria-busy="true">
    <div className="catena-boot-seal">纂</div>
    <div className="catena-boot-word">Catena.</div>
    <div className="catena-chain" aria-hidden="true"><span /><i /><i /><span /></div>
    <p>{label}</p>
  </main>;
}
