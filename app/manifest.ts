import type { MetadataRoute } from "next";

// Makes StudyOS installable: Safari → Share → Add to Home Screen.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "StudyOS",
    short_name: "StudyOS",
    description: "Your study planner, AI assistant, friends, and chat.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#060914",
    theme_color: "#060914",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
