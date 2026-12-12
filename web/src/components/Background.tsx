/**
 * Fundalul animat discret („Aurora”): două pete mari, estompate, roz și verde, care plutesc foarte încet
 * în spatele conținutului. Nu se poate apăsa, nu e citit de cititoarele de ecran și stă pe loc
 * când sistemul cere „reduce mișcarea” (vezi index.css).
 */
export default function Background() {
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
      <div className="aurora-blob aurora-pink" />
      <div className="aurora-blob aurora-green" />
    </div>
  );
}
