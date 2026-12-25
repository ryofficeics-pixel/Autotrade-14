import type { Metadata, Viewport } from "next";
import "./globals.css";

// manifest.json and icon files were referenced in v5 but never existed in public/ (404s); references removed.
export const metadata: Metadata = {
  title: "Autotrade 14 · Paper",
  description: "Paper trading and research scanner for spot and perpetual futures",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "AT14 Paper"
  }
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0a0e14",
  viewportFit: "cover"
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
