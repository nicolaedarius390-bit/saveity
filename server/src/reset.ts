import { resetState } from "./store.js";

const s = resetState();
console.log(`Stare resetată: ${s.catalog.length} piese în catalog, 0 surse, 0 potriviri.`);
