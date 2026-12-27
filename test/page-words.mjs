// The words of a page that the dashboard made, for the tests: what stands between its tags,
// without styles and scripts. It is read piece by piece, as a pattern for whole tags is
// easily one that takes long or misses some.
export function pageWords(html) {
  const out = [];
  let inside = "";
  for (const piece of html.split("<").slice(1)) {
    const at = piece.indexOf(">");
    const name = (/^\/?[a-z0-9!]*/i.exec(piece) || [""])[0].toLowerCase();
    if (inside) {
      if (name !== `/${inside}`) continue;
      inside = "";
    } else if (name === "style" || name === "script") {
      inside = name;
      continue;
    }
    out.push(at < 0 ? piece : piece.slice(at + 1));
  }
  return [html.split("<", 1)[0], ...out].join(" ");
}
