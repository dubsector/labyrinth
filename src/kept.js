// Reading a path or a user agent takes a long list of patterns, and the same few
// hundred come up over and over, on every page and in every hourly run. So an answer
// is kept for as long as this copy of the Worker runs. What is asked about was chosen
// by whoever scans: a long one is worked out anew each time, and a full list is
// emptied.
export function keptFor(work, { most = 3000, length = 420 } = {}) {
  const had = new Map();
  return (text) => {
    if (typeof text !== "string" || text.length > length) return work(text);
    let answer = had.get(text);
    if (answer === undefined) {
      answer = work(text);
      if (had.size >= most) had.clear();
      had.set(text, answer);
    }
    return answer;
  };
}
