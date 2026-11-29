import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "NXRENT Beauty Business Workspace",
    short_name: "NXRENT",
    description: "Manage renters, collections, locations, documents, and daily salon operations.",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#f8fafc",
    theme_color: "#2563eb",
    categories: ["business", "finance", "productivity"],
    icons: [
      {
        src: "/nxrent-email-logo-square.png",
        sizes: "900x900",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/favicon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
    ],
  };
}
