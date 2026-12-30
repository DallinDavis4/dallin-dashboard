/**
 * 3D space art for the Orbital Command look, designed in Subframe and hosted by Subframe's image host.
 * Swap these for files in /public if the dashboard should stop depending on that host.
 */
const HOST = "https://res.cloudinary.com/subframe/image/upload";

export const SPACE = {
  backdrop: `${HOST}/v1797400267/uploads/55642/bdb4cgyq8t4g75yzuplp.jpg`,
  globe: `${HOST}/v1797400268/uploads/55642/i2smhvknoivqn7ifk2fa.png`,
  station: `${HOST}/v1797400281/uploads/55642/tekezaut3ywohehc5pkj.png`,
  radar: `${HOST}/v1797400281/uploads/55642/uf4m7nslbv4wnr2thivp.png`,
  rocket: `${HOST}/v1797400282/uploads/55642/zrxatg7lbe4il6hvyxox.png`,
  /** The empty bridge, shown in place of the 3D computer room when the browser can't draw 3D. */
  commandDeck: `${HOST}/v1797402446/uploads/55642/i89gw7kboikvgsyxn70x.jpg`,
  /** Jarvis's 3D planet. */
  jarvis: `${HOST}/v1797400269/uploads/55642/ua4hi2pfzftrezcgihuf.png`,
} as const;

/** The 3D figure shown on a card, picked by its section. */
export function sectionFigure(section: string): string {
  const s = section.toLowerCase();
  if (s.includes("project") || s.includes("build")) return SPACE.station;
  if (s.includes("signal") || s.includes("comms") || s.includes("news")) return SPACE.radar;
  if (s.includes("trad") || s.includes("market") || s.includes("money")) return SPACE.rocket;
  return SPACE.globe;
}
