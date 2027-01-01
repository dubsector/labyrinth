// @ts-check
// One message for the vault: four bytes that say how long the JSON is, the JSON, and the
// bytes that were sent, as they came. The rows in the vault are kept in the same shape.
export function framed(meta, body) {
  const said = new TextEncoder().encode(JSON.stringify(meta));
  const out = new Uint8Array(4 + said.length + body.length);
  new DataView(out.buffer).setUint32(0, said.length);
  out.set(said, 4);
  out.set(body, 4 + said.length);
  return out;
}
export function unframed(bytes) {
  const size = new DataView(bytes.buffer, bytes.byteOffset, 4).getUint32(0);
  if (size > bytes.length - 4) throw new Error("not a message for the vault");
  return { meta: JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + size))), body: bytes.subarray(4 + size) };
}
