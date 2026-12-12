import assert from "node:assert/strict";
import { test } from "node:test";
import { toTrack } from "../src/deezer.js";

const album = { id: 1, title: "ACASĂ", label: "Global Records", release_date: "2022-03-04" };

test("Deezer → catalog: ISRC, label, an, roluri Main/Featured", () => {
  const t = toTrack(
    {
      id: 10,
      title: "Nota De Plata",
      title_short: "Nota De Plata",
      isrc: "ROGRA1700123",
      duration: 200,
      contributors: [
        { id: 1, name: "The Motans", role: "Main" },
        { id: 2, name: "INNA", role: "Featured" },
      ],
    },
    album,
  )!;
  assert.equal(t.id, "t_ROGRA1700123");
  assert.deepEqual(t.artists, ["The Motans"]);
  assert.deepEqual(t.featured, ["INNA"]);
  assert.equal(t.label, "Global Records");
  assert.equal(t.releaseYear, 2022);
  assert.equal(t.source, "deezer");
});

test("Deezer → catalog: versiunea din title_version, feat. din titlu", () => {
  const t = toTrack(
    { id: 11, title: "Te Vas (A Cappella)", title_short: "Te Vas (feat. Alt Artist)", title_version: "(A Cappella)", isrc: "ROGRA2100001", artist: { id: 3, name: "INNA" } },
    album,
  )!;
  assert.equal(t.title, "Te Vas");
  assert.equal(t.version, "A Cappella");
  assert.deepEqual(t.artists, ["INNA"]);
  assert.deepEqual(t.featured, ["Alt Artist"]);
});

test("Deezer → catalog: fără ISRC valid nu intră", () => {
  assert.equal(toTrack({ id: 12, title: "X", isrc: "" }, album), null);
  assert.equal(toTrack({ id: 13, title: "X", isrc: "ABC" }, album), null);
});
