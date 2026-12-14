// Setările instanței, din mediu (.env).

/**
 * Modul demo (DEMO_MODE=1): pe Panou apar bifele „mini demo” și „demo principal” și butonul „Resetează la demo”,
 * iar „Scanează” citește și listele locale din data/lists (inclusiv cele SIMULAT). Fără el (implicit), o organizație
 * vede doar listele publice descărcate de crawl și listele încărcate de ea.
 */
export function demoMode(): boolean {
  return process.env.DEMO_MODE === "1";
}
