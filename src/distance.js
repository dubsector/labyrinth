// How far away a bot is. Cloudflare says how long an answer from the visitor's
// address takes (the round trip), which of its data centers the visitor came to,
// and where the address is registered to be. Light in a fiber makes 100 km there
// and back in a millisecond and nothing is quicker, so:
// - an answer that comes back too soon cannot come from where the address says;
// - one that takes far longer than the way needs has something in between: a VPN,
//   a tunnel, or a very slow line.
// What it cannot show is a proxy that speaks for the bot: the round trip then ends
// at the proxy, and fits its address.
//
// Kept with each hit as one number: the way in steps of 50 km and one more (0: not
// known), times 4096, plus the round trip in milliseconds and one more. 0: no round
// trip was given.

// Cloudflare's data centers, by the airport they are named for, to a tenth of a degree.
// One that is missing here only means that nothing is said about the way.
const PLACES =
  "AMS52.3,4.8 ATH37.9,23.9 BCN41.3,2.1 BEG44.8,20.3 BER52.4,13.5 BRU50.9,4.5 BUD47.4,19.3 BUH44.6,26.1 OTP44.6,26.1 CDG49.0,2.5 CPH55.6,12.7 DUB53.4,-6.3 DUS51.3,6.8 EDI55.9,-3.4 FCO41.8,12.2 FRA50.0,8.6 GOT57.7,12.3 GVA46.2,6.1 HAM53.6,10.0 HEL60.3,25.0 IST41.3,28.7 KBP50.3,30.9 KEF64.0,-22.6 KIV46.9,28.9 LHR51.5,-0.5 LIS38.8,-9.1 LUX49.6,6.2 LYS45.7,5.1 MAD40.5,-3.6 MAN53.4,-2.3 MRS43.4,5.2 MUC48.4,11.8 MXP45.6,8.7 ORK51.8,-8.5 OSL60.2,11.1 PMO38.2,13.1 PRG50.1,14.3 RIX56.9,24.0 SKG40.5,23.0 SKP42.0,21.6 SOF42.7,23.4 STR48.7,9.2 ARN59.7,17.9 TLL59.4,24.8 TIA41.4,19.7 VIE48.1,16.6 VNO54.6,25.3 WAW52.2,21.0 ZAG45.7,16.1 ZRH47.5,8.5 LCA34.9,33.6 DME55.4,37.9 LED59.8,30.3 " +
  "ATL33.6,-84.4 BNA36.1,-86.7 BOS42.4,-71.0 BUF42.9,-78.7 CLT35.2,-80.9 CMH40.0,-82.9 DEN39.9,-104.7 DFW32.9,-97.0 DTW42.2,-83.4 EWR40.7,-74.2 HNL21.3,-157.9 IAD38.9,-77.5 IAH30.0,-95.3 IND39.7,-86.3 JAX30.5,-81.7 LAS36.1,-115.2 LAX33.9,-118.4 MCI39.3,-94.7 MEM35.0,-90.0 MIA25.8,-80.3 MSP44.9,-93.2 ORD42.0,-87.9 ORF36.9,-76.2 PDX45.6,-122.6 PHL39.9,-75.2 PHX33.4,-112.0 PIT40.5,-80.2 RIC37.5,-77.3 SAN32.7,-117.2 SEA47.4,-122.3 SFO37.6,-122.4 SJC37.4,-121.9 SLC40.8,-112.0 SMF38.7,-121.6 STL38.7,-90.4 TPA28.0,-82.5 ANC61.2,-150.0 YUL45.5,-73.7 YYZ43.7,-79.6 YVR49.2,-123.2 YYC51.1,-114.0 YOW45.3,-75.7 YWG49.9,-97.2 YXE52.2,-106.7 YHZ44.9,-63.5 " +
  "QRO20.6,-100.2 MEX19.4,-99.1 GDL20.5,-103.3 PTY9.1,-79.4 SJO10.0,-84.2 GUA14.6,-90.5 SJU18.4,-66.0 SDQ18.4,-69.7 KIN17.9,-76.8 BOG4.7,-74.1 MDE6.2,-75.4 UIO-0.1,-78.4 GYE-2.2,-79.9 LIM-12.0,-77.1 SCL-33.4,-70.8 EZE-34.8,-58.5 COR-31.3,-64.2 GRU-23.4,-46.5 GIG-22.8,-43.3 CWB-25.5,-49.2 POA-30.0,-51.2 BSB-15.9,-47.9 FOR-3.8,-38.5 REC-8.1,-34.9 SSA-12.9,-38.3 CNF-19.6,-44.0 VCP-23.0,-47.1 ASU-25.2,-57.5 " +
  "NRT35.8,140.4 KIX34.4,135.2 FUK33.6,130.5 OKA26.2,127.6 ICN37.5,126.4 HKG22.3,113.9 TPE25.1,121.2 KHH22.6,120.3 MFM22.1,113.6 SIN1.4,104.0 KUL2.7,101.7 JHB1.6,103.7 CGK-6.1,106.7 BKK13.7,100.7 CNX18.8,99.0 HAN21.2,105.8 SGN10.8,106.7 DAD16.0,108.2 MNL14.5,121.0 CEB10.3,124.0 PNH11.5,104.8 RGN16.9,96.1 DAC23.8,90.4 CMB7.2,79.9 KTM27.7,85.4 DEL28.6,77.1 BOM19.1,72.9 MAA13.0,80.2 BLR13.2,77.7 HYD17.2,78.4 CCU22.7,88.4 AMD23.1,72.6 KHI24.9,67.2 LHE31.5,74.4 ISB33.5,72.8 ALA43.4,77.0 TAS41.3,69.3 EVN40.1,44.4 TBS41.7,45.0 GYD40.5,50.0 " +
  "DXB25.3,55.4 DOH25.3,51.6 KWI29.2,48.0 BAH26.3,50.6 MCT23.6,58.3 RUH24.9,46.7 JED21.7,39.2 DMM26.5,49.8 AMM31.7,36.0 BEY33.8,35.5 TLV32.0,34.9 BGW33.3,44.2 CAI30.1,31.4 TUN36.9,10.2 ALG36.7,3.2 CMN33.4,-7.6 LOS6.6,3.3 ACC5.6,-0.2 ABJ5.3,-3.9 DKR14.7,-17.1 NBO-1.3,36.9 MBA-4.0,39.6 DAR-6.9,39.2 KGL-2.0,30.1 ADD9.0,38.8 JIB11.5,43.2 LAD-8.9,13.2 MPM-25.9,32.6 HRE-17.9,31.1 JNB-26.1,28.2 CPT-34.0,18.6 DUR-29.6,31.1 MRU-20.4,57.7 RUN-20.9,55.5 TNR-18.8,47.5 " +
  "SYD-33.9,151.2 MEL-37.7,144.8 BNE-27.4,153.1 PER-31.9,116.0 ADL-34.9,138.5 CBR-35.3,149.2 HBA-42.8,147.5 AKL-37.0,174.8 CHC-43.5,172.5 NOU-22.0,166.2 GUM13.5,144.8 SUV-18.0,178.6";
let places = null;
function placeOf(colo) {
  places ||= new Map(PLACES.split(" ").map((one) => [one.slice(0, 3), one.slice(3).split(",").map(Number)]));
  return places.get(colo) || null;
}

const RAD = Math.PI / 180;
function kmBetween([a, b], [c, d]) {
  const h = Math.sin(((c - a) * RAD) / 2) ** 2 + Math.cos(a * RAD) * Math.cos(c * RAD) * Math.sin(((d - b) * RAD) / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
}

const STEP = 4096;
const MOST = STEP - 2;
const given = (value) => (value === undefined || value === null || value === "" ? NaN : Number(value));
export function farOf(cf) {
  if (!cf) return 0;
  const trip = [cf.clientTcpRtt, cf.clientQuicRtt].map(given).find((ms) => ms > 0);
  if (!trip) return 0;
  const [colo, at] = [placeOf(cf.colo), [given(cf.latitude), given(cf.longitude)]];
  const way = colo && Math.abs(at[0]) <= 90 && Math.abs(at[1]) <= 180 ? Math.round(kmBetween(colo, at) / 50) + 1 : 0;
  return way * STEP + Math.min(MOST, Math.max(1, Math.round(trip))) + 1;
}
export function readFar(number) {
  const n = Math.floor(Number(number) || 0);
  if (n <= 0 || n >= 500 * STEP || n % STEP < 2) return null;
  const way = Math.floor(n / STEP);
  return { ms: (n % STEP) - 1, km: way ? (way - 1) * 50 : null };
}

// ---- where on the globe -----------------------------------------------------------------

// Where the address is registered, to a whole degree, which is about 100 km and as much as
// such a place is good for, and the three letters of the data center: one number for the
// Live page. 1: neither is known.
const WIDE = 65536;
export function spotOf(cf) {
  const [lat, lon] = [given(cf && cf.latitude), given(cf && cf.longitude)];
  const place = Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? 1 + Math.round(lat + 90) * 361 + Math.round(lon + 180) : 0;
  const code = String((cf && cf.colo) || "");
  const gate = /^[A-Z]{3}$/.test(code) ? 1 + [...code].reduce((n, c) => n * 26 + c.charCodeAt(0) - 65, 0) : 0;
  return 1 + place + gate * WIDE;
}
// { at: [latitude, longitude] or null, gate: "FRA" or "" }, or null for a record from before.
export function readSpot(number) {
  const n = Math.floor(Number(number) || 0) - 1;
  if (n <= 0 || n >= (26 ** 3 + 1) * WIDE) return null;
  const [place, gate] = [(n % WIDE) - 1, Math.floor(n / WIDE) - 1];
  return {
    at: place >= 0 && place < 181 * 361 ? [Math.floor(place / 361) - 90, (place % 361) - 180] : null,
    gate: gate >= 0 ? String.fromCharCode(...[676, 26, 1].map((unit) => 65 + (Math.floor(gate / unit) % 26))) : "",
  };
}

// ---- what it says about an address ----------------------------------------------------

// The place of an address is a guess, at times only the middle of a country, so that
// much is allowed for before anything is said against it.
const GUESS_KM = 2500;
const LEAST = 2; // hits before a place is ruled out
const MANY = 3; // and before a relay is spoken of
const LATE_MS = 150;
// The most a usual line needs: cables take detours.
const usual = (km) => 20 + km / 50;

// far: the numbers kept with its hits. Returns { is: "elsewhere" | "between" | "fits" | "", ms, least }
// or null. The quickest answer counts: a line is often slower than it is long, never quicker.
export function judge(far) {
  const all = far.map(readFar).filter(Boolean);
  if (!all.length) return null;
  const ms = Math.min(...all.map((x) => x.ms));
  const placed = all.filter((x) => x.km !== null);
  if (!placed.length) return { is: "", ms, least: 0 };
  // Each center is a line of its own.
  const lines = new Map();
  for (const { km, ms: one } of placed) lines.set(km, [Math.min(one, (lines.get(km) || [Infinity])[0]), ((lines.get(km) || [0, 0])[1] || 0) + 1]);
  for (const [km, [quickest, n]] of lines) if (n >= LEAST && km - GUESS_KM > quickest * 100) return { is: "elsewhere", ms: quickest, least: Math.round(km / 100) };
  const late = [...lines].every(([km, [quickest]]) => quickest > usual(km) + LATE_MS);
  const [km] = [...lines].sort((a, b) => a[1][0] - b[1][0])[0];
  return { is: late && placed.length >= MANY ? "between" : late ? "" : "fits", ms, least: Math.round(usual(km)) };
}

// The same in words: [what stands out, the rest]. country: its name, or "".
const THE = /^(United |Netherlands$|Philippines$|Bahamas$|Maldives$|Gambia$)|(Republic|Islands)$/;
export function farInWords(judged, name = "") {
  if (!judged) return null;
  const { is, ms, least } = judged;
  const country = THE.test(name) ? `the ${name}` : name;
  const place = country || "where its address is";
  if (is === "elsewhere") return [`Not really in ${country || "the place its address says"}`, `It answers in ${ms} ms, and from ${place} at least ${least} ms are needed.`];
  if (is === "between") return ["Something may be in between", `It answers in ${ms} ms, and from ${place} about ${least} would do. That is a VPN, another relay, or a very slow line.`];
  return ["", `Answers in ${ms} ms${is === "fits" && country ? `, which fits ${country}` : ""}.`];
}
