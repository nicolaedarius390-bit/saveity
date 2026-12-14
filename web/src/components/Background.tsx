/**
 * Fundalul animat discret („Aurora”, paleta „Noapte electrică”): trei pete mari, estompate, violet și albastru
 * electric sus și o urmă de roz jos, care plutesc foarte încet
 * în spatele conținutului. Nu se poate apăsa, nu e citit de cititoarele de ecran și stă pe loc
 * când sistemul cere „reduce mișcarea” (vezi index.css).
 */
export default function Background() {
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
      <div className="aurora-blob aurora-violet" />
      <div className="aurora-blob aurora-blue" />
      <div className="aurora-blob aurora-pink" />
      <div className="content-scrim" />
    </div>
  );
}
