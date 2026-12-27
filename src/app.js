// The dashboard as an app on a phone: what a browser asks for before it offers to
// install one. There is no service worker, so nothing of the dashboard is kept on
// the phone, and without a connection the app opens to the browser's own notice.
//
// The description is behind the login like every page, and only the dashboard's own
// pages name it. The icons are not: Chrome on Android fetches them without the
// cookie when it builds the app. They show the mark, as the sign-in's plain pages do.
import { ICONS } from "./app-icons.js";
import { dashboardPages } from "./store.js";

const DARK = "#0c0f0e";

export function manifest(request, base) {
  const pages = dashboardPages(base);
  const icon = (name, size, purpose) => ({ src: pages[name], sizes: `${size}x${size}`, type: "image/png", purpose });
  const says = {
    id: pages.home,
    name: "Labyrinth",
    short_name: "Labyrinth",
    description: "Those who dare enter the Labyrinth.",
    lang: "en",
    start_url: pages.home,
    // Everything under it is the app. The sign-in is somewhere else, so the browser
    // shows its address on top until it comes back.
    scope: pages.home,
    display: "standalone",
    background_color: DARK,
    theme_color: DARK,
    icons: [icon("icon192", 192, "any"), icon("icon512", 512, "any"), icon("maskable", 512, "maskable")],
  };
  return new Response(request.method === "HEAD" ? null : JSON.stringify(says), {
    headers: { "content-type": "application/manifest+json", "cache-control": "private, max-age=86400", "x-content-type-options": "nosniff", "x-robots-tag": "noindex" },
  });
}

export function icon(request, name) {
  return new Response(request.method === "HEAD" ? null : Uint8Array.from(atob(ICONS[name]), (c) => c.charCodeAt(0)), {
    headers: { "content-type": "image/png", "cache-control": "public, max-age=86400", "x-content-type-options": "nosniff", "x-robots-tag": "noindex" },
  });
}
